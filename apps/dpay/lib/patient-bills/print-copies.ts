import type { BillCopyKind, BillPrintState } from '@/types/patient-bill';

/** Originals every closed bill gets before any approval. */
export const INCLUDED_ORIGINAL_COPIES = 1;

type PrintCountFields = {
  originalPrintCount?: number | null;
  duplicatePrintCount?: number | null;
  approvedOriginalCopies?: number | null;
};

/**
 * Original / duplicate rule for the professional bill.
 * Each approved original copy request adds one more original. Any print beyond that is a duplicate.
 */
export function billPrintState(bill: PrintCountFields): BillPrintState {
  const originalsPrinted = Math.max(0, bill.originalPrintCount ?? 0);
  const duplicatesPrinted = Math.max(0, bill.duplicatePrintCount ?? 0);
  const approvedExtra = Math.max(0, bill.approvedOriginalCopies ?? 0);
  const originalsAllowed = INCLUDED_ORIGINAL_COPIES + approvedExtra;
  const nextCopy: BillCopyKind = originalsPrinted < originalsAllowed ? 'original' : 'duplicate';
  return { originalsPrinted, originalsAllowed, duplicatesPrinted, nextCopy };
}

export function copyBannerLabel(copy: BillCopyKind): string {
  return copy === 'original' ? 'Original' : 'Duplicate';
}
