/**
 * Checks the KPI workbook reader and list with a made-up workbook. Wipes its database, so it only runs on a local
 * one whose name contains "kpis_test" (run `prisma db push` on it first).
 *   MANAGEMENT_DATABASE_URL=mongodb://127.0.0.1:27099/kpis_test?replicaSet=rs0 \
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/verify-kpis.ts
 */
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { getKpis, saveWeeks } from '../lib/kpis/dashboard';
import { KPI_SHEETS } from '../lib/kpis/sheets';
import { weekBefore, weekOf, weeksOf } from '../lib/kpis/weeks';
import { readWorkbook } from '../lib/kpis/workbook';
import { prisma } from '../lib/prisma';

const uri = new URL(process.env.MANAGEMENT_DATABASE_URL ?? '');
if (uri.hostname !== '127.0.0.1' || !uri.pathname.includes('kpis_test')) throw new Error('Refusing to run: use a local kpis_test database');

let n = 0;
async function check(name: string, fn: () => unknown) {
  await fn();
  console.log(`ok ${++n}  ${name}`);
}

const NTH = ['1st', '2nd', '3rd', '4th', '5th'];
type Change = (wb: ExcelJS.Workbook) => void;

/** November and December 2026, filled up to 21 December. Every figure is 10, revenue 1000. */
function read(change?: Change) {
  const wb = new ExcelJS.Workbook();
  for (const plan of KPI_SHEETS) {
    const ws = wb.addWorksheet(typeof plan.tab === 'string' ? plan.tab : 'MRI CONSULTANT WISE - DEC ');
    if (!plan.fields.length) {
      ws.getCell('B3').value = 2026;
      ws.getCell('B4').value = 'DEC';
      ws.getCell('B5').value = '1st Week (1-7)';
      ws.getCell('A9').value = 'GRAND TOTAL';
      ['B', 'C', 'D', 'E', 'F'].forEach((c, i) => (ws.getCell(`${c}9`).value = { formula: `SUM(${c}6:${c}8)`, result: i < 3 ? 20 : 0 }));
      continue;
    }
    for (const f of plan.fields) ws.getCell(f.head[0]).value = f.head[1];
    ws.getCell('A5').value = 2026;
    ['November', 'December'].forEach((month, m) =>
      NTH.forEach((nth, i) => {
        const r = 5 + m * 5 + i;
        if (!i) ws.getCell(`B${r}`).value = month;
        ws.getCell(`C${r}`).value = nth;
        if (m === 0 || i < 3) for (const f of plan.fields) ws.getCell(`${f.column}${r}`).value = f.of === 'revenue' ? 1000 : 10;
      })
    );
  }
  change?.(wb);
  return readWorkbook(wb);
}
const sample = (change?: Change) => read(change).weeks;
const cell = (sheet: string, address: string, value: ExcelJS.CellValue): Change => (wb) => void (wb.getWorksheet(sheet)!.getCell(address).value = value);

async function main() {
  await check('weeks follow the hospital’s calendar', () => {
    assert.deepEqual(weeksOf('2026-12').at(-1), { from: '2026-12-29', to: '2026-12-31' });
    assert.deepEqual([weeksOf('2026-02').length, weeksOf('2028-02').at(-1)], [4, { from: '2028-02-29', to: '2028-02-29' }]);
    assert.deepEqual(weekOf('2026-12-28'), { from: '2026-12-22', to: '2026-12-28' });
    assert.deepEqual(weekBefore({ from: '2026-03-01', to: '2026-03-07' }), { from: '2026-02-22', to: '2026-02-28' });
  });
  await check('reads every sheet, and only the weeks that are filled in', () => {
    const weeks = sample();
    for (const plan of KPI_SHEETS) assert.deepEqual([plan.id, weeks.filter((w) => w.sheet === plan.id).length], [plan.id, plan.fields.length ? 8 : 3]);
    assert.deepEqual(weeks.find((w) => w.sheet === 'channel' && w.from === '2026-12-15')?.values, [{ field: 'count', value: 10 }, { field: 'revenue', value: 1000 }]);
  });
  await check('zeros typed or worked out ahead don’t make a week filled in, but a real zero does', () => {
    const last = (c: Change, sheet: string) => sample(c).filter((w) => w.sheet === sheet).at(-1)?.from;
    assert.equal(last(cell('RADIOLOGY', 'F13', 0), 'radiology'), '2026-12-15');
    assert.equal(last(cell('ADMISSION', 'Z13', { formula: 'AN13', result: 0 }), 'admission'), '2026-12-15');
    assert.equal(last(cell('DIALYSIS', 'E13', 0), 'dialysis'), '2026-12-22');
  });
  await check('a missing figure stays missing, not zero', () => {
    assert.deepEqual(sample(cell('CHANNEL', 'G12', null)).find((w) => w.sheet === 'channel' && w.from === '2026-12-15')?.values, [{ field: 'count', value: 10 }]);
  });
  await check('never looks at hidden sheets', () => {
    const weeks = sample((wb) => {
      const hidden = wb.addWorksheet('MRI CONSULTANT WISE NOV', { state: 'hidden' });
      hidden.getCell('A1').value = 'Secret Person';
      Object.defineProperty(hidden, 'getCell', { value: () => assert.fail('read a hidden sheet') });
    });
    assert.ok(!JSON.stringify(weeks).includes('Secret'));
  });
  await check('counts a merged cell once', () => {
    const weeks = sample((wb) => {
      const ws = wb.getWorksheet('DIALYSIS')!;
      ws.mergeCells('A5:A14');
      ws.mergeCells('B5:B9');
      ws.mergeCells('E5:E6');
    }).filter((w) => w.sheet === 'dialysis');
    assert.deepEqual([weeks.length, weeks[0].from, weeks[1].from], [7, '2026-11-01', '2026-11-15']);
  });
  await check('words and figures below zero are named by cell; words are left out and never repeated', () => {
    const { weeks, odd } = read((wb) => (cell('OPD', 'E7', 'Secret Person')(wb), cell('MRI', 'E7', -1)(wb)));
    assert.deepEqual(odd, ['OPD E7 (words, left out)', 'MRI E7 (below zero)']);
    assert.deepEqual(weeks.find((w) => w.sheet === 'opd' && w.from === '2026-11-15')?.values, [{ field: 'revenue', value: 1000 }]);
    assert.ok(!JSON.stringify(weeks).includes('Secret'));
  });
  await check('refuses moved columns, a missing sheet and a week given twice', () => {
    const bad: [Change, RegExp][] = [
      [cell('LAB', 'G3', 'Count'), /columns may have moved/],
      [(wb) => wb.removeWorksheet(wb.getWorksheet('PHARMACY')!.id), /expected one visible sheet, found 0/],
      [cell('CATH LAB', 'C7', '2nd'), /there twice/]
    ];
    for (const [change, message] of bad) assert.throws(() => sample(change), message);
  });

  await check('the list shows the newest week, the month so far and what is next', async () => {
    await saveWeeks(sample(), 'Test.xlsx');
    await saveWeeks(sample(cell('CHANNEL', 'G5', 3000)), 'Test.xlsx');
    const data = await getKpis('2026-12-27');
    assert.deepEqual([data.file, data.nextWeek, data.sheets.length], ['Test.xlsx', { from: '2026-12-22', to: '2026-12-28' }, 14]);
    const [channel] = data.sheets;
    assert.deepEqual(channel.latest, { from: '2026-12-15', to: '2026-12-21', revenue: 1000, count: 10 });
    assert.deepEqual(channel.month, { month: '2026-12', revenue: 3000, count: 30, revenueChange: (3000 - 5000) / 5000, countChange: 0 });
    assert.deepEqual([channel.weeksBehind, channel.weeks.length, channel.revenueMissing], [0, 8, []]);
    const surgery = data.sheets.find((s) => s.id === 'surgery')!;
    assert.deepEqual([surgery.latest?.count, surgery.latest?.revenue, surgery.hasRevenue], [10, null, false]);
    assert.equal(data.sheets.find((s) => s.id === 'ambulance')!.latest?.revenue, 2000);
  });
  await check('says how many weeks behind a sheet is, and doesn’t compare with missing revenue', async () => {
    await saveWeeks(sample(cell('CHANNEL', 'G6', null)), 'Test.xlsx');
    const [channel] = (await getKpis('2027-01-03')).sheets;
    assert.deepEqual([channel.weeksBehind, channel.revenueMissing, channel.month?.revenueChange, channel.month?.countChange], [2, ['2026-11-08'], null, 0]);
  });
  await check('works before anything is imported', async () => {
    await assert.rejects(saveWeeks([], ''), /no figures/);
    assert.ok(await prisma.kpiWeek.count(), 'an empty workbook must not wipe the saved figures');
    await prisma.kpiWeek.deleteMany({});
    const data = await getKpis('2026-12-27');
    assert.deepEqual([data.file, data.sheets[0].latest, data.sheets[0].month, data.sheets[0].weeksBehind], [null, null, null, 0]);
  });
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
