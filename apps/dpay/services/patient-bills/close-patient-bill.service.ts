import prisma from '@/lib/prisma';
import { openBillApprovalBlockMessage } from '@/services/patient-bill-approval-requests/open-bill-approval.service';

export type ClosePatientBillResult =
  | { success: true }
  | { success: false; message: string };

/**
 * Permanently close a patient bill.
 * Allowed for `paid`, `over_paid`, `pending` and `partial`. A bill closed with a balance keeps that
 * balance as the patient due (`outstandingAmount`), which can still be collected after closing.
 * Closed bills cannot be edited, cancelled, or have their receipts changed.
 */
export async function closePatientBill(
  billId: string,
  updatedBy?: string | null,
  updatedByName?: string | null
): Promise<ClosePatientBillResult> {
  if (!billId?.trim()) {
    return { success: false, message: 'Bill id is required.' };
  }

  const approvalBlock = await openBillApprovalBlockMessage(billId);
  if (approvalBlock) return { success: false, message: approvalBlock };

  try {
    const bill = await prisma.patientBill.findUnique({
      where: { id: billId },
      select: { id: true, status: true, outstandingAmount: true },
    });

    if (!bill) {
      return { success: false, message: 'Patient bill not found.' };
    }

    if (bill.status === 'closed') {
      return { success: false, message: 'This patient bill is already closed.' };
    }

    if (bill.status === 'cancelled') {
      return { success: false, message: 'Cannot close a cancelled patient bill.' };
    }

    const closableStatuses = ['paid', 'over_paid', 'pending', 'partial'];
    if (!closableStatuses.includes(bill.status)) {
      return {
        success: false,
        message: 'Only pending, partially paid, paid or over-paid bills can be closed.',
      };
    }

    const dueAtClose = Math.max(0, bill.outstandingAmount ?? 0);
    const closedAt = new Date();

    await prisma.patientBill.update({
      where: { id: bill.id },
      data: {
        status: 'closed',
        dueAtClose: dueAtClose > 0 ? dueAtClose : null,
        closedAt,
        closedBy: updatedBy ?? undefined,
        closedByName: updatedByName ?? undefined,
        // Print counters start at zero for every closed bill. The first print is the original.
        originalPrintCount: 0,
        duplicatePrintCount: 0,
        approvedOriginalCopies: 0,
        updatedBy: updatedBy ?? undefined,
        updatedByName: updatedByName ?? undefined,
      },
    });

    return { success: true };
  } catch (error: unknown) {
    console.error('closePatientBill failed', error);
    const message =
      error instanceof Error ? error.message : 'Failed to close patient bill.';
    return { success: false, message };
  }
}
