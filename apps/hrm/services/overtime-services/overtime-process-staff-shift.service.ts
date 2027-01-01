'use server';

import prisma from '@/lib/prisma';
import {
  colomboCivilDayUtc,
  toColomboDateIso
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import { findApprovedLeaveForDuty } from '@/lib/helpers/roster/leave-roster-soft-warn.helper';
import { isWeeklyOffOnCivilDay } from '@/lib/helpers/roster/roster-day-rules';
import { findCoveringStandingAssignments } from '@/lib/helpers/roster/weekly-off-soft-warn.helper';
import { rosterOtReviewKindForDuty } from '@/lib/helpers/overtime/roster-ot-review.helper';
import { getCalendarHolidayOnDate } from '@/services/roster-services/holiday-duty-rule';
import type {
  OvertimeProcessShiftDuty,
  OvertimeProcessStaffShiftResult
} from '@/types/overtime';

function formatShiftLabel(shiftType: {
  code?: string | null;
  name?: string | null;
  startTime?: string | null;
  endTime?: string | null;
}): string {
  const code = shiftType.code?.trim() ?? '';
  const name = shiftType.name?.trim() ?? '';
  const base = code && name ? `${code} — ${name}` : code || name || 'Shift';
  const start = shiftType.startTime?.trim() ?? '';
  const end = shiftType.endTime?.trim() ?? '';
  if (start && end) return `${base} (${start}–${end})`;
  return base;
}

/**
 * Shared roster OT loader. Published and amended duties for one staff member
 * and civil date. Snapshot-only; does not mutate the roster.
 * Registers filter `reviewKind` (extra duty, night OT, overnight OT).
 */
export async function processStaffShiftForOvertime(params: {
  staffId: string;
  shiftDate: Date | string;
}): Promise<{
  success: boolean;
  data?: OvertimeProcessStaffShiftResult;
  error?: { message?: string };
}> {
  try {
    const staffId = params.staffId?.trim();
    const shiftDate = new Date(params.shiftDate);

    if (!staffId) {
      return {
        success: false,
        error: { message: 'Select staff before processing the staff shift.' }
      };
    }
    if (Number.isNaN(shiftDate.getTime())) {
      return {
        success: false,
        error: {
          message: 'Select a shift date before processing the staff shift.'
        }
      };
    }

    const staff = await prisma.staff.findUnique({
      where: { id: staffId },
      select: { id: true }
    });
    if (!staff) {
      return {
        success: false,
        error: { message: 'Selected staff was not found.' }
      };
    }

    const civilDay = colomboCivilDayUtc(shiftDate);
    const shiftDateIso = toColomboDateIso(civilDay);

    const [rows, holiday, leaveHits, standing] = await Promise.all([
      prisma.rosterAllocation.findMany({
        where: {
          staffId,
          date: civilDay,
          status: { in: ['published', 'amended'] }
        },
        include: {
          shiftType: {
            select: {
              id: true,
              code: true,
              name: true,
              startTime: true,
              endTime: true,
              isNightShift: true,
              isOvernight: true
            }
          },
          holiday: { select: { id: true, name: true } }
        },
        orderBy: [{ createdAt: 'asc' }]
      }),
      getCalendarHolidayOnDate(civilDay),
      findApprovedLeaveForDuty({ staffId, date: civilDay }),
      findCoveringStandingAssignments({ staffId, date: civilDay })
    ]);

    const weeklyOff = standing.some((row) =>
      isWeeklyOffOnCivilDay(row.weeklyOffDay, civilDay)
    );

    const duties: OvertimeProcessShiftDuty[] = rows.map((row) => {
      const startTime = row.shiftType?.startTime?.trim() ?? '';
      const endTime = row.shiftType?.endTime?.trim() ?? '';
      const duty = {
        rosterAllocationId: row.id,
        shiftTypeId: row.shiftTypeId,
        shiftLabel: formatShiftLabel({
          code: row.shiftType?.code,
          name: row.shiftType?.name,
          startTime,
          endTime
        }),
        shiftStart: startTime,
        shiftEnd: endTime,
        hours: Number(row.hours ?? 0),
        otHours: Number(row.otHours ?? 0),
        nightOt: Number(row.nightOt ?? 0),
        isNightShift: Boolean(row.shiftType?.isNightShift),
        isOvernight: Boolean(row.shiftType?.isOvernight),
        roster: row.roster ?? '',
        department: row.department ?? '',
        unit: row.unit ?? '',
        isLeave: Boolean(row.isLeave),
        allocationSource: row.allocationSource ?? 'adhoc',
        holidayId: row.holidayId ?? row.holiday?.id ?? null,
        holidayName: row.holiday?.name ?? null,
        status: row.status ?? ''
      };
      return {
        ...duty,
        reviewKind: rosterOtReviewKindForDuty(duty)
      };
    });

    const onApprovedLeave =
      leaveHits.length > 0 || duties.some((duty) => duty.isLeave);

    const data: OvertimeProcessStaffShiftResult = {
      staffId,
      shiftDate: shiftDateIso,
      duties,
      weeklyOff,
      onApprovedLeave,
      holidayName: holiday?.name ?? null,
      holidayId: holiday?.id ?? null
    };

    return { success: true, data };
  } catch (error: any) {
    console.error('processStaffShiftForOvertime error:', error);
    return {
      success: false,
      error: {
        message: error.message || 'Failed to process staff shift'
      }
    };
  }
}
