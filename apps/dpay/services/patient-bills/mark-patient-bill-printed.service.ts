import prisma from '@/lib/prisma';
import { billPrintState } from '@/lib/patient-bills/print-copies';
import type { BillCopyKind } from '@/types/patient-bill';

export type MarkPatientBillPrintedResult =
  | { success: true; copy: BillCopyKind }
  | { success: false; message: string };

/**
 * Matches a counter as it is right now. Bills closed before the counters existed have the field
 * missing, and `field: null` does not match a missing field in MongoDB, so use `isSet: false` for those.
 */
function counterMatch(value: number | null | undefined): number | { isSet: false } {
  return value == null ? { isSet: false } : value;
}

/**
 * Records one print of the professional bill and returns which copy it is.
 * The first print is the original. Later prints are duplicates, unless an approved
 * original copy request has allowed another original.
 * Call this before printing so the copy label matches the count.
 */
export async function markPatientBillPrinted(billId: string): Promise<MarkPatientBillPrintedResult> {
  const id = billId?.trim();
  if (!id) return { success: false, message: 'Bill id is required.' };

  try {
    const bill = await prisma.patientBill.findUnique({
      where: { id },
      select: {
        status: true,
        originalPrintCount: true,
        duplicatePrintCount: true,
        approvedOriginalCopies: true
      }
    });
    if (!bill) return { success: false, message: 'Patient bill not found.' };
    if (bill.status !== 'closed') {
      return { success: false, message: 'Only a closed patient bill can be printed as the professional bill.' };
    }

    const state = billPrintState(bill);
    const copy: BillCopyKind = state.nextCopy;

    // Conditional on the counts we just read, so two prints cannot claim the same copy.
    const claimed = await prisma.patientBill.updateMany({
      where: {
        id,
        status: 'closed',
        originalPrintCount: counterMatch(bill.originalPrintCount),
        duplicatePrintCount: counterMatch(bill.duplicatePrintCount),
        approvedOriginalCopies: counterMatch(bill.approvedOriginalCopies)
      },
      data:
        copy === 'original'
          ? { originalPrintCount: state.originalsPrinted + 1 }
          : { duplicatePrintCount: state.duplicatesPrinted + 1 }
    });
    if (claimed.count !== 1) {
      // Nothing was recorded, so nothing should be printed. The bill changed under us (e.g. printed elsewhere).
      return {
        success: false,
        message: 'Could not record this print because the bill changed. Refresh the page and try again.',
      };
    }

    return { success: true, copy };
  } catch (error: unknown) {
    console.error('markPatientBillPrinted failed', error);
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Failed to record the print.'
    };
  }
}
