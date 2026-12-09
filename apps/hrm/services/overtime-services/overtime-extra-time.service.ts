'use server';

import { z } from 'zod';
import prisma, { Prisma } from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import { generateRecordCode } from '@/lib/conventions/record-code-generator';
import { colomboCivilDayUtc } from '@/lib/helpers/attendance/attendance-timezone.helper';
import { resolveAuthUsers } from '@/lib/helpers/resolve-auth-users.helper';
import {
  EXTRA_TIME_CODE_PREFIX,
  EXTRA_TIME_TIME_TYPES,
  type ExtraTimePayload,
  type ExtraTimeRecord,
  type ExtraTimeTimeType,
  type GetExtraTimeParams,
  type OvertimeDecisionPayload
} from '@/types/overtime';
import {
  computeOvertimeHours,
  formatOvertimeDateTime,
  isOvertimePending,
  parseOvertimeDecisionPayload,
  resolveApproverName,
  staffRosterSnapshot
} from './overtime-shared';

const extraTimePayloadSchema = z
  .object({
    staffId: z.string().min(1, 'Staff is required'),
    shiftDate: z.coerce.date(),
    rosterAllocationId: z.string().min(1, 'Rostered shift is required'),
    shiftId: z.string().nullable().optional(),
    shiftTypeId: z.string().nullable().optional(),
    shiftLabel: z.string().nullable().optional(),
    shiftStart: z.string().nullable().optional(),
    shiftEnd: z.string().nullable().optional(),
    timeType: z.enum(EXTRA_TIME_TIME_TYPES),
    fromAt: z.coerce.date(),
    toAt: z.coerce.date(),
    approverId: z.string().nullable().optional(),
    comment: z.string().nullable().optional()
  })
  .superRefine((data, ctx) => {
    if (data.toAt.getTime() === data.fromAt.getTime()) {
      ctx.addIssue({
        code: 'custom',
        message: 'To time must differ from From time',
        path: ['toAt']
      });
    }
  });

async function resolveLinkedAllocation(input: {
  rosterAllocationId: string;
  staffId: string;
  shiftDate: Date;
}): Promise<
  | {
      ok: true;
      allocation: {
        id: string;
        shiftTypeId: string;
        roster: string;
        shiftLabel: string;
        shiftStart: string;
        shiftEnd: string;
      };
    }
  | { ok: false; message: string; issues?: Record<string, string[]> }
> {
  const civilDay = colomboCivilDayUtc(input.shiftDate);
  const allocation = await prisma.rosterAllocation.findFirst({
    where: {
      id: input.rosterAllocationId,
      staffId: input.staffId,
      date: civilDay,
      status: { in: ['published', 'amended'] }
    },
    include: {
      shiftType: {
        select: { code: true, name: true, startTime: true, endTime: true }
      }
    }
  });

  if (!allocation) {
    return {
      ok: false,
      message: 'Selected roster duty was not found for this staff and date',
      issues: {
        rosterAllocationId: [
          'Process staff shift again and pick a published roster duty'
        ]
      }
    };
  }

  const startTime = allocation.shiftType?.startTime?.trim() ?? '';
  const endTime = allocation.shiftType?.endTime?.trim() ?? '';
  const code = allocation.shiftType?.code?.trim() ?? '';
  const name = allocation.shiftType?.name?.trim() ?? '';
  const base = code && name ? `${code} — ${name}` : code || name || 'Shift';
  const shiftLabel =
    startTime && endTime ? `${base} (${startTime}–${endTime})` : base;

  return {
    ok: true,
    allocation: {
      id: allocation.id,
      shiftTypeId: allocation.shiftTypeId,
      roster: allocation.roster ?? '',
      shiftLabel,
      shiftStart: startTime,
      shiftEnd: endTime
    }
  };
}

function parseOptionalDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function mapExtraTimeRecord(record: any): ExtraTimeRecord {
  const timeType: ExtraTimeTimeType =
    record.timeType === 'inTime' ? 'inTime' : 'outTime';
  const createdAt = formatOvertimeDateTime(record.createdAt);
  const updatedAt = formatOvertimeDateTime(record.updatedAt);

  return {
    id: record.id,
    formNumber: record.formNumber,
    staffId: record.staffId,
    staffCode: record.staff?.code ?? record.staffCode ?? '',
    staffName: record.staff?.name ?? record.staffName ?? '',
    roster: record.roster ?? '',
    rosterAllocationId: record.rosterAllocationId ?? '',
    shiftId: record.shiftId ?? '',
    shiftTypeId: record.shiftTypeId ?? '',
    shiftLabel: record.shiftLabel ?? '',
    shiftStart: record.shiftStart ?? '',
    shiftEnd: record.shiftEnd ?? '',
    timeType,
    fromAt: formatOvertimeDateTime(record.fromAt),
    toAt: formatOvertimeDateTime(record.toAt),
    hours: Number(record.hours ?? 0),
    approverId: record.approverId ?? '',
    approverName: record.approverName ?? '',
    comment: record.comment ?? '',
    decisionComment: record.decisionComment ?? '',
    status: record.status ?? 'pending',
    createdByName: record.createdUser?.name ?? '',
    updatedByName: record.updatedUser?.name ?? '',
    createdAt,
    updatedAt,
    createdBy: record.createdBy ?? null,
    updatedBy: record.updatedBy ?? null,
    createdUser: record.createdUser ?? null,
    updatedUser: record.updatedUser ?? null
  };
}

function buildExtraTimeWhere(
  params: GetExtraTimeParams
): Prisma.OvertimeExtraTimeWhereInput {
  const where: Prisma.OvertimeExtraTimeWhereInput = {};

  if (params.staffId) where.staffId = params.staffId;
  if (params.approverId) where.approverId = params.approverId;
  if (params.status && params.status !== 'all') where.status = params.status;

  const fromDate = parseOptionalDate(params.fromDate);
  const toDate = parseOptionalDate(params.toDate);
  if (fromDate || toDate) {
    where.fromAt = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lte: toDate } : {})
    };
  }

  return where;
}

const extraTimeInclude = {
  staff: { select: { id: true, name: true, code: true } }
} as const;

export async function getExtraTimeRecords(params: GetExtraTimeParams): Promise<{
  success: boolean;
  data?: { records: ExtraTimeRecord[]; totalRecords: number };
  message?: string;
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
    const where = buildExtraTimeWhere(params);

    const [records, totalRecords] = await Promise.all([
      prisma.overtimeExtraTime.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: [{ createdAt: 'desc' }],
        include: extraTimeInclude
      }),
      prisma.overtimeExtraTime.count({ where })
    ]);

    const withUsers = await resolveAuthUsers(records);
    return {
      success: true,
      data: {
        records: withUsers.map(mapExtraTimeRecord),
        totalRecords
      },
      message: 'Extra time forms fetched successfully'
    };
  } catch (error: any) {
    console.error('getExtraTimeRecords error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch extra time forms' }
    };
  }
}

export async function getExtraTimeRecordsForExport(
  params: Omit<GetExtraTimeParams, 'page' | 'limit'>
): Promise<{
  data: ExtraTimeRecord[];
  totalRecords: number;
}> {
  try {
    const where = buildExtraTimeWhere(params);
    const records = await prisma.overtimeExtraTime.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      include: extraTimeInclude
    });
    const withUsers = await resolveAuthUsers(records);
    const data = withUsers.map(mapExtraTimeRecord);
    return {
      data,
      totalRecords: data.length
    };
  } catch (error) {
    console.error('getExtraTimeRecordsForExport error', error);
    throw new Error('Error getting data');
  }
}

export async function createExtraTimeRecord(
  payload: ExtraTimePayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ExtraTimeRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = extraTimePayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const data = parsed.data;
    const auditUser = toAuditUser(user);

    const staff = await prisma.staff.findUnique({
      where: { id: data.staffId },
      select: {
        id: true,
        code: true,
        name: true,
        employmentDetails: true
      }
    });

    if (!staff) {
      return {
        success: false,
        error: {
          message: 'Staff not found',
          issues: { staffId: ['Selected staff was not found'] }
        }
      };
    }

    const linked = await resolveLinkedAllocation({
      rosterAllocationId: data.rosterAllocationId,
      staffId: data.staffId,
      shiftDate: data.shiftDate
    });
    if (!linked.ok) {
      return {
        success: false,
        error: { message: linked.message, issues: linked.issues }
      };
    }

    const generated = await generateRecordCode(EXTRA_TIME_CODE_PREFIX);
    if (!generated.success) {
      return {
        success: false,
        error: { message: 'Unable to generate form number' }
      };
    }

    const approverName = await resolveApproverName(data.approverId);
    if (data.approverId && !approverName) {
      return {
        success: false,
        error: {
          message: 'Approver not found',
          issues: { approverId: ['Selected approver was not found'] }
        }
      };
    }

    const hours = computeOvertimeHours(data.fromAt, data.toAt);
    const shiftLabel =
      data.shiftLabel?.trim() || linked.allocation.shiftLabel;
    const shiftStart =
      data.shiftStart?.trim() || linked.allocation.shiftStart;
    const shiftEnd = data.shiftEnd?.trim() || linked.allocation.shiftEnd;

    const record = await prisma.overtimeExtraTime.create({
      data: {
        formNumber: generated.code,
        staffId: data.staffId,
        staffCode: staff.code,
        staffName: staff.name,
        roster: linked.allocation.roster || staffRosterSnapshot(staff),
        shiftDate: data.shiftDate,
        rosterAllocationId: linked.allocation.id,
        shiftId: data.shiftId ?? linked.allocation.shiftTypeId,
        shiftTypeId: data.shiftTypeId || linked.allocation.shiftTypeId,
        shiftLabel,
        shiftStart,
        shiftEnd,
        timeType: data.timeType,
        fromAt: data.fromAt,
        toAt: data.toAt,
        hours,
        approverId: data.approverId || null,
        approverName,
        status: 'pending',
        comment: data.comment ?? null,
        ...(auditUser?.id && {
          createdBy: auditUser.id,
          updatedBy: auditUser.id
        })
      },
      include: extraTimeInclude
    });

    return {
      success: true,
      data: mapExtraTimeRecord(record),
      message: 'Extra time form created successfully'
    };
  } catch (error: any) {
    console.error('createExtraTimeRecord error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: { message: 'Form number already exists. Please try again.' }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create extra time form' }
    };
  }
}

export async function updateExtraTimeRecord(
  id: string,
  payload: ExtraTimePayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ExtraTimeRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid extra time ID' } };
    }

    const parsed = extraTimePayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const existing = await prisma.overtimeExtraTime.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Extra time form not found' } };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: {
          message: 'Only pending extra time forms can be edited'
        }
      };
    }

    const data = parsed.data;
    const auditUser = toAuditUser(user);

    const staff = await prisma.staff.findUnique({
      where: { id: data.staffId },
      select: {
        id: true,
        code: true,
        name: true,
        employmentDetails: true
      }
    });

    if (!staff) {
      return {
        success: false,
        error: {
          message: 'Staff not found',
          issues: { staffId: ['Selected staff was not found'] }
        }
      };
    }

    const linked = await resolveLinkedAllocation({
      rosterAllocationId: data.rosterAllocationId,
      staffId: data.staffId,
      shiftDate: data.shiftDate
    });
    if (!linked.ok) {
      return {
        success: false,
        error: { message: linked.message, issues: linked.issues }
      };
    }

    const approverName = await resolveApproverName(data.approverId);
    if (data.approverId && !approverName) {
      return {
        success: false,
        error: {
          message: 'Approver not found',
          issues: { approverId: ['Selected approver was not found'] }
        }
      };
    }

    const hours = computeOvertimeHours(data.fromAt, data.toAt);
    const shiftLabel =
      data.shiftLabel?.trim() || linked.allocation.shiftLabel;
    const shiftStart =
      data.shiftStart?.trim() || linked.allocation.shiftStart;
    const shiftEnd = data.shiftEnd?.trim() || linked.allocation.shiftEnd;

    const record = await prisma.overtimeExtraTime.update({
      where: { id },
      data: {
        staffId: data.staffId,
        staffCode: staff.code,
        staffName: staff.name,
        roster: linked.allocation.roster || staffRosterSnapshot(staff),
        shiftDate: data.shiftDate,
        rosterAllocationId: linked.allocation.id,
        shiftId: data.shiftId ?? linked.allocation.shiftTypeId,
        shiftTypeId: data.shiftTypeId || linked.allocation.shiftTypeId,
        shiftLabel,
        shiftStart,
        shiftEnd,
        timeType: data.timeType,
        fromAt: data.fromAt,
        toAt: data.toAt,
        hours,
        approverId: data.approverId || null,
        approverName,
        comment: data.comment ?? null,
        ...(auditUser?.id && { updatedBy: auditUser.id })
      },
      include: extraTimeInclude
    });

    const [withUsers] = await resolveAuthUsers([record]);
    return {
      success: true,
      data: mapExtraTimeRecord(withUsers),
      message: 'Extra time form updated successfully'
    };
  } catch (error: any) {
    console.error('updateExtraTimeRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update extra time form' }
    };
  }
}

export async function deleteExtraTimeRecord(id: string): Promise<{
  success: boolean;
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid extra time ID' } };
    }

    const existing = await prisma.overtimeExtraTime.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Extra time form not found' } };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: {
          message: 'Only pending extra time forms can be deleted'
        }
      };
    }

    await prisma.overtimeExtraTime.delete({ where: { id } });
    return { success: true, message: 'Extra time form deleted successfully' };
  } catch (error: any) {
    console.error('deleteExtraTimeRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete extra time form' }
    };
  }
}

export async function decideExtraTimeRecord(
  id: string,
  payload: OvertimeDecisionPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ExtraTimeRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid extra time ID' } };
    }

    const parsed = parseOvertimeDecisionPayload(payload);
    if (!parsed.success) {
      return { success: false, error: parsed.error };
    }

    const auditUser = toAuditUser(user);
    if (!auditUser?.id) {
      return {
        success: false,
        error: { message: 'Approver identity is required' }
      };
    }

    const existing = await prisma.overtimeExtraTime.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return { success: false, error: { message: 'Extra time form not found' } };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: {
          message: `Cannot ${parsed.data.decision} a form with status "${existing.status}"`
        }
      };
    }

    const decisionApproverId = parsed.data.approverId || auditUser.id;
    const approverName =
      (await resolveApproverName(decisionApproverId)) ||
      auditUser.name ||
      null;

    const record = await prisma.overtimeExtraTime.update({
      where: { id },
      data: {
        status: parsed.data.nextStatus,
        approverId: decisionApproverId,
        approverName,
        approvedAt: new Date(),
        decisionComment: parsed.data.decisionComment,
        updatedBy: auditUser.id
      },
      include: extraTimeInclude
    });

    const [withUsers] = await resolveAuthUsers([record]);
    const verb =
      parsed.data.decision === 'approve'
        ? 'approved'
        : parsed.data.decision === 'reject'
          ? 'rejected'
          : 'cancelled';

    return {
      success: true,
      data: mapExtraTimeRecord(withUsers),
      message: `Extra time form ${verb} successfully`
    };
  } catch (error: any) {
    console.error('decideExtraTimeRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update overtime decision' }
    };
  }
}
