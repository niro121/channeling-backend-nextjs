/** Local calendar midnight (strips time for inclusive day math). */
export function startOfLocalDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate());
}

/** Inclusive whole calendar days between from and to (ignores weekends/holidays). */
export function computeInclusiveCalendarDays(fromDate: Date, toDate: Date): number {
  const from = startOfLocalDay(fromDate).getTime();
  const to = startOfLocalDay(toDate).getTime();
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return 0;
  return Math.floor((to - from) / (24 * 60 * 60 * 1000)) + 1;
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return startOfLocalDay(a).getTime() === startOfLocalDay(b).getTime();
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
