/**
 * Checks the package reader against a made-up Altrumo. Wipes its database, so it only runs on a local one
 * whose name contains "packages_test" (run `prisma db push` on it first).
 *   MANAGEMENT_DATABASE_URL=mongodb://127.0.0.1:27099/packages_test?replicaSet=rs0 \
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/verify-packages.ts
 */
import assert from 'node:assert/strict';
import { prisma } from '../lib/prisma';
import { addDays, colomboToday, daysBetween, firstDay, monthOf } from '../lib/collection-reports/days';
import { withAltrumo } from '../lib/collection-reports/sync';
import { parsePackageList, parsePackageSales, type PackageReport } from '../lib/packages/altrumo-packages';
import { getPackages } from '../lib/packages/dashboard';
import { groupOf, isLab } from '../lib/packages/groups';
import { getPackage, listPackages, setPackageFocus, updatePackage } from '../lib/packages/packages.service';
import { getPackageSalesReport } from '../lib/reports/package-sales.report.service';
import { toCsv } from '../lib/csv';
import { packageDifferences, packageReports, readPackageList } from '../lib/packages/sync';

const uri = new URL(process.env.MANAGEMENT_DATABASE_URL ?? '');
if (uri.hostname !== '127.0.0.1' || !uri.pathname.includes('packages_test')) throw new Error('Refusing to run: use a local packages_test database');

let n = 0;
async function check(name: string, fn: () => unknown) {
  await fn();
  console.log(`ok ${++n}  ${name}`);
}

const HEAD = 'MRN|Patient Name|Invoice No.|Invoice Amount|Invoice Date|Approved Date|Service Code|Service Name|Service Order Date|Package Name|Package Order Date|Service Processed Date|Quantity|Unit Rate|Professional fee|Total Amount|Admission Date|Discharge Date and Time|Visit Type|Visit No|Sponsor|Plan Name|Ref Dept|Ref Dr|Rendering Dept|Rendering Dr|Invoice Status|Charge Class|Store|Package Net. Amount|Bed No|Invoice Type'.split('|');
const tr = (cells: string[]) => `<tr>${cells.map((c) => `<td class="x">\n<div>${c}</div></td>`).join('')}</tr>`;
const slashed = (d: string) => d.split('-').reverse().join('/');
type Row = Partial<Record<string, string>>;
const row = (r: Row) => HEAD.map((h) => r[h] ?? ({ MRN: 'SECRET-MRN', 'Patient Name': 'Secret Person', 'Invoice No.': 'SECRET-INV-1', Quantity: '1', 'Invoice Status': 'Settled', 'Invoice Type': 'CASH' } as Row)[h] ?? '');
/** One sale of `name`, one row per service. */
const sale = (day: string, name: string, price: string, services: string[], extra: Row = {}) =>
  services.map((s) => row({ 'Package Name': name, 'Package Order Date': `${slashed(day).replace(/\//g, '\\')} 09:15`, 'Service Code': s, 'Service Name': `Test ${s}`, 'Total Amount': '1,000.00', 'Package Net. Amount': price, ...extra }));
const page = (from: string, to: string, rows: string[][], head = HEAD) =>
  `<table>${tr(['Service Inside Package Criteria', 'Ruhunu Hospital'])}${tr(['Package Order From Date', slashed(from)])}${tr(['Package Order To Date', slashed(to)])}${tr(head)}${rows.map(tr).join('')}${tr(HEAD.map(() => ''))}${tr(HEAD.slice(1))}</table>`;
const D = '2026-12-01';
const parse = (rows: string[][], head?: string[], sizes = new Map([['Basic', [3]]])) => parsePackageSales(page(D, D, rows, head), D, D, sizes);

const LIST = 'Package Code|Package Name|Componet Group|Service Code|Service Name|Service Type|Billing Group|Is Auto Allocation|Amount Limit|Qty Limit|Is Excluded|Ex Emption'.split('|');
const listed = (code: string, name: string, services: string[]) => services.map((s) => [code, name, 'Lab', s, `Test ${s}`, '', '', 'No', '0', '0', 'No', 'No']);
const listPage = (rows: string[][]) => `<table>${tr(LIST)}${rows.map(tr).join('')}</table>`;

async function main() {
  await check('counts a sale once, though its price is on every row', () => {
    const r = parse([...sale(D, 'Basic', '2,990.00', ['A', 'B', 'C']), ...sale(D, 'Basic', '2,990.00', ['A', 'B', 'C'], { MRN: 'M2', 'Invoice No.': 'I2', 'Invoice Type': 'CREDIT' })]);
    assert.deepEqual([r.sold, r.income, r.listValue], [2, 5980, 6000]);
    const [p] = r.packages;
    assert.deepEqual([p.credit, p.incomplete, p.cancelled], [1, 0, 0]);
    assert.deepEqual(p.services[0], { code: 'A', name: 'Test A', count: 2, amount: 2000 });
  });
  await check('one sale split over two invoices is one sale', () => {
    const r = parse([...sale(D, 'Basic', '2,990.00', ['C'], { 'Invoice No.': 'I9' }), ...sale(D, 'Basic', '2,990.00', ['A', 'B'])]);
    assert.deepEqual([r.sold, r.income, r.packages[0].incomplete], [1, 2990, 0]);
  });
  await check('the same package bought twice, or by two people, is two sales', () => {
    const twice = parse([...sale(D, 'Basic', '2,990.00', ['A', 'B', 'C']), ...sale(D, 'Basic', '2,990.00', ['A', 'B', 'C'], { 'Invoice No.': 'I2' })]);
    assert.equal(twice.sold, 2);
    const people = parse([...sale(D, 'Basic', '2,990.00', ['A', 'B']), ...sale(D, 'Basic', '2,990.00', ['C'], { MRN: 'M2' })]);
    assert.deepEqual([people.sold, people.packages[0].incomplete], [2, 2]);
  });
  await check('cancelled sales are counted apart, not as income', () => {
    const [p] = parse(sale(D, 'Basic', '2,990.00', ['A', 'B', 'C'], { 'Invoice Status': 'Cancelled' })).packages;
    assert.deepEqual([p.sold, p.income, p.listValue, p.cancelled, p.services.length], [0, 0, 0, 1, 0]);
  });
  await check('refuses other dates, changed columns, gaps, two prices and other pages, without naming anyone', () => {
    const basic = sale(D, 'Basic', '2,990.00', ['A', 'B', 'C']);
    const bad: [() => unknown, RegExp][] = [
      [() => parsePackageSales(page('2026-12-02', '2026-12-02', []), D, D, new Map()), /other dates/],
      [() => parse(basic, [...HEAD.slice(0, 31), 'Tax']), /columns/],
      [() => parse([...basic, row({ 'Package Name': 'Basic' })]), /missing/],
      [() => parse(sale(D, 'Basic', 'Secret Person', ['A'])), /not a number/],
      [() => parse([...basic, ...sale(D, 'Basic', '1.00', ['Z'])]), /two prices/],
      [() => parsePackageSales('<html>Login</html>', D, D, new Map()), /other than/]
    ];
    for (const [fn, message] of bad)
      assert.throws(fn, (e: Error) => message.test(e.message) && !/secret/i.test(e.message));
  });
  await check('a day without packages is empty, not an error', () => assert.deepEqual(parse([]), { packages: [], sold: 0, income: 0, listValue: 0 }));
  await check('reads the package list, with one name under two codes kept together', () => {
    const list = parsePackageList(listPage([...listed('P1', 'Basic', ['A', 'B', 'C']), ...listed('P2', 'Big &amp; Co', ['A'])]));
    assert.deepEqual(list.map((p) => [p.name, p.versions.map((v) => [v.code, v.services.length])]), [['Basic', [['P1', 3]]], ['Big & Co', [['P2', 1]]]]);
    const [both, ...more] = parsePackageList(listPage([...listed('P1', 'Basic', ['A']), ...listed('P2', 'Basic', ['A', 'B'])]));
    assert.deepEqual([more.length, both.versions.map((v) => v.services.length)], [0, [1, 2]]);
    const incomplete = (services: string[]) => parse(sale(D, 'Basic', '2,990.00', services), undefined, new Map([['Basic', [1, 2]]])).packages[0].incomplete;
    assert.deepEqual([incomplete(['A']), incomplete(['A', 'B']), incomplete(['A', 'B', 'C'])], [0, 0, 1]);
  });
  await check('tells who buys a package by its name', () => {
    const groups = ['Watawala Plantation (With Audiometry) - Package', 'Commercial Bank Package 01', 'AFC Gold + Package 2025', "People's Bank Health Package (01) - 2025", 'Basic Screening - Package (Fasting)', "Women's Day Package", 'Cu Panel - Package', 'Something Package'].map((n) => groupOf(n));
    assert.deepEqual(groups, ['company', 'company', 'company', 'company', 'public', 'public', null, null]);
  });
  await check('the audit finds a difference in any figure', () => {
    const full = parse(sale(D, 'Basic', '2,990.00', ['A', 'B', 'C']));
    const change = (f: (r: PackageReport) => void) => {
      const day = structuredClone(full);
      f(day);
      return packageDifferences(full, [day]).length;
    };
    assert.equal(change(() => undefined), 0);
    assert.equal(change((d) => void d.packages[0].sold++), 1);
    assert.equal(change((d) => void (d.packages[0].income += 1)), 1);
    assert.equal(change((d) => void d.packages[0].services.pop()), 2);
    assert.equal(change((d) => void (d.packages = [])), 9);
  });

  await prisma.packageSales.deleteMany();
  await prisma.healthPackage.deleteMany();
  await prisma.collectionCenterReport.deleteMany();
  const today = colomboToday();
  const yesterday = addDays(today, -1);
  const month = monthOf(yesterday);
  let master = [...listed('P1', 'Basic', ['A', 'B', 'C']), ...listed('P2', 'Gone soon', ['A'])];
  let sold = [...sale(yesterday, 'Basic', '2,990.00', ['A', 'B', 'C']), ...sale(yesterday, 'Old name', '500.00', ['A'])];
  const isoOf = (s: string) => s.split('/').reverse().join('-');
  const altrumo = {
    passwordDays: 20,
    signIn: async () => undefined,
    signOut: async () => undefined,
    report: async () => assert.fail('not a centre report'),
    birt: async (q: Record<string, string>) => {
      if (q.ReportName === 'Package Component Master') return listPage(master);
      const [from, to] = [isoOf(q.packageOrderFromDate), isoOf(q.packageOrderToDate)];
      return page(from, to, sold.filter((r) => { const d = isoOf(r[10].slice(0, 10).replace(/\\/g, '/')); return d >= from && d <= to; }));
    }
  };
  const run = () => withAltrumo(async (s) => { await readPackageList(s); await s.catchUp(0, undefined, packageReports(s)); }, () => undefined, altrumo);
  await check('imports a month, audits it, and remembers names missing from the list', async () => {
    assert.equal(await run(), true);
    const days = daysBetween(firstDay(month), yesterday);
    if (monthOf(today) === month) assert.equal(await prisma.packageSales.count({ where: { kind: 'day' } }), days.length);
    const full = await prisma.packageSales.findUnique({ where: { key: month } });
    if (monthOf(today) === month) assert.deepEqual([full?.audit, full?.sold, full?.income], ['same', 2, 3490]);
    const old = await prisma.healthPackage.findUnique({ where: { name: 'Old name' } });
    assert.deepEqual([old?.listed, old?.versions], [false, []]);
  });
  await check('shows every package, and calls one with a lab test wellness', async () => {
    assert.deepEqual(['RHD Biochemistry', 'RHD 1Out Lab D', 'Laboratory Medicine', 'Medical Report', 'Procedure', 'E C G'].map(isLab), [true, true, true, false, false, false]);
    const setDept = (name: string, code: string, dept: string) => prisma.healthPackage.update({ where: { name }, data: { versions: [{ code: 'P', services: [{ code, name: `Test ${code}`, dept }] }] } });
    await setDept('Basic', 'A', 'RHD Biochemistry');
    await setDept('Gone soon', 'X', 'Procedure');
    const data = await getPackages({ from: yesterday, to: yesterday });
    // "Old name" left the list, so only its sale shows that it holds lab test A.
    assert.deepEqual(data.packages.map((p) => [p.name, p.listed, p.wellness, p.sold, p.income]), [['Basic', true, true, 1, 2990], ['Old name', false, true, 1, 500], ['Gone soon', true, false, 0, 0]]);
    const [basic] = data.packages;
    assert.deepEqual([basic.listValue, basic.trend.income, basic.services.map((s) => [s.code, s.lab])], [3000, [2990], [['A', true], ['B', false], ['C', false]]]);
    assert.deepEqual([data.missingDays, data.series.map((p) => p.read)], [0, [true]]);
    const next = await getPackages({ from: today, to: today });
    assert.deepEqual([next.packages[0].previousSold, next.packages[0].trend.previousIncome], [1, [2990]]);
  });
  await check('the list searches, filters and puts starred packages first', async () => {
    const names = async (q = {}) => (await listPackages(q)).data.map((p) => p.name);
    assert.deepEqual(await names(), ['Basic', 'Gone soon', 'Old name']);
    const gone = await prisma.healthPackage.findUniqueOrThrow({ where: { name: 'Gone soon' } });
    assert.deepEqual((await setPackageFocus(gone.id, true))?.map((c) => [c.change, c.name]), [['starred', 'Gone soon']]);
    assert.deepEqual([await setPackageFocus(gone.id, true), await setPackageFocus('f'.repeat(24), true)], [[], null]);
    assert.deepEqual(
      [await names(), await names({ focus: 'true' }), await names({ wellness: 'false' }), await names({ keyword: 'OLD' }), await names({ listed: 'false' })],
      [['Gone soon', 'Basic', 'Old name'], ['Gone soon'], ['Gone soon'], ['Old name'], ['Old name']]
    );
    const second = await listPackages({ page: 1, limit: 2 });
    assert.deepEqual([second.totalRecords, second.data.map((p) => p.name)], [3, ['Old name']]);
    const data = await getPackages({ from: yesterday, to: yesterday });
    assert.deepEqual(data.packages.filter((p) => p.focus).map((p) => p.name), ['Gone soon']);
  });
  await check('a package can be edited, only in who buys it and the star', async () => {
    const basic = await prisma.healthPackage.findUniqueOrThrow({ where: { name: 'Basic' } });
    assert.equal((await updatePackage(basic.id, { group: 'nobody', focus: true })).success, false);
    const edited = await updatePackage(basic.id, { group: 'company', focus: true, name: 'Changed' } as never);
    assert.deepEqual(edited.success && edited.changes.map((c) => [c.change, c.from, c.to]), [['buyerChanged', 'from the name', 'company'], ['starred', undefined, undefined]]);
    const saved = await getPackage(basic.id);
    assert.deepEqual([saved?.name, saved?.group, saved?.focus, saved?.fromName], ['Basic', 'company', true, groupOf('Basic')]);
    assert.equal((await getPackages({ from: yesterday, to: yesterday })).packages.find((p) => p.name === 'Basic')?.buyer, 'company');
    await updatePackage(basic.id, { group: 'auto', focus: true });
    assert.equal((await getPackage(basic.id))?.group, null);
    assert.equal((await updatePackage('f'.repeat(24), { group: 'auto', focus: false })).success, false);
  });
  await check('the report gives the saved figures, in three formats', async () => {
    const report = (q = {}) => getPackageSalesReport({ dateFrom: yesterday, dateTo: yesterday, format: 'package', ...q });
    const byPackage = await report();
    assert.deepEqual(byPackage.data.map((r) => [r.date, r.packageName, r.wellness, r.sold, r.income, r.normalPrice]), [[yesterday, 'Basic', true, 1, 2990, 3000], [yesterday, 'Old name', true, 1, 500, 1000]]);
    assert.deepEqual((await report({ format: 'day' })).data.map((r) => [r.packages, r.sold, r.income]), [[2, 2, 3490]]);
    const byService = await report({ format: 'service', packageName: 'Basic' });
    assert.deepEqual(byService.data.map((r) => [r.serviceCode, r.lab, r.sold, r.normalPrice]), [['A', true, 1, 1000], ['B', false, 1, 1000], ['C', false, 1, 1000]]);
    assert.equal((await report({ wellness: 'false' })).totalRecords, 0);
    assert.equal(byPackage.notice, undefined);
    assert.match((await report({ dateFrom: addDays(firstDay(month), -40) })).notice ?? '', /not been read/);
    for (const bad of [{ dateFrom: '' }, { dateFrom: 'x' }, { dateFrom: '2020-01-01' }, { format: 'all' }]) assert.equal((await report(bad)).success, false);
    assert.equal(toCsv([['=1+1', 'a,"b"', -5, null]]), `\uFEFF'=1+1,"a,""b""",-5,\r\n`);
  });
  await check('nothing about a patient is saved', async () => {
    const saved = JSON.stringify([await prisma.packageSales.findMany(), await prisma.healthPackage.findMany(), await prisma.collectionCenterReport.findMany()]);
    assert.ok(saved.includes('Basic') && !/secret|M2|INV/.test(saved) && !/secret/i.test(saved));
  });
  await check('reading again makes no duplicates, keeps a corrected group and the star, and marks packages that left the list', async () => {
    const before = await prisma.packageSales.count();
    await prisma.healthPackage.update({ where: { name: 'Basic' }, data: { group: 'public' } });
    master = listed('P1', 'Basic', ['A', 'B', 'C']);
    await run();
    await withAltrumo((s) => packageReports(s).readDay(yesterday), () => undefined, altrumo);
    assert.equal(await prisma.packageSales.count(), before);
    assert.equal((await prisma.healthPackage.findUnique({ where: { name: 'Basic' } }))?.group, 'public');
    assert.equal((await prisma.healthPackage.findUnique({ where: { name: 'Basic' } }))?.focus, true);
    assert.equal((await prisma.healthPackage.findUnique({ where: { name: 'Gone soon' } }))?.listed, false);
  });
  await check('keeps a day that Altrumo suddenly shows as empty', async () => {
    sold = [];
    await assert.rejects(() => withAltrumo((s) => packageReports(s).readDay(yesterday), () => undefined, altrumo), /kept the old/);
    assert.equal((await prisma.packageSales.findUnique({ where: { key: yesterday } }))?.sold, 2);
  });
  console.log(`\nAll ${n} checks passed`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
