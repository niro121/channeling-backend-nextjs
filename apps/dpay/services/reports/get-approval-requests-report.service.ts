import prisma, { Prisma } from '@/lib/prisma';
import { getReportMax } from '@/lib/report-limits';
import { parseReportDateTimeSl } from '@/lib/parse-report-datetime';
import { paymentMethodLabel } from '@/lib/receipts/helpers';
import {
  BILL_APPROVAL_STATUS,
  BILL_APPROVAL_TYPES,
  billApprovalTypeLabel,
  type BillApprovalType,
} from '@/types/patient-bill-approval-request';
import {
  BILL_EDIT_FIELD_LABELS,
  BILL_EDIT_REQUEST_STATUS,
  type BillEditField,
} from '@/types/patient-bill-edit-request';
import type {
  ApprovalRequestsReportQuery,
  ApprovalRequestsReportResult,
  ApprovalRequestsReportRow,
} from '@/types/approval-requests-report';

const MAX_RANGE_DAYS = 31;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Type value used in the filter for bill edit requests (they live in their own table). */
export const BILL_EDIT_REPORT_TYPE = 'bill_edit';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  completed: 'Completed',
};

/** Filter key -> numeric status on PatientBillApprovalRequest. */
const APPROVAL_STATUS_BY_KEY: Record<string, number> = {
  pending: BILL_APPROVAL_STATUS.PENDING,
  approved: BILL_APPROVAL_STATUS.APPROVED,
  rejected: BILL_APPROVAL_STATUS.REJECTED,
  withdrawn: BILL_APPROVAL_STATUS.WITHDRAWN,
  completed: BILL_APPROVAL_STATUS.COMPLETED,
};

/** Numeric status on PatientBillApprovalRequest -> filter key. */
const APPROVAL_STATUS_KEY: Record<number, string> = {
  [BILL_APPROVAL_STATUS.PENDING]: 'pending',
  [BILL_APPROVAL_STATUS.APPROVED]: 'approved',
  [BILL_APPROVAL_STATUS.REJECTED]: 'rejected',
  [BILL_APPROVAL_STATUS.WITHDRAWN]: 'withdrawn',
  [BILL_APPROVAL_STATUS.COMPLETED]: 'completed',
};

/** Filter key -> string status on PatientBillEditRequest. Bill edits never reach "completed". */
const EDIT_STATUS_BY_KEY: Record<string, string> = {
  pending: BILL_EDIT_REQUEST_STATUS.pending,
  approved: BILL_EDIT_REQUEST_STATUS.approved,
  rejected: BILL_EDIT_REQUEST_STATUS.rejected,
  withdrawn: BILL_EDIT_REQUEST_STATUS.withdrawn,
};

const approvalSelect = {
  id: true,
  type: true,
  status: true,
  receiptId: true,
  amount: true,
  remarks: true,
  refundPaymentMethod: true,
  bank: true,
  cardReference: true,
  slipReference: true,
  slipDate: true,
  requestedByName: true,
  createdAt: true,
  withdrawnAt: true,
  approvedByName: true,
  approvedAt: true,
  rejectedByName: true,
  rejectedAt: true,
  rejectReason: true,
  completedAt: true,
  completedReference: true,
  bill: { select: { billNumber: true, bxtNumber: true, customerName: true } },
} satisfies Prisma.PatientBillApprovalRequestSelect;

const editSelect = {
  id: true,
  status: true,
  changedFields: true,
  remarks: true,
  requestedByName: true,
  createdAt: true,
  withdrawnAt: true,
  approvedByName: true,
  approvedAt: true,
  rejectedByName: true,
  rejectedAt: true,
  rejectReason: true,
  bill: { select: { billNumber: true, bxtNumber: true, customerName: true } },
} satisfies Prisma.PatientBillEditRequestSelect;

type ApprovalRecord = Prisma.PatientBillApprovalRequestGetPayload<{ select: typeof approvalSelect }>;
type EditRecord = Prisma.PatientBillEditRequestGetPayload<{ select: typeof editSelect }>;

type DateWhere =
  | { createdAt: Prisma.DateTimeFilter }
  | {
      OR: Array<
        { approvedAt: Prisma.DateTimeNullableFilter } | { rejectedAt: Prisma.DateTimeNullableFilter }
      >;
    };

function normAll(value: string | undefined): string {
  const s = (value ?? '').trim();
  return s || '__all__';
}

function dateWhere(dateField: 'requested' | 'decided', from: Date, to: Date): DateWhere {
  return dateField === 'decided'
    ? { OR: [{ approvedAt: { gte: from, lte: to } }, { rejectedAt: { gte: from, lte: to } }] }
    : { createdAt: { gte: from, lte: to } };
}

function fail(message: string): ApprovalRequestsReportResult {
  return { success: false, data: [], totalRecords: 0, message };
}

function joinParts(parts: Array<string | null | undefined | false>, separator = ' · '): string {
  return parts.filter((part): part is string => Boolean(part)).join(separator);
}

function billParts(bill: { billNumber: string; bxtNumber: string }, receiptNumber?: string | null) {
  return [
    bill.bxtNumber ? `BHT ${bill.bxtNumber}` : null,
    bill.billNumber ? `Bill ${bill.billNumber}` : null,
    receiptNumber ? `Receipt ${receiptNumber}` : null,
  ];
}

function mapApproval(
  row: ApprovalRecord,
  receiptNumbers: Map<string, string>
): ApprovalRequestsReportRow {
  const statusKey = APPROVAL_STATUS_KEY[row.status] ?? 'pending';
  const receiptNumber = row.receiptId ? (receiptNumbers.get(row.receiptId) ?? null) : null;
  const refundMethod =
    row.refundPaymentMethod != null ? paymentMethodLabel(row.refundPaymentMethod) : null;
  const paymentMode = joinParts([
    refundMethod,
    row.bank,
    row.cardReference,
    row.slipReference ? `Slip ${row.slipReference}` : null,
    row.slipDate,
  ]);

  return {
    id: row.id,
    type: row.type,
    typeLabel: billApprovalTypeLabel(row.type as BillApprovalType),
    status: statusKey,
    statusLabel: STATUS_LABELS[statusKey] ?? statusKey,
    paymentMode: paymentMode || '—',
    details: row.bill.customerName || '—',
    detailsSub: joinParts(billParts(row.bill, receiptNumber)),
    amount: row.amount,
    requestedByName: row.requestedByName?.trim() || 'Unknown',
    requestedAt: row.createdAt,
    withdrawnAt: row.withdrawnAt,
    approvedByName: row.approvedByName ?? null,
    approvedAt: row.approvedAt,
    rejectedByName: row.rejectedByName ?? null,
    rejectedAt: row.rejectedAt,
    completedAt: row.completedAt,
    completedReference: row.completedReference ?? null,
    remarks: row.remarks ?? '',
    rejectReason: row.rejectReason ?? null,
  };
}

function mapEdit(row: EditRecord): ApprovalRequestsReportRow {
  const changed = row.changedFields
    .map((field) => BILL_EDIT_FIELD_LABELS[field as BillEditField] ?? field)
    .join(', ');

  return {
    id: row.id,
    type: BILL_EDIT_REPORT_TYPE,
    typeLabel: 'Bill edit',
    status: row.status,
    statusLabel: STATUS_LABELS[row.status] ?? row.status,
    paymentMode: '—',
    details: row.bill.customerName || '—',
    detailsSub: joinParts([...billParts(row.bill), changed ? `Changed: ${changed}` : null]),
    amount: null,
    requestedByName: row.requestedByName?.trim() || 'Unknown',
    requestedAt: row.createdAt,
    withdrawnAt: row.withdrawnAt,
    approvedByName: row.approvedByName ?? null,
    approvedAt: row.approvedAt,
    rejectedByName: row.rejectedByName ?? null,
    rejectedAt: row.rejectedAt,
    completedAt: null,
    completedReference: null,
    remarks: row.remarks ?? '',
    rejectReason: row.rejectReason ?? null,
  };
}

/**
 * Bill approval requests (cancel, payment cancel, excess refund, original copy) and
 * bill edit requests, in one list. Same filters and caps as Channeling's Approval Requests Report.
 */
export async function getApprovalRequestsReport(
  query: ApprovalRequestsReportQuery
): Promise<ApprovalRequestsReportResult> {
  const from = parseReportDateTimeSl(query.dateFrom, false);
  const to = parseReportDateTimeSl(query.dateTo, true);
  if (!from || !to) {
    return fail('From date and to date are required.');
  }
  if (from.getTime() > to.getTime()) {
    return fail('From date must be before or equal to to date.');
  }
  const daySpan = Math.floor((to.getTime() - from.getTime()) / DAY_MS) + 1;
  if (daySpan > MAX_RANGE_DAYS) {
    return fail(`Date range is too large. Please select ${MAX_RANGE_DAYS} days or less.`);
  }

  const dateField = normAll(query.dateField).toLowerCase() === 'decided' ? 'decided' : 'requested';
  const typeFilter = normAll(query.type);
  const statusKey = normAll(query.status).toLowerCase();
  const requestedById = normAll(query.requestedById);
  const decidedById = normAll(query.decidedById);

  const isEditType = typeFilter === BILL_EDIT_REPORT_TYPE;
  const isApprovalType = (BILL_APPROVAL_TYPES as string[]).includes(typeFilter);
  const approvalStatus = APPROVAL_STATUS_BY_KEY[statusKey];
  const editStatus = EDIT_STATUS_BY_KEY[statusKey];
  const statusAll = statusKey === '__all__';

  const includeApprovals = !isEditType && (statusAll || approvalStatus !== undefined);
  const includeEdits = !isApprovalType && (statusAll || editStatus !== undefined);

  const decidedFilter =
    decidedById !== '__all__' ? { OR: [{ approvedBy: decidedById }, { rejectedBy: decidedById }] } : {};
  const requestedFilter = requestedById !== '__all__' ? { requestedBy: requestedById } : {};

  const approvalWhere: Prisma.PatientBillApprovalRequestWhereInput = {
    AND: [
      dateWhere(dateField, from, to),
      isApprovalType ? { type: typeFilter } : {},
      !statusAll && approvalStatus !== undefined ? { status: approvalStatus } : {},
      decidedFilter,
      requestedFilter,
    ],
  };

  const editWhere: Prisma.PatientBillEditRequestWhereInput = {
    AND: [
      dateWhere(dateField, from, to),
      !statusAll && editStatus !== undefined ? { status: editStatus } : {},
      decidedFilter,
      requestedFilter,
    ],
  };

  const [approvalCount, editCount] = await Promise.all([
    includeApprovals ? prisma.patientBillApprovalRequest.count({ where: approvalWhere }) : 0,
    includeEdits ? prisma.patientBillEditRequest.count({ where: editWhere }) : 0,
  ]);
  const totalRecords = approvalCount + editCount;
  const cap = getReportMax();
  if (totalRecords > cap) {
    return fail(
      `Too many records (${totalRecords.toLocaleString('en-US')}). Please narrow the date range or filters (max ${cap.toLocaleString('en-US')}).`
    );
  }

  const [approvalRows, editRows] = await Promise.all([
    includeApprovals
      ? prisma.patientBillApprovalRequest.findMany({
          where: approvalWhere,
          select: approvalSelect,
          orderBy: { createdAt: 'desc' },
        })
      : Promise.resolve([] as ApprovalRecord[]),
    includeEdits
      ? prisma.patientBillEditRequest.findMany({
          where: editWhere,
          select: editSelect,
          orderBy: { createdAt: 'desc' },
        })
      : Promise.resolve([] as EditRecord[]),
  ]);

  const receiptIds = [
    ...new Set(approvalRows.map((row) => row.receiptId).filter((id): id is string => Boolean(id))),
  ];
  const receipts =
    receiptIds.length > 0
      ? await prisma.patientBillReceipt.findMany({
          where: { id: { in: receiptIds } },
          select: { id: true, receiptNumber: true },
        })
      : [];
  const receiptNumbers = new Map(receipts.map((receipt) => [receipt.id, receipt.receiptNumber]));

  const data = [
    ...approvalRows.map((row) => mapApproval(row, receiptNumbers)),
    ...editRows.map(mapEdit),
  ].sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime());

  return { success: true, data, totalRecords: data.length };
}
