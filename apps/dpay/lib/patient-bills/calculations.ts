import type { BillLineItem, PatientBillSummary } from '@/types/patient-bill';
import { DEFAULT_LINE_ITEM_DESCRIPTION } from '@/lib/patient-bills/line-item-defaults';

export function isLineItemFilled(item: BillLineItem): boolean {
  const description = item.description.trim();
  // The pre-filled default description alone does not make a row "filled".
  const hasCustomDescription =
    description !== '' && description !== DEFAULT_LINE_ITEM_DESCRIPTION;

  return item.doctorName.trim() !== '' || hasCustomDescription || item.amount > 0;
}

export function countFilledLineItems(lineItems: BillLineItem[]): number {
  return lineItems.filter(isLineItemFilled).length;
}

export function countUniqueDoctors(lineItems: BillLineItem[]): number {
  const names = lineItems
    .map((item) => item.doctorName.trim())
    .filter((name) => name.length > 0);
  return new Set(names).size;
}

export function calculateSubtotal(lineItems: BillLineItem[]): number {
  return lineItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
}

export function calculatePatientBillSummary(lineItems: BillLineItem[]): PatientBillSummary {
  const subtotal = calculateSubtotal(lineItems);
  return {
    lineItemCount: countFilledLineItems(lineItems),
    doctorCount: countUniqueDoctors(lineItems),
    subtotal,
    total: subtotal,
  };
}

export function formatLkr(amount: number): string {
  return `LKR ${amount.toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Display-only: refund rows show as -LKR … (does not negate stored amounts). */
export function formatReportLkr(amount: number, isRefund = false): string {
  const formatted = formatLkr(Math.abs(amount));
  return isRefund ? `-${formatted}` : formatted;
}
