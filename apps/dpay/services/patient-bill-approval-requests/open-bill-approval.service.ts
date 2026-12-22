import prisma from '@/lib/prisma';
import {
  BILL_APPROVAL_TYPE,
  billApprovalTypeNoun,
  OPEN_BILL_APPROVAL_STATUSES,
  type BillApprovalType
} from '@/types/patient-bill-approval-request';

const OPEN_STATUS = [...OPEN_BILL_APPROVAL_STATUSES];

/**
 * Pending or approved cancel / refund request on this bill, if any.
 * Original copy requests are left out: they do not freeze the bill.
 */
export async function findOpenBillApproval(billId: string) {
  return prisma.patientBillApprovalRequest.findFirst({
    where: {
      billId,
      status: { in: OPEN_STATUS },
      type: { not: BILL_APPROVAL_TYPE.ORIGINAL_COPY }
    },
    orderBy: { createdAt: 'desc' }
  });
}

/** Pending or approved original copy request on this bill, if any. */
export async function findOpenOriginalCopyApproval(billId: string) {
  return prisma.patientBillApprovalRequest.findFirst({
    where: {
      billId,
      status: { in: OPEN_STATUS },
      type: BILL_APPROVAL_TYPE.ORIGINAL_COPY
    },
    orderBy: { createdAt: 'desc' }
  });
}

/**
 * Message to return when a bill action must wait for an open cancel / refund request.
 * Null when nothing is open. Same idea as Channeling's assertNoOpenApproval.
 * Never throws: a lookup failure must not block a normal bill action.
 */
export async function openBillApprovalBlockMessage(billId: string): Promise<string | null> {
  if (!billId?.trim()) return null;
  try {
    const open = await findOpenBillApproval(billId);
    if (!open) return null;
    return `This bill has an open ${billApprovalTypeNoun(open.type as BillApprovalType)} request. Complete, withdraw, or wait for rejection before continuing.`;
  } catch (error: unknown) {
    console.error('openBillApprovalBlockMessage error', error);
    return null;
  }
}

/**
 * Open cancel / refund requests the user made. Used to stop a shift from ending with work left to complete.
 * Original copy requests are left out: they change no money and need no shift to complete.
 */
export async function countOpenBillApprovalsForUser(userId: string): Promise<number> {
  if (!userId?.trim()) return 0;
  return prisma.patientBillApprovalRequest.count({
    where: {
      requestedBy: userId,
      status: { in: OPEN_STATUS },
      type: { not: BILL_APPROVAL_TYPE.ORIGINAL_COPY }
    }
  });
}
