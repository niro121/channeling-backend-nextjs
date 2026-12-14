import prisma, { Prisma } from '@/lib/prisma';
import { requireActiveShift } from '@/lib/dpay-shift';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { isUniqueConstraintError } from '@/lib/patient-bills/sequence';
import {
  billEditValuesEqual,
  billToEditValues,
  diffBillEditValues,
  normalizeProposedValues,
  validateBillEditValues,
} from '@/lib/patient-bills/edit-request';
import {
  APPROVE_PATIENT_BILL_EDIT,
  BILL_EDIT_FIELD_LABELS,
  BILL_EDIT_REQUEST_STATUS,
  type BillEditField,
  type BillEditRequestItem,
  type BillEditRequestStatus,
  type BillEditRequestSummary,
  type BillEditValues,
  type RequestBillEditInput,
} from '@/types/patient-bill-edit-request';
import { NOTIFICATION_TYPES, REFERENCE_TYPES } from '@/types/notification';
import { createNotification } from '@/services/notification.service';
import {
  getUsersWithApprovePermission,
  notifyUsers,
} from '@/services/notifications/approver-recipients.service';

export type BillEditActor = { id: string; name: string | null };

export type BillEditResult =
  | { success: true; id: string }
  | { success: false; message: string };

const ACTIVITY_ENTITY = 'PatientBill';

function activityAction(event: 'requested' | 'approved' | 'rejected' | 'withdrawn' | 'closed') {
  return `patient-bills.patient-bill.edit-request.${event}`;
}

function asValues(raw: unknown): BillEditValues {
  return raw as BillEditValues;
}

function changeSummary(changed: string[]): string {
  return changed.map((field) => BILL_EDIT_FIELD_LABELS[field as BillEditField] ?? field).join(', ');
}

type RequestRow = Prisma.PatientBillEditRequestGetPayload<{
  include: {
    bill: {
      select: { billNumber: true; bxtNumber: true; customerName: true; status: true };
    };
  };
}>;

const requestInclude = {
  bill: {
    select: { billNumber: true, bxtNumber: true, customerName: true, status: true },
  },
} satisfies Prisma.PatientBillEditRequestInclude;

function mapRequest(row: RequestRow): BillEditRequestItem {
  return {
    id: row.id,
    billId: row.billId,
    billNumber: row.bill.billNumber,
    bxtNumber: row.bill.bxtNumber,
    customerName: row.bill.customerName,
    billStatus: row.bill.status,
    status: row.status as BillEditRequestStatus,
    changedFields: row.changedFields as BillEditField[],
    previousValues: asValues(row.previousValues),
    proposedValues: asValues(row.proposedValues),
    remarks: row.remarks,
    requestedById: row.requestedBy,
    requestedByName: row.requestedByName?.trim() || 'Unknown',
    requestedAt: row.createdAt.toISOString(),
    approvedByName: row.approvedByName ?? null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    rejectedByName: row.rejectedByName ?? null,
    rejectedAt: row.rejectedAt?.toISOString() ?? null,
    rejectReason: row.rejectReason ?? null,
    withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
    closedReason: row.closedReason ?? null,
  };
}

async function findOpenRequest(billId: string) {
  return prisma.patientBillEditRequest.findFirst({
    where: { billId, status: BILL_EDIT_REQUEST_STATUS.pending },
    include: requestInclude,
    orderBy: { createdAt: 'desc' },
  });
}

async function bhtTakenByOtherBill(bxtNumber: string, billId: string): Promise<boolean> {
  const other = await prisma.patientBill.findUnique({
    where: { bxtNumber },
    select: { id: true },
  });
  return Boolean(other && other.id !== billId);
}

/** Pending request and the latest rejected/withdrawn one for a bill. */
export async function getBillEditRequestSummary(billId: string): Promise<BillEditRequestSummary> {
  if (!billId?.trim()) return { open: null, latestClosed: null };
  try {
    const [open, closed] = await Promise.all([
      findOpenRequest(billId),
      prisma.patientBillEditRequest.findFirst({
        where: {
          billId,
          status: {
            in: [BILL_EDIT_REQUEST_STATUS.rejected, BILL_EDIT_REQUEST_STATUS.withdrawn],
          },
        },
        include: requestInclude,
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      open: open ? mapRequest(open) : null,
      // A rejected request is only worth showing while nothing newer exists.
      latestClosed: !open && closed ? mapRequest(closed) : null,
    };
  } catch (error: unknown) {
    console.error('getBillEditRequestSummary error', error);
    return { open: null, latestClosed: null };
  }
}

export async function requestBillEdit(
  billId: string,
  input: RequestBillEditInput,
  actor: BillEditActor
): Promise<BillEditResult> {
  if (!billId?.trim()) return { success: false, message: 'Invalid bill ID.' };

  const remarks = input.remarks?.trim();
  if (!remarks) return { success: false, message: 'Remarks are required.' };

  const shiftGate = await requireActiveShift(actor.id);
  if (!shiftGate.success) return { success: false, message: shiftGate.message };

  try {
    const bill = await prisma.patientBill.findUnique({ where: { id: billId } });
    if (!bill) return { success: false, message: 'Patient bill not found.' };
    if (bill.status === 'cancelled') {
      return { success: false, message: 'Cannot edit a cancelled patient bill.' };
    }
    if (bill.status === 'closed') {
      return { success: false, message: 'Cannot edit a closed patient bill.' };
    }

    const existingOpen = await findOpenRequest(billId);
    if (existingOpen) {
      return {
        success: false,
        message:
          'This bill already has a pending edit request. Wait for a decision or withdraw it first.',
      };
    }

    const previousValues = billToEditValues(bill);
    const proposedValues = normalizeProposedValues(input.values);

    const validationError = validateBillEditValues(proposedValues, {
      mrnRequired: Boolean(previousValues.mrn),
    });
    if (validationError) return { success: false, message: validationError };

    const changedFields = diffBillEditValues(previousValues, proposedValues);
    if (changedFields.length === 0) {
      return { success: false, message: 'No changes to submit.' };
    }

    if (
      changedFields.includes('bxtNumber') &&
      (await bhtTakenByOtherBill(proposedValues.bxtNumber, billId))
    ) {
      return {
        success: false,
        message: `BHT number "${proposedValues.bxtNumber}" already exists.`,
      };
    }

    const created = await prisma.patientBillEditRequest.create({
      data: {
        billId,
        status: BILL_EDIT_REQUEST_STATUS.pending,
        previousValues: previousValues as unknown as Prisma.InputJsonValue,
        proposedValues: proposedValues as unknown as Prisma.InputJsonValue,
        changedFields,
        remarks,
        requestedBy: actor.id,
        requestedByName: actor.name ?? undefined,
      },
      select: { id: true },
    });

    logActivityNonBlocking({
      userId: actor.id,
      action: activityAction('requested'),
      entityType: ACTIVITY_ENTITY,
      entityId: billId,
      importance: 'high',
      metadata: { requestId: created.id, changedFields, remarks },
    });

    const requesterName = actor.name?.trim() || 'A cashier';
    const managerIds = await getUsersWithApprovePermission(APPROVE_PATIENT_BILL_EDIT, actor.id);
    await notifyUsers(managerIds, {
      type: NOTIFICATION_TYPES.ApprovalRequested,
      title: 'New bill edit request',
      message: `${requesterName} requested edits on bill ${bill.billNumber} (${changeSummary(changedFields)}). Review it in Approval Center.`,
      referenceType: REFERENCE_TYPES.PatientBillEditRequest,
      referenceId: created.id,
    });

    return { success: true, id: created.id };
  } catch (error: unknown) {
    console.error('requestBillEdit error', error);
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Failed to submit the edit request.',
    };
  }
}

export async function withdrawBillEditRequest(
  requestId: string,
  actor: BillEditActor
): Promise<BillEditResult> {
  try {
    const row = await prisma.patientBillEditRequest.findUnique({ where: { id: requestId } });
    if (!row) return { success: false, message: 'Request not found.' };
    if (row.requestedBy !== actor.id) {
      return { success: false, message: 'You can only withdraw your own request.' };
    }
    if (row.status !== BILL_EDIT_REQUEST_STATUS.pending) {
      return { success: false, message: 'Only pending requests can be withdrawn.' };
    }

    await prisma.patientBillEditRequest.update({
      where: { id: requestId },
      data: { status: BILL_EDIT_REQUEST_STATUS.withdrawn, withdrawnAt: new Date() },
    });

    logActivityNonBlocking({
      userId: actor.id,
      action: activityAction('withdrawn'),
      entityType: ACTIVITY_ENTITY,
      entityId: row.billId,
      importance: 'high',
      metadata: { requestId, changedFields: row.changedFields },
    });

    const requesterName = actor.name?.trim() || 'The requester';
    const bill = await prisma.patientBill.findUnique({
      where: { id: row.billId },
      select: { billNumber: true },
    });
    const managerIds = await getUsersWithApprovePermission(APPROVE_PATIENT_BILL_EDIT, actor.id);
    await notifyUsers(managerIds, {
      type: NOTIFICATION_TYPES.ApprovalWithdrawn,
      title: 'Bill edit request withdrawn',
      message: `${requesterName} withdrew the edit request on bill ${bill?.billNumber ?? row.billId}.`,
      referenceType: REFERENCE_TYPES.PatientBillEditRequest,
      referenceId: requestId,
    });

    return { success: true, id: requestId };
  } catch (error: unknown) {
    console.error('withdrawBillEditRequest error', error);
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Failed to withdraw the request.',
    };
  }
}

export async function rejectBillEditRequest(
  requestId: string,
  reason: string,
  actor: BillEditActor
): Promise<BillEditResult> {
  const rejectReason = reason?.trim();
  if (!rejectReason) return { success: false, message: 'A rejection reason is required.' };

  try {
    const row = await prisma.patientBillEditRequest.findUnique({ where: { id: requestId } });
    if (!row) return { success: false, message: 'Request not found.' };
    if (row.status !== BILL_EDIT_REQUEST_STATUS.pending) {
      return { success: false, message: 'Only pending requests can be rejected.' };
    }
    if (row.requestedBy === actor.id) {
      return { success: false, message: 'You cannot reject your own request.' };
    }

    await prisma.patientBillEditRequest.update({
      where: { id: requestId },
      data: {
        status: BILL_EDIT_REQUEST_STATUS.rejected,
        rejectedAt: new Date(),
        rejectedBy: actor.id,
        rejectedByName: actor.name ?? undefined,
        rejectReason,
      },
    });

    logActivityNonBlocking({
      userId: actor.id,
      action: activityAction('rejected'),
      entityType: ACTIVITY_ENTITY,
      entityId: row.billId,
      importance: 'high',
      metadata: {
        requestId,
        changedFields: row.changedFields,
        reason: rejectReason,
        requestedBy: row.requestedBy,
      },
    });

    const rejectorName = actor.name?.trim() || 'A manager';
    const bill = await prisma.patientBill.findUnique({
      where: { id: row.billId },
      select: { billNumber: true },
    });
    await createNotification({
      userId: row.requestedBy,
      type: NOTIFICATION_TYPES.ApprovalRejected,
      title: 'Bill edit request rejected',
      message: `${rejectorName} rejected your edit on bill ${bill?.billNumber ?? row.billId}. Reason: ${rejectReason}`,
      referenceType: REFERENCE_TYPES.PatientBillEditRequest,
      referenceId: requestId,
    });

    return { success: true, id: requestId };
  } catch (error: unknown) {
    console.error('rejectBillEditRequest error', error);
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Failed to reject the request.',
    };
  }
}

/**
 * Approving applies the proposed values to the bill.
 * Only the guarded fields are compared for drift, so payments and line-item changes
 * made while the request was pending never block an approval.
 */
export async function approveBillEditRequest(
  requestId: string,
  actor: BillEditActor
): Promise<BillEditResult> {
  try {
    const row = await prisma.patientBillEditRequest.findUnique({ where: { id: requestId } });
    if (!row) return { success: false, message: 'Request not found.' };
    if (row.status !== BILL_EDIT_REQUEST_STATUS.pending) {
      return { success: false, message: 'Only pending requests can be approved.' };
    }
    if (row.requestedBy === actor.id) {
      return { success: false, message: 'You cannot approve your own request.' };
    }

    const bill = await prisma.patientBill.findUnique({ where: { id: row.billId } });
    if (!bill) return { success: false, message: 'Patient bill not found.' };
    if (bill.status === 'cancelled') {
      return { success: false, message: 'This bill was cancelled. Reject the request instead.' };
    }
    if (bill.status === 'closed') {
      return { success: false, message: 'This bill was closed. Reject the request instead.' };
    }

    const previousValues = asValues(row.previousValues);
    const proposedValues = asValues(row.proposedValues);
    const currentValues = billToEditValues(bill);

    if (!billEditValuesEqual(previousValues, currentValues)) {
      return {
        success: false,
        message:
          'The bill details changed after this request was made. Reject it and ask the requester to submit a new one.',
      };
    }

    const validationError = validateBillEditValues(proposedValues, {
      mrnRequired: Boolean(currentValues.mrn),
    });
    if (validationError) return { success: false, message: validationError };

    if (
      proposedValues.bxtNumber !== currentValues.bxtNumber &&
      (await bhtTakenByOtherBill(proposedValues.bxtNumber, bill.id))
    ) {
      return {
        success: false,
        message: `BHT number "${proposedValues.bxtNumber}" is now used by another bill.`,
      };
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      // Re-check inside the transaction so two approvers cannot both apply it.
      const claimed = await tx.patientBillEditRequest.updateMany({
        where: { id: requestId, status: BILL_EDIT_REQUEST_STATUS.pending },
        data: {
          status: BILL_EDIT_REQUEST_STATUS.approved,
          approvedAt: now,
          approvedBy: actor.id,
          approvedByName: actor.name ?? undefined,
        },
      });
      if (claimed.count !== 1) {
        throw new Error('This request was already handled.');
      }

      await tx.patientBill.update({
        where: { id: bill.id },
        data: {
          bxtNumber: proposedValues.bxtNumber,
          admissionDate: new Date(proposedValues.admissionDate),
          dischargeDate: proposedValues.dischargeDate ? new Date(proposedValues.dischargeDate) : null,
          customerName: proposedValues.customerName,
          mrn: proposedValues.mrn || null,
          customerNicPhone: proposedValues.customerNicPhone || null,
          customerAddress: proposedValues.customerAddress || null,
          updatedBy: row.requestedBy,
          updatedByName: row.requestedByName ?? undefined,
        },
      });
    });

    logActivityNonBlocking({
      userId: actor.id,
      action: activityAction('approved'),
      entityType: ACTIVITY_ENTITY,
      entityId: bill.id,
      importance: 'high',
      metadata: {
        requestId,
        requestedBy: row.requestedBy,
        changedFields: row.changedFields,
        summary: changeSummary(row.changedFields),
        previousValues,
        proposedValues,
      },
    });

    const approverName = actor.name?.trim() || 'A manager';
    await createNotification({
      userId: row.requestedBy,
      type: NOTIFICATION_TYPES.ApprovalApproved,
      title: 'Bill edit request approved',
      message: `${approverName} approved your edits on bill ${bill.billNumber} (${changeSummary(row.changedFields)}).`,
      referenceType: REFERENCE_TYPES.PatientBillEditRequest,
      referenceId: requestId,
    });

    return { success: true, id: requestId };
  } catch (error: unknown) {
    console.error('approveBillEditRequest error', error);
    if (isUniqueConstraintError(error)) {
      return { success: false, message: 'That BHT number is already used by another bill.' };
    }
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Failed to approve the request.',
    };
  }
}

/**
 * Closes a bill's pending request when the bill is cancelled or closed, so nobody is left
 * waiting on an approval that can no longer be applied. Never throws.
 */
export async function expirePendingBillEditRequests(
  billId: string,
  reason: string,
  actor?: BillEditActor | null
): Promise<void> {
  try {
    const pending = await prisma.patientBillEditRequest.findMany({
      where: { billId, status: BILL_EDIT_REQUEST_STATUS.pending },
      select: { id: true, changedFields: true },
    });
    if (pending.length === 0) return;

    await prisma.patientBillEditRequest.updateMany({
      where: { billId, status: BILL_EDIT_REQUEST_STATUS.pending },
      data: {
        status: BILL_EDIT_REQUEST_STATUS.withdrawn,
        withdrawnAt: new Date(),
        closedReason: reason,
      },
    });

    if (actor?.id) {
      for (const request of pending) {
        logActivityNonBlocking({
          userId: actor.id,
          action: activityAction('closed'),
          entityType: ACTIVITY_ENTITY,
          entityId: billId,
          importance: 'medium',
          metadata: { requestId: request.id, changedFields: request.changedFields, reason },
        });
      }
    }
  } catch (error: unknown) {
    console.error('expirePendingBillEditRequests error', error);
  }
}

export type BillEditListView = 'attend' | 'mine';
export type BillEditListStatus = 'open' | 'all';

export type ListBillEditRequestsInput = {
  view: BillEditListView;
  status?: BillEditListStatus;
  userId: string;
  page?: number;
  limit?: number;
};

export async function listBillEditRequests(input: ListBillEditRequestsInput): Promise<{
  data: BillEditRequestItem[];
  total: number;
  page: number;
  limit: number;
}> {
  const limit = Math.min(50, Math.max(10, Math.floor(input.limit ?? 20)));
  const requestedPage = Math.max(1, Math.floor(input.page ?? 1));
  const status = input.status ?? 'open';

  const where: Prisma.PatientBillEditRequestWhereInput =
    input.view === 'attend'
      ? { status: BILL_EDIT_REQUEST_STATUS.pending, requestedBy: { not: input.userId } }
      : {
          requestedBy: input.userId,
          ...(status === 'open' ? { status: BILL_EDIT_REQUEST_STATUS.pending } : {}),
        };

  const total = await prisma.patientBillEditRequest.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, pageCount);

  const rows = await prisma.patientBillEditRequest.findMany({
    where,
    include: requestInclude,
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * limit,
    take: limit,
  });

  return { data: rows.map(mapRequest), total, page, limit };
}

export async function countPendingBillEditRequestsToAttend(userId: string): Promise<number> {
  return prisma.patientBillEditRequest.count({
    where: { status: BILL_EDIT_REQUEST_STATUS.pending, requestedBy: { not: userId } },
  });
}
