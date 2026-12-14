'use server';

import { revalidatePath } from 'next/cache';
import { fetchServerSession } from '@/lib/session';
import { userTypes } from '@/lib/roles';
import { canApprovePatientBillEdit, canOpenApprovals } from '@/lib/permissions';
import { checkPermission, requirePermission } from '@/lib/server-permissions';
import {
  approveBillEditRequest,
  getBillEditRequestSummary,
  listBillEditRequests,
  rejectBillEditRequest,
  requestBillEdit,
  withdrawBillEditRequest,
  type BillEditListStatus,
  type BillEditListView,
} from '@/services/patient-bill-edit-requests/patient-bill-edit-request.service';
import {
  APPROVE_PATIENT_BILL_EDIT,
  type BillEditRequestItem,
  type BillEditRequestSummary,
  type RequestBillEditInput,
} from '@/types/patient-bill-edit-request';

type Failure = { success: false; message: string };

async function getActor(): Promise<{ id: string; name: string | null } | null> {
  const session = await fetchServerSession();
  const id = session?.user?.id;
  if (!id) return null;
  return { id, name: session?.user?.name ?? null };
}

function revalidateBill(billId?: string) {
  revalidatePath('/patient-bills');
  revalidatePath('/approvals');
  if (billId) {
    revalidatePath(`/patient-bills/${billId}`);
    revalidatePath(`/patient-bills/${billId}/edit`);
  }
}

/** Any signed-in user with edit access can ask. The bill is not changed until it is approved. */
export async function requestPatientBillEditAction(
  billId: string,
  input: RequestBillEditInput
): Promise<{ success: true; id: string } | Failure> {
  await requirePermission('patient-bills', 'edit');
  const actor = await getActor();
  if (!actor) return { success: false, message: 'You must be signed in.' };

  const result = await requestBillEdit(billId, input, actor);
  if (result.success) revalidateBill(billId);
  return result;
}

export async function withdrawPatientBillEditAction(requestId: string, billId?: string) {
  const actor = await getActor();
  if (!actor) return { success: false as const, message: 'You must be signed in.' };

  const result = await withdrawBillEditRequest(requestId, actor);
  if (result.success) revalidateBill(billId);
  return result;
}

export async function approvePatientBillEditAction(requestId: string) {
  await requirePermission('approvals', APPROVE_PATIENT_BILL_EDIT);
  const actor = await getActor();
  if (!actor) return { success: false as const, message: 'You must be signed in.' };

  const result = await approveBillEditRequest(requestId, actor);
  if (result.success) revalidateBill();
  return result;
}

export async function rejectPatientBillEditAction(requestId: string, reason: string) {
  await requirePermission('approvals', APPROVE_PATIENT_BILL_EDIT);
  const actor = await getActor();
  if (!actor) return { success: false as const, message: 'You must be signed in.' };

  const result = await rejectBillEditRequest(requestId, reason, actor);
  if (result.success) revalidateBill();
  return result;
}

export async function getPatientBillEditSummaryAction(
  billId: string
): Promise<BillEditRequestSummary> {
  await requirePermission('patient-bills', 'view');
  return getBillEditRequestSummary(billId);
}

export async function listPatientBillEditRequestsAction(input: {
  view?: BillEditListView;
  status?: BillEditListStatus;
  page?: number;
  limit?: number;
}): Promise<
  | {
      success: true;
      data: BillEditRequestItem[];
      total: number;
      page: number;
      limit: number;
      canApprove: boolean;
    }
  | Failure
> {
  const session = await fetchServerSession();
  const userId = session?.user?.id;
  if (!userId) return { success: false, message: 'You must be signed in.' };

  const isAdmin = session?.user?.userType === userTypes.admin;
  const permissions = session?.user?.permissions;
  if (!isAdmin && !canOpenApprovals(permissions)) {
    return { success: false, message: 'Permission denied.' };
  }

  const canApprove = isAdmin || canApprovePatientBillEdit(permissions);
  // Only approvers see other people's pending requests.
  const view: BillEditListView = input.view === 'attend' && canApprove ? 'attend' : 'mine';

  const list = await listBillEditRequests({
    view,
    status: input.status,
    userId,
    page: input.page,
    limit: input.limit,
  });
  return { success: true, ...list, canApprove };
}

export async function canApprovePatientBillEditAction(): Promise<boolean> {
  return checkPermission('approvals', APPROVE_PATIENT_BILL_EDIT);
}
