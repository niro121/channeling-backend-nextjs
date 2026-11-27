import { format, parseISO } from 'date-fns';
import prisma from '@/lib/prisma';
import {
  colomboCivilDayUtc,
  colomboDayEndInstant,
  colomboDayStartInstant,
  toColomboDateIso
} from '@/lib/helpers/attendance-timezone.helper';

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
}): Promise<boolean> {
  const hits = await findStaffLeaveOverlappingDay({
    staffId: input.staffId,
    date: input.date
  });
  return hits.some((hit) => hit.status === 'approved');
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

/** Whether preloaded approved leave hits cover this civil day. */
export function approvedLeaveHitsCoverDuty(input: {
  hits: LeaveSoftWarnHit[];
  date: Date;
}): boolean {
  if (!input.hits.length) return false;
  const civil = resolveDutyCivilDayUtc(input.date);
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
 * INT-L2 — soft warn when allocating on a day the staff has leave
 * (whole-day leave; half-day leave is not supported).
 * Not a hard block: pass `acknowledgedWarnings: true` to continue.
 */
export async function assertLeaveSoftWarn(input: {
  staffId: string;
  date: Date;
  acknowledgedWarnings?: boolean;
  staffLabel?: string;
}): Promise<LeaveSoftWarnResult> {
  const hits = await findStaffLeaveOverlappingDay({
    staffId: input.staffId,
    date: input.date
  });

  if (hits.length === 0 || input.acknowledgedWarnings) {
    return { ok: true, hits };
  }

  const dayLabel = formatColomboDayLabel(resolveDutyCivilDayUtc(input.date));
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
  }>;
  acknowledgedWarnings?: boolean;
}): Promise<LeaveSoftWarnResult> {
  if (input.acknowledgedWarnings || input.rows.length === 0) {
    return { ok: true, hits: [] };
  }

  const seen = new Set<string>();
  const warnings: string[] = [];
  const allHits: LeaveSoftWarnHit[] = [];

  for (const row of input.rows) {
    const key = `${row.staffId}|${toColomboDateIso(resolveDutyCivilDayUtc(row.date))}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const result = await assertLeaveSoftWarn({
      staffId: row.staffId,
      date: row.date,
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
