import { addDays, colomboToday, daysBetween, isDay, monthOf } from './days';

const MAX_DAYS = 731;
/** Longer ranges are charted by month. */
const DAILY_UP_TO = 92;

export type Range = { from: string; to: string };

export function resolveRange(from: string | null, to: string | null): Range | null {
  const today = colomboToday();
  if (!from && !to) return { from: `${monthOf(today)}-01`, to: today };
  if (!isDay(from) || !isDay(to) || from > to || to > today || addDays(from, MAX_DAYS) < to) return null;
  return { from, to };
}

export const change = (now: number, before: number) => (before > 0 ? (now - before) / before : null);

/** The same date `n` years earlier; 29 February becomes the 28th. */
const yearsEarlier = (day: string, n: number): string => {
  const d = `${Number(day.slice(0, 4)) - n}${day.slice(4)}`;
  return isDay(d) ? d : yearsEarlier(`${day.slice(0, 8)}28`, n);
};

/** A day or month of the range, with the days of the previous period it stands against. */
export type Bucket = { bucket: string; days: string[]; previousBucket: string; daysBefore: string[]; soFar: boolean };

/**
 * What a range is compared with: the same number of days before it, or, when it is long enough to show
 * by month, the same dates a year earlier.
 */
export function comparison(range: Range, todayRead: boolean) {
  const wanted = daysBetween(range.from, range.to);
  const today = colomboToday();
  const monthly = wanted.length > DAILY_UP_TO;
  const bucketOf = (day: string) => (monthly ? monthOf(day) : day);
  // Today isn't compared before its first reading, or a full day would stand against nothing.
  const counted = range.to === today && wanted.length > 1 && !todayRead ? wanted.slice(0, -1) : wanted;
  // Two years back when the range is longer than one, so the two never overlap.
  const years = yearsEarlier(range.to, 1) < range.from ? 1 : 2;
  const earlier = (day: string) => (monthly ? yearsEarlier(day, years) : addDays(day, -counted.length));

  const groups = new Map<string, string[]>();
  for (const day of counted) groups.set(bucketOf(day), [...(groups.get(bucketOf(day)) ?? []), day]);
  const buckets = [...groups].map(([bucket, days]): Bucket => {
    const daysBefore = [...new Set(days.map(earlier))];
    return { bucket, days, previousBucket: bucketOf(daysBefore[0]), daysBefore, soFar: bucket === bucketOf(today) };
  });
  return { wanted, monthly, bucketOf, buckets, previousFrom: earlier(range.from), previousTo: earlier(counted[counted.length - 1]) };
}

/** Whether a total of these days can be shown: every finished one is read, and at least one is. */
export function allRead(days: string[], read: { has(day: string): boolean }): boolean {
  const today = colomboToday();
  // Today counts once it has been read, but is only waited for when it is all there is.
  return days.some((d) => read.has(d)) && days.every((d) => read.has(d) || (d === today && days.length > 1));
}

/** Today is first read at 7am, so it only counts as missing when it is all that was asked for. */
export const missing = (wanted: string[], read: { has(day: string): boolean }) => wanted.filter((d) => (d < colomboToday() || wanted.length === 1) && !read.has(d)).length;
