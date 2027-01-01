import 'server-only';
import { prisma } from '@/lib/prisma';
import { money, sameMoney } from '@/lib/collection-reports/altrumo';
import { addDays, colomboToday, daysBetween, firstDay, lastDay } from '@/lib/collection-reports/days';
import type { DailyReport, Session } from '@/lib/collection-reports/sync';
import { packageList, packageSales, type PackageFigures, type PackageReport } from './altrumo-packages';

const LABEL = 'packages';

/** Altrumo's package list. Packages that left it stay, marked as not listed. */
export async function readPackageList(session: Session): Promise<void> {
  const list = await session.fetch(LABEL, packageList);
  const readAt = new Date();
  for (const { name, versions } of list) {
    const data = { versions, listed: true, readAt };
    await prisma.healthPackage.upsert({ where: { name }, update: data, create: { name, ...data } });
  }
  await prisma.healthPackage.updateMany({ where: { name: { notIn: list.map((p) => p.name) }, listed: true }, data: { listed: false } });
  session.log(`[${LABEL}] list: ${list.length} packages`);
}

/** Sold packages, for the shared day by day reading and month audit in collection-reports/sync.ts. */
export function packageReports(session: Session): DailyReport {
  const read = async (from: string, to: string) => {
    const sizes = new Map((await prisma.healthPackage.findMany({ where: { listed: true }, select: { name: true, versions: true } })).map((p) => [p.name, p.versions.map((v) => v.services.length)]));
    return session.fetch(`${LABEL}] [${from}${from === to ? '' : ` to ${to}`}`, (a) => packageSales(a, from, to, sizes));
  };

  const readDay = async (day: string) => {
    const report = await read(day, day);
    const old = await prisma.packageSales.findUnique({ where: { key: day }, select: { sold: true } });
    if (old?.sold && !report.packages.length) throw new Error(`Altrumo now shows no packages for ${day}, which had some; kept the old ones`);
    const data = { ...report, kind: 'day', until: day, readAt: new Date() };
    await prisma.packageSales.upsert({ where: { key: day }, update: data, create: { key: day, ...data } });
    await rememberNames(report);
  };

  const auditMonth = async (month: string) => {
    const yesterday = addDays(colomboToday(), -1);
    const until = lastDay(month) < yesterday ? lastDay(month) : yesterday;
    const wanted = daysBetween(firstDay(month), until);
    if (!wanted.length) return;
    const compare = async (full: PackageReport) => {
      const days = await prisma.packageSales.findMany({ where: { key: { in: wanted } }, select: { packages: true } });
      return days.length === wanted.length ? packageDifferences(full, days) : null;
    };
    let full = await read(firstDay(month), until);
    let found = await compare(full);
    if (!found) return;
    if (found.length) {
      session.log(`[${LABEL}] ${month}: ${found.length} differences, reading its days again`);
      await session.readDays(wanted, undefined, reports);
      full = await read(firstDay(month), until);
      found = (await compare(full)) ?? found;
    }
    const now = new Date();
    const data = { ...full, kind: 'month', until, readAt: now, audit: found.length ? 'different' : 'same', auditedAt: now, differences: found.slice(0, 50) };
    await prisma.packageSales.upsert({ where: { key: month }, update: data, create: { key: month, ...data } });
    session.log(`[${LABEL}] ${month} audit: ${data.audit}, ${full.packages.length} packages, sold ${full.sold}, income ${full.income}`);
  };

  const reports: DailyReport = {
    label: LABEL,
    readDay,
    auditMonth,
    saved: async (days) => new Set((await prisma.packageSales.findMany({ where: { key: { in: days } }, select: { key: true } })).map((d) => d.key)),
    auditedUntil: async (month) => (await prisma.packageSales.findUnique({ where: { key: month }, select: { until: true } }))?.until ?? null
  };
  return reports;
}

/** Names that are only in the sales, because Altrumo has renamed or removed the package since. */
async function rememberNames({ packages }: PackageReport) {
  for (const { name } of packages) {
    await prisma.healthPackage.upsert({ where: { name }, update: {}, create: { name, listed: false, versions: [], readAt: new Date() } });
  }
}

/** Altrumo's full-month report against our days: every figure of every package, and of every service in it. */
export function packageDifferences(full: PackageReport, days: { packages: PackageFigures[] }[]): string[] {
  const add = (list: PackageFigures[]) => {
    const totals = new Map<string, { value: number; amounts: number }>();
    const plus = (key: string, value: number) => {
      const t = totals.get(key) ?? { value: 0, amounts: 0 };
      totals.set(key, { value: t.value + value, amounts: t.amounts + 1 });
    };
    for (const p of list) {
      for (const f of ['sold', 'credit', 'income', 'listValue', 'incomplete', 'cancelled'] as const) plus(`${p.name}: ${f}`, p[f]);
      for (const s of p.services) {
        plus(`${p.name}, ${s.code}: count`, s.count);
        plus(`${p.name}, ${s.code}: amount`, s.amount);
      }
    }
    return totals;
  };
  const theirs = add(full.packages);
  const ours = add(days.flatMap((d) => d.packages));
  return [...new Set([...theirs.keys(), ...ours.keys()])].flatMap((key) => {
    const a = theirs.get(key)?.value ?? 0;
    const b = ours.get(key) ?? { value: 0, amounts: 0 };
    return sameMoney(a, b.value, b.amounts) ? [] : [`${key}: Altrumo ${money(a)}, ours ${money(b.value)}`];
  });
}
