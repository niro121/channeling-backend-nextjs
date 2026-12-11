import { z } from 'zod';
import prisma from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import {
  assignmentEffectiveToLowerBound,
  colomboDateIsoToUtc,
  toColomboDateIso
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  approvedLeaveHitsCoverDuty,
  loadApprovedLeaveHitsByStaffInRange
} from '@/lib/helpers/roster/leave-roster-soft-warn.helper';
import {
  classifyAllocateRangeDay,
  isDutyInsideStandingWindow,
  isWeeklyOffOnCivilDay,
  pickHomeRosterCode,
  pickPlannedAssignmentForDay
} from '@/lib/helpers/roster/roster-day-rules';
import { generateAutoAssignDraftCells } from '@/services/roster-services/auto-assign-roster.service';
import { saveRosterAllocationDraft } from '@/services/roster-services/shift-roster.service';
import type {
  AllocatableAssignment,
  AllocateRangeDayPreview,
  AllocateRangePreview,
  AllocateRangeResult
} from '@/types/roster';

/** A month and a bit. The sheet is for a roster period, not a whole year. */
const MAX_RANGE_DAYS = 93;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-MM-dd');

const rangeSchema = z.object({
  mode: z.enum(['standing', 'adhoc']),
  staffId: z.string().min(1, 'Staff member is required'),
  assignmentId: z.string().optional().nullable(),
  shiftTypeId: z.string().optional().nullable(),
  fromDate: isoDay,
  toDate: isoDay,
  periodFromDate: isoDay,
  periodToDate: isoDay,
  dutyLocationDepartmentId: z.string().optional().nullable(),
  dutyZoneId: z.string().optional().nullable(),
  dutyRoomId: z.string().optional().nullable(),
  supervisorId: z.string().optional().nullable(),
  dates: z.array(isoDay).optional()
});

type RangeInput = z.infer<typeof rangeSchema>;

type ServiceError = { success: false; error: { message: string } };
const fail = (message: string): ServiceError => ({
  success: false,
  error: { message }
});

function listDayIsos(fromIso: string, toIso: string): string[] {
  const out: string[] = [];
  const end = colomboDateIsoToUtc(toIso).getTime();
  for (
    let t = colomboDateIsoToUtc(fromIso).getTime();
    t <= end;
    t += 24 * 60 * 60 * 1000
  ) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** Local calendar day of a stored date, as yyyy-MM-dd. Holidays may be saved at local midnight. */
function localDayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

const SHIFT_TYPE_SELECT = {
  id: true,
  name: true,
  code: true,
  status: true,
  startTime: true,
  endTime: true,
  holidayMode: true
} as const;

/**
 * Active Fixed assignments overlapping the loaded roster period. The sheet uses this
 * to link staff and assignment in both directions (an assignment always has one staff).
 */
export async function listAllocatableAssignments(input: {
  fromDate: string;
  toDate: string;
}): Promise<{
  success: boolean;
  data?: AllocatableAssignment[];
  error?: { message: string };
}> {
  try {
    const parsed = z
      .object({ fromDate: isoDay, toDate: isoDay })
      .safeParse(input);
    if (!parsed.success) return fail('Invalid period');

    const from = colomboDateIsoToUtc(parsed.data.fromDate);
    const to = colomboDateIsoToUtc(parsed.data.toDate);

    const rows = await prisma.staffShiftAssignment.findMany({
      where: {
        status: 'active',
        rotationPattern: 'fixed',
        effectiveFrom: { lte: to },
        OR: [
          { effectiveTo: null },
          { effectiveTo: { gte: assignmentEffectiveToLowerBound(from) } }
        ],
        staff: { status: 1 }
      },
      select: {
        id: true,
        code: true,
        staffId: true,
        staffCode: true,
        staffName: true,
        department: true,
        unit: true,
        weeklyOffDay: true,
        autoAssign: true,
        effectiveFrom: true,
        effectiveTo: true,
        shiftType: { select: SHIFT_TYPE_SELECT },
        manageRoster: {
          select: {
            code: true,
            department: { select: { id: true, name: true, status: true } }
          }
        }
      },
      orderBy: [{ staffName: 'asc' }, { effectiveFrom: 'asc' }],
      take: 1000
    });

    const data: AllocatableAssignment[] = rows
      .filter((row) => row.shiftType.status === 'active')
      .filter(
        // The query bound is a little loose; compare Colombo days exactly.
        (row) =>
          toColomboDateIso(row.effectiveFrom) <= parsed.data.toDate &&
          (!row.effectiveTo ||
            toColomboDateIso(row.effectiveTo) >= parsed.data.fromDate)
      )
      .map((row) => {
        const shiftName = row.shiftType.code
          ? `${row.shiftType.code} — ${row.shiftType.name}`
          : row.shiftType.name;
        const dept = row.manageRoster?.department;
        return {
          id: row.id,
          code: row.code ?? '',
          staffId: row.staffId,
          staffCode: row.staffCode,
          staffName: row.staffName,
          shiftTypeId: row.shiftType.id,
          shiftName,
          timeRange: `${row.shiftType.startTime}-${row.shiftType.endTime}`,
          department:
            row.department?.trim() ||
            (dept && dept.status === 1 ? dept.id : '') ||
            '',
          unit: row.unit ?? '',
          rosterCode: row.manageRoster?.code ?? '',
          rosterDepartmentId: dept && dept.status === 1 ? dept.id : '',
          rosterDepartmentName: dept && dept.status === 1 ? dept.name : '',
          effectiveFrom: toColomboDateIso(row.effectiveFrom),
          effectiveTo: row.effectiveTo
            ? toColomboDateIso(row.effectiveTo)
            : null,
          weeklyOffDay: row.weeklyOffDay ?? '',
          autoAssign: row.autoAssign
        };
      });

    return { success: true, data };
  } catch (error: any) {
    console.error('listAllocatableAssignments error:', error);
    return fail(error.message ?? 'Failed to load shift assignments');
  }
}

type PreviewBuild =
  | ServiceError
  | {
      success: true;
      staffLabel: string;
      shiftLabel: string;
      shiftTypeId: string;
      assignmentId: string | null;
      days: AllocateRangeDayPreview[];
    };

/**
 * One read-only pass over the range. The save re-runs it, so the preview and the
 * result use the same rules and cannot disagree.
 */
async function buildPreview(input: RangeInput): Promise<PreviewBuild> {
  const fromDay = colomboDateIsoToUtc(input.fromDate);
  const toDay = colomboDateIsoToUtc(input.toDate);
  if (toDay < fromDay) return fail('To date must be on or after from date');

  const dayIsos = listDayIsos(input.fromDate, input.toDate);
  if (dayIsos.length > MAX_RANGE_DAYS) {
    return fail(`Pick a range of at most ${MAX_RANGE_DAYS} days.`);
  }
  if (
    input.fromDate < input.periodFromDate ||
    input.toDate > input.periodToDate
  ) {
    return fail('The dates must be inside the loaded roster period.');
  }

  const staff = await prisma.staff.findUnique({
    where: { id: input.staffId },
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      employmentDetails: true
    }
  });
  if (!staff || staff.status !== 1) {
    return fail('Staff member not found or inactive');
  }
  const staffLabel = staff.code ? `${staff.name} (${staff.code})` : staff.name;
  const employment = (
    staff.employmentDetails as { employment?: { roster?: string | null } } | null
  )?.employment;

  // The duty the days would carry: the assignment's shift, or the chosen shift type.
  let shiftType: {
    id: string;
    name: string;
    code: string | null;
    status: string;
    startTime: string;
    endTime: string;
    holidayMode: string | null;
  };
  let assignment: {
    id: string;
    code: string | null;
    effectiveFrom: Date;
    effectiveTo: Date | null;
    weeklyOffDay: string | null;
    department: string | null;
    unit: string | null;
    rosterCode: string;
  } | null = null;

  if (input.mode === 'standing') {
    if (!input.assignmentId) return fail('Select a shift assignment');
    const row = await prisma.staffShiftAssignment.findUnique({
      where: { id: input.assignmentId },
      select: {
        id: true,
        code: true,
        staffId: true,
        status: true,
        rotationPattern: true,
        effectiveFrom: true,
        effectiveTo: true,
        weeklyOffDay: true,
        department: true,
        unit: true,
        manageRoster: { select: { code: true, departmentId: true } },
        shiftType: { select: SHIFT_TYPE_SELECT }
      }
    });
    if (!row || row.staffId !== input.staffId) {
      return fail('That shift assignment does not belong to this staff member');
    }
    if (row.status !== 'active' || row.rotationPattern !== 'fixed') {
      return fail('Only an active Fixed shift assignment can be allocated');
    }
    if (row.shiftType.status !== 'active') {
      return fail('The assignment shift type is inactive');
    }
    shiftType = row.shiftType;
    assignment = {
      id: row.id,
      code: row.code,
      effectiveFrom: row.effectiveFrom,
      effectiveTo: row.effectiveTo,
      weeklyOffDay: row.weeklyOffDay,
      department:
        row.department?.trim() ||
        row.manageRoster?.departmentId?.trim() ||
        '',
      unit: row.unit,
      rosterCode: row.manageRoster?.code ?? ''
    };
  } else {
    if (!input.shiftTypeId) return fail('Select a shift type');
    if (!input.dutyLocationDepartmentId) {
      return fail('Select the duty department');
    }
    const row = await prisma.shiftType.findUnique({
      where: { id: input.shiftTypeId },
      select: SHIFT_TYPE_SELECT
    });
    if (!row || row.status !== 'active') {
      return fail('Shift type not found or inactive');
    }
    shiftType = row;
  }
  const shiftLabel = shiftType.code
    ? `${shiftType.code} — ${shiftType.name}`
    : shiftType.name;

  // Everything the days are checked against, loaded once.
  const wideFrom = new Date(fromDay.getTime() - 24 * 60 * 60 * 1000);
  const wideTo = new Date(toDay.getTime() + 24 * 60 * 60 * 1000);

  const [holidayRows, existing, leaveMap, periods, linked, assignments] =
    await Promise.all([
      prisma.holidayCalendar.findMany({
        where: { date: { gte: wideFrom, lte: wideTo } },
        select: { date: true, name: true }
      }),
      prisma.rosterAllocation.findMany({
        where: {
          staffId: input.staffId,
          date: { gte: fromDay, lte: toDay }
        },
        select: { date: true }
      }),
      loadApprovedLeaveHitsByStaffInRange({
        staffIds: [input.staffId],
        fromDate: fromDay,
        toDate: toDay
      }),
      prisma.shiftRoster.findMany({
        where: {
          status: 'published',
          fromDate: { lte: toDay },
          toDate: { gte: fromDay }
        },
        select: {
          id: true,
          department: true,
          unit: true,
          roster: true,
          fromDate: true,
          toDate: true
        }
      }),
      prisma.rosterAllocation.findMany({
        where: { staffId: input.staffId, shiftRoster: { status: 'published' } },
        select: { shiftRosterId: true }
      }),
      // Ad-hoc only: the staff member's own assignments, to spot weekly off and planned days.
      input.mode === 'adhoc'
        ? prisma.staffShiftAssignment.findMany({
            where: {
              staffId: input.staffId,
              status: { in: ['active', 'pending'] },
              effectiveFrom: { lte: toDay },
              OR: [
                { effectiveTo: null },
                {
                  effectiveTo: {
                    gte: assignmentEffectiveToLowerBound(fromDay)
                  }
                }
              ]
            },
            select: {
              code: true,
              rotationPattern: true,
              weeklyOffDay: true,
              effectiveFrom: true,
              effectiveTo: true,
              shiftType: { select: { status: true } }
            }
          })
        : Promise.resolve([]),
      ]);

  const holidayByDay = new Map<string, string>();
  for (const row of holidayRows) {
    holidayByDay.set(localDayKey(row.date), row.name);
  }
  const occupiedDays = new Set(
    existing.map((row) => row.date.toISOString().slice(0, 10))
  );
  const leaveHits = leaveMap.get(input.staffId) ?? [];

  // Published lock: a published period the staff already belongs to, or one that matches
  // the duty's department / unit / roster.
  const norm = (value: string | null | undefined) =>
    (value ?? '').trim().toLowerCase();
  const linkedPeriodIds = new Set(linked.map((row) => row.shiftRosterId));
  const dutyDepartmentName =
    input.mode === 'adhoc' && input.dutyLocationDepartmentId
      ? ((
          await prisma.department.findUnique({
            where: { id: input.dutyLocationDepartmentId },
            select: { name: true }
          })
        )?.name ?? '')
      : (assignment?.department ?? '');
  const dutyUnit = assignment?.unit ?? '';
  const dutyRoster =
    assignment?.rosterCode ||
    pickHomeRosterCode({ employmentRoster: employment?.roster });
  const matchingPeriods = periods.filter(
    (period) =>
      linkedPeriodIds.has(period.id) ||
      (norm(period.department) === norm(dutyDepartmentName) &&
        norm(period.unit) === norm(dutyUnit) &&
        norm(period.roster) === norm(dutyRoster))
  );

  const plannedCandidates = assignments.map((row) => ({
    code: row.code ?? '',
    rotationPattern: row.rotationPattern,
    weeklyOffDay: row.weeklyOffDay,
    shiftActive: row.shiftType.status === 'active',
    effectiveFromIso: toColomboDateIso(row.effectiveFrom),
    effectiveToIso: row.effectiveTo ? toColomboDateIso(row.effectiveTo) : null,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo
  }));

  const days: AllocateRangeDayPreview[] = dayIsos.map((dateIso) => {
    const civil = colomboDateIsoToUtc(dateIso);
    const holidayName = holidayByDay.get(dateIso) ?? null;

    let weeklyOff = false;
    let outsideWindow = false;
    let coveredByAssignmentCode: string | null = null;
    if (assignment) {
      outsideWindow = !isDutyInsideStandingWindow({
        dutyDate: civil,
        effectiveFrom: assignment.effectiveFrom,
        effectiveTo: assignment.effectiveTo
      });
      weeklyOff = isWeeklyOffOnCivilDay(assignment.weeklyOffDay, civil);
    } else {
      const covering = plannedCandidates.filter(
        (row) =>
          row.shiftActive &&
          isDutyInsideStandingWindow({
            dutyDate: civil,
            effectiveFrom: row.effectiveFrom,
            effectiveTo: row.effectiveTo
          })
      );
      weeklyOff = covering.some((row) =>
        isWeeklyOffOnCivilDay(row.weeklyOffDay, civil)
      );
      coveredByAssignmentCode =
        pickPlannedAssignmentForDay({ dayIso: dateIso, assignments: covering })
          ?.code || null;
    }

    const result = classifyAllocateRangeDay({
      mode: input.mode,
      outsideWindow,
      published: matchingPeriods.some(
        (period) => period.fromDate <= civil && period.toDate >= civil
      ),
      occupied: occupiedDays.has(dateIso),
      holidayBlocked:
        Boolean(holidayName) && shiftType.holidayMode !== 'works_through',
      holidayName,
      weeklyOff,
      onApprovedLeave: approvedLeaveHitsCoverDuty({
        hits: leaveHits,
        date: civil,
        startTime: shiftType.startTime
      }),
      coveredByAssignmentCode
    });
    return { dateIso, ...result };
  });

  return {
    success: true,
    staffLabel,
    shiftLabel,
    shiftTypeId: shiftType.id,
    assignmentId: assignment?.id ?? null,
    days
  };
}

export async function previewAllocateRange(input: unknown): Promise<{
  success: boolean;
  data?: AllocateRangePreview;
  error?: { message: string };
}> {
  try {
    const parsed = rangeSchema.safeParse(input);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? 'Invalid request');
    }
    const built = await buildPreview(parsed.data);
    if (!built.success) return built;
    return {
      success: true,
      data: {
        staffLabel: built.staffLabel,
        shiftLabel: built.shiftLabel,
        days: built.days
      }
    };
  } catch (error: any) {
    console.error('previewAllocateRange error:', error);
    return fail(error.message ?? 'Failed to preview the range');
  }
}

/**
 * Write draft duties for the ticked days. The rules are re-checked here, so a day that
 * became unavailable since the preview (a duty added meanwhile, leave approved) is left out.
 */
export async function allocateRange(
  input: unknown,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: AllocateRangeResult;
  message?: string;
  error?: { message: string };
}> {
  try {
    const parsed = rangeSchema.safeParse(input);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? 'Invalid request');
    }
    const request = parsed.data;
    const built = await buildPreview(request);
    if (!built.success) return built;

    const chosen = new Set(request.dates ?? []);
    const writable = built.days
      .filter((day) => day.selectable && chosen.has(day.dateIso))
      .map((day) => day.dateIso);
    if (writable.length === 0) {
      return fail('Tick at least one day that can be allocated.');
    }

    const result: AllocateRangeResult = {
      created: 0,
      flaggedOnLeave: 0,
      failed: 0,
      failures: []
    };

    if (request.mode === 'standing') {
      // Same engine as Fill from Assignments and the row action, limited to the ticked days.
      const filled = await generateAutoAssignDraftCells(
        {
          fromDate: writable[0],
          toDate: writable[writable.length - 1],
          periodFromDate: request.periodFromDate,
          periodToDate: request.periodToDate,
          staffId: request.staffId,
          assignmentIds: built.assignmentId ? [built.assignmentId] : [],
          includeManual: true,
          onlyDates: writable,
          dutyLocationDepartmentId: request.dutyLocationDepartmentId || null,
          dutyZoneId: request.dutyZoneId || null,
          dutyRoomId: request.dutyRoomId || null,
          supervisorId: request.supervisorId || null,
          acknowledgedWarnings: true,
          strategy: 'fixed'
        },
        user
      );
      if (!filled.success) {
        return fail(filled.error?.message ?? 'Failed to allocate the days');
      }
      result.created = filled.data?.created ?? 0;
      result.flaggedOnLeave = filled.data?.flaggedOnLeave ?? 0;
      result.failed = filled.data?.skippedHardFail ?? 0;
    } else {
      // Ad-hoc: one normal save per day, so every Allocate rule applies. Weekly-off days
      // were ticked on purpose, so that soft warning is acknowledged.
      for (const dateIso of writable) {
        const saved = await saveRosterAllocationDraft(
          {
            staffId: request.staffId,
            shiftTypeId: built.shiftTypeId,
            rosterDate: colomboDateIsoToUtc(dateIso),
            periodFromDate: colomboDateIsoToUtc(request.periodFromDate),
            periodToDate: colomboDateIsoToUtc(request.periodToDate),
            allocationSource: 'adhoc',
            staffShiftAssignmentId: null,
            dutyLocationDepartmentId: request.dutyLocationDepartmentId || null,
            dutyZoneId: request.dutyZoneId || null,
            dutyRoomId: request.dutyRoomId || null,
            supervisorId: request.supervisorId || null,
            acknowledgedWarnings: true
          },
          user
        );
        if (saved.success) {
          result.created++;
          if (saved.data?.isLeave) result.flaggedOnLeave++;
        } else {
          result.failed++;
          if (result.failures.length < 5) {
            result.failures.push({
              dateIso,
              message: saved.error?.message ?? 'Could not save this day'
            });
          }
        }
      }
    }

    return {
      success: true,
      data: result,
      message:
        result.created > 0
          ? `Created ${result.created} draft duty(ies).`
          : 'No draft duties were created.'
    };
  } catch (error: any) {
    console.error('allocateRange error:', error);
    return fail(error.message ?? 'Failed to allocate the days');
  }
}
