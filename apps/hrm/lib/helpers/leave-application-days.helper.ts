import { colomboCivilDayUtc } from '@/lib/helpers/attendance/attendance-timezone.helper';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Inclusive whole calendar days between from and to (ignores weekends/holidays).
 *
 * Days are Asia/Colombo civil dates, so the count does not depend on the
 * timezone of the server or the browser. Each date is turned into UTC midnight
 * of its Colombo civil date first, and UTC has no daylight saving, so a range
 * that crosses a clock change on the host still counts whole days.
 */
export function computeInclusiveCalendarDays(fromDate: Date, toDate: Date): number {
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
    return 0;
  }
  const from = colomboCivilDayUtc(fromDate).getTime();
  const to = colomboCivilDayUtc(toDate).getTime();
  if (to < from) return 0;
  return Math.round((to - from) / DAY_MS) + 1;
}

/**
 * Application day count: inclusive calendar days (whole days only).
 * Half-day leave is not supported until HR confirms the rule
 * (`TIMEFRAME_ORG_QUESTIONNAIRE.md` Section F).
 */
export function computeLeaveApplicationDays(options: {
  fromDate: Date;
  toDate: Date;
}): number {
  return computeInclusiveCalendarDays(options.fromDate, options.toDate);
}
