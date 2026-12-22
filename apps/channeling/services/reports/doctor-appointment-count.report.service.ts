'use server';

import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getInclusiveDaySpan, getReportMaxRangeDays } from '@/lib/report-limits';
import { parseReportDateTime } from '@/lib/parse-report-datetime';
import type {
  DoctorAppointmentCountReportQuery,
  DoctorAppointmentCountReportRow,
  DoctorAppointmentCountReportTotals,
} from '@/types/reports/doctor-appointment-count';

const MAX_RANGE_DAYS = getReportMaxRangeDays('doctor_appointment_count', 62);
/**
 * Safety stop for a runaway scan. Counts are grouped in Mongo, so this is not the
 * global REPORT_MAX_RECORDS cap (that one exists for reports that send every booking
 * back to the dyno). A full month of all doctors stays a few hundred result rows.
 * Set REPORT_DOCTOR_APPOINTMENT_COUNT_MAX_RECORDS to override.
 */
const MAX_BOOKINGS_SCAN = reportSpecificMax('REPORT_DOCTOR_APPOINTMENT_COUNT_MAX_RECORDS', 200000);
/** Session ids per aggregation. Each chunk is one indexed pass, a few run at a time. */
const SESSION_CHUNK = 2000;
const CHUNK_CONCURRENCY = 3;
const DOCTOR_CHUNK = 1500;

function reportSpecificMax(envName: string, fallback: number): number {
  const parsed = Number(process.env[envName]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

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

function chunkIds(ids: string[], size: number): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

async function mapInChunks<T>(
  ids: string[],
  chunkSize: number,
  fn: (chunk: string[]) => Promise<T[]>
): Promise<T[]> {
  if (ids.length === 0) return [];
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    out.push(...(await fn(ids.slice(i, i + chunkSize))));
  }
  return out;
}

function oid(id: string): Prisma.InputJsonObject {
  return { $oid: id };
}

function fee(field: string): Prisma.InputJsonObject {
  return { $convert: { input: `$${field}`, to: 'double', onError: 0, onNull: 0 } };
}

/** One grouped doctor from the aggregation, before names are joined. */
type DoctorCount = {
  doctorId: string;
  bookingCount: number;
  notPaid: number;
  paid: number;
  cancel: number;
  hosRefund: number;
  proRefund: number;
  hos: number;
  pro: number;
  total: number;
};

function asNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['$numberInt', '$numberLong', '$numberDouble', '$numberDecimal']) {
      const raw = record[key];
      if (typeof raw === 'string' || typeof raw === 'number') {
        const n = Number(raw);
        return Number.isFinite(n) ? n : 0;
      }
    }
  }
  return 0;
}

function asId(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && '$oid' in value) {
    const id = (value as { $oid?: unknown }).$oid;
    return typeof id === 'string' ? id : '';
  }
  return '';
}

function isZeroCursor(id: unknown): boolean {
  if (id == null) return true;
  if (id === 0 || id === '0') return true;
  if (typeof id === 'bigint') return id === BigInt(0);
  if (typeof id === 'object' && '$numberLong' in id) {
    return String((id as { $numberLong?: unknown }).$numberLong) === '0';
  }
  return false;
}

function cursorIdForCommand(id: unknown): Prisma.InputJsonValue {
  if (typeof id === 'bigint') return { $numberLong: id.toString() };
  if (typeof id === 'number') return { $numberLong: String(Math.trunc(id)) };
  return id as Prisma.InputJsonValue;
}

function readBatch(result: unknown): { batch: unknown[]; id: unknown } {
  if (!result || typeof result !== 'object' || !('cursor' in result)) {
    throw new Error('Appointment count aggregation returned no cursor');
  }
  const cursor = (result as { cursor?: { firstBatch?: unknown[]; nextBatch?: unknown[]; id?: unknown } }).cursor;
  if (!cursor) throw new Error('Appointment count aggregation returned no cursor');
  return { batch: cursor.firstBatch ?? cursor.nextBatch ?? [], id: cursor.id };
}

/**
 * Same rules as the previous in-memory pass, evaluated per booking inside Mongo:
 * paid = receipt number on the booking, or a payment receipt (method 1) when that number was not copied.
 * not paid = no payment and no refund receipt, and the booking was not cancelled.
 * cancel / hos refund / pro refund follow booking.refund (0 none, 1 pro, 2 hos, 3 full).
 * Fees count only on paid bookings that are not a full cancel.
 */
function countPipeline(sessionIds: string[], extraMatch: Prisma.InputJsonObject): Prisma.InputJsonObject[] {
  const match: Prisma.InputJsonObject = {
    sessionId: { $in: sessionIds.map(oid) },
    ...extraMatch,
  };
  const atLeastOneRefund: Prisma.InputJsonObject = {
    $cond: [{ $gt: ['$refundCount', 1] }, '$refundCount', 1],
  };
  return [
    { $match: match },
    {
      $lookup: {
        from: 'Receipt',
        localField: '_id',
        foreignField: 'bookingId',
        pipeline: [
          { $match: { method: { $in: [0, 1] } } },
          { $project: { _id: 0, method: 1 } },
        ],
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
          $gt: [
            {
              $strLenCP: {
                $trim: {
                  input: {
                    $convert: { input: '$receiptNoString', to: 'string', onError: '', onNull: '' },
                  },
                },
              },
            },
            0,
          ],
        },
        isCancelled: {
          $or: [
            {
              $eq: [
                { $convert: { input: '$status', to: 'double', onError: -1, onNull: -1 } },
                2,
              ],
            },
            { $ne: [{ $ifNull: ['$canceledAt', null] }, null] },
          ],
        },
        refundType: { $convert: { input: '$refund', to: 'double', onError: 0, onNull: 0 } },
        hosRaw: {
          $subtract: [
            { $subtract: [fee('hospitalFee'), fee('hospitalFeeDiscount')] },
            fee('refundAmountHospitalFee'),
          ],
        },
        proRaw: {
          $subtract: [
            { $subtract: [fee('professionalFee'), fee('professionsalFeeDiscount')] },
            fee('refundAmountProfessionalFee'),
          ],
        },
      },
    },
    { $project: { receipts: 0 } },
    {
      $addFields: {
        hasPaymentReceipt: { $or: ['$hasReceiptNo', '$hasPaymentMethod'] },
        isFullCancel: { $or: ['$isCancelled', { $eq: ['$refundType', 3] }] },
        hosNet: { $cond: [{ $gt: ['$hosRaw', 0] }, '$hosRaw', 0] },
        proNet: { $cond: [{ $gt: ['$proRaw', 0] }, '$proRaw', 0] },
      },
    },
    {
      $addFields: {
        feeApplies: { $and: ['$hasPaymentReceipt', { $eq: ['$isFullCancel', false] }] },
      },
    },
    {
      $group: {
        _id: '$doctorId',
        bookingCount: { $sum: 1 },
        notPaid: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ['$hasPaymentReceipt', false] },
                  { $eq: ['$refundCount', 0] },
                  { $eq: ['$isCancelled', false] },
                ],
              },
              1,
              0,
            ],
          },
        },
        paid: { $sum: { $cond: ['$hasPaymentReceipt', 1, 0] } },
        cancel: {
          $sum: {
            $cond: [
              '$isFullCancel',
              { $cond: [{ $eq: ['$refundType', 3] }, atLeastOneRefund, '$refundCount'] },
              0,
            ],
          },
        },
        hosRefund: {
          $sum: { $cond: [{ $eq: ['$refundType', 2] }, atLeastOneRefund, 0] },
        },
        proRefund: {
          $sum: { $cond: [{ $eq: ['$refundType', 1] }, atLeastOneRefund, 0] },
        },
        hos: { $sum: { $cond: ['$feeApplies', '$hosNet', 0] } },
        pro: { $sum: { $cond: ['$feeApplies', '$proNet', 0] } },
        total: { $sum: { $cond: ['$feeApplies', { $add: ['$hosNet', '$proNet'] }, 0] } },
      },
    },
  ];
}

function parseGroup(value: unknown): DoctorCount | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const doctorId = asId(row._id);
  if (!doctorId) return null;
  return {
    doctorId,
    bookingCount: asNumber(row.bookingCount),
    notPaid: asNumber(row.notPaid),
    paid: asNumber(row.paid),
    cancel: asNumber(row.cancel),
    hosRefund: asNumber(row.hosRefund),
    proRefund: asNumber(row.proRefund),
    hos: asNumber(row.hos),
    pro: asNumber(row.pro),
    total: asNumber(row.total),
  };
}

async function aggregateChunk(sessionIds: string[], extraMatch: Prisma.InputJsonObject): Promise<DoctorCount[]> {
  let current: unknown = await prisma.$runCommandRaw({
    aggregate: 'Booking',
    pipeline: countPipeline(sessionIds, extraMatch),
    allowDiskUse: true,
    cursor: { batchSize: 10000 },
    comment: 'doctor-appointment-count',
  });
  const rows: DoctorCount[] = [];
  for (let hop = 0; hop < 20; hop += 1) {
    const { batch, id } = readBatch(current);
    for (const item of batch) {
      const parsed = parseGroup(item);
      if (parsed) rows.push(parsed);
    }
    if (isZeroCursor(id)) return rows;
    current = await prisma.$runCommandRaw({
      getMore: cursorIdForCommand(id),
      collection: 'Booking',
      batchSize: 10000,
    });
  }
  throw new Error('Appointment count aggregation cursor did not finish');
}

let indexesReady: Promise<void> | null = null;

function ensureReportIndexes(): Promise<void> {
  if (!indexesReady) {
    indexesReady = createReportIndexes().catch((error: unknown) => {
      indexesReady = null;
      console.error('doctor appointment count index ensure failed:', error);
    });
  }
  return indexesReady;
}

/** Idempotent. Schema indexes are the source of truth; this applies them on the live database without a separate db push. */
async function createReportIndexes(): Promise<void> {
  await Promise.all([
    prisma.$runCommandRaw({
      createIndexes: 'Session',
      indexes: [
        { key: { date: 1 }, name: 'Session_date_idx' },
        { key: { locationId: 1, date: 1 }, name: 'Session_locationId_date_idx' },
      ],
    }),
    prisma.$runCommandRaw({
      createIndexes: 'Receipt',
      indexes: [{ key: { bookingId: 1, method: 1 }, name: 'Receipt_bookingId_method_idx' }],
    }),
  ]);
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

    await ensureReportIndexes();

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

    const doctorFilterId = query.doctorId && query.doctorId !== '__all__' ? query.doctorId : undefined;
    if (doctorFilterId && specialityDoctorIds && !specialityDoctorIds.includes(doctorFilterId)) {
      return { success: true, data: [], totals: emptyTotals(), totalRecords: 0 };
    }

    const extraMatch: Record<string, Prisma.InputJsonValue> = {};
    if (doctorFilterId) extraMatch.doctorId = oid(doctorFilterId);
    else if (specialityDoctorIds) extraMatch.doctorId = { $in: specialityDoctorIds.map(oid) };
    if (query.bookingType === 'scan') extraMatch.isScan = true;

    const chunks = chunkIds(sessionIds, SESSION_CHUNK);
    const parts = await mapPool(chunks, CHUNK_CONCURRENCY, (ids) => aggregateChunk(ids, extraMatch));

    const groupedCounts = new Map<string, DoctorCount>();
    let bookingCount = 0;
    for (const groups of parts) {
      for (const group of groups) {
        bookingCount += group.bookingCount;
        const prev = groupedCounts.get(group.doctorId);
        if (!prev) {
          groupedCounts.set(group.doctorId, { ...group });
          continue;
        }
        prev.bookingCount += group.bookingCount;
        prev.notPaid += group.notPaid;
        prev.paid += group.paid;
        prev.cancel += group.cancel;
        prev.hosRefund += group.hosRefund;
        prev.proRefund += group.proRefund;
        prev.hos += group.hos;
        prev.pro += group.pro;
        prev.total += group.total;
      }
    }

    if (bookingCount > MAX_BOOKINGS_SCAN) {
      return {
        success: false,
        message: `Too many records in selected range (more than ${MAX_BOOKINGS_SCAN}). Please narrow filters/date range.`,
      };
    }

    if (bookingCount === 0) {
      return { success: true, data: [], totals: emptyTotals(), totalRecords: 0 };
    }

    const uniqueDoctorIds = Array.from(groupedCounts.keys());
    const doctors = await mapInChunks(uniqueDoctorIds, DOCTOR_CHUNK, (chunk) =>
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
    );
    const doctorById = new Map(doctors.map((d) => [d.id, d]));

    const data: DoctorAppointmentCountReportRow[] = [];
    for (const counts of groupedCounts.values()) {
      const doctor = doctorById.get(counts.doctorId);
      if (!doctor) continue;
      const speciality = doctor.speciality?.name || '-';
      const consultant = `${doctor.title ?? ''} ${doctor.name ?? ''} (${doctor.code ?? '-'})`.trim();
      const key = query.groupBy === 'speciality' ? `${speciality}::${doctor.id}` : doctor.id;
      const paid = counts.paid;
      const cancel = counts.cancel;
      const hosRefund = counts.hosRefund;
      const proRefund = counts.proRefund;
      data.push({
        rowId: key,
        consultant,
        speciality,
        notPaid: counts.notPaid,
        paid,
        cancel,
        hosRefund,
        proRefund,
        hosValid: Math.max(0, paid - cancel - hosRefund),
        proValid: Math.max(0, paid - cancel - proRefund),
        nettValid: Math.max(0, paid - cancel - Math.max(hosRefund, proRefund)),
        hos: counts.hos,
        pro: counts.pro,
        total: counts.total,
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

    return { success: true, data, totals, totalRecords: data.length };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to fetch doctor appointment count report';
    console.error('getDoctorAppointmentCountReportService error:', error);
    return { success: false, message: msg };
  }
}
