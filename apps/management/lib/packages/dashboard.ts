import 'server-only';
import { prisma } from '@/lib/prisma';
import { money } from '@/lib/collection-reports/altrumo';
import { allRead, comparison, missing, type Range } from '@/lib/collection-reports/compare';
import { colomboToday, daysBetween, monthOf } from '@/lib/collection-reports/days';
import { syncState } from '@/lib/collection-reports/sync';
import type { PackageRow, PackagesData, PackageService } from '@/types/packages';
import { loadPackages, type KnownPackage } from './packages.service';

/** Every package with its sales in a range, next to the previous period. */
export async function getPackages(range: Range): Promise<Omit<PackagesData, 'canEdit'>> {
  const todayRead = await prisma.packageSales.findUnique({ where: { key: colomboToday() }, select: { id: true } });
  const { wanted, monthly, bucketOf, buckets, previousFrom, previousTo } = comparison(range, todayRead !== null);
  const [days, audits, { byName, labs }, sync, latest] = await Promise.all([
    prisma.packageSales.findMany({ where: { kind: 'day', OR: [{ key: { gte: previousFrom, lte: previousTo } }, { key: { gte: range.from, lte: range.to } }] }, orderBy: { key: 'asc' } }),
    prisma.packageSales.findMany({
      where: { kind: 'month', key: { gte: monthOf(range.from), lte: monthOf(range.to) } },
      select: { key: true, until: true, audit: true, auditedAt: true, differences: true },
      orderBy: { key: 'asc' }
    }),
    loadPackages(),
    syncState(),
    prisma.packageSales.findFirst({ where: { kind: 'day' }, orderBy: { readAt: 'desc' }, select: { readAt: true } })
  ]);
  const read = new Set(days.map((d) => d.key));
  const comparable = daysBetween(previousFrom, previousTo).every((d) => read.has(d));

  const zeros = () => buckets.map(() => 0);
  const rows = new Map<string, PackageRow & { sales: Map<string, PackageService> }>();
  const start = (name: string, p?: KnownPackage) => {
    const row = {
      id: p?.id ?? null, name, listed: p?.listed ?? false, wellness: p?.wellness ?? false, focus: p?.focus === true, buyer: p?.buyer ?? null,
      sold: 0, credit: 0, cancelled: 0, income: 0, listValue: 0, previousSold: 0, previousIncome: 0, previousListValue: 0,
      trend: { sold: zeros(), income: zeros(), previousSold: zeros(), previousIncome: zeros() },
      services: [], sales: new Map<string, PackageService>()
    };
    rows.set(name, row);
    return row;
  };
  for (const p of byName.values()) if (p.listed || p.focus) start(p.name, p);

  const at = new Map(buckets.map((b, i) => [b.bucket, i]));
  const before = new Map(buckets.map((b, i) => [b.previousBucket, i]));
  for (const day of days) {
    for (const p of day.packages) {
      const row = rows.get(p.name) ?? start(p.name, byName.get(p.name));
      if (day.key < range.from) {
        const i = before.get(bucketOf(day.key));
        row.previousSold += p.sold;
        row.previousIncome += p.income;
        row.previousListValue += p.listValue;
        if (i !== undefined) {
          row.trend.previousSold[i] += p.sold;
          row.trend.previousIncome[i] += p.income;
        }
        continue;
      }
      const i = at.get(bucketOf(day.key));
      row.sold += p.sold;
      row.credit += p.credit;
      row.cancelled += p.cancelled;
      row.income += p.income;
      row.listValue += p.listValue;
      if (i !== undefined) {
        row.trend.sold[i] += p.sold;
        row.trend.income[i] += p.income;
      }
      for (const s of p.services) {
        const sum = row.sales.get(s.code) ?? { code: s.code, name: s.name, lab: labs.has(s.code), count: 0, amount: 0 };
        row.sales.set(s.code, { ...sum, count: sum.count + s.count, amount: sum.amount + s.amount });
      }
    }
  }

  const packages = [...rows.values()].map(({ sales, ...row }): PackageRow => {
    const listed = new Map((byName.get(row.name)?.versions ?? []).flatMap((v) => v.services.map((s) => [s.code, { code: s.code, name: s.name, lab: labs.has(s.code), count: 0, amount: 0 }] as const)));
    const services = [...(sales.size ? sales : listed).values()].map((s) => ({ ...s, amount: money(s.amount) }));
    return {
      ...row,
      income: money(row.income),
      listValue: money(row.listValue),
      previousIncome: money(row.previousIncome),
      previousListValue: money(row.previousListValue),
      trend: { ...row.trend, income: row.trend.income.map(money), previousIncome: row.trend.previousIncome.map(money) },
      services: services.sort((a, b) => Number(b.lab) - Number(a.lab) || b.amount - a.amount || a.name.localeCompare(b.name))
    };
  });

  return {
    range: { ...range, days: wanted.length, previousFrom, previousTo },
    comparable,
    monthly,
    series: buckets.map((b) => ({ bucket: b.bucket, read: allRead(b.days, read), previousBucket: b.previousBucket, previousRead: allRead(b.daysBefore, read), soFar: b.soFar })),
    packages: packages.sort((a, b) => b.income - a.income || b.sold - a.sold || a.name.localeCompare(b.name)),
    missingDays: missing(wanted, read),
    audits: audits.map((m) => ({ month: m.key, until: m.until, same: m.audit === 'same', checkedAt: m.auditedAt?.toISOString() ?? null, differences: m.differences })),
    lastReadAt: latest?.readAt.toISOString() ?? null,
    passwordDays: sync?.passwordDays ?? null
  };
}
