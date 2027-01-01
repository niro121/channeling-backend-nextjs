import 'server-only';
import { prisma } from '@/lib/prisma';
import { runAlerts } from '@/lib/alerts/engine';
import { altrumoConfig } from './altrumo';
import { packageReports, readPackageList } from '@/lib/packages/sync';
import { addDays, colomboHour, colomboToday, daysBetween, monthOf } from './days';
import { nightlyDone, syncState, withAltrumo, type Session } from './sync';

/**
 * Keeps the collection centre and package figures up to date: today every hour from 7am to 10pm, and each night
 * (1am to 5am) the last 7 days again, any missing days, the month audits, and then the alerts. Off unless ALTRUMO_SYNC=true.
 */
const INTERVAL_MS = 5 * 60_000;
const HOUR_MS = 3_600_000;
let started = false;
let running = false;

/** Sold packages, the same way as the centres. Their problems never hold up the centres or the alerts. */
async function packagesNightly(s: Session, today: string, night: () => boolean) {
  const packages = packageReports(s);
  await readPackageList(s);
  await s.readDays(daysBetween(addDays(today, -7), addDays(today, -1)), night, packages);
  await packages.auditMonth(monthOf(addDays(today, -1)));
  if (Number(today.slice(8)) <= 8) await packages.auditMonth(monthOf(addDays(today, -8)));
  await s.catchUp(undefined, night, packages);
}

async function tick() {
  if (running) return;
  running = true;
  try {
    const today = colomboToday();
    const hour = colomboHour();
    if (hour >= 7 && hour <= 22) {
      const doc = await prisma.collectionCenterReport.findUnique({ where: { key: today }, select: { readAt: true } });
      if (!doc?.readAt || Date.now() - doc.readAt.getTime() >= HOUR_MS) {
        await withAltrumo(async (s) => {
          await s.readDay(today);
          await packageReports(s).readDay(today);
        });
      }
    } else if (hour >= 1 && hour < 5 && (await syncState())?.nightlyOn !== today) {
      const night = () => colomboHour() < 5;
      await withAltrumo(async (s) => {
        await s.readDays(daysBetween(addDays(today, -7), addDays(today, -1)));
        await s.auditMonth(monthOf(addDays(today, -1)));
        // Corrections made early in a month can still belong to the one before.
        if (Number(today.slice(8)) <= 8) await s.auditMonth(monthOf(addDays(today, -8)));
        await s.catchUp(undefined, night);
        await packagesNightly(s, today, night).catch((error) => console.error('[packages]', error));
        await runAlerts('wellness').catch((error) => console.error('[alerts] wellness', error));
        await nightlyDone(today);
      });
    }
  } catch (error) {
    console.error('[collection centres worker]', error);
  } finally {
    running = false;
  }
}

export function startCollectionReportsWorker(): void {
  if (started || process.env.ALTRUMO_SYNC !== 'true' || !altrumoConfig() || !process.env.MANAGEMENT_DATABASE_URL) return;
  started = true;
  setTimeout(() => void tick(), 30_000);
  setInterval(() => void tick(), INTERVAL_MS).unref();
}
