'use server';

import prisma from '@/lib/prisma';
import {
  bookingHasNoPaymentReceipt,
  bookingHasNoPaymentReceiptWhere,
} from '@/lib/reports/booking-payment-receipt';
import { getInclusiveDaySpan, getReportMaxRangeDays, getReportMaxRecords } from '@/lib/report-limits';
import { parseReportDateTime } from '@/lib/parse-report-datetime';
import { RECEIPT_PAYMENT_METHOD } from '@/types/receipt';
import type {
  PreviousDayWhtAmountQuery,
  PreviousDayWhtAmountResult,
  PreviousDayWhtAmountRow,
} from '@/types/reports/previous-day-wht-amount';

const MAX_RANGE_DAYS = getReportMaxRangeDays('previous_day_wht_amount', 1);
const MAX_BOOKINGS_SCAN = getReportMaxRecords('previous_day_wht_amount', 50000);

function parseDateTime(input?: string, asEnd = false): Date | null {
  if (!input?.trim()) return null;
  return parseReportDateTime(input, asEnd);
}

/** Expand `YYYY-MM-DD` to local day bounds for the existing range helpers. */
function dayBoundsFromReportDate(reportDate?: string): { from: Date; to: Date } | null {
  const day = reportDate?.trim().slice(0, 10);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const from = parseDateTime(`${day}T00:00`, false);
  const to = parseDateTime(`${day}T23:59`, true);
  if (!from || !to) return null;
  return { from, to };
}

type BucketDef = { key: string; label: string; method: number; isScan: boolean };
/** Display order: all Channel buckets, then all Scan (method order within each group). */
const BUCKETS: BucketDef[] = [
  { key: 'channel_pos', label: 'Channel POS', method: 0, isScan: false },
  { key: 'channel_on_call', label: 'Channel On-Call', method: 1, isScan: false },
  { key: 'channel_agent', label: 'Channel Agent', method: 2, isScan: false },
  { key: 'channel_staff', label: 'Channel Staff', method: 3, isScan: false },
  { key: 'channel_ewallet', label: 'Channel E-Wallet', method: -1, isScan: false },
  { key: 'channel_credit_customer', label: 'Channel Credit Customer', method: -1, isScan: false },
  { key: 'scan_pos', label: 'Scan POS', method: 0, isScan: true },
  { key: 'scan_on_call', label: 'Scan On-Call', method: 1, isScan: true },
  { key: 'scan_agent', label: 'Scan Agent', method: 2, isScan: true },
  { key: 'scan_staff', label: 'Scan Staff', method: 3, isScan: true },
  { key: 'scan_ewallet', label: 'Scan E-Wallet', method: -1, isScan: true },
  { key: 'scan_credit_customer', label: 'Scan Credit Customer', method: -1, isScan: true },
];

/** Booking.method: 0 POS, 1 On-Call, 2 Agent, 3 Staff, 4 API — map API to Agent for reporting buckets. */
function normalizeChannelMethod(method: unknown): number {
  const m = Number(method);
  if (!Number.isFinite(m)) return 0;
  if (m === 4) return 2;
  return m;
}

function resolveBucket(booking: {
  method: unknown;
  isScan: boolean;
  receiptPaymentMethod: number | null;
}): BucketDef | undefined {
  const channelMethod = normalizeChannelMethod(booking.method);
  const pm = booking.receiptPaymentMethod;
  if (pm === RECEIPT_PAYMENT_METHOD.E_WALLET) {
    return BUCKETS.find((b) => b.key === (booking.isScan ? 'scan_ewallet' : 'channel_ewallet'));
  }
  if (pm === RECEIPT_PAYMENT_METHOD.CREDIT) {
    return BUCKETS.find((b) =>
      b.key === (booking.isScan ? 'scan_credit_customer' : 'channel_credit_customer')
    );
  }
  return BUCKETS.find((x) => x.method === channelMethod && x.isScan === Boolean(booking.isScan));
}

function makeEmptyRow(key: string, bookingType: string): PreviousDayWhtAmountRow {
  return {
    key,
    bookingType,
    totalChannel: 0,
    discount: 0,
    cancel: 0,
    refund: 0,
    nettAmount: 0,
  };
}

function addRowInto(target: PreviousDayWhtAmountRow, row: PreviousDayWhtAmountRow) {
  target.totalChannel += row.totalChannel;
  target.discount += row.discount;
  target.cancel += row.cancel;
  target.refund += row.refund;
  target.nettAmount += row.nettAmount;
}

function isWithinRange(date: Date | null | undefined, from: Date, to: Date): boolean {
  if (!date) return false;
  const t = date.getTime();
  return t >= from.getTime() && t <= to.getTime();
}

/**
 * Channel Income Report — session-day income buckets, cancel/refund on the transaction day,
 * plus WHT from doctor-payment receipts paid that day (`whd`, active payments only).
 */
export async function getPreviousDayWhtAmountService(
  query: PreviousDayWhtAmountQuery
): Promise<PreviousDayWhtAmountResult> {
  try {
    const bounds = dayBoundsFromReportDate(query.reportDate);
    if (!bounds) return { success: false, message: 'Report date is required (YYYY-MM-DD).' };
    const { from, to } = bounds;

    const daySpan = getInclusiveDaySpan(from, to);
    if (daySpan > MAX_RANGE_DAYS) {
      return { success: false, message: `Date range is too large. Please select ${MAX_RANGE_DAYS} day or less.` };
    }

    const unpaidCancelInTransactionWindow = {
      AND: [
        { status: 2 },
        bookingHasNoPaymentReceiptWhere(),
        {
          OR: [
            { canceledAt: { gte: from, lte: to } },
            { updatedAt: { gte: from, lte: to } },
          ],
        },
      ],
    };

    const cancelOrRefundInTransactionWindow = {
      OR: [
        {
          AND: [
            { refund: { in: [1, 2, 3] } },
            { refundReceiptCreatedAt: { gte: from, lte: to } },
          ],
        },
        unpaidCancelInTransactionWindow,
      ],
    };

    const locationBookingFilter =
      query.locationId && query.locationId !== '__all__' ? { locationId: query.locationId } : {};

    /** Active doctor payments whose payment time falls on the report day. */
    const doctorPaymentInTransactionWindow = {
      AND: [{ doctorPayment: true }, { doctorPaymentAt: { gte: from, lte: to } }],
    };

    // Income follows session date. Cancel, refund, and WHT follow the transaction day.
    const bookingWhere = {
      OR: [
        {
          session: {
            is: {
              date: { gte: from, lte: to },
              ...(query.locationId && query.locationId !== '__all__' ? { locationId: query.locationId } : {}),
            },
          },
        },
        {
          AND: [
            ...(Object.keys(locationBookingFilter).length > 0 ? [locationBookingFilter] : []),
            cancelOrRefundInTransactionWindow,
          ],
        },
        {
          AND: [
            ...(Object.keys(locationBookingFilter).length > 0 ? [locationBookingFilter] : []),
            doctorPaymentInTransactionWindow,
          ],
        },
      ],
    };

    const matchedBookingCount = await prisma.booking.count({ where: bookingWhere });
    if (matchedBookingCount > MAX_BOOKINGS_SCAN) {
      return {
        success: false,
        message: `Too many records in selected range (${matchedBookingCount}). Please narrow filters/date range.`,
      };
    }

    const bookings = await prisma.booking.findMany({
      where: bookingWhere,
      select: {
        method: true,
        isScan: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        canceledAt: true,
        receiptNoString: true,
        receiptNoCreatedAt: true,
        refundReceiptCreatedAt: true,
        receiptPaymentMethod: true,
        refund: true,
        hospitalFee: true,
        hospitalFeeDiscount: true,
        professionalFee: true,
        professionsalFeeDiscount: true,
        refundAmountHospitalFee: true,
        refundAmountProfessionalFee: true,
        doctorPayment: true,
        doctorPaymentAt: true,
        doctorPaymentReceiptId: true,
        session: { select: { date: true } },
      },
    });

    const includeHos = query.feeMode !== 'professional_fee_only';
    const includePro = query.feeMode !== 'hospital_fee_only';

    const rowsByBucket = new Map(BUCKETS.map((b) => [b.key, makeEmptyRow(b.key, b.label)]));

    /** Active doctor-payment receipt ids paid on the report day (for WHT). */
    const doctorPaymentReceiptIds = new Set<string>();

    for (const b of bookings) {
      const bucket = resolveBucket({
        method: b.method,
        isScan: Boolean(b.isScan),
        receiptPaymentMethod: b.receiptPaymentMethod ?? null,
      });
      if (!bucket) continue;
      const row = rowsByBucket.get(bucket.key);
      if (!row) continue;

      const paidReceiptExists = !bookingHasNoPaymentReceipt(b.receiptNoString);
      const refundType = Number(b.refund ?? 0);
      const isFullCancel = b.status === 2 && refundType === 3 && paidReceiptExists;
      const isPartialRefund = paidReceiptExists && (refundType === 1 || refundType === 2);

      const refundInTransactionWindow =
        isPartialRefund && isWithinRange(b.refundReceiptCreatedAt, from, to);
      const fullCancelInTransactionWindow =
        isFullCancel && isWithinRange(b.refundReceiptCreatedAt, from, to);

      const sessionInRange = isWithinRange(b.session?.date, from, to);

      const hosFee = includeHos ? Number(b.hospitalFee ?? 0) : 0;
      const hosDis = includeHos ? Number(b.hospitalFeeDiscount ?? 0) : 0;
      const proFee = includePro ? Number(b.professionalFee ?? 0) : 0;
      const proDis = includePro ? Number(b.professionsalFeeDiscount ?? 0) : 0;

      // Session date: total channel/discount follow session; cancel/refund/WHT follow event time in range.
      const countPaid = paidReceiptExists && sessionInRange;

      if (countPaid) {
        row.totalChannel += hosFee + proFee;
        row.discount += hosDis + proDis;
      }

      const hosRefund = includeHos ? Number(b.refundAmountHospitalFee ?? 0) : 0;
      const proRefund = includePro ? Number(b.refundAmountProfessionalFee ?? 0) : 0;

      if (fullCancelInTransactionWindow) {
        row.cancel -= hosRefund + proRefund;
      } else if (refundInTransactionWindow) {
        row.refund -= hosRefund + proRefund;
      }

      row.nettAmount = row.totalChannel - row.discount + row.cancel + row.refund;

      // WHT: active doctor payments made on the report day, even if the session is another day.
      // Canceled payments set doctorPayment false, so they drop out of this window.
      const paymentInTransactionWindow =
        Boolean(b.doctorPayment) && isWithinRange(b.doctorPaymentAt, from, to);
      if (
        paymentInTransactionWindow &&
        typeof b.doctorPaymentReceiptId === 'string' &&
        b.doctorPaymentReceiptId.length > 0
      ) {
        doctorPaymentReceiptIds.add(b.doctorPaymentReceiptId);
      }
    }

    let whtAmount = 0;
    if (doctorPaymentReceiptIds.size > 0) {
      const receipts = await prisma.receipt.findMany({
        where: { id: { in: Array.from(doctorPaymentReceiptIds) } },
        select: {
          id: true,
          whd: true,
          canceledAt: true,
          reverseReceiptId: true,
        },
      });
      for (const r of receipts) {
        const canceled = r.canceledAt != null || r.reverseReceiptId != null;
        if (canceled) continue;
        whtAmount += Math.max(0, Number(r.whd ?? 0));
      }
    }

    const data = BUCKETS.map((b) => rowsByBucket.get(b.key) || makeEmptyRow(b.key, b.label));
    const totals = makeEmptyRow('total', 'Total');
    for (const r of data) addRowInto(totals, r);

    const netTotal = totals.nettAmount + whtAmount;

    return {
      success: true,
      data,
      totals,
      whtAmount,
      netTotal,
      totalRecords: data.length,
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to fetch previous day WHT amount report';
    console.error('getPreviousDayWhtAmountService error:', error);
    return { success: false, message: msg };
  }
}
