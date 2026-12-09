import { format } from 'date-fns';
import prisma from '@/lib/prisma';
import {
  addColomboCivilDays
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import { rosterDayOfStart } from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';
import { getActiveTimeframeSettings } from '@/lib/helpers/timeframe-policy/timeframe-policy-store.helper';

const DEFAULT_SHIFTS_PER_PERSON_PER_DAY = 1;

export type StaffDayShiftLimitResult =
  | {
      ok: true;
      limit: number;
      existingCount: number;
      rosterCode: string;
    }
  | {
      ok: false;
      limit: number;
      existingCount: number;
      rosterCode: string;
      message: string;
      issues: Record<string, string[]>;
    };

function normalizeRosterCode(value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  // Manage Roster codes → uppercase; legacy placeholders (e.g. roster_a) unchanged.
  return raw.includes('_') ? raw : raw.toUpperCase();
}

/**
 * Resolve Manage Roster `shiftsPerPersonPerDay` for a roster code.
 * Missing / legacy codes default to 1.
 */
export async function getShiftsPerPersonPerDayLimit(
  rosterCode: string | null | undefined
): Promise<{ limit: number; rosterCode: string }> {
  const code = normalizeRosterCode(rosterCode);
  if (!code || code.includes('_')) {
    return { limit: DEFAULT_SHIFTS_PER_PERSON_PER_DAY, rosterCode: code };
  }

  const roster = await prisma.manageRoster.findFirst({
    where: { code },
    select: { code: true, shiftsPerPersonPerDay: true }
  });

  const limit = roster?.shiftsPerPersonPerDay;
  return {
    rosterCode: roster?.code ?? code,
    limit:
      typeof limit === 'number' && Number.isFinite(limit) && limit >= 1
        ? Math.floor(limit)
        : DEFAULT_SHIFTS_PER_PERSON_PER_DAY
  };
}

/**
 * INT-R4: reject when staff already has ≥ Manage Roster limit on that roster day
 * (07:00 → 07:00). A duty stored on the next civil date counts when it starts before 07:00.
 * Multiple different shift types are allowed up to this limit; same shift type is blocked separately.
 */
export async function assertStaffDayShiftLimit(input: {
  staffId: string;
  date: Date;
  /** Duty start. The limit counts the roster day this start falls in. */
  startTime?: string | null;
  rosterCode?: string | null;
  /** When updating an existing cell, exclude it from the count. */
  excludeAllocationId?: string | null;
  issueField?: string;
}): Promise<StaffDayShiftLimitResult> {
  const issueField = input.issueField ?? 'rosterDate';
  const settings = await getActiveTimeframeSettings();
  // Caller must pass UTC start-of-day (same convention as RosterAllocation.date).
  const storedDay = input.date;
  const rosterDay =
    (input.startTime
      ? rosterDayOfStart(storedDay, input.startTime, settings)
      : null) ?? storedDay;

  const { limit, rosterCode } = await getShiftsPerPersonPerDayLimit(
    input.rosterCode
  );

  const nextCivil = addColomboCivilDays(rosterDay, 1);
  const rows = await prisma.rosterAllocation.findMany({
    where: {
      staffId: input.staffId,
      date: { in: [rosterDay, nextCivil] },
      ...(input.excludeAllocationId
        ? { id: { not: input.excludeAllocationId } }
        : {})
    },
    select: {
      date: true,
      shiftType: { select: { startTime: true } }
    }
  });
  const existingCount = rows.filter((row) => {
    const rowRosterDay = rosterDayOfStart(
      row.date,
      row.shiftType.startTime,
      settings
    );
    return rowRosterDay != null && rowRosterDay.getTime() === rosterDay.getTime();
  }).length;

  if (existingCount < limit) {
    return { ok: true, limit, existingCount, rosterCode };
  }

  const dateLabel = format(rosterDay, 'dd MMM yyyy');
  const rosterLabel = rosterCode || 'this roster';
  const message =
    limit === 1
      ? `This staff member already has a shift on ${dateLabel}. Manage Roster “${rosterLabel}” allows ${limit} shift per person per day.`
      : `This staff member already has ${existingCount} shift(s) on ${dateLabel}. Manage Roster “${rosterLabel}” allows ${limit} shift(s) per person per day.`;

  return {
    ok: false,
    limit,
    existingCount,
    rosterCode,
    message,
    issues: {
      [issueField]: [
        `Maximum ${limit} shift(s) per person per day under ${rosterLabel}`
      ]
    }
  };
}
