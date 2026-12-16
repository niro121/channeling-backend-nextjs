import { eachDayOfInterval, format, startOfDay } from 'date-fns';
import { z } from 'zod';
import prisma from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { assignmentEffectiveToLowerBound, colomboCivilDayUtc } from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  decideFillDay,
  isWeeklyOffOnCivilDay
} from '@/lib/helpers/roster/roster-day-rules';
import { saveRosterAllocationDraft } from '@/services/roster-services/shift-roster.service';

/**
 * Phase E rotation strategies.
 * E1 = fixed (same standing shift type every eligible day).
 * E2/E3 plug in later behind the same generate entry.
 */
export type AutoAssignStrategy = 'fixed';

const generateSchema = z.object({
  fromDate: z.string().min(1),
  toDate: z.string().min(1),
  department: z.string().optional(),
  unit: z.string().optional(),
  roster: z.string().optional(),
  /** Shift Assignment register: limit to selected standing rows. */
  assignmentIds: z.array(z.string()).optional(),
  /** Fill one staff member's row (grid "Fill this row"). */
  staffId: z.string().optional(),
  /**
   * Also use assignments whose Auto Assign flag is off. Set for an explicit
   * row fill, or when Fill from Assignments ticks "Include assignments with
   * Auto Assign off". Auto Assign All keeps honouring the flag.
   */
  includeManual: z.boolean().optional(),
  /**
   * Row fill only: one duty place applied to every day written. When all are empty the
   * duties keep the staff member's own department (the default).
   */
  dutyLocationDepartmentId: z.string().optional().nullable(),
  dutyUnitId: z.string().optional().nullable(),
  supervisorId: z.string().optional().nullable(),
  /**
   * Header "Allocate Shift": write only these days (yyyy-MM-dd) inside from/to.
   * Every other rule (holiday, occupied, weekly off) still applies to them.
   */
  onlyDates: z.array(z.string()).optional(),
  /**
   * What makes a day "occupied". any_duty (default): any duty on the day.
   * same_shift_type: only a duty of the assignment's own shift type, so a row fill
   * can add a second assignment's duty; the day limit and time overlap still apply on save.
   */
  occupiedBy: z.enum(['any_duty', 'same_shift_type']).optional(),
  /** The loaded roster period the duties are saved under. Defaults to from/to. */
  periodFromDate: z.string().optional(),
  periodToDate: z.string().optional(),
  acknowledgedWarnings: z.boolean().optional(),
  strategy: z.enum(['fixed']).optional().default('fixed')
});

export type GenerateAutoAssignDraftInput = z.infer<typeof generateSchema>;

export type GenerateAutoAssignDraftResult = {
  success: boolean;
  data?: {
    created: number;
    skippedOccupied: number;
    skippedIneligible: number;
    skippedHardFail: number;
    skippedHoliday: number;
    skippedWeeklyOff: number;
    /** Active Fixed assignments left out because their Auto Assign flag is off. */
    skippedNotAutoAssign: number;
    /** Created cells that were flagged as leave (approved leave covers the day). */
    flaggedOnLeave: number;
    candidates: number;
  };
  message?: string;
  error?: {
    message?: string;
    softWarnings?: string[];
    requiresAck?: boolean;
  };
};

type Candidate = {
  staffId: string;
  staffLabel: string;
  shiftTypeId: string;
  assignmentId: string;
  department: string;
  unit: string;
  designation: string;
  rosterCode: string;
  date: Date;
  startTime: string;
  endTime: string;
};

function civilUtc(date: Date): Date {
  return new Date(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  );
}

function rosterCodeFromAssignment(input: {
  manageRosterCode?: string | null;
  filterRoster?: string;
}): string {
  const fromManage = (input.manageRosterCode ?? '').trim();
  if (fromManage) {
    return fromManage.includes('_')
      ? fromManage
      : fromManage.toUpperCase();
  }
  const filter = (input.filterRoster ?? '').trim();
  return filter.includes('_') ? filter : filter.toUpperCase();
}

/**
 * E1 Fixed-like: write draft cells from active Fixed + autoAssign standing rules.
 * Empty days only. Soft leave / weekly-off warn + Continue (same as Allocate).
 * Shared by Shift Roster Fill from Assignments and Shift Assignment Auto Assign All.
 */
export async function generateAutoAssignDraftCells(
  raw: GenerateAutoAssignDraftInput,
  user?: AuditUser
): Promise<GenerateAutoAssignDraftResult> {
  try {
    const parsed = generateSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        success: false,
        error: { message: 'Invalid auto-assign range or filters' }
      };
    }

    const input = parsed.data;
    const strategy: AutoAssignStrategy = input.strategy ?? 'fixed';
    if (strategy !== 'fixed') {
      return {
        success: false,
        error: {
          message: `Rotation strategy “${strategy}” is not supported yet. Use Fixed.`
        }
      };
    }

    const fromDate = civilUtc(startOfDay(new Date(input.fromDate)));
    const toDate = civilUtc(startOfDay(new Date(input.toDate)));
    if (toDate < fromDate) {
      return {
        success: false,
        error: { message: 'To date must be on or after from date' }
      };
    }

    const days = eachDayOfInterval({ start: fromDate, end: toDate }).map(
      civilUtc
    );

    // Gazetted holidays are owned by Public Holiday Shifts — skip on Fill / Auto Assign.
    const holidayRows = await prisma.holidayCalendar.findMany({
      where: { date: { gte: fromDate, lte: toDate } },
      select: { date: true }
    });
    const holidayKeys = new Set(
      holidayRows.map((row) => {
        const d = civilUtc(row.date);
        return format(d, 'yyyy-MM-dd');
      })
    );

    const assignmentWhere: Record<string, unknown> = {
      status: 'active',
      rotationPattern: 'fixed',
      effectiveFrom: { lte: toDate },
      OR: [
        { effectiveTo: null },
        { effectiveTo: { gte: assignmentEffectiveToLowerBound(fromDate) } }
      ]
    };
    if (!input.includeManual) {
      assignmentWhere.autoAssign = true;
    }

    if (input.assignmentIds?.length) {
      assignmentWhere.id = { in: input.assignmentIds };
    }
    if (input.staffId?.trim()) {
      assignmentWhere.staffId = input.staffId.trim();
    }
    if (input.department?.trim()) {
      assignmentWhere.department = input.department.trim();
    }
    // `input.unit` is an Org Unit master id (dutyUnitId), not the legacy
    // StaffShiftAssignment.unit string — do not filter assignments by it.
    // The grid already filters rows by dutyUnitId on load.

    const assignments = await prisma.staffShiftAssignment.findMany({
      where: assignmentWhere,
      select: {
        id: true,
        staffId: true,
        shiftTypeId: true,
        department: true,
        unit: true,
        designation: true,
        weeklyOffDay: true,
        effectiveFrom: true,
        effectiveTo: true,
        staffCode: true,
        staffName: true,
        manageRoster: { select: { code: true } },
        shiftType: {
          select: {
            id: true,
            status: true,
            startTime: true,
            endTime: true,
            holidayMode: true
          }
        },
        staff: {
          select: {
            id: true,
            status: true,
            employmentDetails: true
          }
        }
      },
      orderBy: [{ staffCode: 'asc' }, { effectiveFrom: 'asc' }]
    });

    // Bulk fills honour Auto Assign. Report what that flag left out so the manager
    // is told instead of seeing "0 created" with no reason.
    const skippedNotAutoAssign = input.includeManual
      ? 0
      : await prisma.staffShiftAssignment.count({
          where: {
            ...assignmentWhere,
            autoAssign: false,
            staff: { status: 1 }
          } as never
        });

    const filterRoster = input.roster?.trim() ?? '';
    const eligible = assignments.filter((row) => {
      if (row.staff.status !== 1) return false;
      if (row.shiftType.status !== 'active') return false;
      if (filterRoster) {
        const code = (row.manageRoster?.code ?? '').trim().toUpperCase();
        const employment = (
          row.staff.employmentDetails as {
            employment?: { roster?: string | null };
          } | null
        )?.employment;
        const employmentRoster = (employment?.roster ?? '').trim().toUpperCase();
        const key = filterRoster.toUpperCase();
        if (code !== key && employmentRoster !== key) return false;
      }
      return true;
    });

    let skippedIneligible = 0;
    if (input.assignmentIds?.length) {
      skippedIneligible = Math.max(
        0,
        input.assignmentIds.length - eligible.length
      );
    }

    const staffIds = [...new Set(eligible.map((row) => row.staffId))];
    const existingAllocations =
      staffIds.length === 0
        ? []
        : await prisma.rosterAllocation.findMany({
            where: {
              staffId: { in: staffIds },
              date: { gte: fromDate, lte: toDate }
            },
            select: { staffId: true, date: true, shiftTypeId: true }
          });

    const bySameShiftType = input.occupiedBy === 'same_shift_type';
    const occupiedKey = (staffId: string, date: Date, shiftTypeId: string) =>
      bySameShiftType
        ? `${staffId}|${format(date, 'yyyy-MM-dd')}|${shiftTypeId}`
        : `${staffId}|${format(date, 'yyyy-MM-dd')}`;
    const occupied = new Set(
      existingAllocations.map((row) =>
        occupiedKey(row.staffId, row.date, row.shiftTypeId)
      )
    );

    const onlyDateKeys = input.onlyDates?.length
      ? new Set(input.onlyDates)
      : null;
    const candidates: Candidate[] = [];
    let skippedOccupied = 0;
    let skippedHoliday = 0;
    let skippedWeeklyOff = 0;

    for (const row of eligible) {
      const assignFrom = colomboCivilDayUtc(row.effectiveFrom);
      const assignTo = row.effectiveTo
        ? colomboCivilDayUtc(row.effectiveTo)
        : null;
      const rosterCode = rosterCodeFromAssignment({
        manageRosterCode: row.manageRoster?.code,
        filterRoster
      });
      const staffLabel = row.staffName
        ? row.staffCode
          ? `${row.staffName} (${row.staffCode})`
          : row.staffName
        : row.staffCode || row.staffId;

      for (const day of days) {
        if (day < assignFrom) continue;
        if (assignTo && day > assignTo) continue;

        const dayIso = format(day, 'yyyy-MM-dd');
        if (onlyDateKeys && !onlyDateKeys.has(dayIso)) continue;
        // Observes shifts skip gazetted holidays (Public Holiday Shifts owns them).
        // Works-through shifts keep rostering on holidays like any other day.
        const holidayBlocked =
          holidayKeys.has(dayIso) &&
          row.shiftType.holidayMode !== 'works_through';
        const decision = decideFillDay({
          holidayBlocked,
          occupied: occupied.has(occupiedKey(row.staffId, day, row.shiftTypeId)),
          weeklyOff: isWeeklyOffOnCivilDay(row.weeklyOffDay, day)
        });
        if (decision === 'skip_holiday') {
          skippedHoliday++;
          continue;
        }
        if (decision === 'skip_occupied') {
          skippedOccupied++;
          continue;
        }
        if (decision === 'skip_weekly_off') {
          skippedWeeklyOff++;
          continue;
        }

        candidates.push({
          staffId: row.staffId,
          staffLabel,
          shiftTypeId: row.shiftTypeId,
          assignmentId: row.id,
          department: row.department ?? '',
          unit: row.unit ?? '',
          designation: row.designation ?? '',
          rosterCode,
          date: day,
          startTime: row.shiftType.startTime,
          endTime: row.shiftType.endTime
        });
      }
    }

    if (!candidates.length) {
      return {
        success: true,
        data: {
          created: 0,
          skippedOccupied,
          skippedIneligible,
          skippedHardFail: 0,
          skippedHoliday,
          skippedWeeklyOff,
          skippedNotAutoAssign,
          flaggedOnLeave: 0,
          candidates: 0
        },
        message: input.includeManual
          ? 'No empty days to fill from standing assignments in this range.'
          : skippedNotAutoAssign > 0
            ? `No empty days to fill. ${skippedNotAutoAssign} standing assignment(s) were left out because Auto Assign is off; use "Fill this row" on the grid for those.`
            : 'No empty days to fill for active Fixed Auto Assign assignments in this range.'
      };
    }

    // No leave or weekly-off prompt here. Weekly-off days were skipped above. Approved
    // leave writes the chip flagged as leave (systemFill). Pending leave is information only.
    let created = 0;
    let skippedHardFail = 0;
    let flaggedOnLeave = 0;
    const periodFromDate = input.periodFromDate
      ? civilUtc(startOfDay(new Date(input.periodFromDate)))
      : fromDate;
    const periodToDate = input.periodToDate
      ? civilUtc(startOfDay(new Date(input.periodToDate)))
      : toDate;

    for (const candidate of candidates) {
      const result = await saveRosterAllocationDraft(
        {
          staffId: candidate.staffId,
          shiftTypeId: candidate.shiftTypeId,
          rosterDate: candidate.date,
          periodFromDate,
          periodToDate,
          department: candidate.department || null,
          unit: candidate.unit || null,
          designation: candidate.designation || null,
          roster: candidate.rosterCode || null,
          allocationSource: 'standing',
          staffShiftAssignmentId: candidate.assignmentId,
          ...(input.staffId && input.dutyLocationDepartmentId
            ? {
                dutyLocationDepartmentId: input.dutyLocationDepartmentId,
                dutyUnitId: input.dutyUnitId ?? null
              }
            : {}),
          ...(input.staffId && input.supervisorId
            ? { supervisorId: input.supervisorId }
            : {}),
          acknowledgedWarnings: true
        },
        user,
        { systemFill: true }
      );

      if (result.success) {
        created++;
        if (result.data?.isLeave) flaggedOnLeave++;
        occupied.add(
          occupiedKey(candidate.staffId, candidate.date, candidate.shiftTypeId)
        );
      } else {
        skippedHardFail++;
      }
    }

    return {
      success: true,
      data: {
        created,
        skippedOccupied,
        skippedIneligible,
        skippedHardFail,
        skippedHoliday,
        skippedWeeklyOff,
        skippedNotAutoAssign,
        flaggedOnLeave,
        candidates: candidates.length
      },
      message:
        created > 0
          ? `Created ${created} draft allocation(s)${skippedWeeklyOff ? `, skipped ${skippedWeeklyOff} weekly-off day(s)` : ''}.`
          : 'No draft allocations were created.'
    };
  } catch (error: any) {
    console.error('generateAutoAssignDraftCells error:', error);
    return {
      success: false,
      error: {
        message: error.message ?? 'Failed to auto-assign draft cells'
      }
    };
  }
}
