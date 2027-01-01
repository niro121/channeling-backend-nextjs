/**
 * Reads the weekly KPI figures from a copy of the hospital's KPI workbook and replaces the saved ones.
 * Only opens the file to read it, and never looks at its hidden sheets (patient lists).
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/import-kpis.ts "/path/KPI Hospital DEC 2026.xlsx"
 * Uses MANAGEMENT_DATABASE_URL from the environment.
 */
import { basename } from 'node:path';
import ExcelJS from 'exceljs';
import { saveWeeks } from '../lib/kpis/dashboard';
import { KPI_SHEETS } from '../lib/kpis/sheets';
import { readWorkbook } from '../lib/kpis/workbook';

async function main() {
  const path = process.argv[2];
  if (!path) throw new Error('Give the path of the workbook');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const { weeks, odd } = readWorkbook(workbook);
  await saveWeeks(weeks, basename(path));
  for (const s of KPI_SHEETS) {
    const own = weeks.filter((w) => w.sheet === s.id);
    console.log(`${s.name}: ${own.length} weeks, ${own[0]?.from ?? '-'} to ${own.at(-1)?.to ?? '-'}`);
  }
  if (odd.length) console.log(`Please check: ${odd.join(', ')}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(`Stopped, nothing was changed: ${e.message}`);
    process.exit(1);
  }
);
