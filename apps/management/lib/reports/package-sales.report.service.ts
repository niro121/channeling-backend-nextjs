import 'server-only';
import { prisma } from '@/lib/prisma';
import { money } from '@/lib/collection-reports/altrumo';
import { missing, resolveRange } from '@/lib/collection-reports/compare';
import { daysBetween } from '@/lib/collection-reports/days';
import { loadPackages } from '@/lib/packages/packages.service';
import { PACKAGE_SALES_FORMATS, type PackageSalesFormat, type PackageSalesReportQuery, type PackageSalesReportResult, type PackageSalesReportRow } from '@/types/reports/package-sales';

const MAX_RECORDS = 10_000;
const refuse = (message: string): PackageSalesReportResult => ({ success: false, data: [], totalRecords: 0, message });

/** The saved day sales, newest first, exactly as they were read. */
export async function getPackageSalesReport(query: PackageSalesReportQuery): Promise<PackageSalesReportResult> {
  const range = query.dateFrom && query.dateTo ? resolveRange(query.dateFrom, query.dateTo) : null;
  if (!range) return refuse('Choose a from and to date, up to today and two years at most.');
  const format = PACKAGE_SALES_FORMATS.find((f) => f === query.format) as PackageSalesFormat | undefined;
  if (!format) return refuse('Unknown format.');

  const [days, { byName, labs }] = await Promise.all([
    prisma.packageSales.findMany({ where: { kind: 'day', key: { gte: range.from, lte: range.to } }, orderBy: { key: 'desc' } }),
    loadPackages()
  ]);
  const filtered = Boolean(query.packageName || query.wellness || query.buyer);
  const rows: PackageSalesReportRow[] = [];
  for (const day of days) {
    const base = { date: day.key, readAt: day.readAt.toISOString(), serviceCode: '', serviceName: '', lab: false };
    const packages = day.packages
      .map((p) => ({ ...p, known: byName.get(p.name) }))
      .filter(
        ({ name, known }) =>
          (!query.packageName || name === query.packageName) && (!query.wellness || String(known?.wellness ?? false) === query.wellness) && (!query.buyer || (known?.buyer ?? 'none') === query.buyer)
      );
    if (format === 'day') {
      // A day without sales is a saved record too, but says nothing about one package.
      if (!packages.length && filtered) continue;
      const sum = (of: (p: (typeof packages)[number]) => number) => packages.reduce((t, p) => t + of(p), 0);
      rows.push({
        ...base, id: day.key, packageName: '', wellness: false, buyer: null, packages: packages.filter((p) => p.sold > 0).length,
        sold: sum((p) => p.sold), credit: sum((p) => p.credit), cancelled: sum((p) => p.cancelled), income: money(sum((p) => p.income)), normalPrice: money(sum((p) => p.listValue))
      });
      continue;
    }
    for (const p of packages.sort((a, b) => b.income - a.income || a.name.localeCompare(b.name))) {
      const row = { ...base, id: `${day.key}|${p.name}`, packageName: p.name, wellness: p.known?.wellness ?? false, buyer: p.known?.buyer ?? null, packages: 1 };
      if (format === 'package') rows.push({ ...row, sold: p.sold, credit: p.credit, cancelled: p.cancelled, income: p.income, normalPrice: p.listValue });
      else for (const s of p.services) rows.push({ ...row, id: `${row.id}|${s.code}`, serviceCode: s.code, serviceName: s.name, lab: labs.has(s.code), sold: s.count, credit: 0, cancelled: 0, income: 0, normalPrice: s.amount });
    }
  }
  if (rows.length > MAX_RECORDS) return refuse(`That is ${rows.length.toLocaleString('en-US')} records; the most is ${MAX_RECORDS.toLocaleString('en-US')}. Choose fewer days or one package.`);
  const absent = missing(daysBetween(range.from, range.to), new Set(days.map((d) => d.key)));
  return { success: true, data: rows, totalRecords: rows.length, ...(absent && { notice: `${absent} ${absent === 1 ? 'day has' : 'days have'} not been read from Altrumo yet, so the totals are too low.` }) };
}
