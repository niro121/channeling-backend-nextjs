import { format, parseISO } from 'date-fns';
import prisma from '@/lib/prisma';
import {
  colomboCivilDayUtc,
  colomboDayEndInstant,
  colomboDayStartInstant,
  toColomboDateIso
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  rosterDayOfStart,
  type TimeframeSettings
} from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';
import { getActiveTimeframeSettings } from '@/lib/helpers/timeframe-policy/timeframe-policy-store.helper';

/** Leave statuses that trigger INT-L2 soft warn on roster allocate / fill / publish. */
export const LEAVE_SOFT_WARN_STATUSES = ['approved', 'pending'] as const;

export type LeaveSoftWarnHit = {
  id: string;
  status: string;
  fromDate: Date;
  toDate: Date;
  leaveTypeName: string;
  days: number;
};

export type LeaveSoftWarnResult =
  | { ok: true; hits: LeaveSoftWarnHit[] }
  | {
      ok: false;
      requiresAck: true;
      softWarnings: string[];
      message: string;
      hits: LeaveSoftWarnHit[];
    };

/**
 * Hospital civil day as UTC midnight.
 * Duty dates are already UTC midnight; leave picker dates are often local
 * midnight — `colomboCivilDayUtc` maps both to the same Asia/Colombo day.
 */
function resolveDutyCivilDayUtc(date: Date): Date {
  return colomboCivilDayUtc(date);
}

/** Roster day the duty belongs to. Without a start time, the stored civil date is used. */
function resolveRosterDay(
  date: Date,
  startTime?: string | null,
  settings?: TimeframeSettings
): Date {
  const civil = resolveDutyCivilDayUtc(date);
  if (!startTime) return civil;
  return rosterDayOfStart(civil, startTime, settings) ?? civil;
}

function formatColomboDayLabel(civilDayUtc: Date): string {
  try {
    return format(parseISO(toColomboDateIso(civilDayUtc)), 'dd MMM yyyy');
  } catch {
    return toColomboDateIso(civilDayUtc);
  }
}

/**
 * Find Leave Applications for staff that overlap a hospital calendar day
 * (approved + pending). Rejected / cancelled are ignored.
 *
 * Overlap uses Asia/Colombo day bounds so leave stored as local midnight
 * still matches RosterAllocation dates stored as UTC midnight.
 */
export async function findStaffLeaveOverlappingDay(input: {
  staffId: string;
  date: Date;
}): Promise<LeaveSoftWarnHit[]> {
  const civilDayUtc = resolveDutyCivilDayUtc(input.date);
  const dayStart = colomboDayStartInstant(civilDayUtc);
  const dayEndExclusive = colomboDayEndInstant(civilDayUtc);
  // Inclusive end for Mongo `lte` (1ms before next Colombo midnight).
  const dayEndInclusive = new Date(dayEndExclusive.getTime() - 1);

  const rows = await prisma.leaveApplication.findMany({
    where: {
      staffId: input.staffId,
      status: { in: [...LEAVE_SOFT_WARN_STATUSES] },
      fromDate: { lte: dayEndInclusive },
      toDate: { gte: dayStart }
    },
    select: {
      id: true,
      status: true,
      fromDate: true,
      toDate: true,
      days: true,
      leaveType: { select: { name: true } }
    },
    orderBy: { fromDate: 'asc' },
    take: 5
  });

  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    fromDate: row.fromDate,
    toDate: row.toDate,
    days: row.days,
    leaveTypeName: row.leaveType?.name?.trim() || 'Leave'
  }));
}

function formatLeaveHit(hit: LeaveSoftWarnHit): string {
  const fromIso = toColomboDateIso(hit.fromDate);
  const toIso = toColomboDateIso(hit.toDate);
  const range =
    fromIso === toIso
      ? formatColomboDayLabel(colomboCivilDayUtc(hit.fromDate))
      : `${formatColomboDayLabel(colomboCivilDayUtc(hit.fromDate))}–${formatColomboDayLabel(colomboCivilDayUtc(hit.toDate))}`;
  return `${hit.leaveTypeName} (${hit.status}) ${range}`;
}

/**
 * True when staff has at least one **approved** leave covering the duty day
 * (used by Fill / Auto Assign to optionally set `isLeave` on the cell).
 * Leave is whole-day only, so any approved leave on that day counts.
 */
export async function hasApprovedLeaveOverlappingDuty(input: {
  staffId: string;
  date: Date;
  startTime?: string | null;
}): Promise<boolean> {
  const settings = await getActiveTimeframeSettings();
  const hits = await findStaffLeaveOverlappingDay({
    staffId: input.staffId,
    date: resolveRosterDay(input.date, input.startTime, settings)
  });
  return hits.some((hit) => hit.status === 'approved');
}

/**
 * Approved leave covering a duty's roster day (07:00 → 07:00).
 * Approved leave is a hard rule for manual and extra duties; pending leave is ignored here.
 */
export async function findApprovedLeaveForDuty(input: {
  staffId: string;
  date: Date;
  startTime?: string | null;
}): Promise<LeaveSoftWarnHit[]> {
  const settings = await getActiveTimeframeSettings();
  const hits = await findStaffLeaveOverlappingDay({
    staffId: input.staffId,
    date: resolveRosterDay(input.date, input.startTime, settings)
  });
  return hits.filter((hit) => hit.status === 'approved');
}

/**
 * Batch-load **approved** leave applications overlapping a roster range
 * (one query for the paged staff set). Used by Shift Roster grid amber hints.
 */
export async function loadApprovedLeaveHitsByStaffInRange(input: {
  staffIds: string[];
  fromDate: Date;
  toDate: Date;
}): Promise<Map<string, LeaveSoftWarnHit[]>> {
  const map = new Map<string, LeaveSoftWarnHit[]>();
  if (!input.staffIds.length) return map;

  const fromCivil = resolveDutyCivilDayUtc(input.fromDate);
  const toCivil = resolveDutyCivilDayUtc(input.toDate);
  const rangeStart = colomboDayStartInstant(fromCivil);
  const rangeEndInclusive = new Date(
    colomboDayEndInstant(toCivil).getTime() - 1
  );

  const rows = await prisma.leaveApplication.findMany({
    where: {
      staffId: { in: input.staffIds },
      status: 'approved',
      fromDate: { lte: rangeEndInclusive },
      toDate: { gte: rangeStart }
    },
    select: {
      id: true,
      status: true,
      staffId: true,
      fromDate: true,
      toDate: true,
      days: true,
      leaveType: { select: { name: true } }
    },
    orderBy: { fromDate: 'asc' }
  });

  for (const row of rows) {
    const hit: LeaveSoftWarnHit = {
      id: row.id,
      status: row.status,
      fromDate: row.fromDate,
      toDate: row.toDate,
      days: row.days,
      leaveTypeName: row.leaveType?.name?.trim() || 'Leave'
    };
    const list = map.get(row.staffId) ?? [];
    list.push(hit);
    map.set(row.staffId, list);
  }

  return map;
}

/** Whether preloaded approved leave hits cover this duty's roster day. */
export function approvedLeaveHitsCoverDuty(input: {
  hits: LeaveSoftWarnHit[];
  date: Date;
  startTime?: string | null;
  settings?: TimeframeSettings;
}): boolean {
  if (!input.hits.length) return false;
  const civil = resolveRosterDay(input.date, input.startTime, input.settings);
  const dayStart = colomboDayStartInstant(civil);
  const dayEndInclusive = new Date(colomboDayEndInstant(civil).getTime() - 1);

  return input.hits.some(
    (hit) =>
      hit.status === 'approved' &&
      hit.fromDate <= dayEndInclusive &&
      hit.toDate >= dayStart
  );
}

/**
 * INT-L2 — soft warn when the duty's roster day (07:00 → 07:00) is a leave day.
 * A Monday leave covers duties from Monday 07:00 to Tuesday 07:00.
 * Not a hard block: pass `acknowledgedWarnings: true` to continue.
 */
export async function assertLeaveSoftWarn(input: {
  staffId: string;
  date: Date;
  startTime?: string | null;
  acknowledgedWarnings?: boolean;
  staffLabel?: string;
}): Promise<LeaveSoftWarnResult> {
  const settings = await getActiveTimeframeSettings();
  const rosterDay = resolveRosterDay(input.date, input.startTime, settings);
  const hits = await findStaffLeaveOverlappingDay({
    staffId: input.staffId,
    date: rosterDay
  });

  if (hits.length === 0 || input.acknowledgedWarnings) {
    return { ok: true, hits };
  }

  const dayLabel = formatColomboDayLabel(rosterDay);
  const who = input.staffLabel?.trim() || 'This staff member';
  const details = hits.map(formatLeaveHit).join('; ');
  const softWarnings = [
    `${who} has leave covering ${dayLabel}: ${details}. Continue allocating anyway?`
  ];

  return {
    ok: false,
    requiresAck: true,
    softWarnings,
    message: softWarnings[0],
    hits
  };
}

/**
 * Live UI preview for INT-L2 — same rules as save soft-warn, but never
 * acknowledges. Used by Allocate / Duty / Night / Overnight / PH / Amendments.
 */
export async function getRosterLeavePreview(input: {
  staffId: string;
  date: Date;
  startTime?: string | null;
  staffLabel?: string;
}): Promise<{
  hasLeave: boolean;
  message: string;
  details: string[];
}> {
  if (!input.staffId?.trim()) {
    return { hasLeave: false, message: '', details: [] };
  }

  const result = await assertLeaveSoftWarn({
    staffId: input.staffId,
    date: input.date,
    startTime: input.startTime,
    staffLabel: input.staffLabel,
    acknowledgedWarnings: false
  });

  if (result.ok || result.hits.length === 0) {
    return { hasLeave: false, message: '', details: [] };
  }

  return {
    hasLeave: true,
    message: result.message,
    details: result.hits.map(formatLeaveHit)
  };
}

/** Batch INT-L2 check for publish / fill: unique staff×day leave hits. */
export async function assertLeaveSoftWarnForAllocations(input: {
  rows: Array<{
    staffId: string;
    staffLabel?: string;
    date: Date;
    startTime?: string | null;
  }>;
  acknowledgedWarnings?: boolean;
}): Promise<LeaveSoftWarnResult> {
  if (input.acknowledgedWarnings || input.rows.length === 0) {
    return { ok: true, hits: [] };
  }

  const settings = await getActiveTimeframeSettings();
  const seen = new Set<string>();
  const warnings: string[] = [];
  const allHits: LeaveSoftWarnHit[] = [];

  for (const row of input.rows) {
    const rosterDay = resolveRosterDay(row.date, row.startTime, settings);
    const key = `${row.staffId}|${toColomboDateIso(rosterDay)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const result = await assertLeaveSoftWarn({
      staffId: row.staffId,
      date: row.date,
      startTime: row.startTime,
      staffLabel: row.staffLabel,
      acknowledgedWarnings: false
    });
    if (!result.ok) {
      warnings.push(...result.softWarnings);
      allHits.push(...result.hits);
    }
  }

  if (warnings.length === 0) {
    return { ok: true, hits: [] };
  }

  const softWarnings = [
    `${warnings.length} allocation(s) overlap staff leave. Continue anyway?`,
    ...warnings.slice(0, 5)
  ];

  return {
    ok: false,
    requiresAck: true,
    softWarnings,
    message: softWarnings.join(' '),
    hits: allHits
  };
}
