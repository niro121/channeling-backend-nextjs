import 'server-only';
import { prisma } from '@/lib/prisma';
import type { AlertHandling, AlertLevel, AlertsData, AlertSection, AlertStatus } from '@/types/alerts';
import type { Active } from './check';
import { SECTIONS, type Section } from './sections';

/** After a call, a centre has a week to come back before its alert opens again. */
const CALLED_FOR_MS = 7 * 86_400_000;
const runKey = (section: AlertSection) => `run:${section}`;

/** Runs a section's checks: saves what is new, updates what is still there, closes what is over. False when figures are missing. */
export async function runAlerts(section: AlertSection, now = new Date()): Promise<boolean> {
  const { load, asOf, checks }: Section<Awaited<ReturnType<(typeof SECTIONS)[AlertSection]['load']>> & object> = SECTIONS[section];
  const data = await load();
  if (!data) return false;
  for (const check of checks) {
    const saved = await prisma.managementAlert.findMany({ where: { section, check: check.id } });
    const byKey = new Map(saved.map((a) => [a.key, a]));
    const active: Active = new Map(saved.filter((a) => a.status !== 'closed').map((a) => [a.subject, { since: a.since, normal: a.normal }]));
    const found = new Set<string>();
    for (const { hint, ...finding } of check.run(data, active)) {
      const key = `${section}:${check.id}:${finding.subject}:${finding.since}`;
      found.add(key);
      const old = byKey.get(key);
      const reopen = old && (old.status === 'closed' || (old.status === 'called' && now.getTime() - (old.handledAt?.getTime() ?? 0) >= CALLED_FOR_MS));
      const fresh = { ...finding, hint: hint ?? null, seenAt: now, closedAt: null, ...(reopen ? { status: 'open' } : {}) };
      await prisma.managementAlert.upsert({ where: { key }, update: fresh, create: { key, section, check: check.id, status: 'open', ...fresh } });
    }
    const over = saved.filter((a) => a.status !== 'closed' && !found.has(a.key)).map((a) => a.key);
    if (over.length) await prisma.managementAlert.updateMany({ where: { key: { in: over } }, data: { status: 'closed', closedAt: now } });
  }
  const run = { section, check: 'run', status: 'run', since: asOf(data), seenAt: now };
  await prisma.managementAlert.upsert({ where: { key: runKey(section) }, update: run, create: { key: runKey(section), subject: section, name: section, level: 'normal', text: '', ...run } });
  return true;
}

const LEVELS: AlertLevel[] = ['urgent', 'normal', 'long'];

export async function getAlerts(section: AlertSection): Promise<AlertsData> {
  const [run, saved] = await Promise.all([
    prisma.managementAlert.findUnique({ where: { key: runKey(section) }, select: { since: true } }),
    prisma.managementAlert.findMany({ where: { section, status: { in: ['open', 'called', 'known'] } } })
  ]);
  const { checks } = SECTIONS[section];
  const known = new Set(checks.map((c) => c.id));
  return {
    checkedTo: run?.since ?? null,
    checks: checks.map(({ id, title, rule, amount, reasons }) => ({ id, title, rule, amount, reasons })),
    alerts: saved
      .filter((a) => known.has(a.check))
      .sort((a, b) => LEVELS.indexOf(a.level as AlertLevel) - LEVELS.indexOf(b.level as AlertLevel) || b.perWeek - a.perWeek)
      .map((a) => ({
        id: a.id,
        check: a.check,
        subject: a.subject,
        name: a.name,
        since: a.since,
        level: a.level as AlertLevel,
        text: a.text,
        hint: a.hint,
        perWeek: a.perWeek,
        weeks: a.weeks,
        status: a.status as AlertStatus,
        reason: a.reason,
        note: a.note,
        handledBy: a.handledBy,
        handledAt: a.handledAt?.toISOString() ?? null
      }))
  };
}

/** What someone did about an alert. False when it is gone or already over. */
export async function handleAlert(id: string, section: AlertSection, { status, reason, note }: AlertHandling, by: { id: string; name: string | null }): Promise<boolean> {
  const { count } = await prisma.managementAlert.updateMany({
    where: { id, section, status: { in: ['open', 'called', 'known'] } },
    data: { status, reason, note, handledById: by.id, handledBy: by.name, handledAt: new Date() }
  });
  return count > 0;
}
