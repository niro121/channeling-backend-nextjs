'use client';

/**
 * Checklist form export (Excel / PDF) with the branded report header and footer: what the form
 * asks, in order, with each item's rules, and a sign-off table so it can be printed, approved
 * and filed. Exports the saved version, not unsaved edits.
 */

import {
  downloadBrandedReportExcel,
  downloadBrandedReportPdf,
  type BrandedPdfSummaryItem,
} from '@/components/common/report-print';
import {
  CHECKLIST_ITEM_TYPE_LABEL,
  CHECKLIST_KIND_LABEL,
  type ChecklistItem,
  type ChecklistScopeOptions,
  type TemplateRow,
} from '@/types/room-checklist';

const COLUMNS = ['No.', 'Item', 'Answer type', 'Rules', 'Guidance for the GRO'];
const SIGN_OFF_COLUMNS = ['Role', 'Name', 'Designation', 'Signature', 'Date'];
// Blank lines give room to sign on paper.
const BLANK = '\n\n';

function rules(it: ChecklistItem): string {
  const r = [it.required ? 'Required' : 'Optional'];
  if (it.blocking) r.push('A failure blocks finishing (needs an override)');
  if (it.evidenceOnFail) r.push('A failure needs a note or photo');
  if (it.type === 'handover' && it.defaultQty != null) r.push(`Usually ${it.defaultQty} given`);
  if (it.type === 'inventory') r.push('Lists every unit in the room');
  return r.join('; ');
}

function appliesTo(t: TemplateRow, scope: ChecklistScopeOptions): string {
  if (t.appliesToAll) return 'All rooms (a zone, department or room form still wins over this one)';
  const name = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? 'Deleted';
  const parts = [
    ...t.zoneIds.map((id) => `Zone ${name(scope.zones, id)}`),
    ...t.departmentIds.map((id) => `Department ${name(scope.departments, id)}`),
    ...t.roomIds.map((id) => `Room ${name(scope.rooms, id)}`),
  ];
  return parts.length ? parts.join(', ') : 'No rooms yet';
}

export async function downloadChecklistForm(
  format: 'excel' | 'pdf',
  t: TemplateRow,
  scope: ChecklistScopeOptions,
  statusLabel: string
): Promise<void> {
  let n = 0;
  const sections = t.sections.map((s) => ({
    title: s.title || 'Untitled section',
    columns: COLUMNS,
    body: s.items.length
      ? s.items.map((it) => [String(++n), it.label, CHECKLIST_ITEM_TYPE_LABEL[it.type], rules(it), it.help?.trim() || '—'])
      : [['', 'No items', '', '', '']],
  }));
  sections.push({
    title: 'Approval',
    columns: SIGN_OFF_COLUMNS,
    body: ['Prepared by', 'Reviewed by', 'Approved by'].map((role) => [role, BLANK, '', '', '']),
  });

  const required = t.sections.reduce((k, s) => k + s.items.filter((i) => i.required).length, 0);
  const summaryItems: BrandedPdfSummaryItem[] = [
    { label: 'Form', value: t.name },
    { label: 'Used at', value: CHECKLIST_KIND_LABEL[t.kind] },
    { label: 'Status', value: `${statusLabel} · version ${t.version}` },
    { label: 'Sections', value: String(t.sections.length) },
    { label: 'Items', value: `${n} (${required} required)` },
    { label: 'Last changed', value: `${new Date(t.updatedAt).toLocaleString()}${t.updatedByName ? ` by ${t.updatedByName}` : ''}` },
    { label: 'Applies to', value: appliesTo(t, scope), fullWidth: true },
  ];

  const generatedAt = new Date().toLocaleString();
  const fileBase = `checklist-${t.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'form'}-v${t.version}`;
  const reportName = `${CHECKLIST_KIND_LABEL[t.kind]} Checklist`;

  if (format === 'pdf') {
    await downloadBrandedReportPdf({
      reportName,
      summaryItems,
      generatedAt,
      sections,
      fileName: `${fileBase}.pdf`,
      orientation: 'portrait',
      compactTable: true,
      columnWidthPercents: [7, 30, 14, 25, 24],
    });
  } else {
    await downloadBrandedReportExcel({
      reportName,
      summaryItems,
      generatedAt,
      sections: sections.map((s) => ({ ...s, valueAlign: 'left' as const })),
      fileName: `${fileBase}.xlsx`,
      sheetName: 'Checklist',
      orientation: 'portrait',
      compactTable: true,
      columnWidths: [6, 32, 14, 30, 30],
      extraWrapColumnIndexes: [2, 3, 4],
    });
  }
}
