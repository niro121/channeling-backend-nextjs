import 'server-only';
import { prisma } from '@/lib/prisma';
import { addMonths, colomboToday, firstDay, monthOf } from '@/lib/collection-reports/days';
import type { KpiData, KpiSheet, KpiWeekTotals } from '@/types/kpis';
import { KPI_SHEETS, type SheetPlan } from './sheets';
import type { ReadWeek } from './workbook';
import { weekBefore, weekOf, weeksOf, type Week } from './weeks';

const SHOWN = 13;

/** Replaces every saved week with what the workbook has now, all at once. */
export async function saveWeeks(weeks: ReadWeek[], file: string): Promise<void> {
  if (!weeks.length) throw new Error('The workbook has no figures');
  const readAt = new Date();
  await prisma.$transaction([
    prisma.kpiWeek.deleteMany({}),
    prisma.kpiWeek.createMany({ data: weeks.map((w) => ({ ...w, key: `${w.sheet}:${w.from}`, file, readAt })) })
  ]);
}

/** Every weekly sheet with its newest figures and what is missing. */
export async function getKpis(today = colomboToday()): Promise<KpiData> {
  const since = firstDay(addMonths(monthOf(today), -13));
  const saved = await prisma.kpiWeek.findMany({ where: { from: { gte: since } }, orderBy: { from: 'asc' } });
  const newest = saved.reduce<(typeof saved)[number] | null>((a, b) => (!a || b.readAt > a.readAt ? b : a), null);
  const open = weekOf(today);
  return {
    file: newest?.file ?? null,
    readAt: newest?.readAt.toISOString() ?? null,
    nextWeek: open,
    sheets: KPI_SHEETS.map((plan) => summary(plan, saved.filter((w) => w.sheet === plan.id), open, firstDay(addMonths(monthOf(today), -12))))
  };
}

function totals(plan: SheetPlan, week: Week, values: { field: string; value: number }[] | undefined): KpiWeekTotals {
  const add = (of: 'revenue' | 'count') => {
    const ids = plan.fields.length ? plan.fields.filter((f) => f.of === of).map((f) => f.id) : of === 'count' ? ['count'] : [];
    const found = values?.filter((v) => ids.includes(v.field)) ?? [];
    return found.length ? found.reduce((t, v) => t + v.value, 0) : null;
  };
  return { from: week.from, to: week.to, revenue: add('revenue'), count: add('count') };
}

function summary(plan: SheetPlan, saved: { from: string; to: string; values: { field: string; value: number }[] }[], open: Week, yearAgo: string): KpiSheet {
  const byStart = new Map(saved.map((w) => [w.from, w]));
  const at = (w: Week) => totals(plan, w, byStart.get(w.from)?.values);
  const last = saved.at(-1);
  const latest = last ? at(last) : null;
  const hasRevenue = plan.fields.some((f) => f.of === 'revenue');

  let weeksBehind = 0;
  for (let w = weekBefore(open); latest && w.from > latest.from; w = weekBefore(w)) weeksBehind++;

  const weeks: KpiWeekTotals[] = [];
  for (let w: Week | null = latest; w && weeks.length < SHOWN && saved.length && w.from >= saved[0].from; w = weekBefore(w)) weeks.unshift(at(w));

  return {
    id: plan.id,
    name: plan.name,
    enter: plan.enter,
    unit: plan.unit,
    hasRevenue,
    weeks,
    latest,
    month: latest && monthSoFar(latest, at),
    weeksBehind,
    revenueMissing: hasRevenue ? saved.filter((w) => w.from >= yearAgo && at(w).revenue === null).map((w) => w.from) : []
  };
}

function monthSoFar(latest: KpiWeekTotals, at: (w: Week) => KpiWeekTotals): KpiSheet['month'] {
  const month = monthOf(latest.from);
  const now = weeksOf(month).filter((w) => w.from <= latest.from).map(at);
  const before = weeksOf(addMonths(month, -1)).slice(0, now.length).map(at);
  const add = (list: KpiWeekTotals[], of: 'revenue' | 'count') => (list.every((w) => w[of] === null) ? null : list.reduce((t, w) => t + (w[of] ?? 0), 0));
  // A total with a week missing would look like a fall, so nothing is compared then.
  const change = (of: 'revenue' | 'count') => {
    const [a, b] = [add(now, of), add(before, of)];
    return before.length === now.length && [...now, ...before].every((w) => w[of] !== null) && a !== null && b ? (a - b) / b : null;
  };
  return { month, revenue: add(now, 'revenue'), count: add(now, 'count'), revenueChange: change('revenue'), countChange: change('count') };
}
