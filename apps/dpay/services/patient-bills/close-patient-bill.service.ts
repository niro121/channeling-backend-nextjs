import prisma from '@/lib/prisma';
import { openBillApprovalBlockMessage } from '@/services/patient-bill-approval-requests/open-bill-approval.service';

export type ClosePatientBillResult =
  | { success: true }
  | { success: false; message: string };

/**
 * Permanently close a settled patient bill.
 * Allowed for `paid` and `over_paid`. Closed bills cannot be edited or modified.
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
      select: { id: true, status: true },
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

    if (bill.status !== 'paid' && bill.status !== 'over_paid') {
      return {
        success: false,
        message: 'Only paid or over-paid bills can be closed.',
      };
    }

    await prisma.patientBill.update({
      where: { id: bill.id },
      data: {
        status: 'closed',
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
