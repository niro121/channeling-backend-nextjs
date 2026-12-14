'use client';

/**
 * Room Stays list export (Excel / PDF) with the branded report header and footer.
 * The rows come from exportStaysAction, which already leaves out the patient's name, BHT,
 * phone and contacts. The search text is not printed either, since it may be a name or BHT.
 */

import {
  downloadBrandedReportExcel,
  downloadBrandedReportPdf,
  type BrandedPdfSummaryItem,
} from '@/components/common/report-print';
import type { StayExportRow } from '@/app/actions/room-checklist.actions';
import { STAY_STATUS_BADGE, formatDateTime } from './stays-list';

const REPORT_NAME = 'Room Stays';
const COLUMNS = ['Room', 'Zone / Department', 'Checked in', 'Checked in by', 'Checked out', 'Checked out by', 'Status', 'Checklist issues', 'Open concerns'];
const STATUS_FILTER_LABEL: Record<string, string> = {
  all: 'All stays',
  occupied: 'In room',
  closed: 'Checked out',
  cancelled: 'Cancelled',
};

const dash = (v: string | null | undefined) => (v && v.trim() ? v : '—');

export async function downloadStaysList(
  format: 'excel' | 'pdf',
  data: { rows: StayExportRow[]; total: number; limited: boolean },
  filters: { status: string; q: string; issuesOnly: boolean; from: string; to: string }
): Promise<void> {
  const { rows } = data;
  const body = rows.map((s) => [
    `Room ${s.roomNumber}`,
    [s.zoneName, s.departmentName].filter(Boolean).join(' · ') || '—',
    formatDateTime(s.checkedInAt),
    dash(s.checkedInByName),
    s.checkedOutAt ? formatDateTime(s.checkedOutAt) : '—',
    dash(s.checkedOutByName),
    STAY_STATUS_BADGE[s.status].label,
    s.hasIssues ? 'Yes' : 'No',
    s.openConcerns,
  ]);

  const count = (st: string) => rows.filter((r) => r.status === st).length;
  const summaryItems: BrandedPdfSummaryItem[] = [
    { label: 'Status', value: STATUS_FILTER_LABEL[filters.status] ?? 'All stays' },
    { label: 'Checked in from', value: filters.from || '—' },
    { label: 'Checked in to', value: filters.to || '—' },
    { label: 'Issues only', value: filters.issuesOnly ? 'Yes' : 'No' },
    { label: 'Search', value: filters.q.trim() ? 'Applied (not shown)' : '—' },
    { label: 'Stays', value: data.limited ? `${rows.length} of ${data.total}` : String(rows.length) },
    { label: 'In room', value: String(count('occupied')) },
    { label: 'Checked out', value: String(count('closed')) },
    { label: 'Cancelled', value: String(count('cancelled')) },
    { label: 'With checklist issues', value: String(rows.filter((r) => r.hasIssues).length) },
    { label: 'With open concerns', value: String(rows.filter((r) => r.openConcerns > 0).length) },
    { label: 'Patient details', value: 'Left out (name, BHT, phone, contacts)', fullWidth: true },
  ];

  const generatedAt = new Date().toLocaleString();
  const fileBase = `room-stays-${new Date().toISOString().slice(0, 10)}`;

  if (format === 'pdf') {
    await downloadBrandedReportPdf({
      reportName: REPORT_NAME,
      summaryItems,
      generatedAt,
      sections: [{ columns: COLUMNS, body }],
      fileName: `${fileBase}.pdf`,
      orientation: 'landscape',
      columnWidthPercents: [8, 16, 13, 12, 13, 12, 9, 8, 9],
    });
  } else {
    await downloadBrandedReportExcel({
      reportName: REPORT_NAME,
      summaryItems,
      generatedAt,
      sections: [{ columns: COLUMNS, body, valueAlign: 'left', numberFormats: [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, '0'] }],
      fileName: `${fileBase}.xlsx`,
      sheetName: REPORT_NAME,
      orientation: 'landscape',
      columnWidths: [11, 22, 18, 16, 18, 16, 12, 10, 10],
    });
  }
}
