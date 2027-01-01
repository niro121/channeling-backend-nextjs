/**
 * Checks the alert rules and how alerts open, close and are handled, on made-up centres. Wipes its
 * database, so it only runs on a local one whose name contains "alerts_test" (run `prisma db push` on it first).
 *   MANAGEMENT_DATABASE_URL=mongodb://127.0.0.1:27099/alerts_test?replicaSet=rs0 \
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/verify-alerts.ts
 */
import assert from 'node:assert/strict';
import { prisma } from '../lib/prisma';
import { loadCentreDays, type Centre, type CentreDays } from '../lib/alerts/centre-days';
import { goneQuiet } from '../lib/alerts/checks/gone-quiet';
import { sharpDrop } from '../lib/alerts/checks/sharp-drop';
import { unusualJump } from '../lib/alerts/checks/unusual-jump';
import { getAlerts, handleAlert, runAlerts } from '../lib/alerts/engine';
import { addDays, colomboToday, daysBetween } from '../lib/collection-reports/days';

const uri = new URL(process.env.MANAGEMENT_DATABASE_URL ?? '');
if (uri.hostname !== '127.0.0.1' || !uri.pathname.includes('alerts_test')) throw new Error('Refusing to run: use a local alerts_test database');

let n = 0;
async function check(name: string, fn: () => unknown) {
  await fn();
  console.log(`ok ${++n}  ${name}`);
}

const DAYS = 140;
const today = colomboToday();
const days = daysBetween(addDays(today, -DAYS), addDays(today, -1));
/** `ago` is 1 for yesterday. Two samples and Rs 3,000 a day unless `net` says otherwise; 0 is a day without samples. */
const centre = (code: string, net: (ago: number) => number, name = code): Centre => {
  const list = days.map((_, i) => net(DAYS - i));
  return { code, name, net: list, count: list.map((v) => (v ? 2 : 0)) };
};
const data = (...centres: Centre[]): CentreDays => ({ days, centres });
const none = new Map();
const usual = 3000;

async function store(...centres: Centre[]) {
  await prisma.collectionCenterReport.deleteMany();
  await prisma.collectionCenterReport.createMany({
    data: days.map((key, i) => ({
      key,
      kind: 'day',
      centers: centres.filter((c) => c.count[i]).map((c) => ({ code: c.code, name: c.name, count: c.count[i], hospitalFee: 0, centerFee: 0, net: c.net[i] }))
    }))
  });
}

async function main() {
  await check('gone quiet: from the 7th day, urgent from the 14th, long after 60', () => {
    const quiet = (d: number) => goneQuiet.run(data(centre('A', (ago) => (ago <= d ? 0 : usual))), none)[0];
    assert.equal(quiet(6), undefined);
    assert.deepEqual([quiet(7).level, quiet(7).since, quiet(7).normal], ['normal', addDays(today, -7), 21_000]);
    assert.equal(quiet(14).level, 'urgent');
    assert.equal(quiet(60).level, 'urgent');
    assert.equal(quiet(61).level, 'long');
  });
  await check('gone quiet: only centres that sent on 16 of 56 days', () => {
    const sent = (every: number, extra: number) => goneQuiet.run(data(centre('A', (ago) => (ago > 7 && (ago - 8) % every < extra ? usual : 0))), none).length;
    assert.equal(sent(7, 2), 1); // 2 days a week: 16 of 56
    assert.equal(sent(4, 1), 0); // 14 of 56
  });
  await check('gone quiet: a cancelled bill with no samples does not count as sending', () => {
    const c = centre('A', (ago) => (ago <= 10 ? 0 : usual));
    c.net[days.length - 3] = -500;
    assert.equal(goneQuiet.run(data(c), none)[0].since, addDays(today, -10));
  });
  await check('gone quiet: suggests a new code in the same town, and only that', () => {
    const old = centre('OLD', (ago) => (ago <= 30 ? 0 : usual), 'Galle - Old Lab');
    const hint = (other: Centre) => goneQuiet.run(data(old, other), none).find((f) => f.subject === 'OLD')!.hint;
    assert.match(hint(centre('NEW', (ago) => (ago <= 26 ? usual : 0), 'Galle - New Lab'))!, /New Lab \(NEW\)/);
    assert.equal(hint(centre('NEW', (ago) => (ago <= 26 ? usual : 0), 'Matara - New Lab')), undefined);
    assert.equal(hint(centre('NEW', () => usual, 'Galle - New Lab')), undefined);
  });
  await check('sharp drop: 3 weeks under half, not 2, and not small or quiet centres', () => {
    const drop = (d: number, low: number, normal = usual) => sharpDrop.run(data(centre('A', (ago) => (ago <= d ? low : normal))), none);
    assert.equal(drop(21, 1000).length, 1);
    assert.equal(drop(14, 1000).length, 0);
    assert.equal(drop(21, 1600).length, 0);
    assert.equal(drop(21, 100, 1000).length, 0);
    assert.equal(drop(21, 0).length, 0);
    assert.deepEqual([drop(21, 1000)[0].since, drop(21, 1000)[0].perWeek], [addDays(today, -21), 14_000]);
  });
  await check('sharp drop: once reported it stays until the centre is back', () => {
    const active = new Map([['A', { since: '2026-01-01', normal: 21_000 }]]);
    const run = (low: number) => sharpDrop.run(data(centre('A', (ago) => (ago <= 90 ? low : usual))), active);
    assert.equal(run(1000)[0].since, '2026-01-01');
    assert.equal(run(2000).length, 0);
  });
  await check('unusual jump: one big day is a jump, and never a drop afterwards', () => {
    const c = centre('A', (ago) => (ago === 20 ? 250_000 : usual));
    const [jump] = unusualJump.run(data(c), none);
    assert.deepEqual([jump.since, jump.normal], [addDays(today, -20), 21_000]);
    assert.equal(sharpDrop.run(data(c), none).length, 0);
    assert.equal(unusualJump.run(data(centre('A', (ago) => (ago === 20 ? 60_000 : usual))), none).length, 0);
    assert.equal(unusualJump.run(data(centre('A', (ago) => (ago === 60 ? 250_000 : usual))), none).length, 0);
  });

  await prisma.managementAlert.deleteMany();
  const quietA = centre('A', (ago) => (ago <= 8 ? 0 : usual));
  const fine = centre('B', () => usual);
  const me = { id: 'u1', name: 'Test Person' };
  const list = async () => (await getAlerts('wellness')).alerts;
  await check('a missing day means no answer, not a silent centre', async () => {
    await store(quietA, fine);
    await prisma.collectionCenterReport.deleteMany({ where: { key: { in: [5, 12, 40].map((d) => addDays(today, -d)) } } });
    assert.equal(await loadCentreDays(), null);
    assert.equal(await runAlerts('wellness'), false);
    assert.deepEqual(await getAlerts('wellness').then((a) => [a.checkedTo, a.alerts.length]), [null, 0]);
  });
  await check('running again keeps one alert and what was done about it', async () => {
    await store(quietA, fine);
    await runAlerts('wellness');
    const [alert] = await list();
    assert.equal(await handleAlert(alert.id, 'wellness', { status: 'known', reason: 'Holiday', note: 'Back on Monday' }, me), true);
    await runAlerts('wellness');
    const after = await list();
    assert.equal(after.length, 1);
    assert.deepEqual([after[0].id, after[0].status, after[0].reason, after[0].note, after[0].handledBy], [alert.id, 'known', 'Holiday', 'Back on Monday', 'Test Person']);
  });
  await check('called: opens again after a week if nothing came', async () => {
    const [alert] = await list();
    await handleAlert(alert.id, 'wellness', { status: 'called', reason: null, note: null }, me);
    await runAlerts('wellness', new Date(Date.now() + 6 * 86_400_000));
    assert.equal((await list())[0].status, 'called');
    await runAlerts('wellness', new Date(Date.now() + 7 * 86_400_000 + 1000));
    assert.equal((await list())[0].status, 'open');
  });
  await check('closes when samples return, and a closed alert cannot be changed', async () => {
    const [alert] = await list();
    await store(centre('A', (ago) => (ago <= 8 && ago > 1 ? 0 : usual)), fine);
    await runAlerts('wellness');
    assert.deepEqual(await list(), []);
    assert.equal(await handleAlert(alert.id, 'wellness', { status: 'called', reason: null, note: null }, me), false);
  });
  console.log(`\nAll ${n} checks passed`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
