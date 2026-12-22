import { getNextSequenceNumber } from '@/lib/patient-bills/sequence';

const BILL_NUMBER_TIME_ZONE = 'Asia/Colombo';
const MAX_BILLS_PER_MONTH = 9999;

/** `YYMM` in Sri Lanka time, e.g. Nov 2026 -> "2611". */
export function getBillMonthPrefix(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BILL_NUMBER_TIME_ZONE,
    year: '2-digit',
    month: '2-digit',
  }).formatToParts(date);

  const yy = parts.find((p) => p.type === 'year')?.value ?? '';
  const mm = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${yy}${mm}`;
}

export type ReserveBillNumberResult =
  | { success: true; billNumber: string }
  | { success: false; errorCode: 'LIMIT_EXCEEDED' };

/**
 * Format: YYMM + 4-digit counter (e.g. 26110026).
 * One system-wide counter per month; scope key `patient-bill-number-YYMM`.
 */
export async function reserveNextBillNumber(): Promise<ReserveBillNumberResult> {
  const prefix = getBillMonthPrefix();
  const result = await getNextSequenceNumber(`patient-bill-number-${prefix}`, {
    startFrom: 1,
    max: MAX_BILLS_PER_MONTH,
  });

  if (!result.success) return { success: false, errorCode: 'LIMIT_EXCEEDED' };

  return {
    success: true,
    billNumber: `${prefix}${String(result.value).padStart(4, '0')}`,
  };
}
