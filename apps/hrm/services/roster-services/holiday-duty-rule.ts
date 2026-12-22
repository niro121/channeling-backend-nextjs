import prisma from '@/lib/prisma';

/**
 * Holiday handling rule shared by Shift Roster, Duty / Night / Overnight,
 * Auto Assign, Copy and Roster Amendments.
 *
 * - works_through shift types ignore holidays (normal duty).
 * - observes shift types cannot be saved on a gazetted holiday as a normal duty.
 *   Public Holiday Eligible shifts must use Public Holiday Shifts; the rest are not used on holidays.
 *
 * Public Holiday Shifts itself saves through saveRosterAllocationDraft with
 * `holidayDuty: true` so its own holiday duties are not blocked.
 */

export const HOLIDAY_ELIGIBLE_BLOCK_MESSAGE =
  'Gazetted holiday: use Public Holiday Shifts for this duty (the shift is Public Holiday Eligible).';

export const HOLIDAY_NOT_RUN_BLOCK_MESSAGE =
  "Gazetted holiday: this shift doesn't run on holidays. Pick a shift that works through holidays, or use Public Holiday Shifts.";

function utcDayStart(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

/** Calendar holiday whose civil day matches `date` (UTC midnight convention). */
export async function getCalendarHolidayOnDate(
  date: Date
): Promise<{ id: string; name: string } | null> {
  const start = utcDayStart(date);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const holiday = await prisma.holidayCalendar.findFirst({
    where: { date: { gte: start, lt: end } },
    select: { id: true, name: true }
  });
  return holiday ?? null;
}

function pad2(n: number): string {
  return `${n}`.padStart(2, '0');
}

/** YYYY-MM-DD from HolidayCalendar UTC-midnight storage. */
export function holidayDateKey(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Lightweight holiday list for date-picker highlighting (no admin joins). */
export async function listCalendarHolidaysInYear(
  year: number
): Promise<{ dateKey: string; name: string }[]> {
  if (!Number.isFinite(year) || year < 1900 || year > 2100) return [];

  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year + 1, 0, 1));
  const rows = await prisma.holidayCalendar.findMany({
    where: { date: { gte: start, lt: end } },
    select: { name: true, date: true },
    orderBy: { date: 'asc' }
  });

  return rows.map((row) => ({
    dateKey: holidayDateKey(row.date),
    name: row.name
  }));
}

export function assertShiftAllowedOnHoliday(input: {
  shiftType: { holidayMode?: string | null; holidayEligible: boolean };
  holiday: { name: string } | null;
  holidayDuty?: boolean;
}):
  | { ok: true }
  | { ok: false; message: string } {
  if (!input.holiday) return { ok: true };
  if (input.shiftType.holidayMode === 'works_through') return { ok: true };
  if (input.holidayDuty) return { ok: true };

  const label = input.holiday.name ? ` (${input.holiday.name})` : '';
  if (input.shiftType.holidayEligible) {
    return {
      ok: false,
      message: `${HOLIDAY_ELIGIBLE_BLOCK_MESSAGE}${label}`
    };
  }
  return {
    ok: false,
    message: `${HOLIDAY_NOT_RUN_BLOCK_MESSAGE}${label}`
  };
}
