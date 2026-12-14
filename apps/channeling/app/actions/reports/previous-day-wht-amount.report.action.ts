'use server';

import { requireReport } from '@/lib/server-permissions';
import { getPreviousDayWhtAmountService } from '@/services/reports/previous-day-wht-amount.report.service';
import type {
  PreviousDayWhtAmountQuery,
  PreviousDayWhtAmountResult,
} from '@/types/reports/previous-day-wht-amount';

export async function getPreviousDayWhtAmountData(
  query: PreviousDayWhtAmountQuery
): Promise<PreviousDayWhtAmountResult> {
  await requireReport('previous-day-wht-amount');
  try {
    return await getPreviousDayWhtAmountService({
      reportDate: query.reportDate,
      locationId: query.locationId,
      feeMode: query.feeMode,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to load previous day WHT amount report';
    return { success: false, message: msg };
  }
}
