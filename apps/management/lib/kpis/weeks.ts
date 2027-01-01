import { addDays, firstDay, lastDay, monthOf } from '@/lib/collection-reports/days';

/** The hospital's KPI weeks: 1–7, 8–14, 15–21, 22–28 and 29 to the end of the month. */
export type Week = { from: string; to: string };

const STARTS = [1, 8, 15, 22, 29];

/** The weeks of a month (YYYY-MM). A 28-day February has four. */
export function weeksOf(month: string): Week[] {
  const last = lastDay(month);
  return STARTS.map((d) => addDays(firstDay(month), d - 1))
    .filter((from) => from <= last)
    .map((from) => ({ from, to: from.endsWith('-29') ? last : addDays(from, 6) }));
}

export const weekOf = (day: string): Week => weeksOf(monthOf(day)).findLast((w) => w.from <= day)!;
export const weekBefore = (week: Week): Week => weekOf(addDays(week.from, -1));
