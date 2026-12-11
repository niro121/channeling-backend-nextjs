'use server';

import { z } from 'zod';
import type { Prisma } from '@/lib/prisma';
import prisma from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import {
  resolveAuthUsers,
  type AuthUserSummary
} from '@/lib/helpers/resolve-auth-users.helper';
import {
  addColomboCivilDays,
  colomboWallTimeToUtc
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  asCivilDateUtc,
  buildDutyWindow,
  type DutyWindow
} from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';
import { invalidateTimeframePolicyCache } from '@/lib/helpers/timeframe-policy/timeframe-policy-store.helper';
import { parseHhMmToMinutes } from '@/lib/helpers/roster/shift-time-overlap.helper';
import {
  TIMEFRAME_POLICY_DEFAULTS,
  TIMEFRAME_POLICY_SINGLETON_KEY,
  type TimeframePolicyChangeServiceRecord,
  type TimeframePolicyImpactPreview,
  type TimeframePolicyPayload,
  type TimeframePolicyServiceRecord,
  type TimeframePolicyValues
} from '@/types/timeframe-policy';

const updateSchema = z.object({
  rosterDayStartMinutes: z.coerce
    .number()
    .int('Roster day start must be a whole number of minutes')
    .min(0, 'Roster day start must be at least 00:00')
    .max(1439, 'Roster day start must be at most 23:59'),
  minRestMinutes: z.coerce
    .number()
    .int('Minimum rest must be a whole number of minutes')
    .min(0, 'Minimum rest cannot be negative')
    .max(24 * 60, 'Minimum rest must be at most 24 hours'),
  effectiveFrom: z.string().trim().optional().nullable(),
  changeReason: z
    .string()
    .trim()
    .min(3, 'Enter a change reason (at least 3 characters)')
    .max(500, 'Change reason must be at most 500 characters')
});

function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function validationError(issues: Record<string, string[]>) {
  return {
    success: false as const,
    error: { message: 'Validation failed', issues }
  };
}

function zodIssues(error: z.ZodError): Record<string, string[]> {
  const issues: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_form';
    if (!issues[key]) issues[key] = [];
    issues[key].push(issue.message);
  }
  return issues;
}

function parseEffectiveFrom(
  value: string | null | undefined
): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value == null || value === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date;
}

function valuesFromDefaults(
  overrides?: Partial<TimeframePolicyValues>
): TimeframePolicyValues {
  return {
    rosterDayStartMinutes: TIMEFRAME_POLICY_DEFAULTS.rosterDayStartMinutes,
    minRestMinutes: TIMEFRAME_POLICY_DEFAULTS.minRestMinutes,
    timezone: TIMEFRAME_POLICY_DEFAULTS.timezone,
    attributionRule: TIMEFRAME_POLICY_DEFAULTS.attributionRule,
    effectiveFrom: null,
    ...overrides
  };
}

function valuesFromRecord(record: {
  rosterDayStartMinutes: number;
  minRestMinutes: number;
  timezone: string;
  attributionRule: string;
  effectiveFrom: Date | null;
}): TimeframePolicyValues {
  return {
    rosterDayStartMinutes: record.rosterDayStartMinutes,
    minRestMinutes: record.minRestMinutes,
    timezone: record.timezone,
    attributionRule: record.attributionRule,
    effectiveFrom: toIsoString(record.effectiveFrom)
  };
}

function asPolicyValues(value: unknown): TimeframePolicyValues {
  if (!value || typeof value !== 'object') {
    return valuesFromDefaults();
  }
  const row = value as Record<string, unknown>;
  return {
    rosterDayStartMinutes:
      typeof row.rosterDayStartMinutes === 'number'
        ? row.rosterDayStartMinutes
        : TIMEFRAME_POLICY_DEFAULTS.rosterDayStartMinutes,
    minRestMinutes:
      typeof row.minRestMinutes === 'number'
        ? row.minRestMinutes
        : TIMEFRAME_POLICY_DEFAULTS.minRestMinutes,
    timezone:
      typeof row.timezone === 'string'
        ? row.timezone
        : TIMEFRAME_POLICY_DEFAULTS.timezone,
    attributionRule:
      typeof row.attributionRule === 'string'
        ? row.attributionRule
        : TIMEFRAME_POLICY_DEFAULTS.attributionRule,
    effectiveFrom:
      typeof row.effectiveFrom === 'string'
        ? row.effectiveFrom
        : row.effectiveFrom == null
          ? null
          : String(row.effectiveFrom)
  };
}

function mapServiceRecord(
  record: {
    id: string;
    key: string;
    rosterDayStartMinutes: number;
    minRestMinutes: number;
    timezone: string;
    attributionRule: string;
    effectiveFrom: Date | null;
    lastChangeReason: string | null;
    createdAt: Date;
    updatedAt: Date;
    createdBy: string | null;
    updatedBy: string | null;
  },
  users?: {
    createdUser: AuthUserSummary | null;
    updatedUser: AuthUserSummary | null;
  }
): TimeframePolicyServiceRecord {
  return {
    id: record.id,
    key: record.key,
    rosterDayStartMinutes: record.rosterDayStartMinutes,
    minRestMinutes: record.minRestMinutes,
    timezone: record.timezone,
    attributionRule: record.attributionRule,
    effectiveFrom: toIsoString(record.effectiveFrom),
    lastChangeReason: record.lastChangeReason,
    createdAt: toIsoString(record.createdAt) ?? '',
    updatedAt: toIsoString(record.updatedAt) ?? '',
    createdBy: record.createdBy,
    updatedBy: record.updatedBy,
    createdUser: users?.createdUser ?? null,
    updatedUser: users?.updatedUser ?? null
  };
}

async function attachAuditUsers(
  record: Parameters<typeof mapServiceRecord>[0]
): Promise<TimeframePolicyServiceRecord> {
  const [withUsers] = await resolveAuthUsers([record]);
  return mapServiceRecord(withUsers, {
    createdUser: withUsers.createdUser,
    updatedUser: withUsers.updatedUser
  });
}

async function findSingleton() {
  return prisma.hrmTimeframePolicy.findUnique({
    where: { key: TIMEFRAME_POLICY_SINGLETON_KEY }
  });
}

function rosterDayWithStart(
  civilDateUtc: Date,
  startTime: string,
  rosterDayStartMinutes: number
): Date | null {
  const startMinutes = parseHhMmToMinutes(startTime);
  if (startMinutes == null) return null;
  const civil = asCivilDateUtc(civilDateUtc);
  if (startMinutes >= rosterDayStartMinutes) return civil;
  return addColomboCivilDays(civil, -1);
}

function dutyFitsWithStart(
  window: DutyWindow,
  rosterDayStartMinutes: number
): boolean {
  const hours = Math.floor(rosterDayStartMinutes / 60);
  const minutes = rosterDayStartMinutes % 60;
  const windowStart = colomboWallTimeToUtc(
    window.rosterDayUtc,
    hours,
    minutes
  );
  const windowEnd = colomboWallTimeToUtc(
    addColomboCivilDays(window.rosterDayUtc, 1),
    hours,
    minutes
  );
  return (
    window.start.getTime() >= windowStart.getTime() &&
    window.end.getTime() <= windowEnd.getTime()
  );
}

export async function getTimeframePolicy(): Promise<{
  success: boolean;
  data?: TimeframePolicyServiceRecord | null;
  error?: { message: string };
}> {
  try {
    const record = await findSingleton();
    if (!record) {
      return { success: true, data: null };
    }
    return { success: true, data: await attachAuditUsers(record) };
  } catch (error: any) {
    console.error('getTimeframePolicy error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load timeframe policy' }
    };
  }
}

export async function listTimeframePolicyChanges(params?: {
  limit?: number;
}): Promise<{
  success: boolean;
  data?: TimeframePolicyChangeServiceRecord[];
  error?: { message: string };
}> {
  try {
    const policy = await findSingleton();
    if (!policy) {
      return { success: true, data: [] };
    }

    const limit = Math.min(Math.max(params?.limit ?? 50, 1), 200);
    const rows = await prisma.hrmTimeframePolicyChange.findMany({
      where: { policyId: policy.id },
      orderBy: { createdAt: 'desc' },
      take: limit
    });

    const withUsers = await resolveAuthUsers(
      rows.map((row) => ({
        ...row,
        updatedBy: null as string | null
      }))
    );

    const data: TimeframePolicyChangeServiceRecord[] = withUsers.map(
      (row) => ({
        id: row.id,
        policyId: row.policyId,
        before: asPolicyValues(row.before),
        after: asPolicyValues(row.after),
        changeReason: row.changeReason,
        createdAt: toIsoString(row.createdAt) ?? '',
        createdBy: row.createdBy,
        createdUser: row.createdUser
      })
    );

    return { success: true, data };
  } catch (error: any) {
    console.error('listTimeframePolicyChanges error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load change history' }
    };
  }
}

export async function previewTimeframePolicyImpact(input: {
  rosterDayStartMinutes: number;
}): Promise<{
  success: boolean;
  data?: TimeframePolicyImpactPreview;
  error?: { message: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = z
      .object({
        rosterDayStartMinutes: z.coerce
          .number()
          .int()
          .min(0)
          .max(1439)
      })
      .safeParse(input);

    if (!parsed.success) {
      return validationError(zodIssues(parsed.error));
    }

    const proposed = parsed.data.rosterDayStartMinutes;
    const existing = await findSingleton();
    const current =
      existing?.rosterDayStartMinutes ??
      TIMEFRAME_POLICY_DEFAULTS.rosterDayStartMinutes;

    const allocations = await prisma.rosterAllocation.findMany({
      where: { status: { in: ['published', 'amended'] } },
      select: {
        date: true,
        shiftType: { select: { startTime: true, endTime: true } }
      }
    });

    let wouldFailWindow = 0;
    let wouldFlipRosterDay = 0;

    for (const row of allocations) {
      const startTime = row.shiftType?.startTime?.trim() ?? '';
      const endTime = row.shiftType?.endTime?.trim() ?? '';
      if (!startTime || !endTime) continue;

      const base = buildDutyWindow({
        civilDateUtc: row.date,
        startTime,
        endTime
      });
      if (!base) {
        wouldFailWindow += 1;
        continue;
      }

      const currentDay = rosterDayWithStart(row.date, startTime, current);
      const proposedDay = rosterDayWithStart(row.date, startTime, proposed);
      if (
        currentDay &&
        proposedDay &&
        currentDay.getTime() !== proposedDay.getTime()
      ) {
        wouldFlipRosterDay += 1;
      }

      if (!proposedDay) {
        wouldFailWindow += 1;
        continue;
      }

      const proposedWindow: DutyWindow = {
        ...base,
        rosterDayUtc: proposedDay
      };
      if (!dutyFitsWithStart(proposedWindow, proposed)) {
        wouldFailWindow += 1;
      }
    }

    return {
      success: true,
      data: {
        proposedRosterDayStartMinutes: proposed,
        currentRosterDayStartMinutes: current,
        dutiesScanned: allocations.length,
        wouldFailWindow,
        wouldFlipRosterDay
      }
    };
  } catch (error: any) {
    console.error('previewTimeframePolicyImpact error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to preview impact' }
    };
  }
}

export async function updateTimeframePolicy(
  data: TimeframePolicyPayload,
  auditUser?: AuditUser
): Promise<{
  success: boolean;
  data?: TimeframePolicyServiceRecord;
  error?: { message: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = updateSchema.safeParse(data);
    if (!parsed.success) {
      return validationError(zodIssues(parsed.error));
    }

    const effectiveFrom = parseEffectiveFrom(
      parsed.data.effectiveFrom === undefined
        ? undefined
        : parsed.data.effectiveFrom
    );
    if (
      parsed.data.effectiveFrom !== undefined &&
      parsed.data.effectiveFrom !== null &&
      parsed.data.effectiveFrom !== '' &&
      effectiveFrom === undefined
    ) {
      return validationError({
        effectiveFrom: ['Enter a valid effective date']
      });
    }

    const user = toAuditUser(auditUser);
    const existing = await findSingleton();
    const before = existing
      ? valuesFromRecord(existing)
      : valuesFromDefaults();

    const after: TimeframePolicyValues = {
      rosterDayStartMinutes: parsed.data.rosterDayStartMinutes,
      minRestMinutes: parsed.data.minRestMinutes,
      timezone: TIMEFRAME_POLICY_DEFAULTS.timezone,
      attributionRule: TIMEFRAME_POLICY_DEFAULTS.attributionRule,
      effectiveFrom:
        effectiveFrom === undefined
          ? before.effectiveFrom
          : toIsoString(effectiveFrom)
    };

    const unchanged =
      before.rosterDayStartMinutes === after.rosterDayStartMinutes &&
      before.minRestMinutes === after.minRestMinutes &&
      before.effectiveFrom === after.effectiveFrom;

    if (unchanged && existing) {
      return validationError({
        changeReason: [
          'No policy fields changed. Update a value before saving.'
        ]
      });
    }

    const writeData = {
      rosterDayStartMinutes: after.rosterDayStartMinutes,
      minRestMinutes: after.minRestMinutes,
      timezone: after.timezone,
      attributionRule: after.attributionRule,
      effectiveFrom:
        after.effectiveFrom == null ? null : new Date(after.effectiveFrom),
      lastChangeReason: parsed.data.changeReason,
      updatedBy: user?.id
    };

    const record = existing
      ? await prisma.hrmTimeframePolicy.update({
          where: { id: existing.id },
          data: writeData
        })
      : await prisma.hrmTimeframePolicy.create({
          data: {
            key: TIMEFRAME_POLICY_SINGLETON_KEY,
            ...writeData,
            createdBy: user?.id
          }
        });

    await prisma.hrmTimeframePolicyChange.create({
      data: {
        policyId: record.id,
        before: before as unknown as Prisma.InputJsonValue,
        after: after as unknown as Prisma.InputJsonValue,
        changeReason: parsed.data.changeReason,
        createdBy: user?.id
      }
    });

    invalidateTimeframePolicyCache();

    return { success: true, data: await attachAuditUsers(record) };
  } catch (error: any) {
    console.error('updateTimeframePolicy error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to save timeframe policy' }
    };
  }
}
