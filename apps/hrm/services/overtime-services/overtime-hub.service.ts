'use server';

import prisma from '@/lib/prisma';
import { toColomboDateIso } from '@/lib/helpers/attendance/attendance-timezone.helper';
import { formatOvertimeDateTime } from '@/services/overtime-services/overtime-shared';
import type {
  GetOvertimeHubParams,
  OvertimeFormKind,
  OvertimeHubItem,
  OvertimeHubSummary
} from '@/types/overtime';

type HubSourceRow = {
  id: string;
  formNumber: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  departmentOrRoster: string;
  shiftDate: Date;
  hours: number;
  reason: string | null;
  status: string;
  approverId: string | null;
  approverName: string | null;
  decisionComment: string | null;
  createdAt: Date;
  updatedAt: Date;
  kind: OvertimeFormKind;
};

type HubWhere = {
  status?: string;
  staffId?: string;
  shiftDate?: {
    gte?: Date;
    lte?: Date;
  };
};

function parseOptionalDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function buildHubWhere(params: GetOvertimeHubParams): HubWhere {
  const where: HubWhere = {};
  const status = (params.status ?? 'pending').trim().toLowerCase();
  if (status && status !== 'all') {
    where.status = status;
  }
  if (params.staffId?.trim()) {
    where.staffId = params.staffId.trim();
  }
  const fromDate = parseOptionalDate(params.fromDate);
  const toDate = parseOptionalDate(params.toDate);
  if (fromDate || toDate) {
    where.shiftDate = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lte: toDate } : {})
    };
  }
  return where;
}

function mapHubItem(record: HubSourceRow): OvertimeHubItem {
  return {
    id: record.id,
    kind: record.kind,
    formNumber: record.formNumber,
    staffId: record.staffId,
    staffCode: record.staffCode ?? '',
    staffName: record.staffName ?? '',
    departmentOrRoster: record.departmentOrRoster ?? '',
    otDate: toColomboDateIso(record.shiftDate),
    hours: Number(record.hours ?? 0),
    reason: record.reason?.trim() || '',
    status: record.status ?? 'pending',
    approverId: record.approverId ?? '',
    approverName: record.approverName ?? '',
    decisionComment: record.decisionComment ?? '',
    createdAt: formatOvertimeDateTime(record.createdAt),
    updatedAt: formatOvertimeDateTime(record.updatedAt)
  };
}

function toHubRows(
  rows: Array<{
    id: string;
    formNumber: string;
    staffId: string;
    staffCode: string;
    staffName: string;
    roster: string;
    shiftDate: Date;
    hours: number;
    comment: string | null;
    status: string;
    approverId: string | null;
    approverName: string | null;
    decisionComment: string | null;
    createdAt: Date;
    updatedAt: Date;
  }>,
  kind: OvertimeFormKind
): HubSourceRow[] {
  return rows.map((row) => ({
    id: row.id,
    formNumber: row.formNumber,
    staffId: row.staffId,
    staffCode: row.staffCode,
    staffName: row.staffName,
    departmentOrRoster: row.roster,
    shiftDate: row.shiftDate,
    hours: row.hours,
    reason: row.comment,
    status: row.status,
    approverId: row.approverId,
    approverName: row.approverName,
    decisionComment: row.decisionComment,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    kind
  }));
}

/**
 * OT Requests hub — filtered union of Extra Time, Day Off/PH, Extra Shift.
 * Mongo has no cross-collection UNION; filter each source in DB, then merge/page.
 */
export async function getOvertimeHubItems(
  params: GetOvertimeHubParams = {}
): Promise<{
  success: boolean;
  data?: { records: OvertimeHubItem[]; totalRecords: number };
  error?: { message?: string };
}> {
  try {
    const defaultPage = process.env.DEFAULT_PAGE ?? '0';
    const defaultPerPage = process.env.DEFAULT_PER_PAGE ?? '10';
    const maxPageSize =
      Number.parseInt(process.env.DEFAULT_PAGE_SIZE ?? '100', 10) || 100;
    const pageNumber = Math.max(
      1,
      Number.parseInt(params.page ?? defaultPage, 10) || 1
    );
    const pageSize = Math.min(
      maxPageSize,
      Math.max(
        1,
        Number.parseInt(params.limit ?? defaultPerPage, 10) ||
          Number.parseInt(defaultPerPage, 10) ||
          10
      )
    );
    const skip = (pageNumber - 1) * pageSize;
    const where = buildHubWhere(params);
    const kind = (params.kind ?? 'all').trim().toLowerCase();
    const includeExtraTime = kind === 'all' || kind === 'extra_time';
    const includeDayOff = kind === 'all' || kind === 'day_off_ph';
    const includeExtraShift = kind === 'all' || kind === 'extra_shift_normal';

    const [extraTime, dayOffPh, extraShift] = await Promise.all([
      includeExtraTime
        ? prisma.overtimeExtraTime.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }]
          })
        : Promise.resolve([]),
      includeDayOff
        ? prisma.overtimeDayOffPh.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }]
          })
        : Promise.resolve([]),
      includeExtraShift
        ? prisma.overtimeExtraShiftNormal.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }]
          })
        : Promise.resolve([])
    ]);

    const merged: HubSourceRow[] = [
      ...toHubRows(extraTime, 'extra_time'),
      ...toHubRows(dayOffPh, 'day_off_ph'),
      ...toHubRows(extraShift, 'extra_shift_normal')
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const totalRecords = merged.length;
    const page = merged.slice(skip, skip + pageSize).map(mapHubItem);

    return {
      success: true,
      data: {
        records: page,
        totalRecords
      }
    };
  } catch (error: any) {
    console.error('getOvertimeHubItems error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load overtime hub' }
    };
  }
}

export async function getOvertimeHubSummary(): Promise<{
  success: boolean;
  data?: OvertimeHubSummary;
  error?: { message?: string };
}> {
  try {
    const now = new Date();
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    );
    const nextMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
    );

    const approvedMonthWhere = {
      status: 'approved',
      approvedAt: { gte: monthStart, lt: nextMonthStart }
    };

    const [
      pendingExtraTime,
      pendingDayOff,
      pendingExtraShift,
      approvedMonthExtraTime,
      approvedMonthDayOff,
      approvedMonthExtraShift,
      hoursExtraTime,
      hoursDayOff,
      hoursExtraShift
    ] = await Promise.all([
      prisma.overtimeExtraTime.count({ where: { status: 'pending' } }),
      prisma.overtimeDayOffPh.count({ where: { status: 'pending' } }),
      prisma.overtimeExtraShiftNormal.count({ where: { status: 'pending' } }),
      prisma.overtimeExtraTime.count({ where: approvedMonthWhere }),
      prisma.overtimeDayOffPh.count({ where: approvedMonthWhere }),
      prisma.overtimeExtraShiftNormal.count({ where: approvedMonthWhere }),
      prisma.overtimeExtraTime.aggregate({
        where: { status: 'approved' },
        _sum: { hours: true }
      }),
      prisma.overtimeDayOffPh.aggregate({
        where: { status: 'approved' },
        _sum: { hours: true }
      }),
      prisma.overtimeExtraShiftNormal.aggregate({
        where: { status: 'approved' },
        _sum: { hours: true }
      })
    ]);

    const totalHours =
      (hoursExtraTime._sum.hours ?? 0) +
      (hoursDayOff._sum.hours ?? 0) +
      (hoursExtraShift._sum.hours ?? 0);

    return {
      success: true,
      data: {
        pending: pendingExtraTime + pendingDayOff + pendingExtraShift,
        approvedMonth:
          approvedMonthExtraTime +
          approvedMonthDayOff +
          approvedMonthExtraShift,
        totalHours: Math.round(totalHours * 100) / 100,
        costLabel: '—'
      }
    };
  } catch (error: any) {
    console.error('getOvertimeHubSummary error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load overtime summary' }
    };
  }
}
