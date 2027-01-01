import type { CellValue, Workbook, Worksheet } from 'exceljs';
import { KPI_SHEETS, type SheetPlan } from './sheets';
import { weeksOf, type Week } from './weeks';

export type ReadWeek = Week & { sheet: string; values: { field: string; value: number }[] };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKS = ['1st', '2nd', '3rd', '4th', '5th'];

const result = (v: CellValue): unknown => (v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v) ? v.result : v);
/** What is in this cell itself. The library repeats a merged cell's value in every cell it covers, which would count it more than once. */
function own(ws: Worksheet, address: string): CellValue {
  const cell = ws.getCell(address);
  return cell.isMerged && cell.master.address !== cell.address ? null : cell.value;
}
const plain = (v: CellValue) => String(result(v) ?? '').replace(/\s+/g, ' ').trim();
const text = (ws: Worksheet, address: string) => plain(own(ws, address));
const monthNumber = (v: string) => MONTHS.indexOf(v.slice(0, 3).toLowerCase()) + 1;
const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

/**
 * Reads the weekly figures. Hidden sheets hold patient lists, so they are never looked at. Nothing in the workbook is changed.
 * `odd` names cells to look at: words where a figure should be are left out (missing, not zero), and figures below zero are kept as typed.
 */
export function readWorkbook(workbook: Workbook): { weeks: ReadWeek[]; odd: string[] } {
  const visible = workbook.worksheets.filter((ws) => ws.state === 'visible');
  const odd: string[] = [];
  const weeks = KPI_SHEETS.flatMap((plan) => {
    const found = visible.filter((ws) => (typeof plan.tab === 'string' ? ws.name.trim() === plan.tab : plan.tab.test(ws.name.trim())));
    if (found.length !== 1) throw new Error(`${plan.name}: expected one visible sheet, found ${found.length}`);
    return plan.fields.length ? readWeekly(found[0], plan, odd) : readByDoctor(found[0], plan, odd);
  });
  return { weeks, odd };
}

/** A figure, or null when the cell is blank. `sure` is false for a zero a formula made, which an empty week also shows. */
function figure(ws: Worksheet, address: string, name: string, odd: string[]): { value: number; sure: boolean } | null {
  const raw = own(ws, address);
  const v = result(raw);
  if (typeof v === 'number' && Number.isFinite(v)) {
    if (v < 0) odd.push(`${name} ${address} (below zero)`);
    return { value: v, sure: v !== 0 || raw === v };
  }
  // Only the cell is named: its words could be anything.
  if (plain(raw) && !/^[-–—]+$/.test(plain(raw))) odd.push(`${name} ${address} (words, left out)`);
  return null;
}

/** The week's figures, or nothing if it isn't filled in. Some sheets have zeros typed ahead in weeks still to come. */
function week(sheet: string, at: Week, cells: { field: string; read: ReturnType<typeof figure> }[]): ReadWeek[] {
  const filled = cells.some((c) => c.read && c.read.value !== 0) || cells.every((c) => c.read?.sure);
  return filled ? [{ ...at, sheet, values: cells.flatMap((c) => (c.read ? [{ field: c.field, value: c.read.value }] : [])) }] : [];
}

function readWeekly(ws: Worksheet, plan: SheetPlan, odd: string[]): ReadWeek[] {
  for (const { head } of plan.fields) {
    if (text(ws, head[0]).toLowerCase() !== head[1].toLowerCase()) throw new Error(`${plan.name}: the heading in ${head[0]} is not "${head[1]}", so its columns may have moved`);
  }
  const weeks: ReadWeek[] = [];
  const seen = new Set<string>();
  let year = 0;
  let month = 0;
  for (let r = 3; r <= ws.rowCount; r++) {
    const a = Number(text(ws, `A${r}`));
    if (a >= 2015 && a <= 2100) [year, month] = [a, 0];
    const named = monthNumber(text(ws, `B${r}`));
    if (named) month = named;
    const nth = WEEKS.indexOf(text(ws, `C${r}`).toLowerCase());
    if (nth < 0) continue;
    if (!year || !month) throw new Error(`${plan.name}: row ${r} has a week without its month or year`);
    const cells = plan.fields.map((f) => ({ field: f.id, read: figure(ws, `${f.column}${r}`, plan.name, odd) }));
    const at = weeksOf(monthKey(year, month))[nth];
    if (!at) {
      if (cells.some((c) => c.read?.value)) throw new Error(`${plan.name}: row ${r} has figures for a week that month doesn't have`);
      continue;
    }
    if (seen.has(at.from)) throw new Error(`${plan.name}: the week from ${at.from} is there twice`);
    seen.add(at.from);
    weeks.push(...week(plan.id, at, cells));
  }
  return weeks;
}

function readByDoctor(ws: Worksheet, plan: SheetPlan, odd: string[]): ReadWeek[] {
  const year = Number(text(ws, 'B3'));
  const month = monthNumber(text(ws, 'B4'));
  if (!(year >= 2015) || !month || !/^1st week/i.test(text(ws, 'B5'))) throw new Error(`${plan.name}: the month and week headings are not where they should be`);
  for (let r = ws.rowCount; r > 5; r--) {
    if (!/^grand total$/i.test(text(ws, `A${r}`))) continue;
    return weeksOf(monthKey(year, month)).flatMap((at, i) => week(plan.id, at, [{ field: 'count', read: figure(ws, `${'BCDEF'[i]}${r}`, plan.name, odd) }]));
  }
  throw new Error(`${plan.name}: it has no GRAND TOTAL row`);
}
