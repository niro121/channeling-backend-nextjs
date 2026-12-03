import prisma, { Prisma } from '@/lib/prisma';
import { requireActiveShift } from '@/lib/dpay-shift';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { isDeletedLineItem, normalizeLineItemStatus } from '@/lib/patient-bills/line-item-status';
import {
  validatePaymentMethodMetaMessage
} from '@/lib/patient-bills/payment-validations';
import {
  validateRefundPaymentMethodMessage
} from '@/lib/patient-bills/refund-method-rules';
import { allocateRefundShares, parsePayableShares } from '@/lib/patient-bills/payable-shares';
import {
  isOverpaymentRefundReceipt,
  OVERPAYMENT_ALREADY_REFUNDED_MESSAGE
} from '@/lib/patient-bills/overpayment-refund';
import { isVoidablePaymentReceipt } from '@/lib/receipts/helpers';
import { canApproveBillApprovalType } from '@/lib/permissions';
import { billPrintState } from '@/lib/patient-bills/print-copies';
import { isPatientBillPaymentMethod } from '@/types/patient-bill';
import {
  BILL_APPROVAL_CONFIRMATIONS,
  BILL_APPROVAL_STATUS,
  BILL_APPROVAL_TYPE,
  BILL_APPROVAL_TYPES,
  approvePermissionForBillApprovalType,
  billApprovalTypeLabel,
  billApprovalTypeNoun,
  OPEN_BILL_APPROVAL_STATUSES,
  parseBillApprovalConfirmations,
  type BillApprovalAccess,
  type BillApprovalRequestItem,
  type BillApprovalResult,
  type BillApprovalStatus,
  type BillApprovalSummary,
  type BillApprovalType,
  type RequestBillApprovalInput
} from '@/types/patient-bill-approval-request';
import { NOTIFICATION_TYPES, REFERENCE_TYPES } from '@/types/notification';
import {
  BILL_CANCEL_BLOCKED_BY_PAYMENTS_MESSAGE,
  cancelPatientBill
} from '@/services/patient-bills/cancel-patient-bill.service';
import { refundOverpaidPatientBill } from '@/services/patient-bills/refund-overpaid-patient-bill.service';
import { cancelPatientBillReceipt } from '@/services/receipts/cancel-patient-bill-receipt.service';
import { expirePendingBillEditRequests } from '@/services/patient-bill-edit-requests/patient-bill-edit-request.service';
import { createNotification } from '@/services/notification.service';
import {
  getUsersWithApprovePermission,
  notifyUsers
} from '@/services/notifications/approver-recipients.service';
import {
  findOpenBillApproval,
  findOpenOriginalCopyApproval
} from './open-bill-approval.service';

export type BillApprovalActor = { id: string; name: string | null };

const OPEN_STATUS = [...OPEN_BILL_APPROVAL_STATUSES];
const ACTIVITY_ENTITY = 'PatientBill';

type ActivityEvent = 'requested' | 'approved' | 'rejected' | 'withdrawn' | 'completed';

function activityAction(type: string, event: ActivityEvent): string {
  if (type === BILL_APPROVAL_TYPE.BILL_CANCEL) {
    return `patient-bills.patient-bill.cancel-request.${event}`;
  }
  if (type === BILL_APPROVAL_TYPE.RECEIPT_CANCEL) {
    return `patient-bills.patient-bill.receipt-cancel-request.${event}`;
  }
  if (type === BILL_APPROVAL_TYPE.ORIGINAL_COPY) {
    return `patient-bills.patient-bill.original-copy-request.${event}`;
  }
  return `patient-bills.patient-bill.overpayment-refund-request.${event}`;
}

function fail(message: string): { success: false; message: string } {
  return { success: false, message };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatAmount(amount: number): string {
  return `LKR ${amount.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function billLabel(billId: string): Promise<string> {
  const bill = await prisma.patientBill.findUnique({
    where: { id: billId },
    select: { billNumber: true }
  });
  return bill?.billNumber ? `bill ${bill.billNumber}` : 'a bill';
}

type RequestRow = Prisma.PatientBillApprovalRequestGetPayload<{
  include: { bill: { select: { billNumber: true; bxtNumber: true; customerName: true } } };
}>;

const requestInclude = {
  bill: { select: { billNumber: true, bxtNumber: true, customerName: true } }
} satisfies Prisma.PatientBillApprovalRequestInclude;

function checkedConfirmationLabels(raw: unknown): string[] {
  const parsed = parseBillApprovalConfirmations(raw);
  if (!parsed) return [];
  return BILL_APPROVAL_CONFIRMATIONS.filter((item) => parsed[item.id]).map((item) => item.label);
}

function mapRequest(row: RequestRow, receiptNumbers: Map<string, string>): BillApprovalRequestItem {
  return {
    id: row.id,
    type: row.type as BillApprovalType,
    status: row.status as BillApprovalStatus,
    billId: row.billId,
    billNumber: row.bill.billNumber,
    bxtNumber: row.bill.bxtNumber,
    customerName: row.bill.customerName,
    receiptId: row.receiptId ?? null,
    receiptNumber: row.receiptId ? (receiptNumbers.get(row.receiptId) ?? null) : null,
    amount: row.amount,
    remarks: row.remarks,
    refundPaymentMethod: row.refundPaymentMethod ?? null,
    bank: row.bank ?? null,
    cardReference: row.cardReference ?? null,
    slipReference: row.slipReference ?? null,
    slipDate: row.slipDate ?? null,
    checkedConfirmations: checkedConfirmationLabels(row.confirmations),
    requestedById: row.requestedBy,
    requestedByName: row.requestedByName?.trim() || 'Unknown',
    requestedAt: row.createdAt.toISOString(),
    approvedByName: row.approvedByName ?? null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    rejectedByName: row.rejectedByName ?? null,
    rejectedAt: row.rejectedAt?.toISOString() ?? null,
    rejectReason: row.rejectReason ?? null,
    withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    completedReference: row.completedReference ?? null
  };
}

async function receiptNumberMap(rows: { receiptId: string | null }[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((row) => row.receiptId).filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return new Map();
  const receipts = await prisma.patientBillReceipt.findMany({
    where: { id: { in: ids } },
    select: { id: true, receiptNumber: true }
  });
  return new Map(receipts.map((receipt) => [receipt.id, receipt.receiptNumber]));
}

async function mapRows(rows: RequestRow[]): Promise<BillApprovalRequestItem[]> {
  const numbers = await receiptNumberMap(rows);
  return rows.map((row) => mapRequest(row, numbers));
}

function refundMetaError(refund: NonNullable<RequestBillApprovalInput['refund']>): string | null {
  return validatePaymentMethodMetaMessage({
    paymentMethod: refund.refundPaymentMethod,
    bank: refund.bank,
    bankId: refund.bankId,
    cardReference: refund.cardReference,
    slipReference: refund.slipReference,
    slipDate: refund.slipDate
  });
}

type Checked = { billId: string; receiptId?: string; amount: number; needsRefund: boolean };

/** Same checks the cancel / refund services make, without posting anything. */
async function checkBillCancel(
  input: RequestBillApprovalInput
): Promise<{ success: true; checked: Checked } | { success: false; message: string }> {
  const billId = input.billId?.trim();
  if (!billId) return fail('Bill id is required.');

  const bill = await prisma.patientBill.findUnique({
    where: { id: billId },
    select: {
      id: true,
      status: true,
      lineItems: {
        select: {
          status: true,
          doctorPaymentId: true,
          doctorPayment: { select: { status: true } }
        }
      },
      receipts: {
        select: {
          amountPaid: true,
          paymentMethod: true,
          status: true,
          cancelReceiptNumber: true,
          refundOfReceiptId: true
        }
      }
    }
  });
  if (!bill) return fail('Patient bill not found.');
  if (bill.status === 'cancelled') return fail('This patient bill is already cancelled.');
  if (bill.status === 'closed') return fail('Cannot cancel a closed patient bill.');

  const activeItems = bill.lineItems.filter(
    (item) => !isDeletedLineItem({ status: normalizeLineItemStatus(item.status) })
  );
  if (activeItems.some((item) => item.doctorPaymentId && item.doctorPayment?.status === 'paid')) {
    return fail(
      'Cannot cancel this bill because doctor fees have already been paid. Cancel the related doctor payment first.'
    );
  }
  if (activeItems.length > 0) {
    return fail(
      'Cannot cancel this bill while doctor charges are still on it. Remove the bill line items first.'
    );
  }

  // A bill with an active payment cannot be cancelled. The payment receipt must be cancelled first.
  const activeReceipts = bill.receipts.filter(isVoidablePaymentReceipt);
  if (activeReceipts.length > 0) {
    return fail(BILL_CANCEL_BLOCKED_BY_PAYMENTS_MESSAGE);
  }

  return {
    success: true,
    checked: {
      billId: bill.id,
      amount: 0,
      needsRefund: false
    }
  };
}

async function checkReceiptCancel(
  input: RequestBillApprovalInput
): Promise<{ success: true; checked: Checked } | { success: false; message: string }> {
  const receiptId = input.receiptId?.trim();
  if (!receiptId) return fail('Receipt id is required.');
  if (!input.refund) return fail('Refund method is required.');

  const receipt = await prisma.patientBillReceipt.findUnique({
    where: { id: receiptId },
    select: {
      id: true,
      billId: true,
      amountPaid: true,
      status: true,
      cancelReceiptNumber: true,
      refundOfReceiptId: true,
      paymentMethod: true,
      payableShares: true,
      bill: { select: { status: true } }
    }
  });
  if (!receipt) return fail('Receipt not found.');
  if (receipt.refundOfReceiptId) return fail('This is a refund receipt and cannot be cancelled.');
  if (receipt.status === 'cancelled' || receipt.cancelReceiptNumber) {
    return fail(
      receipt.cancelReceiptNumber
        ? `This receipt is already linked to refund ${receipt.cancelReceiptNumber} and cannot be cancelled again.`
        : 'This receipt is already cancelled.'
    );
  }
  if (receipt.status !== 'active') return fail('Only active payment receipts can be cancelled.');
  if (receipt.bill.status === 'cancelled') {
    return fail('Cannot cancel a receipt on a cancelled patient bill.');
  }
  if (receipt.bill.status === 'closed') {
    return fail('Cannot cancel a receipt on a closed patient bill.');
  }

  const methodError = validateRefundPaymentMethodMessage(
    receipt.paymentMethod,
    input.refund.refundPaymentMethod
  );
  if (methodError) return fail(methodError);
  const metaError = refundMetaError(input.refund);
  if (metaError) return fail(metaError);

  if (!parsePayableShares(receipt.payableShares).length) {
    return fail('This receipt has no doctor shares to reverse, so the till cannot be updated.');
  }

  return {
    success: true,
    checked: {
      billId: receipt.billId,
      receiptId: receipt.id,
      amount: round2(receipt.amountPaid),
      needsRefund: true
    }
  };
}

async function checkOverpaymentRefund(
  input: RequestBillApprovalInput
): Promise<{ success: true; checked: Checked } | { success: false; message: string }> {
  const billId = input.billId?.trim();
  if (!billId) return fail('Bill id is required.');
  if (!input.refund) return fail('Refund method is required.');

  const metaError = refundMetaError(input.refund);
  if (metaError) return fail(metaError);

  const bill = await prisma.patientBill.findUnique({
    where: { id: billId },
    select: {
      id: true,
      status: true,
      totalAmount: true,
      paidAmount: true,
      receipts: {
        select: {
          status: true,
          remarks: true,
          cancelReceiptNumber: true,
          refundOfReceiptId: true,
          payableShares: true
        }
      }
    }
  });
  if (!bill) return fail('Patient bill not found.');
  if (bill.status === 'cancelled') return fail('Cannot refund a cancelled patient bill.');
  if (bill.status === 'draft') return fail('Draft bills cannot be refunded.');

  const overpaid = round2(Math.max(0, bill.paidAmount - bill.totalAmount));
  if (overpaid <= 0) {
    return fail(
      bill.receipts.some(isOverpaymentRefundReceipt)
        ? OVERPAYMENT_ALREADY_REFUNDED_MESSAGE
        : 'This bill is not over-paid. No refund is required.'
    );
  }

  const credited = bill.receipts
    .filter(isVoidablePaymentReceipt)
    .flatMap((receipt) => parsePayableShares(receipt.payableShares));
  const allocated = allocateRefundShares(credited, overpaid);
  if (!allocated.success) return fail(allocated.message);

  return { success: true, checked: { billId: bill.id, amount: overpaid, needsRefund: true } };
}

/** An original copy is only needed once the bill has no original left to print. */
async function checkOriginalCopy(
  input: RequestBillApprovalInput
): Promise<{ success: true; checked: Checked } | { success: false; message: string }> {
  const billId = input.billId?.trim();
  if (!billId) return fail('Bill id is required.');

  const bill = await prisma.patientBill.findUnique({
    where: { id: billId },
    select: { id: true, status: true, originalPrintCount: true, approvedOriginalCopies: true }
  });
  if (!bill) return fail('Patient bill not found.');
  if (bill.status !== 'closed') {
    return fail('An original copy can only be requested for a closed patient bill.');
  }
  if (billPrintState(bill).nextCopy === 'original') {
    return fail('The original copy has not been used yet. Print the bill to get it instead of requesting approval.');
  }

  return { success: true, checked: { billId: bill.id, amount: 0, needsRefund: false } };
}

/**
 * Ask for approval to cancel a bill, cancel one payment, or refund an excess payment.
 * Nothing is posted yet: the till and the bill stay as they are until the requester
 * completes an approved request.
 */
export async function requestBillApproval(
  input: RequestBillApprovalInput,
  actor: BillApprovalActor
): Promise<BillApprovalResult> {
  if (!BILL_APPROVAL_TYPES.includes(input.type)) return fail('Unknown request type.');

  const remarks = input.remarks?.trim();
  if (!remarks) return fail('Remarks are required.');

  const confirmations = parseBillApprovalConfirmations(input.confirmations);
  if (!confirmations) return fail('Confirm the checklist before sending the request.');
  for (const item of BILL_APPROVAL_CONFIRMATIONS) {
    if (item.required && !confirmations[item.id]) return fail(item.label);
  }

  // Cancel and refund requests are completed on the requester's own shift, so they need one open now.
  // An original copy only changes the next print label, so it needs no shift.
  const needsShift = input.type !== BILL_APPROVAL_TYPE.ORIGINAL_COPY;
  const shiftGate = needsShift ? await requireActiveShift(actor.id) : null;
  if (shiftGate && !shiftGate.success) return fail(shiftGate.message);

  try {
    const checkedResult =
      input.type === BILL_APPROVAL_TYPE.BILL_CANCEL
        ? await checkBillCancel(input)
        : input.type === BILL_APPROVAL_TYPE.RECEIPT_CANCEL
          ? await checkReceiptCancel(input)
          : input.type === BILL_APPROVAL_TYPE.ORIGINAL_COPY
            ? await checkOriginalCopy(input)
            : await checkOverpaymentRefund(input);
    if (!checkedResult.success) return checkedResult;
    const { checked } = checkedResult;

    const open =
      input.type === BILL_APPROVAL_TYPE.ORIGINAL_COPY
        ? await findOpenOriginalCopyApproval(checked.billId)
        : await findOpenBillApproval(checked.billId);
    if (open) {
      return fail(
        `This bill already has an open ${billApprovalTypeNoun(open.type)} request. Complete, withdraw, or wait for rejection first.`
      );
    }

    const refund = checked.needsRefund ? input.refund : undefined;
    const created = await prisma.patientBillApprovalRequest.create({
      data: {
        type: input.type,
        status: BILL_APPROVAL_STATUS.PENDING,
        billId: checked.billId,
        receiptId: checked.receiptId,
        shiftId: shiftGate?.success ? shiftGate.shift.shiftId : undefined,
        amount: checked.amount,
        remarks,
        refundPaymentMethod: refund?.refundPaymentMethod,
        bank: refund?.bank?.trim() || undefined,
        bankId: refund?.bankId?.trim() || undefined,
        cardReference: refund?.cardReference?.trim() || undefined,
        slipReference: refund?.slipReference?.trim() || undefined,
        slipDate: refund?.slipDate?.trim() || undefined,
        confirmations: confirmations as unknown as Prisma.InputJsonValue,
        requestedBy: actor.id,
        requestedByName: actor.name ?? undefined
      },
      select: { id: true }
    });

    logActivityNonBlocking({
      userId: actor.id,
      action: activityAction(input.type, 'requested'),
      entityType: ACTIVITY_ENTITY,
      entityId: checked.billId,
      importance: 'high',
      metadata: {
        requestId: created.id,
        amount: checked.amount,
        remarks,
        receiptId: checked.receiptId,
        refundPaymentMethod: refund?.refundPaymentMethod
      }
    });

    const kind = billApprovalTypeLabel(input.type).toLowerCase();
    const label = await billLabel(checked.billId);
    const requesterName = actor.name?.trim() || 'A cashier';
    const managerIds = await getUsersWithApprovePermission(
      approvePermissionForBillApprovalType(input.type),
      actor.id
    );
    await notifyUsers(managerIds, {
      type: NOTIFICATION_TYPES.ApprovalRequested,
      title: `New ${kind} request`,
      message: `${requesterName} requested a ${kind} on ${label} (${formatAmount(checked.amount)}). Review it in Approval Center.`,
      referenceType: REFERENCE_TYPES.PatientBillApprovalRequest,
      referenceId: created.id
    });

    return { success: true, id: created.id };
  } catch (error: unknown) {
    console.error('requestBillApproval error', error);
    return fail(error instanceof Error ? error.message : 'Failed to send the request.');
  }
}

export async function withdrawBillApproval(
  requestId: string,
  actor: BillApprovalActor
): Promise<BillApprovalResult> {
  try {
    const row = await prisma.patientBillApprovalRequest.findUnique({ where: { id: requestId } });
    if (!row) return fail('Request not found.');
    if (row.requestedBy !== actor.id) return fail('You can only withdraw your own request.');
    if (!OPEN_STATUS.includes(row.status as BillApprovalStatus)) {
      return fail('This request cannot be withdrawn.');
    }

    const claimed = await prisma.patientBillApprovalRequest.updateMany({
      where: { id: requestId, status: { in: OPEN_STATUS } },
      data: { status: BILL_APPROVAL_STATUS.WITHDRAWN, withdrawnAt: new Date() }
    });
    if (claimed.count !== 1) return fail('This request was already handled.');

    logActivityNonBlocking({
      userId: actor.id,
      action: activityAction(row.type, 'withdrawn'),
      entityType: ACTIVITY_ENTITY,
      entityId: row.billId,
      importance: 'high',
      metadata: { requestId, amount: row.amount, remarks: row.remarks }
    });

    const kind = billApprovalTypeLabel(row.type).toLowerCase();
    const label = await billLabel(row.billId);
    const requesterName = actor.name?.trim() || 'The requester';
    const managerIds = await getUsersWithApprovePermission(
      approvePermissionForBillApprovalType(row.type),
      actor.id
    );
    await notifyUsers(managerIds, {
      type: NOTIFICATION_TYPES.ApprovalWithdrawn,
      title: `${kind} request withdrawn`,
      message: `${requesterName} withdrew the ${kind} request on ${label}.`,
      referenceType: REFERENCE_TYPES.PatientBillApprovalRequest,
      referenceId: requestId
    });

    return { success: true, id: requestId };
  } catch (error: unknown) {
    console.error('withdrawBillApproval error', error);
    return fail(error instanceof Error ? error.message : 'Failed to withdraw the request.');
  }
}

/**
 * Withdraws open original-copy requests when a closed bill is reopened.
 * Original copies only apply while closed, so pending/approved grants must not linger.
 * Never throws.
 */
export async function expireOpenOriginalCopyApprovals(
  billId: string,
  reason: string,
  actor?: BillApprovalActor | null
): Promise<void> {
  if (!billId?.trim()) return;
  try {
    const open = await prisma.patientBillApprovalRequest.findMany({
      where: {
        billId,
        type: BILL_APPROVAL_TYPE.ORIGINAL_COPY,
        status: { in: OPEN_STATUS },
      },
      select: { id: true },
    });
    if (open.length === 0) return;

    await prisma.patientBillApprovalRequest.updateMany({
      where: {
        billId,
        type: BILL_APPROVAL_TYPE.ORIGINAL_COPY,
        status: { in: OPEN_STATUS },
      },
      data: {
        status: BILL_APPROVAL_STATUS.WITHDRAWN,
        withdrawnAt: new Date(),
      },
    });

    if (actor?.id) {
      for (const request of open) {
        logActivityNonBlocking({
          userId: actor.id,
          action: activityAction(BILL_APPROVAL_TYPE.ORIGINAL_COPY, 'withdrawn'),
          entityType: ACTIVITY_ENTITY,
          entityId: billId,
          importance: 'medium',
          metadata: { requestId: request.id, reason },
        });
      }
    }
  } catch (error: unknown) {
    console.error('expireOpenOriginalCopyApprovals error', error);
  }
}

/** Approving does not post anything. The requester completes it on their own shift. */
export async function approveBillApproval(
  requestId: string,
  actor: BillApprovalActor,
  access: BillApprovalAccess
): Promise<BillApprovalResult> {
  try {
    const row = await prisma.patientBillApprovalRequest.findUnique({ where: { id: requestId } });
    if (!row) return fail('Request not found.');
    if (row.status !== BILL_APPROVAL_STATUS.PENDING) {
      return fail('Only pending requests can be approved.');
    }
    // Checked before the permission so admins cannot approve their own request either.
    if (row.requestedBy === actor.id) return fail('You cannot approve your own request.');
    if (!canApproveBillApprovalType(access, row.type)) {
      return fail('You do not have permission to approve this request.');
    }

    const claimed = await prisma.patientBillApprovalRequest.updateMany({
      where: { id: requestId, status: BILL_APPROVAL_STATUS.PENDING },
      data: {
        status: BILL_APPROVAL_STATUS.APPROVED,
        approvedAt: new Date(),
        approvedBy: actor.id,
        approvedByName: actor.name ?? undefined
      }
    });
    if (claimed.count !== 1) return fail('This request was already handled.');

    logActivityNonBlocking({
      userId: actor.id,
      action: activityAction(row.type, 'approved'),
      entityType: ACTIVITY_ENTITY,
      entityId: row.billId,
      importance: 'high',
      metadata: {
        requestId,
        requestedBy: row.requestedBy,
        amount: row.amount,
        remarks: row.remarks
      }
    });

    const kind = billApprovalTypeLabel(row.type).toLowerCase();
    const label = await billLabel(row.billId);
    const approverName = actor.name?.trim() || 'A manager';
    await createNotification({
      userId: row.requestedBy,
      type: NOTIFICATION_TYPES.ApprovalApproved,
      title: `${kind} approved`,
      message: `${approverName} approved your ${kind} on ${label}. Complete it from Approval Center.`,
      referenceType: REFERENCE_TYPES.PatientBillApprovalRequest,
      referenceId: requestId
    });

    return { success: true, id: requestId };
  } catch (error: unknown) {
    console.error('approveBillApproval error', error);
    return fail(error instanceof Error ? error.message : 'Failed to approve the request.');
  }
}

export async function rejectBillApproval(
  requestId: string,
  reason: string,
  actor: BillApprovalActor,
  access: BillApprovalAccess
): Promise<BillApprovalResult> {
  const rejectReason = reason?.trim();
  if (!rejectReason) return fail('A rejection reason is required.');

  try {
    const row = await prisma.patientBillApprovalRequest.findUnique({ where: { id: requestId } });
    if (!row) return fail('Request not found.');
    if (!OPEN_STATUS.includes(row.status as BillApprovalStatus)) {
      return fail('This request cannot be rejected.');
    }
    if (row.requestedBy === actor.id) return fail('You cannot reject your own request.');
    if (!canApproveBillApprovalType(access, row.type)) {
      return fail('You do not have permission to reject this request.');
    }

    const claimed = await prisma.patientBillApprovalRequest.updateMany({
      where: { id: requestId, status: { in: OPEN_STATUS } },
      data: {
        status: BILL_APPROVAL_STATUS.REJECTED,
        rejectedAt: new Date(),
        rejectedBy: actor.id,
        rejectedByName: actor.name ?? undefined,
        rejectReason
      }
    });
    if (claimed.count !== 1) return fail('This request was already handled.');

    logActivityNonBlocking({
      userId: actor.id,
      action: activityAction(row.type, 'rejected'),
      entityType: ACTIVITY_ENTITY,
      entityId: row.billId,
      importance: 'high',
      metadata: {
        requestId,
        requestedBy: row.requestedBy,
        amount: row.amount,
        reason: rejectReason
      }
    });

    const kind = billApprovalTypeLabel(row.type).toLowerCase();
    const label = await billLabel(row.billId);
    const rejectorName = actor.name?.trim() || 'A manager';
    await createNotification({
      userId: row.requestedBy,
      type: NOTIFICATION_TYPES.ApprovalRejected,
      title: `${kind} rejected`,
      message: `${rejectorName} rejected your ${kind} on ${label}. Reason: ${rejectReason}`,
      referenceType: REFERENCE_TYPES.PatientBillApprovalRequest,
      referenceId: requestId
    });

    return { success: true, id: requestId };
  } catch (error: unknown) {
    console.error('rejectBillApproval error', error);
    return fail(error instanceof Error ? error.message : 'Failed to reject the request.');
  }
}

export type CompleteBillApprovalResult =
  | {
      success: true;
      id: string;
      type: BillApprovalType;
      billId: string;
      /** Refund receipt number(s) created, when known. */
      reference: string | null;
      message: string;
    }
  | { success: false; message: string };

/**
 * Runs an approved request. Only the requester can do it, and the till entry is posted on
 * the requester's own active shift. The cancel / refund services still re-check everything,
 * so a bill that changed since approval is refused there.
 */
export async function completeBillApproval(
  requestId: string,
  actor: BillApprovalActor
): Promise<CompleteBillApprovalResult> {
  const row = await prisma.patientBillApprovalRequest.findUnique({
    where: { id: requestId },
    include: { bill: { select: { billNumber: true } } }
  });
  if (!row) return fail('Request not found.');
  if (row.status !== BILL_APPROVAL_STATUS.APPROVED) {
    return fail(`This ${billApprovalTypeNoun(row.type)} must be approved before it can be completed.`);
  }
  if (row.requestedBy !== actor.id) {
    return fail(
      `Only ${row.requestedByName?.trim() || 'the requester'} can complete this ${billApprovalTypeNoun(row.type)}. Request again after this one is withdrawn or rejected.`
    );
  }

  const type = row.type as BillApprovalType;
  const refundMethod = isPatientBillPaymentMethod(row.refundPaymentMethod)
    ? row.refundPaymentMethod
    : undefined;
  const refundFields = {
    bank: row.bank ?? undefined,
    bankId: row.bankId ?? undefined,
    cardReference: row.cardReference ?? undefined,
    slipReference: row.slipReference ?? undefined,
    slipDate: row.slipDate ?? undefined
  };

  let reference: string | null = null;
  let message = '';
  let extraMetadata: Record<string, unknown> = {};

  if (type === BILL_APPROVAL_TYPE.BILL_CANCEL) {
    const result = await cancelPatientBill({
      billId: row.billId,
      cancelReason: row.remarks,
      refundPaymentMethod: refundMethod,
      ...refundFields,
      canceledBy: actor.id,
      canceledByName: actor.name
    });
    if (!result.success) return fail(result.message);
    await expirePendingBillEditRequests(row.billId, 'Bill was cancelled', actor);
    message =
      result.voidedReceiptCount > 0
        ? `Bill cancelled. ${result.voidedReceiptCount} payment receipt(s) refunded.`
        : 'Bill cancelled.';
    extraMetadata = {
      cancelReason: row.remarks,
      voidedReceiptCount: result.voidedReceiptCount,
      previousStatus: result.previousStatus
    };
  } else if (type === BILL_APPROVAL_TYPE.RECEIPT_CANCEL) {
    if (!row.receiptId) return fail('This request is not tied to a receipt.');
    if (refundMethod === undefined) return fail('This request has no refund method.');
    const result = await cancelPatientBillReceipt({
      receiptId: row.receiptId,
      cancelReason: row.remarks,
      refundPaymentMethod: refundMethod,
      ...refundFields,
      canceledBy: actor.id,
      canceledByName: actor.name
    });
    if (!result.success) return fail(result.message);
    reference = result.cancelReceiptNumber;
    message = `Payment cancelled. Refund receipt ${result.cancelReceiptNumber} created.`;
    extraMetadata = {
      receiptId: row.receiptId,
      cancelReceiptNumber: result.cancelReceiptNumber,
      amountVoided: result.amountVoided
    };
  } else if (type === BILL_APPROVAL_TYPE.ORIGINAL_COPY) {
    // Nothing is posted. The approved grant lets the next print come out as an original.
    const granted = await prisma.patientBill.updateMany({
      where: { id: row.billId, status: 'closed' },
      data: { approvedOriginalCopies: { increment: 1 } }
    });
    if (granted.count !== 1) {
      return fail('This patient bill is no longer closed, so an original copy cannot be allowed.');
    }
    message = 'Original copy allowed. Print the bill to get the original copy.';
  } else {
    if (refundMethod === undefined) return fail('This request has no refund method.');
    const bill = await prisma.patientBill.findUnique({
      where: { id: row.billId },
      select: { paidAmount: true, totalAmount: true }
    });
    const overpaid = round2(Math.max(0, (bill?.paidAmount ?? 0) - (bill?.totalAmount ?? 0)));
    if (Math.abs(overpaid - row.amount) > 0.009) {
      return fail(
        'The excess amount on this bill changed after the request was approved. Withdraw it and request again.'
      );
    }
    const result = await refundOverpaidPatientBill({
      billId: row.billId,
      refundReason: row.remarks,
      refundPaymentMethod: refundMethod,
      ...refundFields,
      refundedBy: actor.id,
      refundedByName: actor.name
    });
    if (!result.success) return fail(result.message);
    reference = result.refundReceiptNumber;
    message = `Excess refunded. Refund receipt ${result.refundReceiptNumber} created.`;
    extraMetadata = {
      receiptId: result.receiptId,
      billNumber: result.billNumber,
      receiptNumber: result.refundReceiptNumber,
      refundAmount: result.refundAmount,
      refundReason: row.remarks,
      paymentMethod: refundMethod
    };
  }

  try {
    await prisma.patientBillApprovalRequest.update({
      where: { id: requestId },
      data: {
        status: BILL_APPROVAL_STATUS.COMPLETED,
        completedAt: new Date(),
        completedReference: reference ?? undefined
      }
    });
  } catch (error: unknown) {
    // The money already moved. Do not fail the caller; the bill itself shows the result.
    console.error('completeBillApproval: could not mark request completed', requestId, error);
  }

  logActivityNonBlocking({
    userId: actor.id,
    action: activityAction(type, 'completed'),
    entityType: ACTIVITY_ENTITY,
    entityId: row.billId,
    importance: 'high',
    metadata: { requestId, amount: row.amount, remarks: row.remarks, reference }
  });

  if (row.approvedBy && row.approvedBy !== actor.id) {
    const kind = billApprovalTypeLabel(type).toLowerCase();
    const billNumber = row.bill?.billNumber;
    const label = billNumber ? `bill ${billNumber}` : 'a bill';
    const requesterName = actor.name?.trim() || 'The requester';
    await createNotification({
      userId: row.approvedBy,
      type: NOTIFICATION_TYPES.ApprovalCompleted,
      title: `${kind} completed`,
      message: `${requesterName} completed the approved ${kind} on ${label}.`,
      referenceType: REFERENCE_TYPES.PatientBillApprovalRequest,
      referenceId: requestId
    });
  }

  // Keep the long-standing events so the bill timeline and reports still show the outcome.
  if (type === BILL_APPROVAL_TYPE.BILL_CANCEL) {
    logActivityNonBlocking({
      userId: actor.id,
      action: 'patient-bills.patient-bill.cancelled',
      entityType: ACTIVITY_ENTITY,
      entityId: row.billId,
      importance: 'high',
      metadata: { requestId, ...extraMetadata }
    });
  } else if (type === BILL_APPROVAL_TYPE.OVERPAYMENT_REFUND) {
    logActivityNonBlocking({
      userId: actor.id,
      action: 'patient-bills.patient-bill.overpayment.refunded',
      entityType: 'PatientBillReceipt',
      entityId: typeof extraMetadata.receiptId === 'string' ? extraMetadata.receiptId : row.billId,
      importance: 'high',
      metadata: { requestId, billId: row.billId, ...extraMetadata }
    });
  } else if (type === BILL_APPROVAL_TYPE.RECEIPT_CANCEL) {
    logActivityNonBlocking({
      userId: actor.id,
      action: 'patient-bills.patient-bill.receipt.cancelled',
      entityType: ACTIVITY_ENTITY,
      entityId: row.billId,
      importance: 'high',
      metadata: { requestId, ...extraMetadata }
    });
  }

  return { success: true, id: requestId, type, billId: row.billId, reference, message };
}

/** Statuses where the original copy request is still worth showing on the bill. */
const SHOWN_ORIGINAL_COPY_STATUSES: number[] = [
  BILL_APPROVAL_STATUS.PENDING,
  BILL_APPROVAL_STATUS.APPROVED,
  BILL_APPROVAL_STATUS.REJECTED
];

const EMPTY_BILL_APPROVAL_SUMMARY: BillApprovalSummary = {
  open: null,
  latestClosed: null,
  originalCopy: null
};

/**
 * Open cancel / refund request and the latest rejected / withdrawn one for a bill,
 * plus the latest original copy request. Original copy requests never fill `open`,
 * so they do not freeze the bill.
 */
export async function getBillApprovalSummary(billId: string): Promise<BillApprovalSummary> {
  if (!billId?.trim()) return EMPTY_BILL_APPROVAL_SUMMARY;
  try {
    const [open, closed, latestCopy] = await Promise.all([
      prisma.patientBillApprovalRequest.findFirst({
        where: {
          billId,
          status: { in: OPEN_STATUS },
          type: { not: BILL_APPROVAL_TYPE.ORIGINAL_COPY }
        },
        include: requestInclude,
        orderBy: { createdAt: 'desc' }
      }),
      prisma.patientBillApprovalRequest.findFirst({
        where: {
          billId,
          status: { in: [BILL_APPROVAL_STATUS.REJECTED, BILL_APPROVAL_STATUS.WITHDRAWN] },
          type: { not: BILL_APPROVAL_TYPE.ORIGINAL_COPY }
        },
        include: requestInclude,
        orderBy: { createdAt: 'desc' }
      }),
      prisma.patientBillApprovalRequest.findFirst({
        where: { billId, type: BILL_APPROVAL_TYPE.ORIGINAL_COPY },
        include: requestInclude,
        orderBy: { createdAt: 'desc' }
      })
    ]);
    const copy =
      latestCopy && SHOWN_ORIGINAL_COPY_STATUSES.includes(latestCopy.status) ? latestCopy : null;
    const items = await mapRows(
      [open, closed, copy].filter((row): row is RequestRow => Boolean(row))
    );
    const byId = new Map(items.map((item) => [item.id, item]));
    return {
      open: open ? (byId.get(open.id) ?? null) : null,
      // A rejected request is only worth showing while nothing newer exists.
      latestClosed: !open && closed ? (byId.get(closed.id) ?? null) : null,
      originalCopy: copy ? (byId.get(copy.id) ?? null) : null
    };
  } catch (error: unknown) {
    console.error('getBillApprovalSummary error', error);
    return EMPTY_BILL_APPROVAL_SUMMARY;
  }
}

export type BillApprovalListView = 'attend' | 'mine';
export type BillApprovalListStatus = 'open' | 'all';

export type ListBillApprovalRequestsInput = {
  view: BillApprovalListView;
  status?: BillApprovalListStatus;
  userId: string;
  access: BillApprovalAccess;
  page?: number;
  limit?: number;
};

/** Request types this user may see in the "to approve" list. */
function attendableTypes(access: BillApprovalAccess): BillApprovalType[] {
  if (access.canViewAll) return [...BILL_APPROVAL_TYPES];
  const types: BillApprovalType[] = [];
  if (access.canApproveBillCancel) types.push(BILL_APPROVAL_TYPE.BILL_CANCEL);
  if (access.canApproveReceiptCancel) types.push(BILL_APPROVAL_TYPE.RECEIPT_CANCEL);
  if (access.canApproveOverpaymentRefund) types.push(BILL_APPROVAL_TYPE.OVERPAYMENT_REFUND);
  if (access.canApproveOriginalCopy) types.push(BILL_APPROVAL_TYPE.ORIGINAL_COPY);
  return types;
}

function attendWhere(
  userId: string,
  access: BillApprovalAccess
): Prisma.PatientBillApprovalRequestWhereInput | null {
  const types = attendableTypes(access);
  if (types.length === 0) return null;
  return {
    type: { in: types },
    status: BILL_APPROVAL_STATUS.PENDING,
    requestedBy: { not: userId }
  };
}

export async function listBillApprovalRequests(input: ListBillApprovalRequestsInput): Promise<{
  data: BillApprovalRequestItem[];
  total: number;
  page: number;
  limit: number;
}> {
  const limit = Math.min(50, Math.max(10, Math.floor(input.limit ?? 20)));
  const requestedPage = Math.max(1, Math.floor(input.page ?? 1));
  const status = input.status ?? 'open';

  const where: Prisma.PatientBillApprovalRequestWhereInput | null =
    input.view === 'attend'
      ? attendWhere(input.userId, input.access)
      : {
          requestedBy: input.userId,
          ...(status === 'open' ? { status: { in: OPEN_STATUS } } : {})
        };
  if (!where) return { data: [], total: 0, page: 1, limit };

  const total = await prisma.patientBillApprovalRequest.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, pageCount);

  const rows = await prisma.patientBillApprovalRequest.findMany({
    where,
    include: requestInclude,
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * limit,
    take: limit
  });

  return { data: await mapRows(rows), total, page, limit };
}

export async function countPendingBillApprovalsToAttend(
  userId: string,
  access: BillApprovalAccess
): Promise<number> {
  const where = attendWhere(userId, access);
  if (!where) return 0;
  return prisma.patientBillApprovalRequest.count({ where });
}
