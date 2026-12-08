'use server';

import prisma from '@/lib/prisma';
import { bookingHasNoPaymentReceipt } from '@/lib/reports/booking-payment-receipt';
import { getInclusiveDaySpan, getReportMaxRangeDays, getReportMaxRecords } from '@/lib/report-limits';
import { parseReportDateTime } from '@/lib/parse-report-datetime';
import type {
  DoctorAppointmentCountReportQuery,
  DoctorAppointmentCountReportRow,
  DoctorAppointmentCountReportTotals,
} from '@/types/reports/doctor-appointment-count';

const MAX_RANGE_DAYS = getReportMaxRangeDays('doctor_appointment_count', 62);
const MAX_BOOKINGS_SCAN = getReportMaxRecords('doctor_appointment_count', 20000);
/** Keep Mongo `$in` batches modest for router/query time. */
const IN_CHUNK_SIZE = 1500;

function parseDateTime(input?: string, asEnd = false): Date | null {
  if (!input?.trim()) return null;
  return parseReportDateTime(input, asEnd);
}

function isMorning(dt: Date): boolean {
  const h = dt.getHours();
  return h >= 0 && h < 12;
}

function emptyTotals(): DoctorAppointmentCountReportTotals {
  return {
    notPaid: 0,
    paid: 0,
    cancel: 0,
    hosRefund: 0,
    proRefund: 0,
    hosValid: 0,
    proValid: 0,
    nettValid: 0,
    hos: 0,
    pro: 0,
    total: 0,
  };
}

async function mapInChunks<T>(
  ids: string[],
  chunkSize: number,
  fn: (chunk: string[]) => Promise<T[]>
): Promise<T[]> {
  if (ids.length === 0) return [];
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    out.push(...(await fn(chunk)));
  }
  return out;
}

type LeanBooking = {
  id: string;
  doctorId: string;
  status: number;
  refund: number;
  canceledAt: Date | null;
  receiptNoString: string | null;
  hospitalFee: number;
  hospitalFeeDiscount: number;
  professionalFee: number;
  professionsalFeeDiscount: number;
  refundAmountHospitalFee: number;
  refundAmountProfessionalFee: number;
};

type ReceiptStats = {
  refundCount: number;
  hasPaymentMethod: boolean;
};

export async function getDoctorAppointmentCountReportService(
  query: DoctorAppointmentCountReportQuery
): Promise<{
  success: boolean;
  data?: DoctorAppointmentCountReportRow[];
  totals?: DoctorAppointmentCountReportTotals;
  totalRecords?: number;
  message?: string;
}> {
  try {
    const from = parseDateTime(query.fromDateTime, false);
    const to = parseDateTime(query.toDateTime, true);
    if (!from || !to) {
      return { success: false, message: 'From and To date/time are required.' };
    }
    if (from.getTime() > to.getTime()) {
      return { success: false, message: 'From date/time must be before or equal to To date/time.' };
    }

    const daySpan = getInclusiveDaySpan(from, to);
    if (daySpan > MAX_RANGE_DAYS) {
      return {
        success: false,
        message: `Date range is too large. Please select ${MAX_RANGE_DAYS} days or less.`,
      };
    }

    // 1) Resolve sessions in range first (avoids nested session joins on every booking).
    const sessions = await prisma.session.findMany({
      where: {
        date: { gte: from, lte: to },
        ...(query.locationId && query.locationId !== '__all__' ? { locationId: query.locationId } : {}),
      },
      select: { id: true, startTime: true },
    });

    let sessionIds = sessions.map((s) => s.id);
    if (query.sessionType && query.sessionType !== '__all__') {
      sessionIds = sessions
        .filter((s) => {
          const morning = isMorning(s.startTime);
          if (query.sessionType === 'morning') return morning;
          if (query.sessionType === 'evening') return !morning;
          return true;
        })
        .map((s) => s.id);
    }

    if (sessionIds.length === 0) {
      return { success: true, data: [], totals: emptyTotals(), totalRecords: 0 };
    }

    // 2) Optional speciality → doctor id filter (avoids nested doctor.speciality on booking scan).
    let specialityDoctorIds: string[] | undefined;
    if (query.specialityId && query.specialityId !== '__all__') {
      const specialityDoctors = await prisma.doctor.findMany({
        where: { specialityId: query.specialityId },
        select: { id: true },
      });
      specialityDoctorIds = specialityDoctors.map((d) => d.id);
      if (specialityDoctorIds.length === 0) {
        return { success: true, data: [], totals: emptyTotals(), totalRecords: 0 };
      }
    }

    const doctorFilterId =
      query.doctorId && query.doctorId !== '__all__' ? query.doctorId : undefined;
    if (doctorFilterId && specialityDoctorIds && !specialityDoctorIds.includes(doctorFilterId)) {
      return { success: true, data: [], totals: emptyTotals(), totalRecords: 0 };
    }

    // 3) Lean booking scan in session-id chunks; stop early if over soft max.
    const bookings: LeanBooking[] = [];
    for (let i = 0; i < sessionIds.length; i += IN_CHUNK_SIZE) {
      const sessionChunk = sessionIds.slice(i, i + IN_CHUNK_SIZE);
      const remaining = MAX_BOOKINGS_SCAN + 1 - bookings.length;
      if (remaining <= 0) break;

      const chunkRows = await prisma.booking.findMany({
        where: {
          sessionId: { in: sessionChunk },
          ...(doctorFilterId
            ? { doctorId: doctorFilterId }
            : specialityDoctorIds
              ? { doctorId: { in: specialityDoctorIds } }
              : {}),
          ...(query.bookingType === 'scan' ? { isScan: true } : {}),
        },
        select: {
          id: true,
          doctorId: true,
          status: true,
          refund: true,
          canceledAt: true,
          receiptNoString: true,
          hospitalFee: true,
          hospitalFeeDiscount: true,
          professionalFee: true,
          professionsalFeeDiscount: true,
          refundAmountHospitalFee: true,
          refundAmountProfessionalFee: true,
        },
        take: remaining,
      });
      bookings.push(...chunkRows);
      if (bookings.length > MAX_BOOKINGS_SCAN) {
        return {
          success: false,
          message: `Too many records in selected range (more than ${MAX_BOOKINGS_SCAN}). Please narrow filters/date range.`,
        };
      }
    }

    if (bookings.length === 0) {
      return { success: true, data: [], totals: emptyTotals(), totalRecords: 0 };
    }

    const bookingIds = bookings.map((b) => b.id);
    const uniqueDoctorIds = Array.from(new Set(bookings.map((b) => b.doctorId)));

    // 4) Load only receipt method flags needed for paid/refund counts + doctors once.
    const [receiptRows, doctors] = await Promise.all([
      mapInChunks(bookingIds, IN_CHUNK_SIZE, (chunk) =>
        prisma.receipt.findMany({
          where: {
            bookingId: { in: chunk },
            method: { in: [0, 1] },
          },
          select: {
            bookingId: true,
            method: true,
          },
        })
      ),
      mapInChunks(uniqueDoctorIds, IN_CHUNK_SIZE, (chunk) =>
        prisma.doctor.findMany({
          where: { id: { in: chunk } },
          select: {
            id: true,
            title: true,
            name: true,
            code: true,
            speciality: { select: { name: true } },
          },
        })
      ),
    ]);

    const receiptByBooking = new Map<string, ReceiptStats>();
    for (const r of receiptRows) {
      if (!r.bookingId) continue;
      let stats = receiptByBooking.get(r.bookingId);
      if (!stats) {
        stats = { refundCount: 0, hasPaymentMethod: false };
        receiptByBooking.set(r.bookingId, stats);
      }
      if (r.method === 0) stats.refundCount += 1;
      if (r.method === 1) stats.hasPaymentMethod = true;
    }

    const doctorById = new Map(doctors.map((d) => [d.id, d]));

    const grouped = new Map<string, DoctorAppointmentCountReportRow>();

    for (const b of bookings) {
      const doctor = doctorById.get(b.doctorId);
      if (!doctor) continue;

      const speciality = doctor.speciality?.name || '-';
      const consultant = `${doctor.title ?? ''} ${doctor.name ?? ''} (${doctor.code ?? '-'})`.trim();
      const key = query.groupBy === 'speciality' ? `${speciality}::${doctor.id}` : doctor.id;

      if (!grouped.has(key)) {
        grouped.set(key, {
          rowId: key,
          consultant,
          speciality,
          notPaid: 0,
          paid: 0,
          cancel: 0,
          hosRefund: 0,
          proRefund: 0,
          hosValid: 0,
          proValid: 0,
          nettValid: 0,
          hos: 0,
          pro: 0,
          total: 0,
        });
      }
      const row = grouped.get(key)!;

      const receiptStats = receiptByBooking.get(b.id);
      const refundCount = receiptStats?.refundCount ?? 0;
      const refundType = Number(b.refund ?? 0); // 0 none, 1 pro, 2 hos, 3 full
      // Same paid signal as Channel Patient Count (Accounting Wise): the receipt number
      // stored on the booking. Imported bookings have that number and no Receipt row.
      // A Receipt row still counts when the number was not copied onto the booking.
      const hasPaymentReceipt =
        !bookingHasNoPaymentReceipt(b.receiptNoString) || Boolean(receiptStats?.hasPaymentMethod);
      // A pending booking that was cancelled was never paid. Leave it out of Not Paid.
      const isCancelled = b.status === 2 || Boolean(b.canceledAt);

      if (!hasPaymentReceipt && refundCount === 0 && !isCancelled) {
        row.notPaid += 1;
      }

      if (hasPaymentReceipt) {
        row.paid += 1;
      }

      // refund: 0 none, 1 professional only, 2 hospital only, 3 full cancel.
      // A paid cancel (refund 3) belongs in Cancel only. Hos/Pro Refund are partial refunds.
      const isFullCancel = isCancelled || refundType === 3;
      if (isFullCancel) {
        row.cancel += refundType === 3 ? Math.max(refundCount, 1) : refundCount;
      }
      if (refundType === 2) {
        row.hosRefund += Math.max(refundCount, 1);
      }
      if (refundType === 1) {
        row.proRefund += Math.max(refundCount, 1);
      }

      // Fees only for paid bookings. Unpaid quotes must not inflate Hos/Pro/Total.
      // Canceled bookings contribute no fee. An unpaid cancel has no refund amount stored,
      // so subtracting refund fields alone would still add its hospital and professional fees.
      if (hasPaymentReceipt && !isFullCancel) {
        const hosNet = Math.max(
          0,
          (b.hospitalFee ?? 0) - (b.hospitalFeeDiscount ?? 0) - (b.refundAmountHospitalFee ?? 0)
        );
        const proNet = Math.max(
          0,
          (b.professionalFee ?? 0) - (b.professionsalFeeDiscount ?? 0) - (b.refundAmountProfessionalFee ?? 0)
        );
        row.hos += hosNet;
        row.pro += proNet;
        row.total += hosNet + proNet;
      }
    }

    for (const row of grouped.values()) {
      row.hosValid = Math.max(0, row.paid - row.cancel - row.hosRefund);
      row.proValid = Math.max(0, row.paid - row.cancel - row.proRefund);
      row.nettValid = Math.max(0, row.paid - row.cancel - Math.max(row.hosRefund, row.proRefund));
    }

    const data = Array.from(grouped.values()).sort((a, b) => {
      if (a.speciality !== b.speciality) return a.speciality.localeCompare(b.speciality);
      return a.consultant.localeCompare(b.consultant);
    });

    const totals: DoctorAppointmentCountReportTotals = {
      notPaid: data.reduce((s, r) => s + r.notPaid, 0),
      paid: data.reduce((s, r) => s + r.paid, 0),
      cancel: data.reduce((s, r) => s + r.cancel, 0),
      hosRefund: data.reduce((s, r) => s + r.hosRefund, 0),
      proRefund: data.reduce((s, r) => s + r.proRefund, 0),
      hosValid: data.reduce((s, r) => s + r.hosValid, 0),
      proValid: data.reduce((s, r) => s + r.proValid, 0),
      nettValid: data.reduce((s, r) => s + r.nettValid, 0),
      hos: data.reduce((s, r) => s + r.hos, 0),
      pro: data.reduce((s, r) => s + r.pro, 0),
      total: data.reduce((s, r) => s + r.total, 0),
    };

    return {
      success: true,
      data,
      totals,
      totalRecords: data.length,
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to fetch doctor appointment count report';
    console.error('getDoctorAppointmentCountReportService error:', error);
    return { success: false, message: msg };
  }
}
