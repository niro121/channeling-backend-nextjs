import 'server-only';
import { prisma } from '@/lib/prisma';
import type { CenterRow, CollectionCentresData, TrendPoint } from '@/types/collection-centres';
import { money } from './altrumo';
import { allRead, change, comparison, missing, type Bucket, type Range } from './compare';
import { colomboToday, daysBetween, monthOf } from './days';
import { placeOf } from './places';
import { syncState } from './sync';

type DayFigures = { net: number; centers: { code: string }[] };

/** Net total and active centres per day or month, next to the matching days of the previous period. */
function trend(buckets: Bucket[], read: Map<string, DayFigures>): TrendPoint[] {
  const total = (list: string[]) => {
    if (!allRead(list, read)) return { net: null, centres: null };
    const figures = list.flatMap((d) => read.get(d) ?? []);
    return { net: money(figures.reduce((t, d) => t + d.net, 0)), centres: new Set(figures.flatMap((d) => d.centers.map((c) => c.code))).size };
  };
  return buckets.map(({ bucket, days, previousBucket, daysBefore, soFar }) => {
    const before = total(daysBefore);
    return { bucket, ...total(days), previousBucket, previous: before.net, previousCentres: before.centres, soFar };
  });
}

/**
 * Totals, trend and one row per centre for a range, compared with the same number of days before it,
 * or, when it is long enough to show by month, with the same dates a year earlier.
 */
export async function getCollectionCentres(range: Range): Promise<CollectionCentresData> {
  const todayRead = await prisma.collectionCenterReport.findUnique({ where: { key: colomboToday() }, select: { id: true } });
  const { wanted, monthly, bucketOf, buckets, previousFrom, previousTo } = comparison(range, todayRead !== null);
  const [days, audits, listed, sync, latest] = await Promise.all([
    prisma.collectionCenterReport.findMany({ where: { kind: 'day', OR: [{ key: { gte: previousFrom, lte: previousTo } }, { key: { gte: range.from, lte: range.to } }] }, orderBy: { key: 'asc' } }),
    prisma.collectionCenterReport.findMany({
      where: { kind: 'month', key: { gte: monthOf(range.from), lte: monthOf(range.to) } },
      select: { key: true, until: true, audit: true, auditedAt: true, differences: true },
      orderBy: { key: 'asc' }
    }),
    prisma.collectionCenter.findMany({ select: { code: true, lat: true, lng: true } }),
    syncState(),
    prisma.collectionCenterReport.findFirst({ where: { kind: 'day' }, orderBy: { readAt: 'desc' }, select: { readAt: true } })
  ]);
  const now = days.filter((d) => d.key >= range.from);
  const before = days.filter((d) => d.key < range.from);
  // A comparison against days we don't have would mislead, so there is none until they are all in.
  const comparable = before.length === daysBetween(previousFrom, previousTo).length;
  const series = trend(buckets, new Map(days.map((d) => [d.key, d])));

  const have = new Set(now.map((d) => d.key));
  const at = new Map(series.map((p, i) => [p.bucket, i]));
  const total = (list: typeof days) => ({
    count: list.reduce((t, d) => t + d.count, 0),
    hospitalFee: money(list.reduce((t, d) => t + d.hospitalFee, 0)),
    centerFee: money(list.reduce((t, d) => t + d.centerFee, 0)),
    net: money(list.reduce((t, d) => t + d.net, 0)),
    centres: new Set(list.flatMap((d) => d.centers.map((c) => c.code))).size
  });

  const own = new Map(listed.flatMap((c) => (c.code ? [[c.code.toUpperCase(), c] as const] : [])));
  const locate = (code: string, name: string): CenterRow['place'] => {
    const mine = own.get(code.toUpperCase());
    const town = placeOf(name);
    if (mine) return { name: town?.name ?? name, lat: mine.lat, lng: mine.lng, exact: true };
    return town && { ...town, exact: false };
  };
  const rows = new Map<string, CenterRow>();
  for (const day of days) {
    for (const c of day.centers) {
      let row = rows.get(c.code);
      if (!row) {
        row = { code: c.code, name: c.name, listed: own.has(c.code.toUpperCase()), place: null, count: 0, hospitalFee: 0, centerFee: 0, net: 0, previousNet: 0, change: null, lastDay: day.key, trend: series.map(() => 0) };
        rows.set(c.code, row);
      }
      row.name = c.name; // the latest spelling
      row.lastDay = day.key;
      if (day.key < range.from) {
        row.previousNet += c.net;
        continue;
      }
      row.count += c.count;
      row.hospitalFee += c.hospitalFee;
      row.centerFee += c.centerFee;
      row.net += c.net;
      row.trend[at.get(bucketOf(day.key))!] += c.net;
    }
  }
  const centres = [...rows.values()]
    .map((r) => ({
      ...r,
      place: locate(r.code, r.name),
      hospitalFee: money(r.hospitalFee),
      centerFee: money(r.centerFee),
      net: money(r.net),
      previousNet: money(r.previousNet),
      change: comparable ? change(r.net, r.previousNet) : null,
      trend: r.trend.map(money)
    }))
    .filter((r) => r.count > 0 || r.net !== 0 || comparable)
    .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));

  return {
    range: { ...range, days: wanted.length, previousFrom, previousTo },
    comparable,
    totals: total(now),
    previous: comparable ? total(before) : null,
    monthly,
    series,
    centres,
    centresListed: own.size > 0,
    missingDays: missing(wanted, have),
    audits: audits.map((m) => ({ month: m.key, until: m.until ?? '', same: m.audit === 'same', checkedAt: m.auditedAt?.toISOString() ?? null, differences: m.differences })),
    lastReadAt: latest?.readAt?.toISOString() ?? null,
    passwordDays: sync?.passwordDays ?? null
  };
}
