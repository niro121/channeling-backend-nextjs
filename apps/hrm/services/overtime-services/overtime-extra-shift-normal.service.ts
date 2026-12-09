'use server';

import { z } from 'zod';
import prisma, { Prisma } from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import { generateRecordCode } from '@/lib/conventions/record-code-generator';
import { colomboCivilDayUtc } from '@/lib/helpers/attendance/attendance-timezone.helper';
import { resolveAuthUsers } from '@/lib/helpers/resolve-auth-users.helper';
import {
  EXTRA_SHIFT_NORMAL_CODE_PREFIX,
  type ExtraShiftNormalPayload,
  type ExtraShiftNormalRecord,
  type GetExtraShiftNormalParams,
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

const extraShiftNormalPayloadSchema = z
  .object({
    staffId: z.string().min(1, 'Staff is required'),
    shiftDate: z.coerce.date(),
    rosterAllocationId: z.string().nullable().optional(),
    shiftTypeId: z.string().nullable().optional(),
    shiftTypeLabel: z.string().nullable().optional(),
    shiftStart: z.string().nullable().optional(),
    shiftEnd: z.string().nullable().optional(),
    fromAt: z.coerce.date(),
    toAt: z.coerce.date(),
    approverId: z.string().nullable().optional(),
    approvedDate: z.coerce.date().nullable().optional(),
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

async function resolveOptionalAllocation(input: {
  rosterAllocationId?: string | null;
  staffId: string;
  shiftDate: Date;
}): Promise<
  | {
      ok: true;
      allocation: {
        id: string;
        roster: string;
        shiftTypeId: string;
        shiftStart: string;
        shiftEnd: string;
        shiftTypeLabel: string;
      } | null;
    }
  | { ok: false; message: string; issues?: Record<string, string[]> }
> {
  const allocationId = input.rosterAllocationId?.trim();
  if (!allocationId) {
    return { ok: true, allocation: null };
  }

  const civilDay = colomboCivilDayUtc(input.shiftDate);
  const allocation = await prisma.rosterAllocation.findFirst({
    where: {
      id: allocationId,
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
  const shiftTypeLabel =
    startTime && endTime ? `${base} (${startTime}–${endTime})` : base;

  return {
    ok: true,
    allocation: {
      id: allocation.id,
      roster: allocation.roster ?? '',
      shiftTypeId: allocation.shiftTypeId,
      shiftStart: startTime,
      shiftEnd: endTime,
      shiftTypeLabel
    }
  };
}

function parseOptionalDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function mapExtraShiftNormalRecord(record: any): ExtraShiftNormalRecord {
  return {
    id: record.id,
    formNumber: record.formNumber,
    staffId: record.staffId,
    staffCode: record.staff?.code ?? record.staffCode ?? '',
    staffName: record.staff?.name ?? record.staffName ?? '',
    roster: record.roster ?? '',
    rosterAllocationId: record.rosterAllocationId ?? '',
    shiftTypeId: record.shiftTypeId ?? '',
    shiftTypeLabel: record.shiftTypeLabel ?? '',
    shiftStart: record.shiftStart ?? '',
    shiftEnd: record.shiftEnd ?? '',
    fromAt: formatOvertimeDateTime(record.fromAt),
    toAt: formatOvertimeDateTime(record.toAt),
    hours: Number(record.hours ?? 0),
    approverId: record.approverId ?? '',
    approverName: record.approverName ?? '',
    approvedAt: record.approvedAt
      ? formatOvertimeDateTime(record.approvedAt)
      : null,
    approvedDate: record.approvedDate
      ? formatOvertimeDateTime(record.approvedDate)
      : null,
    comment: record.comment ?? '',
    decisionComment: record.decisionComment ?? '',
    status: record.status ?? 'pending',
    createdByName: record.createdUser?.name ?? '',
    updatedByName: record.updatedUser?.name ?? '',
    createdAt: formatOvertimeDateTime(record.createdAt),
    updatedAt: formatOvertimeDateTime(record.updatedAt),
    createdBy: record.createdBy ?? null,
    updatedBy: record.updatedBy ?? null,
    createdUser: record.createdUser ?? null,
    updatedUser: record.updatedUser ?? null
  };
}

function buildExtraShiftNormalWhere(
  params: GetExtraShiftNormalParams
): Prisma.OvertimeExtraShiftNormalWhereInput {
  const where: Prisma.OvertimeExtraShiftNormalWhereInput = {};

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

const extraShiftNormalInclude = {
  staff: { select: { id: true, name: true, code: true } }
} as const;

export async function getExtraShiftNormalRecords(
  params: GetExtraShiftNormalParams
): Promise<{
  success: boolean;
  data?: { records: ExtraShiftNormalRecord[]; totalRecords: number };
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
    const where = buildExtraShiftNormalWhere(params);

    const [records, totalRecords] = await Promise.all([
      prisma.overtimeExtraShiftNormal.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: [{ createdAt: 'desc' }],
        include: extraShiftNormalInclude
      }),
      prisma.overtimeExtraShiftNormal.count({ where })
    ]);

    const withUsers = await resolveAuthUsers(records);
    return {
      success: true,
      data: {
        records: withUsers.map(mapExtraShiftNormalRecord),
        totalRecords
      },
      message: 'Extra shift forms fetched successfully'
    };
  } catch (error: any) {
    console.error('getExtraShiftNormalRecords error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch extra shift forms' }
    };
  }
}

export async function getExtraShiftNormalRecordsForExport(
  params: Omit<GetExtraShiftNormalParams, 'page' | 'limit'>
): Promise<{
  data: ExtraShiftNormalRecord[];
  totalRecords: number;
}> {
  try {
    const where = buildExtraShiftNormalWhere(params);
    const records = await prisma.overtimeExtraShiftNormal.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      include: extraShiftNormalInclude
    });
    const withUsers = await resolveAuthUsers(records);
    const data = withUsers.map(mapExtraShiftNormalRecord);
    return { data, totalRecords: data.length };
  } catch (error) {
    console.error('getExtraShiftNormalRecordsForExport error', error);
    throw new Error('Error getting data');
  }
}

export async function createExtraShiftNormalRecord(
  payload: ExtraShiftNormalPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ExtraShiftNormalRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = extraShiftNormalPayloadSchema.safeParse(payload);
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

    const linked = await resolveOptionalAllocation({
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

    let shiftTypeId = data.shiftTypeId?.trim() || linked.allocation?.shiftTypeId || null;
    if (shiftTypeId) {
      const shiftType = await prisma.shiftType.findUnique({
        where: { id: shiftTypeId },
        select: { id: true, code: true, name: true, startTime: true, endTime: true }
      });
      if (!shiftType) {
        return {
          success: false,
          error: {
            message: 'Shift type not found',
            issues: { shiftTypeId: ['Selected shift type was not found'] }
          }
        };
      }
    }

    const generated = await generateRecordCode(EXTRA_SHIFT_NORMAL_CODE_PREFIX);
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
    const shiftStart =
      data.shiftStart?.trim() || linked.allocation?.shiftStart || '';
    const shiftEnd =
      data.shiftEnd?.trim() || linked.allocation?.shiftEnd || '';
    const shiftTypeLabel =
      data.shiftTypeLabel?.trim() || linked.allocation?.shiftTypeLabel || '';

    const record = await prisma.overtimeExtraShiftNormal.create({
      data: {
        formNumber: generated.code,
        staffId: data.staffId,
        staffCode: staff.code,
        staffName: staff.name,
        roster: linked.allocation?.roster || staffRosterSnapshot(staff),
        shiftDate: data.shiftDate,
        rosterAllocationId: linked.allocation?.id ?? null,
        shiftTypeId,
        shiftTypeLabel,
        shiftStart,
        shiftEnd,
        fromAt: data.fromAt,
        toAt: data.toAt,
        hours,
        approverId: data.approverId || null,
        approverName,
        approvedDate: data.approvedDate ?? null,
        status: 'pending',
        comment: data.comment ?? null,
        ...(auditUser?.id && {
          createdBy: auditUser.id,
          updatedBy: auditUser.id
        })
      },
      include: extraShiftNormalInclude
    });

    return {
      success: true,
      data: mapExtraShiftNormalRecord(record),
      message: 'Extra shift form created successfully'
    };
  } catch (error: any) {
    console.error('createExtraShiftNormalRecord error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: { message: 'Form number already exists. Please try again.' }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create extra shift form' }
    };
  }
}

export async function updateExtraShiftNormalRecord(
  id: string,
  payload: ExtraShiftNormalPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ExtraShiftNormalRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid extra shift ID' } };
    }

    const parsed = extraShiftNormalPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const existing = await prisma.overtimeExtraShiftNormal.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Extra shift form not found' }
      };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: { message: 'Only pending extra shift forms can be edited' }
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

    const linked = await resolveOptionalAllocation({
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

    const shiftTypeId =
      data.shiftTypeId?.trim() || linked.allocation?.shiftTypeId || null;
    if (shiftTypeId) {
      const shiftType = await prisma.shiftType.findUnique({
        where: { id: shiftTypeId },
        select: { id: true }
      });
      if (!shiftType) {
        return {
          success: false,
          error: {
            message: 'Shift type not found',
            issues: { shiftTypeId: ['Selected shift type was not found'] }
          }
        };
      }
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
    const shiftStart =
      data.shiftStart?.trim() || linked.allocation?.shiftStart || '';
    const shiftEnd =
      data.shiftEnd?.trim() || linked.allocation?.shiftEnd || '';
    const shiftTypeLabel =
      data.shiftTypeLabel?.trim() || linked.allocation?.shiftTypeLabel || '';

    const record = await prisma.overtimeExtraShiftNormal.update({
      where: { id },
      data: {
        staffId: data.staffId,
        staffCode: staff.code,
        staffName: staff.name,
        roster: linked.allocation?.roster || staffRosterSnapshot(staff),
        shiftDate: data.shiftDate,
        rosterAllocationId: linked.allocation?.id ?? null,
        shiftTypeId,
        shiftTypeLabel,
        shiftStart,
        shiftEnd,
        fromAt: data.fromAt,
        toAt: data.toAt,
        hours,
        approverId: data.approverId || null,
        approverName,
        approvedDate: data.approvedDate ?? null,
        comment: data.comment ?? null,
        ...(auditUser?.id && { updatedBy: auditUser.id })
      },
      include: extraShiftNormalInclude
    });

    const [withUsers] = await resolveAuthUsers([record]);
    return {
      success: true,
      data: mapExtraShiftNormalRecord(withUsers),
      message: 'Extra shift form updated successfully'
    };
  } catch (error: any) {
    console.error('updateExtraShiftNormalRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update extra shift form' }
    };
  }
}

export async function deleteExtraShiftNormalRecord(id: string): Promise<{
  success: boolean;
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid extra shift ID' } };
    }

    const existing = await prisma.overtimeExtraShiftNormal.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Extra shift form not found' }
      };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: { message: 'Only pending extra shift forms can be deleted' }
      };
    }

    await prisma.overtimeExtraShiftNormal.delete({ where: { id } });
    return {
      success: true,
      message: 'Extra shift form deleted successfully'
    };
  } catch (error: any) {
    console.error('deleteExtraShiftNormalRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete extra shift form' }
    };
  }
}

export async function decideExtraShiftNormalRecord(
  id: string,
  payload: OvertimeDecisionPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ExtraShiftNormalRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid extra shift ID' } };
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

    const existing = await prisma.overtimeExtraShiftNormal.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Extra shift form not found' }
      };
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

    const record = await prisma.overtimeExtraShiftNormal.update({
      where: { id },
      data: {
        status: parsed.data.nextStatus,
        approverId: decisionApproverId,
        approverName,
        approvedAt: new Date(),
        decisionComment: parsed.data.decisionComment,
        updatedBy: auditUser.id
      },
      include: extraShiftNormalInclude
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
      data: mapExtraShiftNormalRecord(withUsers),
      message: `Extra shift form ${verb} successfully`
    };
  } catch (error: any) {
    console.error('decideExtraShiftNormalRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update overtime decision' }
    };
  }
}
