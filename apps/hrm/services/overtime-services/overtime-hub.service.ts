'use server';

import prisma from '@/lib/prisma';
import { toColomboDateIso } from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  formatOvertimeDateTime
} from '@/services/overtime-services/overtime-shared';
import type {
  GetOvertimeHubParams,
  OvertimeHubItem,
  OvertimeHubSummary
} from '@/types/overtime';

function mapExtraTimeHubItem(record: {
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
}): OvertimeHubItem {
  return {
    id: record.id,
    kind: 'extra_time',
    formNumber: record.formNumber,
    staffId: record.staffId,
    staffCode: record.staffCode ?? '',
    staffName: record.staffName ?? '',
    departmentOrRoster: record.roster ?? '',
    otDate: toColomboDateIso(record.shiftDate),
    hours: Number(record.hours ?? 0),
    reason: record.comment?.trim() || '',
    status: record.status ?? 'pending',
    approverId: record.approverId ?? '',
    approverName: record.approverName ?? '',
    decisionComment: record.decisionComment ?? '',
    createdAt: formatOvertimeDateTime(record.createdAt),
    updatedAt: formatOvertimeDateTime(record.updatedAt)
  };
}

/**
 * OT Requests hub — Phase 2 sources Extra Time only.
 * Day Off/PH, Extra Shift, and generic requests join in later phases.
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

    const [records, totalRecords] = await Promise.all([
      prisma.overtimeExtraTime.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: [{ createdAt: 'desc' }]
      }),
      prisma.overtimeExtraTime.count({ where })
    ]);

    return {
      success: true,
      data: {
        records: records.map(mapExtraTimeHubItem),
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

    const [pending, approvedMonth, approvedHours] = await Promise.all([
      prisma.overtimeExtraTime.count({ where: { status: 'pending' } }),
      prisma.overtimeExtraTime.count({
        where: {
          status: 'approved',
          approvedAt: { gte: monthStart, lt: nextMonthStart }
        }
      }),
      prisma.overtimeExtraTime.aggregate({
        where: { status: 'approved' },
        _sum: { hours: true }
      })
    ]);

    return {
      success: true,
      data: {
        pending,
        approvedMonth,
        totalHours: Math.round((approvedHours._sum.hours ?? 0) * 100) / 100,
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
