import 'server-only';
import { prisma } from '@/lib/prisma';
import { addDays, colomboToday } from '@/lib/collection-reports/days';

const MAX_DAYS = 400;
/** 8 normal weeks and the 3 after them. */
export const ENOUGH_DAYS = 77;

export type Centre = { code: string; name: string; net: number[]; count: number[] };
/** Every finished day up to `days.at(-1)` without a gap, and each centre's figures on those days. */
export type CentreDays = { days: string[]; centres: Centre[] };

/** Null when too few days in a row are in: a gap in our reading must never look like a silent centre. */
export async function loadCentreDays(today = colomboToday()): Promise<CentreDays | null> {
  const read = await prisma.collectionCenterReport.findMany({
    where: { kind: 'day', key: { gte: addDays(today, -MAX_DAYS), lt: today } },
    select: { key: true, centers: true }
  });
  const byDay = new Map(read.map((d) => [d.key, d.centers]));
  for (let back = 1; back <= 7; back++) {
    const days: string[] = [];
    for (let day = addDays(today, -back); byDay.has(day); day = addDays(day, -1)) days.unshift(day);
    if (days.length < ENOUGH_DAYS) continue;
    const centres = new Map<string, Centre>();
    days.forEach((day, i) => {
      for (const c of byDay.get(day)!) {
        let centre = centres.get(c.code);
        if (!centre) centres.set(c.code, (centre = { code: c.code, name: c.name, net: days.map(() => 0), count: days.map(() => 0) }));
        centre.name = c.name; // the latest spelling
        centre.net[i] += c.net;
        centre.count[i] += c.count;
      }
    });
    return { days, centres: [...centres.values()] };
  }
  return null;
}

export const sum = (list: number[], from: number, to: number) => list.slice(Math.max(0, from), to).reduce((t, n) => t + n, 0);

/** Net of each of the `n` weeks ending on day `end`, oldest first. */
export const weeksUntil = (net: number[], end: number, n: number) => Array.from({ length: n }, (_, i) => sum(net, end + 1 - 7 * (n - i), end + 1 - 7 * (n - i - 1)));

export const weekList = ({ days }: CentreDays, net: number[], end: number, n = 12) =>
  weeksUntil(net, end, n)
    .map((value, i) => ({ from: days[end + 1 - 7 * (n - i)], net: Math.round(value) }))
    .filter((w) => w.from);

export function median(list: number[]): number {
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const rupees = (n: number) => `Rs ${Math.round(n).toLocaleString('en-LK')}`;
