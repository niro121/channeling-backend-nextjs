'use client';

/**
 * Inventory export (Excel / PDF) with the branded report header and footer.
 * Items tab: one row per item with unit counts by condition. Units tab: one row per unit.
 * Both follow the filters on screen.
 */

import {
  downloadBrandedReportExcel,
  downloadBrandedReportPdf,
  type BrandedPdfSummaryItem,
} from '@/components/common/report-print';
import {
  INVENTORY_CONDITION,
  inventoryConditionMeta,
  type InventoryItemRow,
  type InventoryUnitRow,
} from '@/types/inventory';

type Format = 'excel' | 'pdf';
const stamp = () => new Date().toISOString().slice(0, 10);
const dash = (v: string | null | undefined) => (v && v.trim() ? v.trim() : '—');

async function save(
  format: Format,
  opts: {
    reportName: string;
    fileBase: string;
    summaryItems: BrandedPdfSummaryItem[];
    columns: string[];
    body: (string | number)[][];
    pdfWidths: number[];
    excelWidths: number[];
    numberCols: number[];
  }
) {
  const generatedAt = new Date().toLocaleString();
  if (format === 'pdf') {
    await downloadBrandedReportPdf({
      reportName: opts.reportName,
      summaryItems: opts.summaryItems,
      generatedAt,
      sections: [{ columns: opts.columns, body: opts.body }],
      fileName: `${opts.fileBase}-${stamp()}.pdf`,
      orientation: 'landscape',
      columnWidthPercents: opts.pdfWidths,
    });
  } else {
    await downloadBrandedReportExcel({
      reportName: opts.reportName,
      summaryItems: opts.summaryItems,
      generatedAt,
      sections: [
        {
          columns: opts.columns,
          body: opts.body,
          valueAlign: 'left',
          numberFormats: opts.columns.map((_, i) => (opts.numberCols.includes(i) ? '0' : undefined)),
        },
      ],
      fileName: `${opts.fileBase}-${stamp()}.xlsx`,
      sheetName: opts.reportName,
      orientation: 'landscape',
      columnWidths: opts.excelWidths,
    });
  }
}

export async function downloadInventoryItems(
  format: Format,
  items: InventoryItemRow[],
  filters: { category: string; search: string }
) {
  const c = (i: InventoryItemRow, k: number) => i.counts.byCondition[k] ?? 0;
  const body = items.map((i) => [
    i.name,
    i.sku,
    dash(i.categoryName),
    i.counts.total,
    i.counts.inRooms,
    i.counts.total - i.counts.inRooms,
    c(i, INVENTORY_CONDITION.available),
    c(i, INVENTORY_CONDITION.underRepair),
    c(i, INVENTORY_CONDITION.broken),
    c(i, INVENTORY_CONDITION.missing),
    c(i, INVENTORY_CONDITION.disposed),
  ]);
  const sum = (col: number) => body.reduce((n, r) => n + (r[col] as number), 0);
  body.push(['Total', '', '', sum(3), sum(4), sum(5), sum(6), sum(7), sum(8), sum(9), sum(10)]);

  await save(format, {
    reportName: 'Inventory Items',
    fileBase: 'inventory-items',
    summaryItems: [
      { label: 'Category', value: filters.category },
      { label: 'Search', value: filters.search || '—' },
      { label: 'Items', value: String(items.length) },
      { label: 'Units', value: String(sum(3)) },
      { label: 'In rooms', value: String(sum(4)) },
      { label: 'Available', value: String(sum(6)) },
      { label: 'Under repair', value: String(sum(7)) },
      { label: 'Broken', value: String(sum(8)) },
      { label: 'Missing', value: String(sum(9)) },
    ],
    columns: ['Item', 'SKU', 'Category', 'Units', 'In rooms', 'Not in a room', 'Available', 'Under repair', 'Broken', 'Missing', 'Disposed'],
    body,
    pdfWidths: [18, 12, 12, 7, 7, 8, 8, 8, 7, 7, 6],
    excelWidths: [24, 16, 16, 8, 9, 11, 10, 12, 9, 9, 9],
    numberCols: [3, 4, 5, 6, 7, 8, 9, 10],
  });
}

export async function downloadInventoryUnits(
  format: Format,
  units: InventoryUnitRow[],
  filters: { item: string; condition: string; branch: string; place: string; search: string }
) {
  const body = units.map((u) => [
    u.assetTag,
    u.itemName,
    dash(u.serialNo),
    dash(u.locationName),
    u.roomId ? `Room ${u.roomNumber ?? ''}`.trim() : 'Store',
    dash(u.zoneName),
    dash(u.departmentName),
    inventoryConditionMeta(u.condition).label,
    dash(u.notes),
  ]);
  const count = (k: number) => units.filter((u) => u.condition === k).length;

  await save(format, {
    reportName: 'Inventory Units',
    fileBase: 'inventory-units',
    summaryItems: [
      { label: 'Item', value: filters.item },
      { label: 'Condition', value: filters.condition },
      { label: 'Branch', value: filters.branch },
      { label: 'Place', value: filters.place },
      { label: 'Search', value: filters.search || '—' },
      { label: 'Units', value: String(units.length) },
      { label: 'Available', value: String(count(INVENTORY_CONDITION.available)) },
      { label: 'Under repair', value: String(count(INVENTORY_CONDITION.underRepair)) },
      { label: 'Broken', value: String(count(INVENTORY_CONDITION.broken)) },
      { label: 'Missing', value: String(count(INVENTORY_CONDITION.missing)) },
      { label: 'Disposed', value: String(count(INVENTORY_CONDITION.disposed)) },
    ],
    columns: ['Asset tag', 'Item', 'Serial no.', 'Branch', 'Room / store', 'Zone', 'Department', 'Condition', 'Notes'],
    body,
    pdfWidths: [11, 14, 11, 12, 9, 9, 12, 9, 13],
    excelWidths: [14, 20, 14, 18, 12, 12, 16, 12, 28],
    numberCols: [],
  });
}
