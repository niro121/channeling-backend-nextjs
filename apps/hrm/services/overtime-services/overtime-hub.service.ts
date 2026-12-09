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

/**
 * OT Requests hub — union of Extra Time, Day Off/PH, and Extra Shift Normal.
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

    const status = (params.status ?? 'pending').trim().toLowerCase();
    const where =
      status && status !== 'all'
        ? { status }
        : {};

    const [extraTime, dayOffPh, extraShift] = await Promise.all([
      prisma.overtimeExtraTime.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }]
      }),
      prisma.overtimeDayOffPh.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }]
      }),
      prisma.overtimeExtraShiftNormal.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }]
      })
    ]);

    const merged: HubSourceRow[] = [
      ...extraTime.map((row) => ({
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
        kind: 'extra_time' as const
      })),
      ...dayOffPh.map((row) => ({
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
        kind: 'day_off_ph' as const
      })),
      ...extraShift.map((row) => ({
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
        kind: 'extra_shift_normal' as const
      }))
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
