'use server';

import { revalidatePath } from 'next/cache';
import { fetchServerSession } from '@/lib/session';
import { userTypes } from '@/lib/roles';
import { getBillApprovalAccess } from '@/lib/permissions';
import { requirePermission } from '@/lib/server-permissions';
import {
  approveBillApproval,
  completeBillApproval,
  countPendingBillApprovalsToAttend,
  getBillApprovalSummary,
  listBillApprovalRequests,
  rejectBillApproval,
  requestBillApproval,
  withdrawBillApproval,
  type BillApprovalListStatus,
  type BillApprovalListView,
  type CompleteBillApprovalResult
} from '@/services/patient-bill-approval-requests/patient-bill-approval-request.service';
import {
  BILL_APPROVAL_TYPE,
  type BillApprovalAccess,
  type BillApprovalRequestItem,
  type BillApprovalSummary,
  type RequestBillApprovalInput
} from '@/types/patient-bill-approval-request';

type Failure = { success: false; message: string };

async function getActor() {
  const session = await fetchServerSession();
  const id = session?.user?.id;
  if (!id) return null;
  const isAdmin = session?.user?.userType === userTypes.admin;
  return {
    actor: { id, name: session?.user?.name ?? null },
    access: getBillApprovalAccess(session?.user?.permissions, isAdmin)
  };
}

function revalidateBill(billId?: string) {
  revalidatePath('/patient-bills');
  revalidatePath('/approvals');
  revalidatePath('/receipts');
  if (billId) revalidatePath(`/patient-bills/${billId}`);
}

/**
 * Asks for approval. Anyone with bill edit access can ask. Nothing is cancelled or refunded
 * until an approver approves and the requester completes it.
 */
async function request(input: RequestBillApprovalInput) {
  await requirePermission('patient-bills', 'edit');
  const current = await getActor();
  if (!current) return { success: false as const, message: 'You must be signed in.' };

  const result = await requestBillApproval(input, current.actor);
  if (result.success) revalidateBill(input.billId);
  return result;
}

export async function requestBillCancelApprovalAction(
  billId: string,
  remarks: string,
  confirmations: RequestBillApprovalInput['confirmations'],
  refund?: RequestBillApprovalInput['refund']
) {
  return request({ type: BILL_APPROVAL_TYPE.BILL_CANCEL, billId, remarks, confirmations, refund });
}

export async function requestReceiptCancelApprovalAction(
  receiptId: string,
  remarks: string,
  confirmations: RequestBillApprovalInput['confirmations'],
  refund: RequestBillApprovalInput['refund']
) {
  return request({
    type: BILL_APPROVAL_TYPE.RECEIPT_CANCEL,
    receiptId,
    remarks,
    confirmations,
    refund
  });
}

export async function requestOverpaymentRefundApprovalAction(
  billId: string,
  remarks: string,
  confirmations: RequestBillApprovalInput['confirmations'],
  refund: RequestBillApprovalInput['refund']
) {
  return request({
    type: BILL_APPROVAL_TYPE.OVERPAYMENT_REFUND,
    billId,
    remarks,
    confirmations,
    refund
  });
}

/** Asks for one more original copy once the bill has no original left to print. */
export async function requestOriginalCopyApprovalAction(
  billId: string,
  remarks: string,
  confirmations: RequestBillApprovalInput['confirmations']
) {
  return request({ type: BILL_APPROVAL_TYPE.ORIGINAL_COPY, billId, remarks, confirmations });
}

export async function withdrawBillApprovalAction(requestId: string, billId?: string) {
  const current = await getActor();
  if (!current) return { success: false as const, message: 'You must be signed in.' };

  const result = await withdrawBillApproval(requestId, current.actor);
  if (result.success) revalidateBill(billId);
  return result;
}

export async function approveBillApprovalAction(requestId: string) {
  const current = await getActor();
  if (!current) return { success: false as const, message: 'You must be signed in.' };
  if (!current.access.canAttend) {
    return { success: false as const, message: 'Permission denied.' };
  }

  const result = await approveBillApproval(requestId, current.actor, current.access);
  if (result.success) revalidateBill();
  return result;
}

export async function rejectBillApprovalAction(requestId: string, reason: string) {
  const current = await getActor();
  if (!current) return { success: false as const, message: 'You must be signed in.' };
  if (!current.access.canAttend) {
    return { success: false as const, message: 'Permission denied.' };
  }

  const result = await rejectBillApproval(requestId, reason, current.actor, current.access);
  if (result.success) revalidateBill();
  return result;
}

/** Runs the approved cancel / refund on the requester's own shift. */
export async function completeBillApprovalAction(
  requestId: string
): Promise<CompleteBillApprovalResult> {
  await requirePermission('patient-bills', 'edit');
  const current = await getActor();
  if (!current) return { success: false, message: 'You must be signed in.' };

  const result = await completeBillApproval(requestId, current.actor);
  if (result.success) revalidateBill(result.billId);
  return result;
}

export async function getBillApprovalSummaryAction(billId: string): Promise<BillApprovalSummary> {
  await requirePermission('patient-bills', 'view');
  return getBillApprovalSummary(billId);
}

export async function listBillApprovalRequestsAction(input: {
  view?: BillApprovalListView;
  status?: BillApprovalListStatus;
  page?: number;
  limit?: number;
}): Promise<
  | {
      success: true;
      data: BillApprovalRequestItem[];
      total: number;
      page: number;
      limit: number;
      access: BillApprovalAccess;
    }
  | Failure
> {
  const current = await getActor();
  if (!current) return { success: false, message: 'You must be signed in.' };
  if (!current.access.canOpen) return { success: false, message: 'Permission denied.' };

  // Only approvers see other people's pending requests.
  const view: BillApprovalListView =
    input.view === 'attend' && current.access.canAttend ? 'attend' : 'mine';

  const list = await listBillApprovalRequests({
    view,
    status: input.status,
    userId: current.actor.id,
    access: current.access,
    page: input.page,
    limit: input.limit
  });
  return { success: true, ...list, access: current.access };
}

export async function countBillApprovalsToAttendAction(): Promise<number> {
  const current = await getActor();
  if (!current || !current.access.canAttend) return 0;
  return countPendingBillApprovalsToAttend(current.actor.id, current.access);
}
