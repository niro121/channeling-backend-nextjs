'use server';

import { requirePermission } from '@/lib/server-permissions';

import { revalidatePath } from 'next/cache';
import { fetchServerSession } from '@/lib/session';
import { getPatientBills } from '@/services/patient-bills/get-patient-bills.service';
import { getPatientBillById } from '@/services/patient-bills/get-patient-bill.service';
import { createPatientBill } from '@/services/patient-bills/create-patient-bill.service';
import { updatePatientBill } from '@/services/patient-bills/update-patient-bill.service';
import { expirePendingBillEditRequests } from '@/services/patient-bill-edit-requests/patient-bill-edit-request.service';
import { addPatientBillLineItem } from '@/services/patient-bills/add-patient-bill-line-item.service';
import { removePatientBillLineItem } from '@/services/patient-bills/remove-patient-bill-line-item.service';
import { recordPatientBillPayment } from '@/services/patient-bills/record-patient-bill-payment.service';
import { closePatientBill } from '@/services/patient-bills/close-patient-bill.service';
import { reopenPatientBill } from '@/services/patient-bills/reopen-patient-bill.service';
import { markPatientBillPrinted } from '@/services/patient-bills/mark-patient-bill-printed.service';
import { getPatientBillLineItemHistory } from '@/services/patient-bills/get-line-item-history.service';
import { getBillActivityLogs } from '@/services/patient-bills/get-bill-activity-logs.service';
import { expireOpenOriginalCopyApprovals } from '@/services/patient-bill-approval-requests/patient-bill-approval-request.service';
import { isOverpaymentRefundReceipt } from '@/lib/patient-bills/overpayment-refund';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { userTypes } from '@/lib/roles';
import type {
  AddPatientBillLineItemInput,
  GetPatientBillsParams,
  PatientBillDraft,
  RecordPatientBillPaymentInput,
} from '@/types/patient-bill';

export async function getPatientBillsAction(params: GetPatientBillsParams = {}) {
  await requirePermission('patient-bills', 'view');

  const session = await fetchServerSession();
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'patient-bills.patient-bills.visited',
      entityType: 'PatientBill',
      entityId: null,
      importance: 'low',
      metadata: params?.keyword
        ? { keyword: params.keyword, status: params.status }
        : { status: params.status },
    });
  }

  return getPatientBills(params);
}

export async function getPatientBillByIdAction(id: string) {
  await requirePermission('patient-bills', 'view');

  const session = await fetchServerSession();
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'patient-bills.patient-bill.visited',
      entityType: 'PatientBill',
      entityId: id,
      importance: 'low',
    });
  }

  return getPatientBillById(id);
}

export async function createPatientBillAction(draft: PatientBillDraft) {
  await requirePermission('patient-bills', 'add');
  const session = await fetchServerSession();
  const result = await createPatientBill(
    draft,
    session?.user?.id ?? null,
    session?.user?.name ?? null
  );

  if (result.success) {
    revalidatePath('/patient-bills');

    if (session?.user?.id) {
      logActivityNonBlocking({
        userId: session.user.id,
        action: 'patient-bills.patient-bill.created',
        entityType: 'PatientBill',
        entityId: result.id,
        metadata: { bxtNumber: result.bxtNumber, billNumber: result.billNumber },
        importance: 'high',
      });
    }
  }

  return result;
}

export async function updatePatientBillAction(id: string, draft: PatientBillDraft) {
  await requirePermission('patient-bills', 'edit');
  const session = await fetchServerSession();
  const result = await updatePatientBill(
    id,
    draft,
    session?.user?.id ?? null,
    session?.user?.name ?? null
  );

  if (result.success) {
    revalidatePath('/patient-bills');
    revalidatePath(`/patient-bills/${id}`);
    revalidatePath(`/patient-bills/${id}/edit`);

    if (session?.user?.id) {
      logActivityNonBlocking({
        userId: session.user.id,
        action: 'patient-bills.patient-bill.updated',
        entityType: 'PatientBill',
        entityId: result.id,
        importance: 'high',
      });
    }
  }

  return result;
}

// Header fields (BHT, dates, customer details) are not editable directly.
// They change only when an approver approves a request:
// see app/actions/patient-bills/bill-edit-request.actions.ts

export async function addPatientBillLineItemAction(input: AddPatientBillLineItemInput) {
  await requirePermission('patient-bills', 'add');
  const session = await fetchServerSession();
  const result = await addPatientBillLineItem(
    input,
    session?.user?.id ?? null,
    session?.user?.name ?? null
  );

  if (result.success) {
    revalidatePath('/patient-bills');
    revalidatePath(`/patient-bills/${input.billId}`);

    if (session?.user?.id) {
      logActivityNonBlocking({
        userId: session.user.id,
        action: 'patient-bills.patient-bill.line-item.created',
        entityType: 'PatientBillItem',
        entityId: result.lineItemId,
        importance: 'high',
        metadata: {
          billId: input.billId,
          doctorName: input.doctorName,
          amount: input.amount,
        },
      });
    }
  }

  return result;
}

export async function removePatientBillLineItemAction(
  billId: string,
  lineItemId: string,
  deleteRemark: string
) {
  await requirePermission('patient-bills', 'edit');
  const session = await fetchServerSession();
  const result = await removePatientBillLineItem(
    billId,
    lineItemId,
    session?.user?.id ?? null,
    session?.user?.name ?? null,
    deleteRemark
  );

  if (result.success) {
    revalidatePath('/patient-bills');
    revalidatePath(`/patient-bills/${billId}`);

    if (session?.user?.id) {
      logActivityNonBlocking({
        userId: session.user.id,
        action: 'patient-bills.patient-bill.line-item.deleted',
        entityType: 'PatientBillItem',
        entityId: lineItemId,
        importance: 'high',
        metadata: { billId, deleteRemark: deleteRemark.trim() },
      });
    }
  }

  return result;
}

export async function recordPatientBillPaymentAction(input: RecordPatientBillPaymentInput) {
  await requirePermission('patient-bills', 'edit');
  const session = await fetchServerSession();
  const result = await recordPatientBillPayment(
    input,
    session?.user?.id ?? null,
    session?.user?.name ?? null
  );

  if (result.success) {
    revalidatePath('/patient-bills');
    revalidatePath(`/patient-bills/${input.billId}`);
    revalidatePath('/receipts');

    if (session?.user?.id) {
      logActivityNonBlocking({
        userId: session.user.id,
        action: 'patient-bills.patient-bill.payment.recorded',
        entityType: 'PatientBillReceipt',
        entityId: result.receiptId,
        importance: 'high',
        metadata: {
          billId: input.billId,
          receiptNumber: result.receiptNumber,
          amountReceived: input.amountReceived,
          paymentMethod: input.paymentMethod,
          bank: input.bank?.trim() || undefined,
          cardReference: input.cardReference?.trim() || undefined,
          slipReference: input.slipReference?.trim() || undefined,
          slipDate: input.slipDate?.trim() || undefined,
        },
      });
    }
  }

  return result;
}

export async function closePatientBillAction(billId: string) {
  await requirePermission('patient-bills', 'edit');
  const session = await fetchServerSession();
  if (!session?.user?.id) {
    return { success: false as const, message: 'You must be logged in to close a patient bill.' };
  }

  const result = await closePatientBill(
    billId,
    session.user.id,
    session.user.name ?? null
  );

  if (result.success) {
    await expirePendingBillEditRequests(billId, 'Bill was closed', {
      id: session.user.id,
      name: session.user.name ?? null,
    });
    revalidatePath('/patient-bills');
    revalidatePath(`/patient-bills/${billId}`);

    logActivityNonBlocking({
      userId: session.user.id,
      action: 'patient-bills.patient-bill.closed',
      entityType: 'PatientBill',
      entityId: billId,
      importance: 'high',
    });
  }

  return result;
}

/**
 * Admin-only: reverse a closed patient bill back to an open payment status.
 */
export async function reopenPatientBillAction(billId: string) {
  const session = await fetchServerSession();
  if (!session?.user?.id) {
    return { success: false as const, message: 'You must be logged in to reopen a patient bill.' };
  }
  if (session.user.userType !== userTypes.admin) {
    return {
      success: false as const,
      message: 'Only admins can reverse the close status of a patient bill.',
    };
  }

  const result = await reopenPatientBill(
    billId,
    session.user.id,
    session.user.name ?? null
  );

  if (result.success) {
    await expireOpenOriginalCopyApprovals(billId, 'Bill was reopened', {
      id: session.user.id,
      name: session.user.name ?? null,
    });
    revalidatePath('/patient-bills');
    revalidatePath(`/patient-bills/${billId}`);

    logActivityNonBlocking({
      userId: session.user.id,
      action: 'patient-bills.patient-bill.reopened',
      entityType: 'PatientBill',
      entityId: billId,
      importance: 'high',
      metadata: { status: result.status },
    });
  }

  return result;
}

/**
 * Records one print of the professional bill and returns its copy (Original or Duplicate).
 * Call this right before printing. Only closed bills can be printed.
 */
export async function markPatientBillPrintedAction(billId: string) {
  await requirePermission('patient-bills', 'view');
  const session = await fetchServerSession();

  const result = await markPatientBillPrinted(billId);

  if (result.success) {
    revalidatePath(`/patient-bills/${billId}`);

    if (session?.user?.id) {
      logActivityNonBlocking({
        userId: session.user.id,
        action: 'patient-bills.patient-bill.printed',
        entityType: 'PatientBill',
        entityId: billId,
        importance: 'medium',
        metadata: { copy: result.copy },
      });
    }
  }

  return result;
}

/**
 * Fresh overpayment status for the refund dialog (no visit activity log).
 * Mirrors channeling’s re-fetch before showing refund UI.
 */
export async function getPatientBillOverpaymentRefundStatusAction(billId: string) {
  await requirePermission('patient-bills', 'view');
  const result = await getPatientBillById(billId);
  if (!result.success) {
    return { success: false as const, message: result.message };
  }

  const overpaidAmount = Math.max(0, result.data.paidAmount - result.data.totalAmount);
  const overpaymentRefunds = result.data.receipts.filter(isOverpaymentRefundReceipt);

  return {
    success: true as const,
    billNumber: result.data.billNumber,
    overpaidAmount,
    overpaymentRefunds,
  };
}

export async function getPatientBillLineItemHistoryAction(lineItemId: string) {
  await requirePermission('patient-bills', 'view');
  return getPatientBillLineItemHistory(lineItemId);
}

export async function getPatientBillActivityLogsAction(
  billId: string,
  relatedEntityIds: string[] = []
) {
  await requirePermission('patient-bills', 'view');
  return getBillActivityLogs(billId, relatedEntityIds);
}
