'use server';

import { z } from 'zod';
import prisma, { Prisma } from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import { resolveAuthUsers } from '@/lib/helpers/resolve-auth-users.helper';
import { generateRecordCode } from '@/lib/conventions/record-code-generator';
import {
  calcTotalWorkingHours,
  normalizeShiftTime
} from '@/lib/helpers/roster/shift-duration.helper';
import { explainShiftTypeWindow } from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';
import { getActiveTimeframeSettings } from '@/lib/helpers/timeframe-policy/timeframe-policy-store.helper';
import {
  HOLIDAY_MODES,
  type HolidayMode,
  SHIFT_TYPE_CODE_PREFIX,
  SHIFT_TYPE_STATUSES,
  type GetShiftTypesParams,
  type ShiftTypeHistoryEntry,
  type ShiftTypePayload,
  type ShiftTypeRecord,
  type ShiftTypeStatus,
  type ShiftTypeSummary
} from '@/types/roster';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const hhmmSchema = z
  .string()
  .min(1, 'Time is required')
  .transform(normalizeShiftTime)
  .refine((value) => TIME_PATTERN.test(value), {
    message: 'Time must be HH:mm'
  });

const optionalChipLabel = z
  .string()
  .max(12, 'Must be less than 12 characters')
  .optional()
  .nullable()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  });

/**
 * Plain object schema (no refinements) so the update schema can derive from it
 * with `.partial()`. Zod 4 refuses `.partial()` on a refined object.
 */
const shiftTypeBaseSchema = z.object({
  name: z
    .string()
    .min(1, 'Name is required')
    .max(150, 'Must be less than 150 characters'),
  chipLabel: optionalChipLabel,
  startTime: hhmmSchema,
  endTime: hhmmSchema,
  breakMinutes: z.coerce.number().int().min(0).optional().default(0),
  graceMinutes: z.coerce.number().int().min(0).optional().default(0),
  lateThresholdMinutes: z.coerce.number().int().min(0).optional().default(0),
  earlyExitThresholdMinutes: z.coerce
    .number()
    .int()
    .min(0)
    .optional()
    .default(0),
  isNightShift: z.boolean().optional().default(false),
  isOvernight: z.boolean().optional().default(false),
  holidayEligible: z.boolean().optional().default(false),
  holidayMode: z.enum(HOLIDAY_MODES).optional().default('observes'),
  status: z.enum(SHIFT_TYPE_STATUSES).optional().default('active')
});

/**
 * A late threshold above 0 defines the Late (Major) tier, which starts after the grace
 * period. A threshold below the grace period would leave no room for the minor Late tier.
 */
const LATE_THRESHOLD_GRACE_MESSAGE =
  'Late threshold must be 0 or at least the grace period';

function lateThresholdGraceMessage(
  graceMinutes: number,
  lateThresholdMinutes: number
): string | null {
  return lateThresholdMinutes > 0 && lateThresholdMinutes < graceMinutes
    ? LATE_THRESHOLD_GRACE_MESSAGE
    : null;
}

/** Create payload: base fields plus the roster-day (07:00 to 07:00) window rule. */
const shiftTypePayloadSchema = shiftTypeBaseSchema.superRefine((data, ctx) => {
  const windowCheck = explainShiftTypeWindow(data.startTime, data.endTime);
  if (!windowCheck.ok) {
    ctx.addIssue({
      code: 'custom',
      path: ['endTime'],
      message: windowCheck.message
    });
  }
  const lateMessage = lateThresholdGraceMessage(
    data.graceMinutes,
    data.lateThresholdMinutes
  );
  if (lateMessage) {
    ctx.addIssue({
      code: 'custom',
      path: ['lateThresholdMinutes'],
      message: lateMessage
    });
  }
});

/** works_through never uses Public Holiday Shifts — eligibility is forced off. */
function resolveHolidayFlags(input: {
  holidayMode: HolidayMode | string;
  holidayEligible: boolean;
}): { holidayMode: HolidayMode; holidayEligible: boolean } {
  const holidayMode: HolidayMode =
    input.holidayMode === 'works_through' ? 'works_through' : 'observes';
  return {
    holidayMode,
    holidayEligible:
      holidayMode === 'works_through' ? false : Boolean(input.holidayEligible)
  };
}

/**
 * Update payload derives from the plain base. The window rule is checked in
 * `updateShiftType` on the merged start/end (a partial payload may carry only one).
 */
const shiftTypeUpdatePayloadSchema = shiftTypeBaseSchema.partial().extend({
  id: z.string().min(1, 'Shift type ID is required'),
  name: z
    .string()
    .min(1, 'Name is required')
    .max(150, 'Must be less than 150 characters')
    .optional()
});

function parseYesNoFilter(value?: string): boolean | undefined {
  if (!value || value === '__all__') return undefined;
  if (value === 'yes') return true;
  if (value === 'no') return false;
  return undefined;
}

function toIsoString(value: Date | string | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/**
 * Which of `ids` are used by assignments, allocations or amendments.
 * One definition of "in use" for the delete guard, the edit lock and the
 * register flag, so they cannot drift apart.
 */
async function findShiftTypeIdsInUse(ids: string[]): Promise<Set<string>> {
  const used = new Set<string>();
  if (ids.length === 0) return used;

  const [
    assignments,
    allocations,
    amendmentsFrom,
    amendmentsTo,
    overtimeExtraTimes,
    overtimeExtraShifts,
    overtimeExtraDuties,
    overtimeNights,
    overtimeOvernights
  ] = await Promise.all([
    prisma.staffShiftAssignment.findMany({
      where: { shiftTypeId: { in: ids } },
      select: { shiftTypeId: true },
      distinct: ['shiftTypeId']
    }),
    prisma.rosterAllocation.findMany({
      where: { shiftTypeId: { in: ids } },
      select: { shiftTypeId: true },
      distinct: ['shiftTypeId']
    }),
    prisma.rosterAmendment.findMany({
      where: { originalShiftTypeId: { in: ids } },
      select: { originalShiftTypeId: true },
      distinct: ['originalShiftTypeId']
    }),
    prisma.rosterAmendment.findMany({
      where: { amendedShiftTypeId: { in: ids } },
      select: { amendedShiftTypeId: true },
      distinct: ['amendedShiftTypeId']
    }),
    prisma.overtimeExtraTime.findMany({
      where: { shiftTypeId: { in: ids } },
      select: { shiftTypeId: true },
      distinct: ['shiftTypeId']
    }),
    prisma.overtimeExtraShiftNormal.findMany({
      where: { shiftTypeId: { in: ids } },
      select: { shiftTypeId: true },
      distinct: ['shiftTypeId']
    }),
    prisma.overtimeExtraDuty.findMany({
      where: { shiftTypeId: { in: ids } },
      select: { shiftTypeId: true },
      distinct: ['shiftTypeId']
    }),
    prisma.overtimeNight.findMany({
      where: { shiftTypeId: { in: ids } },
      select: { shiftTypeId: true },
      distinct: ['shiftTypeId']
    }),
    prisma.overtimeOvernight.findMany({
      where: { shiftTypeId: { in: ids } },
      select: { shiftTypeId: true },
      distinct: ['shiftTypeId']
    })
  ]);

  for (const row of assignments) used.add(row.shiftTypeId);
  for (const row of allocations) used.add(row.shiftTypeId);
  for (const row of amendmentsFrom) {
    if (row.originalShiftTypeId) used.add(row.originalShiftTypeId);
  }
  for (const row of amendmentsTo) {
    if (row.amendedShiftTypeId) used.add(row.amendedShiftTypeId);
  }
  for (const row of overtimeExtraTimes) {
    if (row.shiftTypeId) used.add(row.shiftTypeId);
  }
  for (const row of overtimeExtraShifts) {
    if (row.shiftTypeId) used.add(row.shiftTypeId);
  }
  for (const row of overtimeExtraDuties) {
    if (row.shiftTypeId) used.add(row.shiftTypeId);
  }
  for (const row of overtimeNights) {
    if (row.shiftTypeId) used.add(row.shiftTypeId);
  }
  for (const row of overtimeOvernights) {
    if (row.shiftTypeId) used.add(row.shiftTypeId);
  }
  return used;
}

const SHIFT_TYPE_TIME_LOCK_MESSAGE =
  'Start and end times cannot be changed while this shift type is used by assignments, allocations, amendments, or overtime forms. Create a new shift type instead.';

const SHIFT_TYPE_RULES_LOCK_MESSAGE =
  'Break, overnight, night shift and holiday rules cannot be changed while this shift type is used by assignments, allocations, amendments, or overtime forms. Create a new shift type and deactivate this one instead.';

function mapShiftTypeRecord(record: any): ShiftTypeRecord {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    chipLabel: record.chipLabel ?? null,
    startTime: record.startTime,
    endTime: record.endTime,
    breakMinutes: Number(record.breakMinutes ?? 0),
    durationHours: Number(record.durationHours ?? 0),
    graceMinutes: Number(record.graceMinutes ?? 0),
    lateThresholdMinutes: Number(record.lateThresholdMinutes ?? 0),
    earlyExitThresholdMinutes: Number(record.earlyExitThresholdMinutes ?? 0),
    isNightShift: Boolean(record.isNightShift),
    isOvernight: Boolean(record.isOvernight),
    holidayEligible: Boolean(record.holidayEligible),
    holidayMode: record.holidayMode === 'works_through' ? 'works_through' : 'observes',
    status: (record.status as ShiftTypeStatus) ?? 'active',
    createdAt: toIsoString(record.createdAt),
    updatedAt: toIsoString(record.updatedAt),
    createdBy: record.createdBy ?? null,
    updatedBy: record.updatedBy ?? null,
    createdUser: record.createdUser ?? null,
    updatedUser: record.updatedUser ?? null
  };
}

function buildShiftTypeWhere(
  params: GetShiftTypesParams
): Prisma.ShiftTypeWhereInput {
  const where: Prisma.ShiftTypeWhereInput = {};
  const and: Prisma.ShiftTypeWhereInput[] = [];

  const search = params.search?.trim();
  if (search) {
    and.push({
      OR: [{ name: { contains: search } }, { code: { contains: search } }]
    });
  }

  const code = params.code?.trim();
  if (code) {
    and.push({ code: { contains: code } });
  }

  const name = params.name?.trim();
  if (name) {
    and.push({ name: { contains: name } });
  }

  if (params.status && params.status !== '__all__') {
    if ((SHIFT_TYPE_STATUSES as readonly string[]).includes(params.status)) {
      where.status = params.status;
    }
  }

  const nightShift = parseYesNoFilter(params.nightShift);
  if (nightShift !== undefined) where.isNightShift = nightShift;

  const overnight = parseYesNoFilter(params.overnight);
  if (overnight !== undefined) where.isOvernight = overnight;

  const holidayEligible = parseYesNoFilter(params.holidayEligible);
  if (holidayEligible !== undefined) where.holidayEligible = holidayEligible;

  if (
    params.holidayMode &&
    (HOLIDAY_MODES as readonly string[]).includes(params.holidayMode)
  ) {
    where.holidayMode = params.holidayMode;
  }

  if (and.length) {
    where.AND = and;
  }

  return where;
}

function durationFromParsed(data: {
  startTime: string;
  endTime: string;
  breakMinutes: number;
  isOvernight: boolean;
}): number {
  return calcTotalWorkingHours(
    data.startTime,
    data.endTime,
    data.breakMinutes,
    data.isOvernight
  );
}

export async function getShiftTypes(params: GetShiftTypesParams): Promise<{
  success: boolean;
  data?: { records: ShiftTypeRecord[]; totalRecords: number };
  message?: string;
  error?: { message?: string };
}> {
  try {
    const pageNumber = Math.max(
      1,
      Number.parseInt(params.page ?? process.env.DEFAULT_PAGE ?? '0', 10) || 1
    );
    const defaultPerPage = process.env.DEFAULT_PER_PAGE ?? '10';
    const maxPageSize =
      Number.parseInt(process.env.DEFAULT_PAGE_SIZE ?? '100', 10) || 100;
    const pageSize = Math.min(
      maxPageSize,
      Math.max(
        1,
        Number.parseInt(params.limit ?? defaultPerPage, 10) ||
          Number.parseInt(defaultPerPage, 10) ||
          10
      )
    );
    const skip = (pageNumber - 1) * pageSize;
    const where = buildShiftTypeWhere(params);

    const [records, totalRecords] = await Promise.all([
      prisma.shiftType.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' }
      }),
      prisma.shiftType.count({ where })
    ]);

    const recordsWithUsers = await resolveAuthUsers(records);
    const usedIds = await findShiftTypeIdsInUse(records.map((row) => row.id));
    return {
      success: true,
      data: {
        records: recordsWithUsers.map((row) => ({
          ...mapShiftTypeRecord(row),
          inUse: usedIds.has(row.id)
        })),
        totalRecords
      },
      message: 'Shift types fetched successfully'
    };
  } catch (error: any) {
    console.error('getShiftTypes error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch shift types' }
    };
  }
}

export async function getShiftTypesForExport(
  params: Omit<GetShiftTypesParams, 'page' | 'limit'>
): Promise<{
  data: ShiftTypeRecord[];
  totalRecords: number;
}> {
  try {
    const where = buildShiftTypeWhere(params);
    const records = await prisma.shiftType.findMany({
      where,
      orderBy: { createdAt: 'desc' }
    });
    const recordsWithUsers = await resolveAuthUsers(records);
    const data = recordsWithUsers.map(mapShiftTypeRecord);
    return {
      data,
      totalRecords: data.length
    };
  } catch (error) {
    console.error('getShiftTypesForExport error', error);
    throw new Error('Error getting data');
  }
}

export async function getShiftTypeById(id: string): Promise<{
  success: boolean;
  data?: ShiftTypeRecord;
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid shift type ID' } };
    }

    const shiftType = await prisma.shiftType.findUnique({ where: { id } });
    if (!shiftType) {
      return { success: false, error: { message: 'Shift type not found' } };
    }

    const [record] = await resolveAuthUsers([shiftType]);
    const usedIds = await findShiftTypeIdsInUse([id]);
    return {
      success: true,
      data: { ...mapShiftTypeRecord(record), inUse: usedIds.has(id) },
      message: 'Shift type fetched successfully'
    };
  } catch (error: any) {
    console.error('getShiftTypeById error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to get shift type' }
    };
  }
}

export async function getShiftTypeSummary(): Promise<{
  success: boolean;
  data?: ShiftTypeSummary;
  message?: string;
  error?: { message?: string };
}> {
  try {
    const [total, active, nightOrOvernight, holidayEligible] =
      await Promise.all([
        prisma.shiftType.count(),
        prisma.shiftType.count({ where: { status: 'active' } }),
        prisma.shiftType.count({
          where: {
            OR: [{ isNightShift: true }, { isOvernight: true }]
          }
        }),
        prisma.shiftType.count({ where: { holidayEligible: true } })
      ]);

    return {
      success: true,
      data: {
        total,
        active,
        nightOrOvernight,
        holidayEligible
      },
      message: 'Shift type summary fetched'
    };
  } catch (error: any) {
    console.error('getShiftTypeSummary error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch shift type summary' }
    };
  }
}

const HISTORY_TITLES: Record<string, string> = {
  'shift.shiftType.created': 'Shift type created',
  'shift.shiftType.updated': 'Shift type updated',
  'shift.shiftType.deleted': 'Shift type deleted',
  'shift.shiftType.activated': 'Shift type activated'
};

export async function getShiftTypeHistory(id: string): Promise<{
  success: boolean;
  data?: ShiftTypeHistoryEntry[];
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid shift type ID' } };
    }

    const logs = await prisma.activityLog.findMany({
      where: { entityType: 'ShiftType', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 50
    });

    const withUsers = await resolveAuthUsers(
      logs.map((log) => ({
        ...log,
        createdBy: log.userId,
        updatedBy: null
      }))
    );

    return {
      success: true,
      data: withUsers.map((log) => {
        const metadata = (log.metadata ?? {}) as {
          code?: string;
          name?: string;
        };
        const code = metadata.code ? ` (${metadata.code})` : '';
        const name = metadata.name ? metadata.name : 'Shift type';
        return {
          id: log.id,
          title: HISTORY_TITLES[log.action] ?? 'Shift type change',
          detail: `${name}${code}.`,
          userLabel: log.createdUser?.name ?? '—',
          at: toIsoString(log.createdAt)
        };
      }),
      message: 'Shift type history fetched'
    };
  } catch (error: any) {
    console.error('getShiftTypeHistory error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch shift type history' }
    };
  }
}

export async function createShiftType(
  payload: ShiftTypePayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ShiftTypeRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = shiftTypePayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const data = parsed.data;
    const settings = await getActiveTimeframeSettings();
    const activeWindowCheck = explainShiftTypeWindow(
      data.startTime,
      data.endTime,
      settings
    );
    if (!activeWindowCheck.ok) {
      return {
        success: false,
        error: {
          message: activeWindowCheck.message,
          issues: { endTime: [activeWindowCheck.message] }
        }
      };
    }
    const holidayFlags = resolveHolidayFlags(data);
    const auditUser = toAuditUser(user);
    const generated = await generateRecordCode(SHIFT_TYPE_CODE_PREFIX);
    if (!generated.success) {
      return {
        success: false,
        error: {
          message: 'Failed to generate shift type code. Please try again.'
        }
      };
    }

    const shiftType = await prisma.shiftType.create({
      data: {
        code: generated.code,
        name: data.name,
        chipLabel: data.chipLabel,
        startTime: data.startTime,
        endTime: data.endTime,
        breakMinutes: data.breakMinutes,
        durationHours: durationFromParsed(data),
        graceMinutes: data.graceMinutes,
        lateThresholdMinutes: data.lateThresholdMinutes,
        earlyExitThresholdMinutes: data.earlyExitThresholdMinutes,
        isNightShift: data.isNightShift,
        isOvernight: data.isOvernight,
        holidayEligible: holidayFlags.holidayEligible,
        holidayMode: holidayFlags.holidayMode,
        status: data.status,
        ...(auditUser?.id && {
          createdBy: auditUser.id,
          updatedBy: auditUser.id
        })
      }
    });

    return {
      success: true,
      data: mapShiftTypeRecord(shiftType),
      message: 'Shift type created successfully'
    };
  } catch (error: any) {
    console.error('createShiftType error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'Duplicate record detected',
          issues: { code: ['Shift type code already exists'] }
        }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create shift type' }
    };
  }
}

export async function updateShiftType(
  id: string,
  payload: Partial<ShiftTypePayload>,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ShiftTypeRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = shiftTypeUpdatePayloadSchema.safeParse({ ...payload, id });
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const data = parsed.data;
    const auditUser = toAuditUser(user);
    const existing = await prisma.shiftType.findUnique({ where: { id } });

    if (!existing) {
      return { success: false, error: { message: 'Shift type not found' } };
    }

    const startTime = data.startTime ?? existing.startTime;
    const endTime = data.endTime ?? existing.endTime;
    const settings = await getActiveTimeframeSettings();
    const windowCheck = explainShiftTypeWindow(startTime, endTime, settings);
    if (!windowCheck.ok) {
      return {
        success: false,
        error: {
          message: windowCheck.message,
          issues: { endTime: [windowCheck.message] }
        }
      };
    }

    const lateMessage = lateThresholdGraceMessage(
      data.graceMinutes ?? existing.graceMinutes,
      data.lateThresholdMinutes ?? existing.lateThresholdMinutes
    );
    if (lateMessage) {
      return {
        success: false,
        error: {
          message: lateMessage,
          issues: { lateThresholdMinutes: [lateMessage] }
        }
      };
    }

    const breakMinutes = data.breakMinutes ?? existing.breakMinutes;
    const isOvernight = Boolean(data.isOvernight ?? existing.isOvernight);
    const isNightShift = Boolean(data.isNightShift ?? existing.isNightShift);
    const holidayFlags = resolveHolidayFlags({
      holidayMode: data.holidayMode ?? existing.holidayMode,
      holidayEligible: data.holidayEligible ?? existing.holidayEligible
    });
    const existingHolidayFlags = resolveHolidayFlags({
      holidayMode: existing.holidayMode,
      holidayEligible: existing.holidayEligible
    });

    // Saved duties, assignments and amendments keep pointing at this type and hold
    // values calculated under its current rules, so the schedule and holiday rules must
    // not move under them. Same "in use" definition as the delete guard. Only real
    // changes count: the form posts every field on each save.
    const lockedChanges: Record<string, string> = {};
    if (startTime !== existing.startTime) {
      lockedChanges.startTime = SHIFT_TYPE_TIME_LOCK_MESSAGE;
    }
    if (endTime !== existing.endTime) {
      lockedChanges.endTime = SHIFT_TYPE_TIME_LOCK_MESSAGE;
    }
    if (Number(breakMinutes ?? 0) !== Number(existing.breakMinutes ?? 0)) {
      lockedChanges.breakMinutes = SHIFT_TYPE_RULES_LOCK_MESSAGE;
    }
    if (isOvernight !== Boolean(existing.isOvernight)) {
      lockedChanges.isOvernight = SHIFT_TYPE_RULES_LOCK_MESSAGE;
    }
    if (isNightShift !== Boolean(existing.isNightShift)) {
      lockedChanges.isNightShift = SHIFT_TYPE_RULES_LOCK_MESSAGE;
    }
    if (holidayFlags.holidayMode !== existingHolidayFlags.holidayMode) {
      lockedChanges.holidayMode = SHIFT_TYPE_RULES_LOCK_MESSAGE;
    }
    if (holidayFlags.holidayEligible !== existingHolidayFlags.holidayEligible) {
      lockedChanges.holidayEligible = SHIFT_TYPE_RULES_LOCK_MESSAGE;
    }

    const lockedKeys = Object.keys(lockedChanges);
    if (lockedKeys.length > 0) {
      const usedIds = await findShiftTypeIdsInUse([id]);
      if (usedIds.has(id)) {
        const timesOnly = lockedKeys.every(
          (key) => key === 'startTime' || key === 'endTime'
        );
        return {
          success: false,
          error: {
            message: timesOnly
              ? SHIFT_TYPE_TIME_LOCK_MESSAGE
              : SHIFT_TYPE_RULES_LOCK_MESSAGE,
            issues: Object.fromEntries(
              lockedKeys.map((key) => [key, [lockedChanges[key]!]])
            )
          }
        };
      }
    }

    const shiftType = await prisma.shiftType.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.chipLabel !== undefined && { chipLabel: data.chipLabel }),
        ...(data.startTime !== undefined && { startTime: data.startTime }),
        ...(data.endTime !== undefined && { endTime: data.endTime }),
        ...(data.breakMinutes !== undefined && {
          breakMinutes: data.breakMinutes
        }),
        durationHours: calcTotalWorkingHours(
          startTime,
          endTime,
          breakMinutes,
          isOvernight
        ),
        ...(data.graceMinutes !== undefined && {
          graceMinutes: data.graceMinutes
        }),
        ...(data.lateThresholdMinutes !== undefined && {
          lateThresholdMinutes: data.lateThresholdMinutes
        }),
        ...(data.earlyExitThresholdMinutes !== undefined && {
          earlyExitThresholdMinutes: data.earlyExitThresholdMinutes
        }),
        ...(data.isNightShift !== undefined && {
          isNightShift: data.isNightShift
        }),
        ...(data.isOvernight !== undefined && {
          isOvernight: data.isOvernight
        }),
        holidayEligible: holidayFlags.holidayEligible,
        holidayMode: holidayFlags.holidayMode,
        ...(data.status !== undefined && { status: data.status }),
        ...(auditUser?.id && { updatedBy: auditUser.id })
      }
    });

    return {
      success: true,
      data: mapShiftTypeRecord(shiftType),
      message: 'Shift type updated successfully'
    };
  } catch (error: any) {
    console.error('updateShiftType error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: {
          message: 'Duplicate record detected',
          issues: { code: ['Shift type code already exists'] }
        }
      };
    }
    if (error.code === 'P2025') {
      return { success: false, error: { message: 'Shift type not found' } };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to update shift type' }
    };
  }
}

/**
 * Product-facing delete guard. Paired with schema `onDelete: Restrict` on
 * assignment / allocation / amendment / OT form → ShiftType FKs
 * (Prisma Client emulation on Mongo).
 */
async function assertShiftTypeDeletable(id: string): Promise<string | null> {
  const usedIds = await findShiftTypeIdsInUse([id]);
  if (usedIds.has(id)) {
    return 'Cannot delete a shift type that is used by assignments, allocations, amendments, or overtime forms.';
  }

  return null;
}

export async function deleteShiftType(id: string): Promise<{
  success: boolean;
  data?: { id: string };
  message?: string;
  error?: { message?: string };
}> {
  try {
    const blocked = await assertShiftTypeDeletable(id);
    if (blocked) {
      return { success: false, error: { message: blocked } };
    }

    await prisma.shiftType.delete({ where: { id } });
    return {
      success: true,
      data: { id },
      message: 'Shift type deleted successfully'
    };
  } catch (error: any) {
    console.error('deleteShiftType error:', error);
    if (error.code === 'P2025') {
      return { success: false, error: { message: 'Shift type not found' } };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to delete shift type' }
    };
  }
}

export async function deleteShiftTypes(ids: string[]): Promise<{
  success: boolean;
  data?: { count: number };
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!ids?.length) {
      return {
        success: false,
        error: { message: 'No shift type IDs provided' }
      };
    }

    const usedIds = await findShiftTypeIdsInUse(ids);

    if (usedIds.size > 0) {
      return {
        success: false,
        error: {
          message:
            'Cannot delete shift types that are used by assignments, allocations, amendments, or overtime forms.'
        }
      };
    }

    const result = await prisma.shiftType.deleteMany({
      where: { id: { in: ids } }
    });

    if (result.count === 0) {
      return {
        success: false,
        error: { message: 'No shift types found to delete' }
      };
    }

    return {
      success: true,
      data: { count: result.count },
      message: `${result.count} shift type(s) deleted successfully`
    };
  } catch (error: any) {
    console.error('deleteShiftTypes error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete shift types' }
    };
  }
}

export async function activateShiftTypes(ids: string[]): Promise<{
  success: boolean;
  data?: { count: number };
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!ids?.length) {
      return {
        success: false,
        error: { message: 'No shift type IDs provided' }
      };
    }

    const result = await prisma.shiftType.updateMany({
      where: { id: { in: ids } },
      data: { status: 'active' }
    });

    if (result.count === 0) {
      return {
        success: false,
        error: { message: 'No shift types found to activate' }
      };
    }

    return {
      success: true,
      data: { count: result.count },
      message: `${result.count} shift type(s) activated`
    };
  } catch (error: any) {
    console.error('activateShiftTypes error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to activate shift types' }
    };
  }
}

export type ShiftTypeOption = { id: string; name: string; code: string };

export async function getActiveShiftTypeOptions(): Promise<{
  success: boolean;
  data?: ShiftTypeOption[];
  message?: string;
  error?: { message?: string };
}> {
  try {
    const records = await prisma.shiftType.findMany({
      where: { status: 'active' },
      orderBy: { name: 'asc' },
      take: Number.parseInt(process.env.DEFAULT_PAGE_SIZE ?? '100', 10) || 100,
      select: { id: true, name: true, code: true }
    });
    return {
      success: true,
      data: records.map((record) => ({
        id: record.id,
        name: record.name,
        code: record.code
      })),
      message: 'Shift type options fetched'
    };
  } catch (error: any) {
    console.error('getActiveShiftTypeOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch shift type options' }
    };
  }
}
