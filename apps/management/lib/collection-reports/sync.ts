import 'server-only';
import { prisma } from '@/lib/prisma';
import { Altrumo, altrumoConfig, LoginRefusedError, money, sameMoney, type Report } from './altrumo';
import { addDays, addMonths, colomboToday, daysBetween, firstDay, lastDay, monthOf } from './days';

export const MONTHS_BACK = 24;
const LOCK_MS = 10 * 60_000;
/** After a refused sign-in, wait a day: more tries could lock the Altrumo account. */
const REFUSED_WAIT_MS = 24 * 3_600_000;
const SYNC = 'sync';

type Reader = Pick<Altrumo, 'signIn' | 'signOut' | 'report' | 'birt' | 'passwordDays'>;
type Log = (message: string) => void;

const setSync = (data: Parameters<typeof prisma.collectionCenterReport.update>[0]['data']) =>
  prisma.collectionCenterReport.update({ where: { key: SYNC }, data });

/**
 * Runs `work` signed in to Altrumo. Only one server at a time; false when another has it, or sign-in
 * was refused in the last day.
 */
export async function withAltrumo(work: (s: Session) => Promise<void>, log: Log = console.log, reader?: Reader): Promise<boolean> {
  const config = altrumoConfig();
  const altrumo = reader ?? (config ? new Altrumo(config) : null);
  if (!altrumo) throw new Error('ALTRUMO_URL, ALTRUMO_USERNAME and ALTRUMO_PASSWORD are not set');
  const epoch = new Date(0);
  await prisma.collectionCenterReport
    .upsert({ where: { key: SYNC }, update: {}, create: { key: SYNC, kind: SYNC, lockUntil: epoch, loginRefusedAt: epoch } })
    .catch((e: { code?: string }) => {
      if (e.code !== 'P2002') throw e; // another server made it first
    });
  const mine = new Date(Date.now() + LOCK_MS);
  const claimed = await prisma.collectionCenterReport.updateMany({
    where: { key: SYNC, lockUntil: { lt: new Date() }, loginRefusedAt: { lt: new Date(Date.now() - REFUSED_WAIT_MS) } },
    data: { lockUntil: mine }
  });
  if (!claimed.count) return false;
  const session = new Session(altrumo, log, mine);
  try {
    await altrumo.signIn();
    await setSync({ passwordDays: altrumo.passwordDays, lastError: null });
    await work(session);
  } catch (error) {
    await setSync({
      lastError: String(error instanceof Error ? error.message : error).slice(0, 300),
      ...(error instanceof LoginRefusedError ? { loginRefusedAt: new Date() } : {})
    });
    throw error;
  } finally {
    await altrumo.signOut();
    await session.release();
  }
  return true;
}

class LostLockError extends Error {}

/** A report kept day by day and checked month by month. */
export type DailyReport = {
  label: string;
  readDay(day: string): Promise<void>;
  auditMonth(month: string): Promise<unknown>;
  /** Which of these days are already saved */
  saved(days: string[]): Promise<Set<string>>;
  /** Last day of the month that was audited, if it was */
  auditedUntil(month: string): Promise<string | null>;
};

export class Session {
  readonly centres: DailyReport = {
    label: 'collection centres',
    readDay: (day) => this.readDay(day),
    auditMonth: (month) => this.auditMonth(month),
    saved: async (days) => new Set((await prisma.collectionCenterReport.findMany({ where: { key: { in: days } }, select: { key: true } })).map((d) => d.key)),
    auditedUntil: async (month) => (await prisma.collectionCenterReport.findUnique({ where: { key: month }, select: { until: true } }))?.until ?? null
  };

  constructor(
    private readonly altrumo: Reader,
    readonly log: Log,
    private lock: Date
  ) {}

  /** Keeps the claim while working; stops if another server has taken over. */
  private async extend() {
    const next = new Date(Date.now() + LOCK_MS);
    const { count } = await prisma.collectionCenterReport.updateMany({ where: { key: SYNC, lockUntil: this.lock }, data: { lockUntil: next } });
    if (!count) throw new LostLockError('Another server took over reading Altrumo');
    this.lock = next;
  }

  async release() {
    await prisma.collectionCenterReport.updateMany({ where: { key: SYNC, lockUntil: this.lock }, data: { lockUntil: new Date(0) } });
  }

  /** Altrumo is slow and sometimes doesn't answer: up to three tries, signing in again between them. */
  async fetch<T>(label: string, get: (altrumo: Reader) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      await this.extend();
      try {
        return await get(this.altrumo);
      } catch (error) {
        if (attempt === 3) throw error;
        this.log(`[${label}]: ${(error as Error).message}, trying again`);
        await this.altrumo.signOut();
        await this.altrumo.signIn();
      }
    }
  }

  private read(from: string, to: string): Promise<Report> {
    return this.fetch(`collection centres] [${from}${from === to ? '' : ` to ${to}`}`, (a) => a.report(from, to));
  }

  async readDay(day: string): Promise<void> {
    const report = await this.read(day, day);
    const old = await prisma.collectionCenterReport.findUnique({ where: { key: day }, select: { count: true } });
    if (old?.count && !report.centers.length) throw new Error(`Altrumo now shows nothing for ${day}, which had figures; kept the old ones`);
    const data = { ...report, kind: 'day', until: day, readAt: new Date() };
    await prisma.collectionCenterReport.upsert({ where: { key: day }, update: data, create: { key: day, ...data } });
  }

  /** Reads several days. One bad day is logged and left as it was; three in a row means something is wrong. */
  async readDays(days: string[], mayContinue: () => boolean = () => true, report: DailyReport = this.centres): Promise<void> {
    let failed = 0;
    for (const day of days) {
      if (!mayContinue()) return;
      try {
        await report.readDay(day);
        failed = 0;
      } catch (error) {
        if (error instanceof LoginRefusedError || error instanceof LostLockError || ++failed === 3) throw error;
        this.log(`[${report.label}] skipped ${day}: ${(error as Error).message}`);
      }
    }
  }

  /** Compares Altrumo's full-month report with our days, centre by centre. Finished days only. */
  async auditMonth(month: string): Promise<'same' | 'different' | 'incomplete'> {
    const yesterday = addDays(colomboToday(), -1);
    const until = lastDay(month) < yesterday ? lastDay(month) : yesterday;
    const wanted = daysBetween(firstDay(month), until);
    if (!wanted.length) return 'incomplete';
    const compare = async (full: Report) => {
      const days = await prisma.collectionCenterReport.findMany({ where: { kind: 'day', key: { in: wanted } } });
      return days.length === wanted.length ? differences(full, days) : null;
    };
    let full = await this.read(firstDay(month), until);
    let found = await compare(full);
    if (!found) return 'incomplete';
    if (found.length) {
      // Altrumo figures can be corrected later, so read the days once more before calling it a difference.
      this.log(`[collection centres] ${month}: ${found.length} differences, reading its days again`);
      await this.readDays(wanted);
      full = await this.read(firstDay(month), until);
      found = (await compare(full)) ?? found;
    }
    const audit = found.length ? 'different' : 'same';
    const now = new Date();
    const data = { ...full, kind: 'month', until, readAt: now, audit, auditedAt: now, differences: found.slice(0, 50) };
    await prisma.collectionCenterReport.upsert({ where: { key: month }, update: data, create: { key: month, ...data } });
    this.log(`[collection centres] ${month} audit: ${audit}, ${full.centers.length} centres, count ${full.count}, net ${full.net}`);
    return audit;
  }

  /** Reads missing days month by month, newest first, and audits each month once it is complete. */
  async catchUp(months = MONTHS_BACK, mayContinue: () => boolean = () => true, report: DailyReport = this.centres): Promise<void> {
    const today = colomboToday();
    for (let i = 0; i <= months; i++) {
      const month = addMonths(monthOf(today), -i);
      const until = lastDay(month) < today ? lastDay(month) : addDays(today, -1);
      const wanted = daysBetween(firstDay(month), until);
      const have = await report.saved(wanted);
      await this.readDays(wanted.filter((d) => !have.has(d)), mayContinue, report);
      if (wanted.length && (await report.auditedUntil(month)) !== until) {
        if (!mayContinue()) return;
        await report.auditMonth(month);
      }
    }
  }
}

type Totals = Pick<Report, 'count' | 'hospitalFee' | 'centerFee' | 'net'>;
const FIELDS = { count: 'count', hospitalFee: 'hospital fee', centerFee: 'centre fee', net: 'net' } as const;

export function differences(full: Report, days: Pick<Report, 'centers'>[]): string[] {
  const ours = new Map<string, Totals>();
  const amounts = new Map<string, number>();
  const add = (key: string, c: Totals) => {
    amounts.set(key, (amounts.get(key) ?? 0) + 1);
    const t = ours.get(key) ?? { count: 0, hospitalFee: 0, centerFee: 0, net: 0 };
    ours.set(key, { count: t.count + c.count, hospitalFee: t.hospitalFee + c.hospitalFee, centerFee: t.centerFee + c.centerFee, net: t.net + c.net });
  };
  for (const c of days.flatMap((d) => d.centers)) {
    add(c.code, c);
    add('All centres', c);
  }
  const theirs = new Map<string, Totals>([['All centres', full], ...full.centers.map((c) => [c.code, c] as const)]);
  const found: string[] = [];
  const none: Totals = { count: 0, hospitalFee: 0, centerFee: 0, net: 0 };
  for (const key of new Set([...theirs.keys(), ...ours.keys()])) {
    const a = theirs.get(key) ?? none;
    const b = ours.get(key) ?? none;
    for (const f of Object.keys(FIELDS) as (keyof Totals)[]) {
      const same = f === 'count' ? a[f] === b[f] : sameMoney(a[f], b[f], (amounts.get(key) ?? 0) + (key === 'All centres' ? full.centers.length : 0));
      if (!same) found.push(`${key} ${FIELDS[f]}: Altrumo ${money(a[f])}, ours ${money(b[f])}`);
    }
  }
  return found;
}

export const nightlyDone = (today: string) => setSync({ nightlyOn: today });
export const syncState = () => prisma.collectionCenterReport.findUnique({ where: { key: SYNC } });
