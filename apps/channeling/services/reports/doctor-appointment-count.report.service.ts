'use server';

import prisma from '@/lib/prisma';
import { getInclusiveDaySpan, getReportMaxRangeDays, getReportMaxRecords } from '@/lib/report-limits';
import { parseReportDateTime } from '@/lib/parse-report-datetime';
import type {
  DoctorAppointmentCountReportQuery,
  DoctorAppointmentCountReportRow,
  DoctorAppointmentCountReportTotals,
} from '@/types/reports/doctor-appointment-count';
import type { Prisma } from '@prisma/client';

const MAX_RANGE_DAYS = getReportMaxRangeDays('doctor_appointment_count', 62);
const MAX_BOOKINGS_SCAN = getReportMaxRecords('doctor_appointment_count', 20000);
/** Keep Mongo `$in` batches modest. */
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

function oid(id: string): Prisma.InputJsonObject {
  return { $oid: id };
}

function oids(ids: string[]): Prisma.InputJsonObject[] {
  return ids.map(oid);
}

function asAggRows(result: Prisma.JsonObject | Prisma.JsonArray): AggDoctorRow[] {
  const raw = Array.isArray(result)
    ? result
    : Array.isArray((result as { cursor?: { firstBatch?: unknown } }).cursor?.firstBatch)
      ? ((result as { cursor: { firstBatch: unknown[] } }).cursor.firstBatch as unknown[])
      : [];

  const rows: AggDoctorRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const doctorId = extractOid(row._id);
    if (!doctorId) continue;
    rows.push({
      doctorId,
      notPaid: num(row.notPaid),
      paid: num(row.paid),
      cancel: num(row.cancel),
      hosRefund: num(row.hosRefund),
      proRefund: num(row.proRefund),
      hos: num(row.hos),
      pro: num(row.pro),
      total: num(row.total),
      matchedBookings: num(row.matchedBookings),
    });
  }
  return rows;
}

function extractOid(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value === 'object' && '$oid' in (value as object)) {
    const oidVal = (value as { $oid?: unknown }).$oid;
    if (typeof oidVal === 'string' && oidVal.trim()) return oidVal.trim();
  }
  return null;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

type AggDoctorRow = {
  doctorId: string;
  notPaid: number;
  paid: number;
  cancel: number;
  hosRefund: number;
  proRefund: number;
  hos: number;
  pro: number;
  total: number;
  matchedBookings: number;
};

function mergeAggRows(rows: AggDoctorRow[]): AggDoctorRow[] {
  const map = new Map<string, AggDoctorRow>();
  for (const row of rows) {
    const existing = map.get(row.doctorId);
    if (!existing) {
      map.set(row.doctorId, { ...row });
      continue;
    }
    existing.notPaid += row.notPaid;
    existing.paid += row.paid;
    existing.cancel += row.cancel;
    existing.hosRefund += row.hosRefund;
    existing.proRefund += row.proRefund;
    existing.hos += row.hos;
    existing.pro += row.pro;
    existing.total += row.total;
    existing.matchedBookings += row.matchedBookings;
  }
  return Array.from(map.values());
}

function buildBookingMatch(args: {
  sessionIds: string[];
  doctorFilterId?: string;
  specialityDoctorIds?: string[];
  scanOnly: boolean;
}): Prisma.InputJsonObject {
  return {
    sessionId: { $in: oids(args.sessionIds) },
    ...(args.doctorFilterId
      ? { doctorId: oid(args.doctorFilterId) }
      : args.specialityDoctorIds?.length
        ? { doctorId: { $in: oids(args.specialityDoctorIds) } }
        : {}),
    ...(args.scanOnly ? { isScan: true } : {}),
  };
}

/**
 * Aggregate booking metrics per doctor in MongoDB.
 * Mirrors the previous JS rules for paid / notPaid / cancel / refunds / fees.
 */
function buildDoctorAggPipeline(match: Prisma.InputJsonObject): Prisma.InputJsonObject[] {
  return [
    { $match: match },
    {
      $lookup: {
        from: 'Receipt',
        localField: '_id',
        foreignField: 'bookingId',
        as: 'receipts',
      },
    },
    {
      $addFields: {
        refundCount: {
          $size: {
            $filter: {
              input: '$receipts',
              as: 'r',
              cond: { $eq: ['$$r.method', 0] },
            },
          },
        },
        hasPaymentMethod: {
          $gt: [
            {
              $size: {
                $filter: {
                  input: '$receipts',
                  as: 'r',
                  cond: { $eq: ['$$r.method', 1] },
                },
              },
            },
            0,
          ],
        },
        hasReceiptNo: {
          $gt: [{ $strLenCP: { $trim: { input: { $ifNull: ['$receiptNoString', ''] } } } }, 0],
        },
      },
    },
    {
      $addFields: {
        hasPaymentReceipt: { $or: ['$hasReceiptNo', '$hasPaymentMethod'] },
        isCancelled: {
          $or: [
            { $eq: ['$status', 2] },
            {
              $and: [
                { $ne: [{ $type: '$canceledAt' }, 'missing'] },
                { $ne: ['$canceledAt', null] },
              ],
            },
          ],
        },
        refundType: { $ifNull: ['$refund', 0] },
      },
    },
    {
      $addFields: {
        isFullCancel: {
          $or: ['$isCancelled', { $eq: ['$refundType', 3] }],
        },
      },
    },
    {
      $addFields: {
        notPaidInc: {
          $cond: [
            {
              $and: [
                { $not: ['$hasPaymentReceipt'] },
                { $eq: ['$refundCount', 0] },
                { $not: ['$isCancelled'] },
              ],
            },
            1,
            0,
          ],
        },
        paidInc: { $cond: ['$hasPaymentReceipt', 1, 0] },
        cancelInc: {
          $cond: [
            '$isFullCancel',
            {
              $cond: [{ $eq: ['$refundType', 3] }, { $max: ['$refundCount', 1] }, '$refundCount'],
            },
            0,
          ],
        },
        hosRefundInc: {
          $cond: [{ $eq: ['$refundType', 2] }, { $max: ['$refundCount', 1] }, 0],
        },
        proRefundInc: {
          $cond: [{ $eq: ['$refundType', 1] }, { $max: ['$refundCount', 1] }, 0],
        },
        hosInc: {
          $cond: [
            { $and: ['$hasPaymentReceipt', { $not: ['$isFullCancel'] }] },
            {
              $max: [
                0,
                {
                  $subtract: [
                    {
                      $subtract: [
                        { $ifNull: ['$hospitalFee', 0] },
                        { $ifNull: ['$hospitalFeeDiscount', 0] },
                      ],
                    },
                    { $ifNull: ['$refundAmountHospitalFee', 0] },
                  ],
                },
              ],
            },
            0,
          ],
        },
        proInc: {
          $cond: [
            { $and: ['$hasPaymentReceipt', { $not: ['$isFullCancel'] }] },
            {
              $max: [
                0,
                {
                  $subtract: [
                    {
                      $subtract: [
                        { $ifNull: ['$professionalFee', 0] },
                        { $ifNull: ['$professionsalFeeDiscount', 0] },
                      ],
                    },
                    { $ifNull: ['$refundAmountProfessionalFee', 0] },
                  ],
                },
              ],
            },
            0,
          ],
        },
      },
    },
    {
      $addFields: {
        totalInc: { $add: ['$hosInc', '$proInc'] },
      },
    },
    {
      $group: {
        _id: '$doctorId',
        notPaid: { $sum: '$notPaidInc' },
        paid: { $sum: '$paidInc' },
        cancel: { $sum: '$cancelInc' },
        hosRefund: { $sum: '$hosRefundInc' },
        proRefund: { $sum: '$proRefundInc' },
        hos: { $sum: '$hosInc' },
        pro: { $sum: '$proInc' },
        total: { $sum: '$totalInc' },
        matchedBookings: { $sum: 1 },
      },
    },
  ];
}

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

    // Resolve sessions in range (small set). Morning/evening uses same JS hour rule as before.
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

    const scanOnly = query.bookingType === 'scan';

    // Soft max: count in DB (chunked) without loading booking documents into Node.
    let matchedBookingCount = 0;
    for (let i = 0; i < sessionIds.length; i += IN_CHUNK_SIZE) {
      const sessionChunk = sessionIds.slice(i, i + IN_CHUNK_SIZE);
      const countResult = await prisma.booking.aggregateRaw({
        pipeline: [
          {
            $match: buildBookingMatch({
              sessionIds: sessionChunk,
              doctorFilterId,
              specialityDoctorIds,
              scanOnly,
            }),
          },
          { $count: 'n' },
        ],
      });
      const countRows = asCount(countResult);
      matchedBookingCount += countRows;
      if (matchedBookingCount > MAX_BOOKINGS_SCAN) {
        return {
          success: false,
          message: `Too many records in selected range (more than ${MAX_BOOKINGS_SCAN}). Please narrow filters/date range.`,
        };
      }
    }

    if (matchedBookingCount === 0) {
      return { success: true, data: [], totals: emptyTotals(), totalRecords: 0 };
    }

    // Aggregate metrics per doctor in Mongo — Node only receives doctor-level rows.
    const aggChunks: AggDoctorRow[] = [];
    for (let i = 0; i < sessionIds.length; i += IN_CHUNK_SIZE) {
      const sessionChunk = sessionIds.slice(i, i + IN_CHUNK_SIZE);
      const match = buildBookingMatch({
        sessionIds: sessionChunk,
        doctorFilterId,
        specialityDoctorIds,
        scanOnly,
      });
      const result = await prisma.booking.aggregateRaw({
        pipeline: buildDoctorAggPipeline(match),
      });
      aggChunks.push(...asAggRows(result));
    }

    const groupedDoctors = mergeAggRows(aggChunks);
    if (groupedDoctors.length === 0) {
      return { success: true, data: [], totals: emptyTotals(), totalRecords: 0 };
    }

    const doctorIds = groupedDoctors.map((r) => r.doctorId);
    const doctors = await prisma.doctor.findMany({
      where: { id: { in: doctorIds } },
      select: {
        id: true,
        title: true,
        name: true,
        code: true,
        speciality: { select: { name: true } },
      },
    });
    const doctorById = new Map(doctors.map((d) => [d.id, d]));

    const data: DoctorAppointmentCountReportRow[] = [];
    for (const agg of groupedDoctors) {
      const doctor = doctorById.get(agg.doctorId);
      if (!doctor) continue;

      const speciality = doctor.speciality?.name || '-';
      const consultant = `${doctor.title ?? ''} ${doctor.name ?? ''} (${doctor.code ?? '-'})`.trim();
      const rowId = query.groupBy === 'speciality' ? `${speciality}::${doctor.id}` : doctor.id;

      const hosValid = Math.max(0, agg.paid - agg.cancel - agg.hosRefund);
      const proValid = Math.max(0, agg.paid - agg.cancel - agg.proRefund);
      const nettValid = Math.max(0, agg.paid - agg.cancel - Math.max(agg.hosRefund, agg.proRefund));

      data.push({
        rowId,
        consultant,
        speciality,
        notPaid: agg.notPaid,
        paid: agg.paid,
        cancel: agg.cancel,
        hosRefund: agg.hosRefund,
        proRefund: agg.proRefund,
        hosValid,
        proValid,
        nettValid,
        hos: agg.hos,
        pro: agg.pro,
        total: agg.total,
      });
    }

    data.sort((a, b) => {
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

function asCount(result: Prisma.JsonObject | Prisma.JsonArray): number {
  const raw = Array.isArray(result)
    ? result
    : Array.isArray((result as { cursor?: { firstBatch?: unknown } }).cursor?.firstBatch)
      ? ((result as { cursor: { firstBatch: unknown[] } }).cursor.firstBatch as unknown[])
      : [];
  if (!raw.length) return 0;
  const first = raw[0];
  if (!first || typeof first !== 'object' || Array.isArray(first)) return 0;
  return num((first as { n?: unknown }).n);
}
