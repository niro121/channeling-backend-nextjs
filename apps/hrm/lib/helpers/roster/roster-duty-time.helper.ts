/**
 * Shared duty checks. Every entry point that writes a duty calls this
 * instead of keeping its own overlap or window rule.
 */

import prisma from '@/lib/prisma';
import { assertStaffDayShiftLimit } from '@/lib/helpers/roster/shifts-per-person-per-day.helper';
import {
  asCivilDateUtc,
  buildDutyWindow,
  dutyWindowsOverlap,
  explainDutyWindow,
  minRestShortfallMinutes,
  neighborCivilDates,
  type DutyWindow
} from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';
import { getActiveTimeframeSettings } from '@/lib/helpers/timeframe-policy/timeframe-policy-store.helper';

export type DutyConflictResult =
  | { ok: true; window: DutyWindow }
  | { ok: false; message: string };

/**
 * Reject a duty that leaves its roster day, overlaps another duty for the
 * same staff, or (when minimum rest is on) starts too soon after another duty.
 */
export async function assertDutyTimeRules(input: {
  staffId: string;
  civilDate: Date;
  startTime: string;
  endTime: string;
  excludeAllocationId?: string | null;
}): Promise<DutyConflictResult> {
  const settings = await getActiveTimeframeSettings();
  const explained = explainDutyWindow(
    {
      civilDateUtc: input.civilDate,
      startTime: input.startTime,
      endTime: input.endTime
    },
    settings
  );
  if (!explained.ok) return explained;

  const others = await prisma.rosterAllocation.findMany({
    where: {
      staffId: input.staffId,
      date: { in: neighborCivilDates(input.civilDate) },
      ...(input.excludeAllocationId
        ? { id: { not: input.excludeAllocationId } }
        : {})
    },
    select: {
      date: true,
      shiftType: { select: { name: true, startTime: true, endTime: true } }
    }
  });

  for (const row of others) {
    const other = buildDutyWindow(
      {
        civilDateUtc: row.date,
        startTime: row.shiftType.startTime,
        endTime: row.shiftType.endTime
      },
      settings
    );
    if (!other) continue;

    if (dutyWindowsOverlap(explained.window, other)) {
      const name = row.shiftType.name || 'another shift';
      const label = `${row.shiftType.startTime}–${row.shiftType.endTime}`;
      return {
        ok: false,
        message: `This duty overlaps ${name} (${label}).`
      };
    }

    const shortfall = Math.max(
      minRestShortfallMinutes(other.end, explained.window.start, settings),
      minRestShortfallMinutes(explained.window.end, other.start, settings)
    );
    if (shortfall > 0) {
      return {
        ok: false,
        message: `This duty starts ${shortfall} minute(s) inside the minimum rest after another duty.`
      };
    }
  }

  return { ok: true, window: explained.window };
}

/**
 * Day limit plus duty-time rules for one staff member about to take a duty.
 * Approval paths that move or swap existing duties call this on the server.
 */
export async function assertStaffCanTakeDuty(input: {
  staffId: string;
  civilDate: Date;
  startTime: string;
  endTime: string;
  rosterCode?: string | null;
  excludeAllocationId?: string | null;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const dayLimit = await assertStaffDayShiftLimit({
    staffId: input.staffId,
    date: input.civilDate,
    startTime: input.startTime,
    rosterCode: input.rosterCode,
    excludeAllocationId: input.excludeAllocationId,
    issueField: 'dutyDate'
  });
  if (!dayLimit.ok) return { ok: false, message: dayLimit.message };

  const timeRules = await assertDutyTimeRules({
    staffId: input.staffId,
    civilDate: input.civilDate,
    startTime: input.startTime,
    endTime: input.endTime,
    excludeAllocationId: input.excludeAllocationId
  });
  if (!timeRules.ok) return { ok: false, message: timeRules.message };

  return { ok: true };
}

export function civilDateUtc(value: Date): Date {
  return asCivilDateUtc(value);
}
