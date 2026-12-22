import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import type { WithholdingTaxReportQuery, WithholdingTaxReportRow } from '@/types/report';
import { getInclusiveDaySpan, getReportMaxRangeDays, getReportMaxRecords } from '@/lib/report-limits';
import { parseReportDateTime } from '@/lib/parse-report-datetime';
import { WHT_PAYABLE_ACCOUNT_CODE } from '@/services/accounting/account/wht-payable-account.constants';
import { isWhtDoctorPaymentNumber } from '@/services/channel-booking/helpers/get-receipt-sequence';

const MAX_RANGE_DAYS = getReportMaxRangeDays('withholding_tax', 62);
const MAX_RECEIPTS_SCAN = getReportMaxRecords('withholding_tax', 50000);

function parseDateTime(input?: string, isEnd = false): Date | null {
  if (!input?.trim()) return null;
  return parseReportDateTime(input, isEnd);
}

type MappedDoctor = {
  consultant: string;
  speciality: string;
  doctorId: string | null;
  specialityId: string | null;
  tinNumber: string;
  nic: string;
  address: string;
};

type DoctorIdentitySource = {
  title: string | null;
  name: string | null;
  specialityId: string | null;
  speciality: { name: string } | null;
  tinNumber: string | null;
  nic: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  id?: string;
};

const doctorIdentitySelect = {
  title: true,
  name: true,
  specialityId: true,
  speciality: { select: { name: true } },
  tinNumber: true,
  nic: true,
  addressLine1: true,
  addressLine2: true,
  city: true,
} as const;

const receiptSelect = {
  id: true,
  method: true,
  receiptNoString: true,
  createdAt: true,
  amount: true,
  paymentLines: { select: { amount: true } },
  whd: true,
  whdPercentage: true,
  remarks: true,
  reversedReceiptId: true,
  doctorId: true,
  doctor: { select: { id: true, ...doctorIdentitySelect } },
} as const;

type ReceiptRow = Prisma.ReceiptGetPayload<{ select: typeof receiptSelect }>;

function displayOrDash(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  return trimmed || '-';
}

function formatDoctorAddress(doctor: Pick<DoctorIdentitySource, 'addressLine1' | 'addressLine2' | 'city'>): string {
  const address = [doctor.addressLine1, doctor.addressLine2, doctor.city]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(', ');
  return address || '-';
}

function mapDoctorIdentity(doctor: DoctorIdentitySource, doctorId: string | null): MappedDoctor {
  return {
    consultant: `${doctor.title ?? ''} ${doctor.name ?? ''}`.trim() || '-',
    speciality: doctor.speciality?.name ?? '-',
    doctorId,
    specialityId: doctor.specialityId ?? null,
    tinNumber: displayOrDash(doctor.tinNumber),
    nic: displayOrDash(doctor.nic),
    address: formatDoctorAddress(doctor),
  };
}

type ReceiptReportBucket = {
  receiptId: string;
  receiptNoString: string;
  createdAt: Date;
  remarks: string;
  totalAmt: number;
  taxPercent: number;
  holdingTax: number;
  netAmt: number;
  consultant: string;
  speciality: string;
  tinNumber: string;
  nic: string;
  address: string;
  doctorId: string | null;
  specialityId: string | null;
};

function receiptGrossSigned(receipt: Pick<ReceiptRow, 'method' | 'amount' | 'paymentLines'>, sign: number): number {
  const lineTotal =
    receipt.paymentLines.length > 0
      ? receipt.paymentLines.reduce((sum, pl) => sum + Number(pl.amount ?? 0), 0)
      : Number(receipt.amount ?? 0);
  return Math.abs(lineTotal) * sign;
}

function matchesDoctorFilters(
  mapped: MappedDoctor,
  query: WithholdingTaxReportQuery,
  specialityFilter: string | null
): boolean {
  if (query.doctorId && query.doctorId !== '__all__' && mapped.doctorId !== query.doctorId) return false;
  if (specialityFilter && mapped.specialityId !== specialityFilter) return false;
  return true;
}

function toReportRows(
  detailRows: ReceiptReportBucket[],
  reportType: 'detail' | 'summary'
): WithholdingTaxReportRow[] {
  if (reportType === 'summary') {
    const grouped = new Map<string, Omit<WithholdingTaxReportRow, 'id' | 'sNo' | 'docDate' | 'docNo' | 'remarks'>>();
    for (const row of detailRows) {
      const key = `${row.consultant}::${row.speciality}::${row.taxPercent}`;
      const current = grouped.get(key);
      if (current) {
        current.totalAmt += row.totalAmt;
        current.holdingTax += row.holdingTax;
        current.netAmt += row.netAmt;
      } else {
        grouped.set(key, {
          consultant: row.consultant,
          speciality: row.speciality,
          tinNumber: row.tinNumber,
          nic: row.nic,
          address: row.address,
          totalAmt: row.totalAmt,
          taxPercent: row.taxPercent,
          holdingTax: row.holdingTax,
          netAmt: row.netAmt,
        });
      }
    }

    return Array.from(grouped.values()).map((g, idx) => ({
      id: `summary-${idx + 1}`,
      sNo: idx + 1,
      docDate: null,
      docNo: '-',
      consultant: g.consultant,
      speciality: g.speciality,
      tinNumber: g.tinNumber,
      nic: g.nic,
      address: g.address,
      remarks: '-',
      totalAmt: g.totalAmt,
      taxPercent: g.taxPercent,
      holdingTax: g.holdingTax,
      netAmt: g.netAmt,
    }));
  }

  return detailRows.map((row, idx) => ({
    id: row.receiptId,
    sNo: idx + 1,
    docDate: row.createdAt,
    docNo: row.receiptNoString,
    consultant: row.consultant,
    speciality: row.speciality,
    tinNumber: row.tinNumber,
    nic: row.nic,
    address: row.address,
    remarks: row.remarks,
    totalAmt: row.totalAmt,
    taxPercent: row.taxPercent,
    holdingTax: row.holdingTax,
    netAmt: row.netAmt,
  }));
}

/**
 * Doctor payments (and cancels) that use the APAY / WHT deduction serial,
 * including WHT-not-liable payments where holding tax is 0.
 */
export async function getWithholdingTaxReportService(
  query: WithholdingTaxReportQuery
): Promise<{ success: boolean; data: WithholdingTaxReportRow[]; totalRecords: number; message?: string }> {
  try {
    const reportType = query.reportType === 'summary' ? 'summary' : 'detail';
    const from = parseDateTime(query.fromDateTime, false);
    const to = parseDateTime(query.toDateTime, true);
    if (!from || !to) {
      return {
        success: false,
        data: [],
        totalRecords: 0,
        message: 'From and To date/time are required.',
      };
    }
    if (from.getTime() > to.getTime()) {
      return {
        success: false,
        data: [],
        totalRecords: 0,
        message: 'From date must be before or equal to To date.',
      };
    }
    const daySpan = getInclusiveDaySpan(from, to);
    if (daySpan > MAX_RANGE_DAYS) {
      return {
        success: false,
        data: [],
        totalRecords: 0,
        message: `Date range is too large. Please select ${MAX_RANGE_DAYS} days or less.`,
      };
    }

    const locationFilter =
      query.locationId && query.locationId !== '__all__' ? query.locationId : null;
    const specialityFilter =
      query.specialityId && query.specialityId !== '__all__' ? query.specialityId : null;

    const apayReceiptWhere: Prisma.ReceiptWhereInput = {
      method: { in: [4, 5] },
      createdAt: { gte: from, lte: to },
      ...(locationFilter ? { locationId: locationFilter } : {}),
      OR: [
        { receiptNoString: { contains: 'CHANN-DOC-APAY' } },
        { receiptNoString: { contains: 'CHANN-DOC-WHT' } },
      ],
    };

    const apayReceiptCount = await prisma.receipt.count({ where: apayReceiptWhere });
    if (apayReceiptCount > MAX_RECEIPTS_SCAN) {
      return {
        success: false,
        data: [],
        totalRecords: 0,
        message: `Too many records in selected range (${apayReceiptCount}). Please narrow filters/date range.`,
      };
    }

    const whtPayableAccount = await prisma.account.findUnique({
      where: { code: WHT_PAYABLE_ACCOUNT_CODE },
      select: { id: true },
    });

    const lineWhere: Prisma.JournalLineWhereInput | null = whtPayableAccount
      ? {
          accountId: whtPayableAccount.id,
          journal: {
            referenceType: 'Receipt',
            date: { gte: from, lte: to },
            ...(locationFilter ? { locationId: locationFilter } : {}),
          },
        }
      : null;

    if (lineWhere) {
      const matchedCount = await prisma.journalLine.count({ where: lineWhere });
      if (matchedCount > MAX_RECEIPTS_SCAN) {
        return {
          success: false,
          data: [],
          totalRecords: 0,
          message: `Too many records in selected range (${matchedCount}). Please narrow filters/date range.`,
        };
      }
    }

    const [apayReceipts, whtLines] = await Promise.all([
      prisma.receipt.findMany({
        where: apayReceiptWhere,
        select: receiptSelect,
        orderBy: [{ createdAt: 'asc' }, { receiptNoString: 'asc' }],
      }),
      lineWhere
        ? prisma.journalLine.findMany({
            where: lineWhere,
            select: {
              id: true,
              journalId: true,
              debitAmount: true,
              creditAmount: true,
              journal: {
                select: {
                  id: true,
                  date: true,
                  referenceId: true,
                  journalLines: {
                    select: {
                      account: {
                        select: {
                          doctor: {
                            select: {
                              id: true,
                              ...doctorIdentitySelect,
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            orderBy: [{ journal: { date: 'asc' } }, { id: 'asc' }],
          })
        : Promise.resolve([]),
    ]);

    const journalReceiptIds = Array.from(
      new Set(whtLines.map((l) => l.journal.referenceId).filter((id): id is string => Boolean(id)))
    );

    const missingJournalReceiptIds = journalReceiptIds.filter(
      (id) => !apayReceipts.some((r) => r.id === id)
    );
    const extraJournalReceipts =
      missingJournalReceiptIds.length > 0
        ? await prisma.receipt.findMany({
            where: { id: { in: missingJournalReceiptIds }, method: { in: [4, 5] } },
            select: receiptSelect,
          })
        : [];

    const receiptById = new Map<string, ReceiptRow>();
    for (const r of apayReceipts) {
      if (isWhtDoctorPaymentNumber(r.receiptNoString)) receiptById.set(r.id, r);
    }
    for (const r of extraJournalReceipts) {
      receiptById.set(r.id, r);
    }

    const allReceiptIds = Array.from(receiptById.keys());
    const bookings =
      allReceiptIds.length > 0
        ? await prisma.booking.findMany({
            where: { doctorPaymentReceiptId: { in: allReceiptIds } },
            select: {
              doctorPaymentReceiptId: true,
              doctorId: true,
              doctor: { select: doctorIdentitySelect },
            },
          })
        : [];

    const receiptDoctorMap = new Map<string, MappedDoctor>();
    for (const b of bookings) {
      if (!b.doctorPaymentReceiptId || !b.doctor) continue;
      if (receiptDoctorMap.has(b.doctorPaymentReceiptId)) continue;
      receiptDoctorMap.set(b.doctorPaymentReceiptId, mapDoctorIdentity(b.doctor, b.doctorId));
    }
    for (const receipt of receiptById.values()) {
      if (receiptDoctorMap.has(receipt.id)) continue;
      if (receipt.doctor) {
        receiptDoctorMap.set(receipt.id, mapDoctorIdentity(receipt.doctor, receipt.doctorId));
      }
    }

    const journalDoctorMap = new Map<string, MappedDoctor>();
    for (const line of whtLines) {
      if (journalDoctorMap.has(line.journalId)) continue;
      const doctor = line.journal.journalLines
        .map((jl) => jl.account?.doctor)
        .find((d) => Boolean(d));
      if (!doctor) continue;
      journalDoctorMap.set(line.journalId, mapDoctorIdentity(doctor, doctor.id));
    }

    const coveredByJournal = new Set<string>();
    const detailRows: ReceiptReportBucket[] = [];

    for (const line of whtLines) {
      const receiptId = line.journal.referenceId;
      if (!receiptId) continue;
      const receipt = receiptById.get(receiptId);
      if (!receipt) continue;

      const signedHoldingTax = (Number(line.creditAmount ?? 0) - Number(line.debitAmount ?? 0)) / 100;
      const sign =
        signedHoldingTax > 0 ? 1 : signedHoldingTax < 0 ? -1 : receipt.method === 5 ? -1 : 1;
      const totalAmt = receiptGrossSigned(receipt, sign);
      const netAmt = totalAmt - signedHoldingTax;

      const mapped =
        journalDoctorMap.get(line.journalId) ??
        receiptDoctorMap.get(receipt.id) ??
        (receipt.reversedReceiptId ? receiptDoctorMap.get(receipt.reversedReceiptId) : undefined);
      if (!mapped) continue;
      if (!matchesDoctorFilters(mapped, query, specialityFilter)) continue;

      coveredByJournal.add(receipt.id);
      detailRows.push({
        receiptId: receipt.id,
        receiptNoString: receipt.receiptNoString,
        createdAt: line.journal.date,
        remarks: receipt.remarks ?? '-',
        totalAmt,
        taxPercent: Number(receipt.whdPercentage ?? 0),
        holdingTax: signedHoldingTax,
        netAmt,
        consultant: mapped.consultant,
        speciality: mapped.speciality,
        tinNumber: mapped.tinNumber,
        nic: mapped.nic,
        address: mapped.address,
        doctorId: mapped.doctorId ?? null,
        specialityId: mapped.specialityId,
      });
    }

    // APAY / WHT-serial doctor payments with no WHT journal (typically WHT share = 0).
    for (const receipt of receiptById.values()) {
      if (coveredByJournal.has(receipt.id)) continue;
      if (!isWhtDoctorPaymentNumber(receipt.receiptNoString)) continue;

      const sign = receipt.method === 5 ? -1 : 1;
      const whdAbs = Math.max(0, Number(receipt.whd ?? 0));
      const signedHoldingTax = whdAbs * sign;
      const totalAmt = receiptGrossSigned(receipt, sign);
      const netAmt = totalAmt - signedHoldingTax;

      const mapped =
        receiptDoctorMap.get(receipt.id) ??
        (receipt.reversedReceiptId ? receiptDoctorMap.get(receipt.reversedReceiptId) : undefined);
      if (!mapped) continue;
      if (!matchesDoctorFilters(mapped, query, specialityFilter)) continue;

      detailRows.push({
        receiptId: receipt.id,
        receiptNoString: receipt.receiptNoString,
        createdAt: receipt.createdAt,
        remarks: receipt.remarks ?? '-',
        totalAmt,
        taxPercent: Number(receipt.whdPercentage ?? 0),
        holdingTax: signedHoldingTax,
        netAmt,
        consultant: mapped.consultant,
        speciality: mapped.speciality,
        tinNumber: mapped.tinNumber,
        nic: mapped.nic,
        address: mapped.address,
        doctorId: mapped.doctorId ?? null,
        specialityId: mapped.specialityId,
      });
    }

    detailRows.sort(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.receiptNoString.localeCompare(b.receiptNoString) ||
        a.receiptId.localeCompare(b.receiptId)
    );

    if (!detailRows.length) {
      return { success: true, data: [], totalRecords: 0 };
    }

    const rows = toReportRows(detailRows, reportType);
    return {
      success: true,
      data: rows,
      totalRecords: rows.length,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch withholding tax report';
    return {
      success: false,
      data: [],
      totalRecords: 0,
      message,
    };
  }
}
