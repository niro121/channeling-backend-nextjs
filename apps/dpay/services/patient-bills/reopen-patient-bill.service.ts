import prisma from '@/lib/prisma';
import { computeBillPaymentStatus } from '@/lib/patient-bills/payment-status';
import { openBillApprovalBlockMessage } from '@/services/patient-bill-approval-requests/open-bill-approval.service';

export type ReopenPatientBillResult =
  | { success: true; status: string }
  | { success: false; message: string };

/**
 * Reverse a closed patient bill back to an open payment status.
 * Restores status from current paid/total amounts and clears close metadata.
 * Does not change receipts, line items, amounts, or print counters.
 * Closed-only actions (final bill print, original-copy grants) stay unavailable until the bill is closed again.
 */
export async function reopenPatientBill(
  billId: string,
  updatedBy?: string | null,
  updatedByName?: string | null
): Promise<ReopenPatientBillResult> {
  if (!billId?.trim()) {
    return { success: false, message: 'Bill id is required.' };
  }

  const approvalBlock = await openBillApprovalBlockMessage(billId);
  if (approvalBlock) return { success: false, message: approvalBlock };

  try {
    const bill = await prisma.patientBill.findUnique({
      where: { id: billId },
      select: {
        id: true,
        status: true,
        paidAmount: true,
        totalAmount: true,
      },
    });

    if (!bill) {
      return { success: false, message: 'Patient bill not found.' };
    }

    if (bill.status !== 'closed') {
      return { success: false, message: 'Only a closed patient bill can be reopened.' };
    }

    const status = computeBillPaymentStatus(bill.paidAmount, bill.totalAmount);
    if (status === 'draft' || status === 'cancelled') {
      return {
        success: false,
        message: 'This bill cannot be reopened to a valid open status from its current amounts.',
      };
    }

    await prisma.patientBill.update({
      where: { id: bill.id },
      data: {
        status,
        dueAtClose: null,
        closedAt: null,
        closedBy: null,
        closedByName: null,
        updatedBy: updatedBy ?? undefined,
        updatedByName: updatedByName ?? undefined,
      },
    });

    return { success: true, status };
  } catch (error: unknown) {
    console.error('reopenPatientBill failed', error);
    const message =
      error instanceof Error ? error.message : 'Failed to reopen patient bill.';
    return { success: false, message };
  }
}
