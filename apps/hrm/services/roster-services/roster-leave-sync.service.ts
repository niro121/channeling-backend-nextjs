import prisma from '@/lib/prisma';
import {
  colomboCivilDayUtc
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  approvedLeaveHitsCoverDuty,
  loadApprovedLeaveHitsByStaffInRange
} from '@/lib/helpers/roster/leave-roster-soft-warn.helper';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Mirror approved leave onto `RosterAllocation.isLeave` for one staff member.
 *
 * The leave application is the only source of truth. This only copies it into the
 * roster cache that attendance reads. It never changes duty status
 * (draft / published / amended) and is safe to run repeatedly.
 *
 * Runs after leave is approved or cancelled. Duties one civil day either side of the
 * leave are included, because a duty stored on the previous day can belong to a
 * roster day inside the leave (07:00 → 07:00 rule).
 */
export async function syncRosterLeaveFlagsForStaff(input: {
  staffId: string;
  fromDate: Date;
  toDate: Date;
}): Promise<{ updated: number }> {
  const fromCivil = new Date(
    colomboCivilDayUtc(input.fromDate).getTime() - ONE_DAY_MS
  );
  const toCivil = new Date(
    colomboCivilDayUtc(input.toDate).getTime() + ONE_DAY_MS
  );

  const rows = await prisma.rosterAllocation.findMany({
    where: {
      staffId: input.staffId,
      date: { gte: fromCivil, lte: toCivil }
    },
    select: {
      id: true,
      date: true,
      isLeave: true,
      shiftType: { select: { startTime: true } }
    }
  });
  if (!rows.length) return { updated: 0 };

  const hits =
    (
      await loadApprovedLeaveHitsByStaffInRange({
        staffIds: [input.staffId],
        fromDate: fromCivil,
        toDate: toCivil
      })
    ).get(input.staffId) ?? [];

  const setLeave: string[] = [];
  const clearLeave: string[] = [];
  for (const row of rows) {
    const onLeave = approvedLeaveHitsCoverDuty({
      hits,
      date: row.date,
      startTime: row.shiftType.startTime
    });
    if (onLeave === row.isLeave) continue;
    (onLeave ? setLeave : clearLeave).push(row.id);
  }

  if (setLeave.length) {
    await prisma.rosterAllocation.updateMany({
      where: { id: { in: setLeave } },
      data: { isLeave: true }
    });
  }
  if (clearLeave.length) {
    await prisma.rosterAllocation.updateMany({
      where: { id: { in: clearLeave } },
      data: { isLeave: false }
    });
  }

  return { updated: setLeave.length + clearLeave.length };
}

/**
 * Called after a leave decision has been committed. A failure here must not turn an
 * approved or cancelled leave into an error. The next roster load still shows the
 * leave from the leave module, and the sync runs again on the next leave change.
 */
export async function syncRosterLeaveFlagsSafely(input: {
  staffId: string;
  fromDate: Date;
  toDate: Date;
}): Promise<void> {
  try {
    await syncRosterLeaveFlagsForStaff(input);
  } catch (error) {
    console.error('syncRosterLeaveFlagsSafely error:', error);
  }
}
