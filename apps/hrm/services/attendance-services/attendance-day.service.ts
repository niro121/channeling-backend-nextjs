import prisma from '@/lib/prisma';
import {
  addColomboCivilDays,
  colomboDateIsoToUtc,
  colomboWallTimeToUtc,
  parseHhMmToMinutes,
  toColomboDateIso
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  asCivilDateUtc,
  buildDutyWindow,
  rosterDayBounds,
  rosterDayOfInstant,
  type TimeframeSettings
} from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';
import { getActiveTimeframeSettings } from '@/lib/helpers/timeframe-policy/timeframe-policy-store.helper';
import { classifyAttendanceDay } from '@/services/attendance-services/attendance-rules.service';
import type { AttendanceDayRecord } from '@/types/attendance';

const EARLY_PUNCH_MARGIN_MS = 2 * 60 * 60 * 1000;
const LATE_PUNCH_MARGIN_MS = 4 * 60 * 60 * 1000;

const ALLOCATION_SELECT = {
  id: true,
  staffId: true,
  date: true,
  isLeave: true,
  department: true,
  dutyLocation: true,
  attendanceAllocation: true,
  startAt: true,
  endAt: true,
  staffCode: true,
  staffName: true,
  shiftType: {
    select: {
      id: true,
      startTime: true,
      endTime: true,
      graceMinutes: true,
      lateThresholdMinutes: true,
      earlyExitThresholdMinutes: true,
      isOvernight: true
    }
  }
} as const;

type AllocationRow = {
  id: string;
  staffId: string;
  date: Date;
  isLeave: boolean;
  department: string;
  dutyLocation: string;
  attendanceAllocation: string | null;
  startAt: Date | null;
  endAt: Date | null;
  staffCode: string;
  staffName: string;
  shiftType: {
    id: string;
    startTime: string;
    endTime: string;
    graceMinutes: number;
    lateThresholdMinutes: number;
    earlyExitThresholdMinutes: number;
    isOvernight: boolean;
  };
};

function toDayRecord(row: {
  id: string;
  staffId: string;
  date: Date;
  staffCode: string;
  staffName: string;
  department: string;
  location: string;
  firstInAt: Date | null;
  lastOutAt: Date | null;
  verifiedFirstInAt?: Date | null;
  verifiedLastOutAt?: Date | null;
  status: string;
  flags: string[];
  shiftTypeId: string | null;
  rosterAllocationId: string | null;
  confirmedToRosterAt: Date | null;
  correctionReason: string;
}): AttendanceDayRecord {
  return {
    id: row.id,
    staffId: row.staffId,
    date: toColomboDateIso(row.date),
    staffCode: row.staffCode,
    staffName: row.staffName,
    department: row.department,
    location: row.location,
    firstInAt: row.firstInAt?.toISOString() ?? null,
    lastOutAt: row.lastOutAt?.toISOString() ?? null,
    verifiedFirstInAt: row.verifiedFirstInAt?.toISOString() ?? null,
    verifiedLastOutAt: row.verifiedLastOutAt?.toISOString() ?? null,
    status: row.status,
    flags: row.flags,
    shiftTypeId: row.shiftTypeId,
    rosterAllocationId: row.rosterAllocationId,
    confirmedToRosterAt: row.confirmedToRosterAt?.toISOString() ?? null,
    correctionReason: row.correctionReason
  };
}

function departmentFromStaff(staff: {
  employmentDetails?: {
    employment?: { department?: string | null } | null;
  } | null;
}): string {
  return staff.employmentDetails?.employment?.department?.trim() || '';
}

function sameDayKey(a: Date, b: Date): boolean {
  return a.getTime() === b.getTime();
}

function uniqueDayKeys(days: Date[]): Date[] {
  const seen = new Set<number>();
  const out: Date[] = [];
  for (const day of days) {
    const key = day.getTime();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(day);
  }
  return out;
}

/**
 * Roster-day keys (UTC midnight of the roster day's civil date label) this
 * allocation posts attendance to. Uses the active timeframe cutoff (default 07:00).
 *
 * Overnight `attendanceAllocation`:
 * - `shift_start` (default): duty start's roster day
 * - `shift_end`: roster day of the last included instant (end is exclusive)
 * - `split_both`: unique roster days the duty window intersects
 */
export function attendanceCivilDaysForAllocation(
  alloc: {
    date: Date;
    attendanceAllocation: string | null;
    shiftType: {
      startTime: string;
      endTime: string;
      isOvernight: boolean;
    };
  },
  settings?: TimeframeSettings
): Date[] {
  const duty = buildDutyWindow(
    {
      civilDateUtc: alloc.date,
      startTime: alloc.shiftType.startTime,
      endTime: alloc.shiftType.endTime
    },
    settings
  );

  if (!duty) {
    return [asCivilDateUtc(alloc.date)];
  }

  const mode = alloc.attendanceAllocation || 'shift_start';
  if (mode === 'shift_end') {
    return [
      rosterDayOfInstant(new Date(duty.end.getTime() - 1), settings)
    ];
  }
  if (mode === 'split_both') {
    return uniqueDayKeys([
      rosterDayOfInstant(duty.start, settings),
      rosterDayOfInstant(new Date(duty.end.getTime() - 1), settings)
    ]);
  }
  return [duty.rosterDayUtc];
}

/** Does this allocation contribute an AttendanceDay on this roster-day key? */
export function allocationPostsToCivilDay(
  alloc: {
    date: Date;
    attendanceAllocation: string | null;
    shiftType: {
      startTime: string;
      endTime: string;
      isOvernight: boolean;
    };
  },
  rosterDayUtc: Date,
  settings?: TimeframeSettings
): boolean {
  return attendanceCivilDaysForAllocation(alloc, settings).some((d) =>
    sameDayKey(d, asCivilDateUtc(rosterDayUtc))
  );
}

/**
 * Punch collection window for an allocation.
 * Prefer startAt/endAt when set; otherwise derive from the duty window (time policy).
 */
export function resolvePunchWindow(
  alloc: AllocationRow,
  settings?: TimeframeSettings
): {
  windowStart: Date;
  windowEnd: Date;
} {
  if (alloc.startAt && alloc.endAt && alloc.endAt > alloc.startAt) {
    return {
      windowStart: new Date(alloc.startAt.getTime() - EARLY_PUNCH_MARGIN_MS),
      windowEnd: new Date(alloc.endAt.getTime() + LATE_PUNCH_MARGIN_MS)
    };
  }

  const duty = buildDutyWindow(
    {
      civilDateUtc: alloc.date,
      startTime: alloc.shiftType.startTime,
      endTime: alloc.shiftType.endTime
    },
    settings
  );
  if (duty) {
    return {
      windowStart: new Date(duty.start.getTime() - EARLY_PUNCH_MARGIN_MS),
      windowEnd: new Date(duty.end.getTime() + LATE_PUNCH_MARGIN_MS)
    };
  }

  const startDay = asCivilDateUtc(alloc.date);
  const startMins = parseHhMmToMinutes(alloc.shiftType.startTime) ?? 0;
  const endMins = parseHhMmToMinutes(alloc.shiftType.endTime) ?? 0;
  const startH = Math.floor(startMins / 60);
  const startM = startMins % 60;
  const endH = Math.floor(endMins / 60);
  const endM = endMins % 60;

  const windowStart = new Date(
    colomboWallTimeToUtc(startDay, startH, startM).getTime() -
      EARLY_PUNCH_MARGIN_MS
  );

  let endDay = startDay;
  if (alloc.shiftType.isOvernight || endMins <= startMins) {
    endDay = addColomboCivilDays(startDay, 1);
  }
  const windowEnd = new Date(
    colomboWallTimeToUtc(endDay, endH, endM).getTime() + LATE_PUNCH_MARGIN_MS
  );

  return { windowStart, windowEnd };
}

function punchWindowForRosterDayFallback(
  rosterDayUtc: Date,
  settings?: TimeframeSettings
): {
  windowStart: Date;
  windowEnd: Date;
} {
  const bounds = rosterDayBounds(rosterDayUtc, settings);
  return {
    windowStart: bounds.start,
    windowEnd: new Date(bounds.end.getTime() + LATE_PUNCH_MARGIN_MS)
  };
}

async function loadNearbyAllocations(
  staffId: string,
  rosterDayUtc: Date
): Promise<AllocationRow[]> {
  const day = asCivilDateUtc(rosterDayUtc);
  const prev = addColomboCivilDays(day, -1);
  const next = addColomboCivilDays(day, 1);
  const rows = await prisma.rosterAllocation.findMany({
    where: {
      staffId,
      date: { in: [prev, day, next] }
    },
    select: ALLOCATION_SELECT
  });
  return rows as AllocationRow[];
}

/** Prefer allocation whose shift window contains the punch; else posts-to-day match. */
export async function resolveAllocationForPunch(input: {
  staffId: string;
  punchedAt: Date;
}): Promise<AllocationRow | null> {
  const settings = await getActiveTimeframeSettings();
  const rosterDay = rosterDayOfInstant(input.punchedAt, settings);
  const nearby = await loadNearbyAllocations(input.staffId, rosterDay);

  const containing = nearby.filter((alloc) => {
    const { windowStart, windowEnd } = resolvePunchWindow(alloc, settings);
    return (
      input.punchedAt.getTime() >= windowStart.getTime() &&
      input.punchedAt.getTime() < windowEnd.getTime()
    );
  });

  if (containing.length === 1) return containing[0]!;
  if (containing.length > 1) {
    const overnight = containing.find((a) => a.shiftType.isOvernight);
    return overnight ?? containing[0]!;
  }

  const posting = nearby.find((a) =>
    allocationPostsToCivilDay(a, rosterDay, settings)
  );
  return posting ?? null;
}

export async function resolveAllocationForAttendanceDay(input: {
  staffId: string;
  civilDay: Date;
}): Promise<AllocationRow | null> {
  const settings = await getActiveTimeframeSettings();
  const rosterDay = asCivilDateUtc(input.civilDay);
  const nearby = await loadNearbyAllocations(input.staffId, rosterDay);
  const posting = nearby.filter((a) =>
    allocationPostsToCivilDay(a, rosterDay, settings)
  );
  if (posting.length === 0) return null;
  if (posting.length === 1) return posting[0]!;
  const overnight = posting.find((a) => a.shiftType.isOvernight);
  return overnight ?? posting[0]!;
}

/**
 * Recompute one AttendanceDay for staff × roster day (UTC midnight label).
 * Does not write RosterAllocation.attendance (HR confirm is separate).
 */
export async function recomputeAttendanceDayForStaffDate(input: {
  staffId: string;
  civilDay: Date;
  deviceLocation?: string;
  allocation?: AllocationRow | null;
  settings?: TimeframeSettings;
}): Promise<{
  success: boolean;
  data?: AttendanceDayRecord;
  error?: { message?: string };
}> {
  try {
    const settings =
      input.settings ?? (await getActiveTimeframeSettings());
    const civilDay = asCivilDateUtc(input.civilDay);

    const staff = await prisma.staff.findUnique({
      where: { id: input.staffId },
      select: {
        id: true,
        code: true,
        name: true,
        employmentDetails: true
      }
    });
    if (!staff) {
      return { success: false, error: { message: 'Staff not found' } };
    }

    const allocation =
      input.allocation !== undefined
        ? input.allocation
        : await resolveAllocationForAttendanceDay({
            staffId: input.staffId,
            civilDay
          });

    const { windowStart, windowEnd } = allocation
      ? resolvePunchWindow(allocation, settings)
      : punchWindowForRosterDayFallback(civilDay, settings);

    const punches = await prisma.attendancePunch.findMany({
      where: {
        staffId: input.staffId,
        matchStatus: 'matched',
        punchedAt: { gte: windowStart, lt: windowEnd }
      },
      select: { punchedAt: true, direction: true },
      orderBy: { punchedAt: 'asc' }
    });

    const classified = classifyAttendanceDay({
      punches,
      isLeave: Boolean(allocation?.isLeave),
      hasRoster: Boolean(allocation),
      shift: allocation?.shiftType
        ? {
            startTime: allocation.shiftType.startTime,
            endTime: allocation.shiftType.endTime,
            graceMinutes: allocation.shiftType.graceMinutes,
            lateThresholdMinutes: allocation.shiftType.lateThresholdMinutes,
            earlyExitThresholdMinutes:
              allocation.shiftType.earlyExitThresholdMinutes,
            isOvernight: allocation.shiftType.isOvernight
          }
        : null
    });

    const department =
      allocation?.department?.trim() || departmentFromStaff(staff);
    const location =
      input.deviceLocation?.trim() ||
      allocation?.dutyLocation?.trim() ||
      '';

    const existing = await prisma.attendanceDay.findFirst({
      where: { staffId: input.staffId, date: civilDay }
    });

    // Do not overwrite HR corrections blindly: if corrected and no new punches / leave change — still recompute status from punches (corrections are P4). For now always recompute.

    const commonData = {
      staffCode: allocation?.staffCode || staff.code,
      staffName: allocation?.staffName || staff.name,
      department,
      location,
      firstInAt: classified.firstInAt,
      lastOutAt: classified.lastOutAt,
      status: classified.status,
      flags: classified.flags,
      shiftTypeId: allocation?.shiftType?.id ?? null,
      rosterAllocationId: allocation?.id ?? null,
      updatedAt: new Date()
    };

    const saved = existing
      ? await prisma.attendanceDay.update({
          where: { id: existing.id },
          data: commonData
        })
      : await prisma.attendanceDay.create({
          data: {
            staffId: input.staffId,
            date: civilDay,
            ...commonData
          }
        });

    return { success: true, data: toDayRecord(saved) };
  } catch (error: any) {
    console.error('recomputeAttendanceDayForStaffDate error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to recompute attendance day' }
    };
  }
}

/**
 * Recompute after a punch: resolve owning allocation (overnight-aware),
 * then refresh every attendance roster day that allocation posts to.
 */
export async function recomputeAttendanceDayForPunch(input: {
  staffId: string;
  punchedAt: Date;
  deviceLocation?: string;
}): Promise<{
  success: boolean;
  data?: AttendanceDayRecord;
  days?: AttendanceDayRecord[];
  error?: { message?: string };
}> {
  try {
    const settings = await getActiveTimeframeSettings();
    const allocation = await resolveAllocationForPunch(input);
    const punchRosterDay = rosterDayOfInstant(input.punchedAt, settings);

    const daysToRecompute = allocation
      ? attendanceCivilDaysForAllocation(allocation, settings)
      : [punchRosterDay];

    const results: AttendanceDayRecord[] = [];
    for (const civilDay of daysToRecompute) {
      const result = await recomputeAttendanceDayForStaffDate({
        staffId: input.staffId,
        civilDay,
        deviceLocation: input.deviceLocation,
        settings,
        allocation:
          allocation &&
          allocationPostsToCivilDay(allocation, civilDay, settings)
            ? allocation
            : undefined
      });
      if (!result.success) {
        return { success: false, error: result.error };
      }
      if (result.data) results.push(result.data);
    }

    const primary =
      results.find((d) => d.date === toColomboDateIso(punchRosterDay)) ??
      results[0];

    return { success: true, data: primary, days: results };
  } catch (error: any) {
    console.error('recomputeAttendanceDayForPunch error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to recompute attendance day' }
    };
  }
}

/**
 * Batch recompute for a roster day (date picker label = roster-day civil date):
 * all roster allocations that post attendance to that day (creates Absent when
 * rostered with zero punches).
 */
export async function recomputeAttendanceDaysForDate(input: {
  dateIso: string;
}): Promise<{
  success: boolean;
  data?: {
    date: string;
    processed: number;
    absent: number;
    onLeave: number;
    errors: number;
  };
  error?: { message?: string };
}> {
  try {
    const settings = await getActiveTimeframeSettings();
    const civilDay = asCivilDateUtc(colomboDateIsoToUtc(input.dateIso));
    const prev = addColomboCivilDays(civilDay, -1);
    const next = addColomboCivilDays(civilDay, 1);

    const candidates = (await prisma.rosterAllocation.findMany({
      where: {
        date: { in: [prev, civilDay, next] }
      },
      select: ALLOCATION_SELECT
    })) as AllocationRow[];

    const forDay = candidates.filter((a) =>
      allocationPostsToCivilDay(a, civilDay, settings)
    );

    // Unique staff (one allocation preferred — overnight wins if duplicate)
    const byStaff = new Map<string, AllocationRow>();
    for (const alloc of forDay) {
      const existing = byStaff.get(alloc.staffId);
      if (!existing || (alloc.shiftType.isOvernight && !existing.shiftType.isOvernight)) {
        byStaff.set(alloc.staffId, alloc);
      }
    }

    let processed = 0;
    let absent = 0;
    let onLeave = 0;
    let errors = 0;

    for (const [staffId, allocation] of byStaff) {
      const result = await recomputeAttendanceDayForStaffDate({
        staffId,
        civilDay,
        allocation,
        settings
      });
      if (!result.success) {
        errors += 1;
        continue;
      }
      processed += 1;
      if (result.data?.status === 'absent') absent += 1;
      if (result.data?.status === 'on_leave') onLeave += 1;
    }

    return {
      success: true,
      data: {
        date: toColomboDateIso(civilDay),
        processed,
        absent,
        onLeave,
        errors
      }
    };
  } catch (error: any) {
    console.error('recomputeAttendanceDaysForDate error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to recompute attendance days' }
    };
  }
}
