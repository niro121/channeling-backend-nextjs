'use client';

/**
 * Room Inventory export (Excel / PDF), using the same branded header and footer as the reports.
 * Answers "what is available and what is broken in each room and in the store": one row per
 * room and item, with a count for each condition. Disposed units are left out.
 */

import {
  downloadBrandedReportExcel,
  downloadBrandedReportPdf,
  type BrandedPdfSummaryItem,
} from '@/components/common/report-print';
import { INVENTORY_CONDITION, type InventoryRoomRow, type InventoryUnitRow } from '@/types/inventory';

const REPORT_NAME = 'Room Inventory';
const COLUMNS = ['Room', 'Item', 'Available', 'Broken', 'Under repair', 'Missing', 'Total'];
// Room | Item | 5 counts
const PDF_WIDTHS = [16, 34, 10, 10, 10, 10, 10];
const EXCEL_WIDTHS = [14, 30, 11, 11, 13, 11, 10];
const INT = '0';

type Counts = { available: number; broken: number; repair: number; missing: number };
type Row = (string | number)[];

export type RoomInventoryExportGroup = { name: string; rooms: InventoryRoomRow[] };

export type RoomInventoryExportInput = {
  format: 'excel' | 'pdf';
  /** The rooms on screen, already filtered and grouped the way the board shows them. */
  groups: RoomInventoryExportGroup[];
  unitsByRoom: Map<string, InventoryUnitRow[]>;
  storeUnits: InventoryUnitRow[];
  /** Only this item (the board's item filter), or null for all. */
  itemId: string | null;
  issuesOnly: boolean;
  filters: { branch: string; groupBy: string; department: string; item: string; search: string };
};

const emptyCounts = (): Counts => ({ available: 0, broken: 0, repair: 0, missing: 0 });
const total = (c: Counts) => c.available + c.broken + c.repair + c.missing;
const issues = (c: Counts) => c.broken + c.repair + c.missing;

/** Per-item counts for one place, sorted by item name. */
function countByItem(units: InventoryUnitRow[], itemId: string | null) {
  const map = new Map<string, { name: string; c: Counts }>();
  for (const u of units) {
    if (u.condition === INVENTORY_CONDITION.disposed) continue;
    if (itemId && u.itemId !== itemId) continue;
    let e = map.get(u.itemId);
    if (!e) map.set(u.itemId, (e = { name: u.itemName, c: emptyCounts() }));
    if (u.condition === INVENTORY_CONDITION.available) e.c.available++;
    else if (u.condition === INVENTORY_CONDITION.broken) e.c.broken++;
    else if (u.condition === INVENTORY_CONDITION.underRepair) e.c.repair++;
    else if (u.condition === INVENTORY_CONDITION.missing) e.c.missing++;
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function buildRows(input: RoomInventoryExportInput) {
  const grand = emptyCounts();
  let roomsWithItems = 0;
  let emptyRooms = 0;
  const add = (c: Counts) => {
    grand.available += c.available;
    grand.broken += c.broken;
    grand.repair += c.repair;
    grand.missing += c.missing;
  };
  const line = (place: string, name: string, c: Counts): Row => [
    place,
    name,
    c.available,
    c.broken,
    c.repair,
    c.missing,
    total(c),
  ];

  const sections: { title: string; body: Row[] }[] = [];
  for (const g of input.groups) {
    const body: Row[] = [];
    const sub = emptyCounts();
    for (const room of g.rooms) {
      const items = countByItem(input.unitsByRoom.get(room.id) ?? [], input.itemId).filter(
        (i) => !input.issuesOnly || issues(i.c) > 0
      );
      if (items.length === 0) {
        emptyRooms++;
        continue;
      }
      roomsWithItems++;
      items.forEach((i, idx) => {
        body.push(line(idx === 0 ? `Room ${room.number}` : '', i.name, i.c));
        sub.available += i.c.available;
        sub.broken += i.c.broken;
        sub.repair += i.c.repair;
        sub.missing += i.c.missing;
      });
    }
    if (body.length === 0) continue;
    body.push(line('', 'Total', sub));
    add(sub);
    sections.push({ title: g.name, body });
  }

  const store = countByItem(input.storeUnits, input.itemId).filter((i) => !input.issuesOnly || issues(i.c) > 0);
  if (store.length > 0) {
    const sub = emptyCounts();
    const body = store.map((i, idx) => {
      sub.available += i.c.available;
      sub.broken += i.c.broken;
      sub.repair += i.c.repair;
      sub.missing += i.c.missing;
      return line(idx === 0 ? 'Store' : '', i.name, i.c);
    });
    body.push(line('', 'Total', sub));
    add(sub);
    sections.push({ title: 'Store', body });
  }

  return { sections, grand, roomsWithItems, emptyRooms };
}

export async function downloadRoomInventoryReport(input: RoomInventoryExportInput): Promise<boolean> {
  const { sections, grand, roomsWithItems, emptyRooms } = buildRows(input);
  if (sections.length === 0) return false;

  const f = input.filters;
  const summaryItems: BrandedPdfSummaryItem[] = [
    { label: 'Branch', value: f.branch },
    { label: 'Grouped by', value: f.groupBy },
    { label: 'Department', value: f.department },
    { label: 'Item', value: f.item },
    { label: 'Showing', value: input.issuesOnly ? 'Broken / under repair / missing only' : 'All conditions' },
    ...(f.search ? [{ label: 'Search', value: f.search }] : []),
    { label: 'Rooms with items', value: String(roomsWithItems) },
    { label: 'Rooms with nothing listed', value: String(emptyRooms) },
    { label: 'Available', value: String(grand.available) },
    { label: 'Broken', value: String(grand.broken) },
    { label: 'Under repair', value: String(grand.repair) },
    { label: 'Missing', value: String(grand.missing) },
  ];

  const generatedAt = new Date().toLocaleString();
  const stamp = new Date().toISOString().slice(0, 10);

  if (input.format === 'pdf') {
    await downloadBrandedReportPdf({
      reportName: REPORT_NAME,
      summaryItems,
      generatedAt,
      sections: sections.map((s) => ({ title: s.title, columns: COLUMNS, body: s.body })),
      fileName: `room-inventory-${stamp}.pdf`,
      orientation: 'portrait',
      compactTable: true,
      columnWidthPercents: PDF_WIDTHS,
    });
  } else {
    await downloadBrandedReportExcel({
      reportName: REPORT_NAME,
      summaryItems,
      generatedAt,
      sections: sections.map((s) => ({
        title: s.title,
        columns: COLUMNS,
        body: s.body,
        valueAlign: 'right',
        numberFormats: [undefined, undefined, INT, INT, INT, INT, INT],
      })),
      fileName: `room-inventory-${stamp}.xlsx`,
      sheetName: REPORT_NAME,
      orientation: 'portrait',
      compactTable: true,
      columnWidths: EXCEL_WIDTHS,
    });
  }
  return true;
}
