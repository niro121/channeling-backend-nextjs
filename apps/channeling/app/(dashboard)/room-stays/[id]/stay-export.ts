'use client';

/**
 * Stay summary export (Excel / PDF), with the same branded header and footer as the reports.
 *
 * Patient-sensitive data is deliberately left out: no patient name, BHT number, phone, contacts,
 * chat, concern text or quotes, request details, rating comments, photos or signatures. Who asked
 * is shown only as "Patient" / "Contact". What is kept is about the room and the staff's work:
 * the stay's times, the checklists, request categories and statuses, and ratings.
 */

import {
  downloadBrandedReportExcel,
  downloadBrandedReportPdf,
  type BrandedPdfSummaryItem,
} from '@/components/common/report-print';
import { CHECKLIST_KIND_LABEL, type ChecklistAnswer, type FormItem, type StayDetail, type SubmissionRow } from '@/types/room-checklist';
import { ROOM_REQUEST_CATEGORY_LABEL, ROOM_REQUEST_STATUS_LABEL } from '@/types/room-request';
import { STAY_STATUS_BADGE, formatDateTime } from '../stays-list';

const REPORT_NAME = 'Room Stay Summary';
const CHECKLIST_COLUMNS = ['Section', 'Item', 'Result', 'Note'];
const ISSUE_COLUMNS = ['Checklist', 'Item', 'Issue', ''];
const REQUEST_COLUMNS = ['Time', 'Request', 'Asked by', 'Status · handled by'];
const RATING_COLUMNS = ['Time', 'Rating', 'From', ''];

type Row = string[];
type Section = { title: string; columns: string[]; body: Row[] };

const dash = (v: string | null | undefined) => (v && v.trim() ? v.trim() : '—');
const askedBy = (role: 'patient' | 'contact' | null) => (role === 'patient' ? 'Patient' : role === 'contact' ? 'Contact' : '—');
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const photoCount = (a: ChecklistAnswer | undefined) => (a?.photos?.length ? `${a.photos.length} photo${a.photos.length === 1 ? '' : 's'}` : '');

/** One or more rows for a checklist item (inventory and returns get a row per unit / thing). */
function itemRows(section: string, item: FormItem, a: ChecklistAnswer | undefined): Row[] {
  const note = [a?.note?.trim(), photoCount(a)].filter(Boolean).join(' · ');
  const one = (result: string): Row[] => [[section, item.label, result, note || '—']];
  switch (item.type) {
    case 'tick':
      return one(a?.value === true ? 'Done' : item.required ? 'Not done' : '—');
    case 'pass_fail':
      return one(a?.value === 'pass' ? 'Pass' : a?.value === 'fail' ? 'Fail' : '—');
    case 'number':
    case 'text':
      return one(a?.value != null && a.value !== '' ? String(a.value) : '—');
    case 'signature':
      return one(typeof a?.value === 'string' ? 'Signed' : '—');
    case 'photo':
      return one(photoCount(a) || '—');
    case 'handover':
      if (item.returns) {
        const got = new Map((a?.returns ?? []).map((r) => [r.key, r]));
        if (!item.returns.length) return one('Nothing to return');
        return item.returns.map((r) => {
          const g = got.get(r.key);
          return [section, `${item.label}: ${r.label}`, `Returned ${g?.returnedQty ?? 0} of ${r.givenQty}`, dash(g?.note)];
        });
      }
      return one(`Given ${a?.qty ?? 0}`);
    case 'inventory': {
      const units = item.units ?? [];
      if (!units.length) return one('Nothing was in the room');
      const states = new Map((a?.units ?? []).map((u) => [u.unitId, u]));
      return units.map((u) => {
        const st = states.get(u.unitId);
        return [section, `${u.itemName} (${u.assetTag})`, st ? cap(st.state) : '—', dash(st?.note)];
      });
    }
  }
}

function checklistSection(s: SubmissionRow): Section {
  const answers = new Map(s.answers.map((a) => [a.itemId, a]));
  const body: Row[] = [];
  for (const section of s.sections) {
    for (const item of section.items) body.push(...itemRows(section.title, item, answers.get(item.id)));
  }
  if (s.overrideReason) {
    body.push(['Override', `Finished with failed items${s.overrideByName ? ` (by ${s.overrideByName})` : ''}`, '', s.overrideReason]);
  }
  const by = s.submittedByName ? ` · ${s.submittedByName}` : '';
  return {
    title: `${CHECKLIST_KIND_LABEL[s.kind]}: ${s.templateName}${s.templateVersion ? ` v${s.templateVersion}` : ''} · ${formatDateTime(s.submittedAt)}${by}`,
    columns: CHECKLIST_COLUMNS,
    body: body.length ? body : [['—', 'No items', '', '']],
  };
}

function buildSections(stay: StayDetail): Section[] {
  const sections: Section[] = [];

  const issues = stay.submissions.flatMap((s) => s.issues.map((i) => [CHECKLIST_KIND_LABEL[s.kind], i.itemLabel, i.detail, '']));
  if (issues.length) sections.push({ title: 'Issues found', columns: ISSUE_COLUMNS, body: issues });

  const order = { check_in: 0, check_out: 1 } as Record<string, number>;
  [...stay.submissions]
    .sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.submittedAt.localeCompare(b.submittedAt))
    .forEach((s) => sections.push(checklistSection(s)));

  const requests = stay.requests ?? [];
  if (requests.length) {
    sections.push({
      title: 'Requests from the room',
      columns: REQUEST_COLUMNS,
      body: requests.map((r) => [
        formatDateTime(r.createdAt),
        ROOM_REQUEST_CATEGORY_LABEL[r.category],
        askedBy(r.requestedByRole),
        `${ROOM_REQUEST_STATUS_LABEL[r.status]}${r.handledByName && r.status !== 'new' ? ` · ${r.handledByName}` : ''}`,
      ]),
    });
  }

  const feedback = stay.feedback ?? [];
  if (feedback.length) {
    sections.push({
      title: 'Ratings',
      columns: RATING_COLUMNS,
      body: feedback.map((f) => [formatDateTime(f.createdAt), `${f.rating} / 5`, f.byRole === 'patient' ? 'Patient' : 'Contact', '']),
    });
  }
  return sections;
}

export async function downloadStaySummary(stay: StayDetail, format: 'excel' | 'pdf'): Promise<void> {
  const sections = buildSections(stay);
  const cancelled = stay.status === 'cancelled';
  const concerns = stay.concerns ?? [];
  const openConcerns = concerns.filter((c) => c.status !== 'resolved').length;
  const requests = stay.requests ?? [];
  const openRequests = requests.filter((r) => r.status === 'new' || r.status === 'in_progress').length;
  const issueCount = stay.submissions.reduce((n, s) => n + s.issues.length, 0);
  const ratings = (stay.feedback ?? []).map((f) => f.rating);

  const summaryItems: BrandedPdfSummaryItem[] = [
    { label: 'Room', value: stay.roomNumber },
    { label: 'Zone', value: dash(stay.zoneName) },
    { label: 'Department', value: dash(stay.departmentName) },
    { label: 'Status', value: STAY_STATUS_BADGE[stay.status].label },
    { label: 'Checked in', value: formatDateTime(stay.checkedInAt) },
    { label: 'Checked in by', value: dash(stay.checkedInByName) },
    { label: cancelled ? 'Cancelled' : 'Checked out', value: stay.checkedOutAt ? formatDateTime(stay.checkedOutAt) : 'Still in room' },
    { label: cancelled ? 'Cancelled by' : 'Checked out by', value: dash(stay.checkedOutByName) },
    { label: 'Checklist issues', value: String(issueCount) },
    { label: 'Requests', value: `${requests.length}${openRequests ? ` (${openRequests} open)` : ''}` },
    { label: 'Concerns', value: `${concerns.length}${openConcerns ? ` (${openConcerns} open)` : ''}` },
    {
      label: 'Rating',
      value: ratings.length ? `${(ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1)} / 5 (${ratings.length})` : '—',
    },
    ...(stay.cancelReason ? [{ label: 'Reason for cancelling', value: stay.cancelReason, fullWidth: true }] : []),
  ];

  const generatedAt = new Date().toLocaleString();
  const base = `stay-summary-room-${stay.roomNumber.replace(/[^a-z0-9-]+/gi, '-')}-${stay.checkedInAt.slice(0, 10)}`;

  if (format === 'pdf') {
    await downloadBrandedReportPdf({
      reportName: REPORT_NAME,
      summaryItems,
      generatedAt,
      sections,
      fileName: `${base}.pdf`,
      orientation: 'portrait',
      compactTable: true,
      columnWidthPercents: [20, 32, 20, 28],
    });
  } else {
    await downloadBrandedReportExcel({
      reportName: REPORT_NAME,
      summaryItems,
      generatedAt,
      sections: sections.map((s) => ({ ...s, valueAlign: 'left' as const })),
      fileName: `${base}.xlsx`,
      sheetName: 'Stay Summary',
      orientation: 'portrait',
      compactTable: true,
      columnWidths: [20, 34, 22, 34],
      extraWrapColumnIndexes: [2, 3],
    });
  }
}
