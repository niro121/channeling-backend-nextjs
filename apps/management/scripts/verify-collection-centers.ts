/**
 * Checks the collection centre reader against a made-up Altrumo. Wipes its database, so it only runs on a
 * local one whose name contains "centers_test".
 *   MANAGEMENT_DATABASE_URL=mongodb://127.0.0.1:27099/centers_test?replicaSet=rs0 \
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/verify-collection-centers.ts
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { prisma } from '../lib/prisma';
import { Altrumo, LoginRefusedError, parseReport, type Report } from '../lib/collection-reports/altrumo';
import { addDays, addMonths, colomboToday, daysBetween, firstDay, isDay, lastDay, monthOf } from '../lib/collection-reports/days';
import { getCollectionCentres } from '../lib/collection-reports/dashboard';
import { placeOf } from '../lib/collection-reports/places';
import { withAltrumo } from '../lib/collection-reports/sync';

const uri = new URL(process.env.MANAGEMENT_DATABASE_URL ?? '');
if (uri.hostname !== '127.0.0.1' || !uri.pathname.includes('centers_test')) throw new Error('Refusing to run: use a local centers_test database');

let n = 0;
async function check(name: string, fn: () => unknown) {
  await fn();
  console.log(`ok ${++n}  ${name}`);
}

const tr = (cells: string[]) => `<tr>${cells.map((c) => `<td class="x">\n<div>${c}</div></td>`).join('')}</tr>`;
const HEAD = ['S.No', 'CC Code', 'CC Name', 'Count', 'Hos Fee', 'CC Fee', 'Staff', 'Net Total'];
const page = (from: string, to: string, rows: string[][], head = HEAD) =>
  `Collection Center Wise Summary Report<table>${tr(['From Date', ':', from])}${tr(['To Date', ':', to])}${tr(head)}${rows.map(tr).join('')}</table>`;
const A = ['1', 'RCC1', 'Lab &amp; Co', '2', '1,000.50', '99.50', '0.00', '1,100.00'];
const B = ['2', 'RCC2', 'Staff centre', '1', '500.00', '', '20.00', '520.00'];
const TOTAL = ['', '', '', '3', '1,500.50', '99.50', '20.00', '1,620.00'];
const parse = (rows: string[][], head?: string[]) => parseReport(page('01/12/2026', '01/12/2026', rows, head), '2026-12-01', '2026-12-01');

async function main() {
  await prisma.$runCommandRaw({ dropDatabase: 1 });
  await prisma.$runCommandRaw({ createIndexes: 'CollectionCenterReport', indexes: [{ key: { key: 1 }, name: 'key', unique: true }] });

  await check('reads centres, commas, blanks and names; leaves Staff out', () => {
    const r = parse([A, B, TOTAL]);
    assert.deepEqual(r.centers[0], { code: 'RCC1', name: 'Lab & Co', count: 2, hospitalFee: 1000.5, centerFee: 99.5, net: 1100 });
    assert.deepEqual([r.count, r.hospitalFee, r.centerFee, r.net], [3, 1500.5, 99.5, 1620]);
    assert.ok(!('staff' in r.centers[1]));
  });
  await check('a day with nothing is empty, not an error', () => assert.equal(parse([]).centers.length, 0));
  await check('refuses a wrong total, a missing total, a repeated centre, a missing row and other text', () => {
    assert.throws(() => parse([A, B, [...TOTAL.slice(0, 7), '1,621.00']]), /add up/);
    assert.throws(() => parse([A, B]), /add up/);
    assert.throws(() => parse([A, ['2', ...A.slice(1)], ['', '', '', '4', '2,001.00', '199.00', '0.00', '2,200.00']]), /twice/);
    assert.throws(() => parse([B, TOTAL]), /order/);
    assert.throws(() => parse([['1', 'RCC1', 'x', 'many', '1', '1', '0', '2']]), /not a number/);
  });
  await check('allows only cent rounding in the total', () => {
    assert.equal(parse([A, B, [...TOTAL.slice(0, 7), '1,620.01']]).net, 1620);
    assert.throws(() => parse([A, B, [...TOTAL.slice(0, 7), '1,620.05']]), /add up/);
    assert.throws(() => parse([A, B, ['', '', '', '4', ...TOTAL.slice(4)]]), /add up/);
  });
  await check('refuses other dates, changed columns and other pages', () => {
    assert.throws(() => parseReport(page('02/12/2026', '02/12/2026', []), '2026-12-01', '2026-12-01'), /other dates/);
    assert.throws(() => parse([A], [...HEAD.slice(0, 6), 'Tax', 'Net Total']), /columns/);
    assert.throws(() => parseReport('<html>Login</html>', '2026-12-01', '2026-12-01'), /other than/);
  });
  await check('days and months', () => {
    assert.equal(lastDay('2028-02'), '2028-02-29');
    assert.equal(addMonths('2026-01', -13), '2024-12');
    assert.equal(daysBetween('2026-12-30', '2027-01-02').length, 4);
    assert.ok(!isDay('2026-02-30') && isDay('2026-02-28'));
  });

  await check('finds the town, not just the route', () => {
    const town = (name: string) => placeOf(name)?.name;
    assert.equal(town('Ambalangoda - Karapitiya Medical Center Ampegama'), 'Ampegama');
    assert.equal(town('Balapitiya - Hikkaduwa-Medi care lab'), 'Hikkaduwa');
    assert.equal(town('Neluwa - Neluwa Hiniduma Medical Services Tawalama'), 'Thawalama');
    assert.equal(town('AKURESSA - Dakshina Medi Lab'), 'Akuressa');
    assert.equal(town('Welligama - Welipitiya Collecting Center'), 'Welipitiya');
    assert.equal(town('Collection Centre Discount'), undefined);
    assert.equal(town('Weligama - Metrocayre Medical Center - Pinnaduwa'), undefined); // not certain: no guess
  });

  // A made-up Altrumo: each finished day of last month has one centre with a count of 1.
  const month = addMonths(monthOf(colomboToday()), -1);
  const one = (count: number): Report => ({ centers: count ? [{ code: 'RCC1', name: 'A', count, hospitalFee: count * 0.1, centerFee: 0, net: count * 0.1 }] : [], count, hospitalFee: count * 0.1, centerFee: 0, net: count * 0.1 });
  let extra = 0;
  let late: Record<string, number> = {};
  let fail = 0;
  let signIns = 0;
  const calls: string[] = [];
  const fake = {
    passwordDays: 12, birt: async () => assert.fail('not a package report'),
    signIn: async () => void signIns++,
    signOut: async () => undefined,
    report: async (from: string, to: string) => {
      calls.push(`${from}/${to}`);
      if (fail-- > 0) throw new Error('timeout');
      return one(daysBetween(from, to).reduce((t, d) => t + (late[d] ?? 1), 0) + (from === to ? 0 : extra));
    }
  };
  const quiet = () => undefined;
  const run = (work: Parameters<typeof withAltrumo>[0]) => withAltrumo(work, quiet, fake);
  const doc = (key: string) => prisma.collectionCenterReport.findUnique({ where: { key } });
  const days = () => prisma.collectionCenterReport.count({ where: { kind: 'day' } });

  await check('imports a month and its audit says same', async () => {
    assert.equal(await run((s) => s.catchUp(1)), true);
    const m = await doc(month);
    assert.equal(m?.audit, 'same');
    assert.equal(m?.count, daysBetween(firstDay(month), lastDay(month)).length);
  });
  await check('running again reads nothing and adds nothing', async () => {
    const before = [await days(), calls.length];
    await run((s) => s.catchUp(1));
    assert.deepEqual([await days(), calls.length], before);
  });
  await check('reading a day again replaces it', async () => {
    const before = await days();
    late = { [firstDay(month)]: 5 };
    await run((s) => s.readDay(firstDay(month)));
    assert.equal(await days(), before);
    assert.equal((await doc(firstDay(month)))?.count, 5);
  });
  await check('a late correction is picked up by the audit, which reads the days again', async () => {
    late = { [addDays(firstDay(month), 3)]: 9 };
    await run(async (s) => void assert.equal(await s.auditMonth(month), 'same'));
    assert.equal((await doc(addDays(firstDay(month), 3)))?.count, 9);
  });
  await check('a real difference is reported per centre', async () => {
    extra = 2;
    await run(async (s) => void assert.equal(await s.auditMonth(month), 'different'));
    assert.ok((await doc(month))?.differences.some((d) => d.startsWith('RCC1 count')));
    extra = 0;
  });
  await check('an empty answer never replaces figures', async () => {
    late = { [firstDay(month)]: 0 };
    await assert.rejects(run((s) => s.readDay(firstDay(month))), /kept the old/);
    assert.ok((await doc(firstDay(month)))!.count > 0);
    late = {};
  });
  await check('tries a slow report again, and gives up after three', async () => {
    fail = 2;
    await run((s) => s.readDay(firstDay(month)));
    fail = 3;
    await assert.rejects(run((s) => s.readDay(firstDay(month))), /timeout/);
    fail = 0;
    assert.equal((await doc('sync'))?.lastError, 'timeout');
  });
  await check('one bad day is skipped, three in a row stop', async () => {
    const [a, b, c, d] = daysBetween(firstDay(month), addDays(firstDay(month), 3));
    const bad = (days: string[]) => ({ ...fake, report: async (from: string, to: string) => (days.includes(from) ? Promise.reject(new Error('bad')) : fake.report(from, to)) });
    const seen = calls.length;
    await withAltrumo((s) => s.readDays([a, b, c]), quiet, bad([b]));
    assert.equal(calls.length, seen + 2);
    await assert.rejects(withAltrumo((s) => s.readDays([a, b, c, d]), quiet, bad([a, b, c])), /bad/);
  });
  await check('only one reader at a time', async () => {
    await run(async () => void assert.equal(await run(async () => assert.fail('second reader ran')), false));
    assert.equal(await run(async () => undefined), true);
  });
  await check('one refused sign-in stops every further try', async () => {
    const refused = { ...fake, signIn: async () => { signIns++; throw new LoginRefusedError('no'); } };
    const before = signIns;
    await assert.rejects(withAltrumo(async () => undefined, quiet, refused), /no/);
    assert.equal(await withAltrumo(async () => undefined, quiet, refused), false);
    assert.equal(signIns, before + 1);
  });
  await check('the real client: cookies, both sign-in steps, report, sign-out, wrong password', async () => {
    const seen: string[] = [];
    const web = createServer((req, res) => {
      const at = req.url!.split('?')[0];
      let body = '';
      req.on('data', (c) => (body += c)).on('end', () => {
        seen.push(`${req.method} ${at}`);
        if (at === '/his/') return void res.setHeader('Set-Cookie', 'JSESSIONID=abc; Path=/').end('start');
        assert.match(req.headers.cookie ?? '', /JSESSIONID=abc/);
        if (at === '/his/df/loginuser') return void res.writeHead(302, { Location: '../pass' }).end();
        if (at === '/his/pass') return void res.end('<input name="j_password">');
        if (at === '/his/j_spring_security_check') return void res.end(body === 'j_password=good%26one' ? 'spring/logout Password <b>expires in 20 days</b>' : 'try again');
        if (at === '/his/birtreports') return void res.end(page('01/12/2026', '01/12/2026', [A, B, TOTAL]));
        res.end('bye');
      });
    });
    await new Promise<void>((r) => web.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}/his`;
    const good = new Altrumo({ url, username: 'u', password: 'good&one' });
    await good.signIn();
    assert.equal(good.passwordDays, 20);
    assert.equal((await good.report('2026-12-01', '2026-12-01')).count, 3);
    await good.signOut();
    assert.ok(seen.includes('GET /his/spring/logout'));
    await assert.rejects(new Altrumo({ url, username: 'u', password: 'bad' }).signIn(), LoginRefusedError);
    web.closeAllConnections();
    web.close();
  });
  await check('the previous period: days just before, or a year earlier by month', async () => {
    const today = colomboToday();
    const start = addDays(today, -800);
    const net = (day: string) => 1000 + daysBetween(start, day).length;
    const sum = (from: string, to: string) => daysBetween(from, to).reduce((t, d) => t + net(d), 0);
    await prisma.collectionCenterReport.deleteMany({ where: { kind: 'day' } });
    await prisma.collectionCenterReport.createMany({ data: daysBetween(start, today).map((key) => ({ key, kind: 'day', until: key, centers: ['every', `on ${key.slice(-1)}`].map((code) => ({ code, name: code, count: 1, hospitalFee: 0, centerFee: 0, net: 0 })), net: net(key) })) });

    const week = await getCollectionCentres({ from: addDays(today, -6), to: today });
    assert.equal(week.series.length, 7);
    for (const p of week.series) {
      assert.deepEqual([p.net, p.previousBucket, p.previous], [net(p.bucket), addDays(p.bucket, -7), net(addDays(p.bucket, -7))]);
    }
    assert.ok(week.series.every((p) => p.centres === 2 && p.previousCentres === 2));
    assert.equal(week.previous?.net, sum(addDays(today, -13), addDays(today, -7)));

    await prisma.collectionCenterReport.delete({ where: { key: today } });
    const morning = await getCollectionCentres({ from: addDays(today, -6), to: today });
    assert.deepEqual([morning.series.length, morning.range.previousFrom, morning.range.previousTo], [6, addDays(today, -12), addDays(today, -7)]);
    assert.equal(morning.previous?.net, sum(addDays(today, -12), addDays(today, -7)));
    await prisma.collectionCenterReport.create({ data: { key: today, kind: 'day', until: today, centers: [], net: net(today) } });

    const from = firstDay(addMonths(monthOf(today), -11));
    const year = await getCollectionCentres({ from, to: today });
    assert.equal(year.series.length, 12);
    assert.equal(year.range.previousFrom, firstDay(addMonths(monthOf(today), -23)));
    for (const p of year.series) assert.equal(p.previousBucket, addMonths(p.bucket, -12));
    // One centre every day and ten that take turns: each counted once in a month.
    assert.deepEqual([year.series[0].centres, year.series[0].previousCentres], [11, 11]);
    assert.equal(year.series[0].previous, sum(year.range.previousFrom, lastDay(monthOf(year.range.previousFrom))));
    assert.equal(year.previous?.net, sum(year.range.previousFrom, year.range.previousTo));
    assert.equal(year.series.reduce((t, p) => t + p.previous!, 0), year.previous?.net);

    await prisma.collectionCenterReport.delete({ where: { key: addDays(year.range.previousFrom, 3) } });
    const gap = await getCollectionCentres({ from, to: today });
    assert.deepEqual([gap.series[0].previous, gap.comparable, gap.previous], [null, false, null]);
    assert.notEqual(gap.series[1].previous, null);
  });
  console.log(`\nAll ${n} checks passed`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
