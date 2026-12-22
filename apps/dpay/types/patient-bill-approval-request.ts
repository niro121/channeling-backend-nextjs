import type { PatientBillPaymentMethod } from '@/types/patient-bill';

/**
 * Permission actions (resource `approvals`) that let a user approve or reject each request type.
 * Mirrors Channeling's APPROVAL_ACTION.
 */
export const APPROVE_BILL_CANCEL = 'approve-bill-cancel';
export const APPROVE_RECEIPT_CANCEL = 'approve-receipt-cancel';
export const APPROVE_OVERPAYMENT_REFUND = 'approve-overpayment-refund';
export const APPROVE_ORIGINAL_COPY = 'approve-original-copy';

export const BILL_APPROVAL_TYPE = {
  BILL_CANCEL: 'bill_cancel',
  RECEIPT_CANCEL: 'receipt_cancel',
  OVERPAYMENT_REFUND: 'overpayment_refund',
  /** Allows one more original copy of the professional bill to be printed. Changes no money. */
  ORIGINAL_COPY: 'original_copy'
} as const;

export type BillApprovalType = (typeof BILL_APPROVAL_TYPE)[keyof typeof BILL_APPROVAL_TYPE];

export const BILL_APPROVAL_TYPES: BillApprovalType[] = Object.values(BILL_APPROVAL_TYPE);

/**
 * Cancel and refund requests freeze the bill while open (no pay, edit, close).
 * An original copy request only changes what the next print is labelled, so it never freezes.
 */
export function billApprovalFreezesBill(type: string): boolean {
  return type !== BILL_APPROVAL_TYPE.ORIGINAL_COPY;
}

/**
 * status: 0=PENDING, 1=APPROVED, 2=REJECTED, 3=WITHDRAWN, 4=COMPLETED
 * (same numbers as Channeling's ApprovalRequest).
 */
export const BILL_APPROVAL_STATUS = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
  WITHDRAWN: 3,
  COMPLETED: 4
} as const;

export type BillApprovalStatus = (typeof BILL_APPROVAL_STATUS)[keyof typeof BILL_APPROVAL_STATUS];

/** A request is open while it is waiting for a decision or waiting for the requester to complete it. */
export const OPEN_BILL_APPROVAL_STATUSES: BillApprovalStatus[] = [
  BILL_APPROVAL_STATUS.PENDING,
  BILL_APPROVAL_STATUS.APPROVED
];

export function billApprovalStatusLabel(status: number): string {
  switch (status) {
    case BILL_APPROVAL_STATUS.PENDING:
      return 'Pending';
    case BILL_APPROVAL_STATUS.APPROVED:
      return 'Approved';
    case BILL_APPROVAL_STATUS.REJECTED:
      return 'Rejected';
    case BILL_APPROVAL_STATUS.WITHDRAWN:
      return 'Withdrawn';
    case BILL_APPROVAL_STATUS.COMPLETED:
      return 'Completed';
    default:
      return 'Unknown';
  }
}

export function billApprovalTypeLabel(type: string): string {
  switch (type) {
    case BILL_APPROVAL_TYPE.BILL_CANCEL:
      return 'Bill cancellation';
    case BILL_APPROVAL_TYPE.RECEIPT_CANCEL:
      return 'Payment cancellation';
    case BILL_APPROVAL_TYPE.OVERPAYMENT_REFUND:
      return 'Excess refund';
    case BILL_APPROVAL_TYPE.ORIGINAL_COPY:
      return 'Original copy';
    default:
      return type;
  }
}

/** Short word used in sentences, e.g. "open cancel request". */
export function billApprovalTypeNoun(type: string): string {
  switch (type) {
    case BILL_APPROVAL_TYPE.BILL_CANCEL:
      return 'bill cancellation';
    case BILL_APPROVAL_TYPE.RECEIPT_CANCEL:
      return 'payment cancellation';
    case BILL_APPROVAL_TYPE.OVERPAYMENT_REFUND:
      return 'excess refund';
    case BILL_APPROVAL_TYPE.ORIGINAL_COPY:
      return 'original copy';
    default:
      return 'request';
  }
}

export function approvePermissionForBillApprovalType(type: string): string {
  if (type === BILL_APPROVAL_TYPE.BILL_CANCEL) return APPROVE_BILL_CANCEL;
  if (type === BILL_APPROVAL_TYPE.RECEIPT_CANCEL) return APPROVE_RECEIPT_CANCEL;
  if (type === BILL_APPROVAL_TYPE.ORIGINAL_COPY) return APPROVE_ORIGINAL_COPY;
  return APPROVE_OVERPAYMENT_REFUND;
}

/** Checklist the requester ticks before asking. */
export const BILL_APPROVAL_CONFIRMATIONS = [
  { id: 'receipt', label: 'Original receipt / bill copy is available.', required: true }
] as const;

export type BillApprovalConfirmations = { receipt: boolean };

export function emptyBillApprovalConfirmations(): BillApprovalConfirmations {
  return { receipt: false };
}

export function parseBillApprovalConfirmations(raw: unknown): BillApprovalConfirmations | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = (raw as Record<string, unknown>).receipt;
  if (typeof value !== 'boolean') return null;
  return { receipt: value };
}

/** How the money goes back. Same shape the existing refund dialogs collect. */
export type BillApprovalRefundInput = {
  refundPaymentMethod: PatientBillPaymentMethod;
  bank?: string;
  bankId?: string;
  cardReference?: string;
  slipReference?: string;
  slipDate?: string;
};

export type RequestBillApprovalInput = {
  type: BillApprovalType;
  billId?: string;
  receiptId?: string;
  remarks: string;
  /** Required for receipt_cancel and overpayment_refund, and for bill_cancel when payments exist. */
  refund?: BillApprovalRefundInput;
  confirmations: BillApprovalConfirmations;
};

export type BillApprovalRequestItem = {
  id: string;
  type: BillApprovalType;
  status: BillApprovalStatus;
  billId: string;
  billNumber: string;
  bxtNumber: string;
  customerName: string;
  receiptId: string | null;
  receiptNumber: string | null;
  amount: number;
  remarks: string;
  refundPaymentMethod: number | null;
  bank: string | null;
  cardReference: string | null;
  slipReference: string | null;
  slipDate: string | null;
  checkedConfirmations: string[];
  requestedById: string;
  requestedByName: string;
  requestedAt: string;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  withdrawnAt: string | null;
  completedAt: string | null;
  completedReference: string | null;
};

export type BillApprovalSummary = {
  /** Pending or approved cancel / refund request on this bill. Freezes the bill. */
  open: BillApprovalRequestItem | null;
  /** Most recent rejected or withdrawn cancel / refund request, shown until a new one is made. */
  latestClosed: BillApprovalRequestItem | null;
  /**
   * Latest original copy request while it is pending or approved, or while it was rejected.
   * Null once it is completed or withdrawn.
   */
  originalCopy: BillApprovalRequestItem | null;
};

export type BillApprovalAccess = {
  canOpen: boolean;
  /** Can see other people's pending requests (view permission or any approve permission). */
  canAttend: boolean;
  /** Has the Approval Center view permission, so every request type is visible. */
  canViewAll: boolean;
  canApproveBillCancel: boolean;
  canApproveReceiptCancel: boolean;
  canApproveOverpaymentRefund: boolean;
  canApproveOriginalCopy: boolean;
};

export type BillApprovalResult<T = { id: string }> =
  | ({ success: true } & T)
  | { success: false; message: string };
