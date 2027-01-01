'use server';

import { z } from 'zod';
import prisma, { Prisma } from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import { generateRecordCode } from '@/lib/conventions/record-code-generator';
import { colomboCivilDayUtc } from '@/lib/helpers/attendance/attendance-timezone.helper';
import { rosterOtReviewKindForDuty } from '@/lib/helpers/overtime/roster-ot-review.helper';
import { resolveAuthUsers } from '@/lib/helpers/resolve-auth-users.helper';
import {
  ROSTER_OT_BLOCKING_CLAIM_STATUSES,
  ROSTER_OT_REVIEW_CODE_PREFIX,
  type ExtraDutyPayload,
  type ExtraDutyRecord,
  type GetExtraDutyParams,
  type OvertimeDecisionPayload
} from '@/types/overtime';
import {
  formatOvertimeDateTime,
  isOvertimePending,
  parseOvertimeDecisionPayload,
  resolveApproverName,
  staffRosterSnapshot
} from './overtime-shared';

const extraDutyPayloadSchema = z.object({
  staffId: z.string().min(1, 'Staff is required'),
  shiftDate: z.coerce.date(),
  rosterAllocationId: z.string().min(1, 'Extra duty is required'),
  approverId: z.string().nullable().optional(),
  comment: z.string().nullable().optional()
});

const extraDutyInclude = {
  staff: { select: { id: true, name: true, code: true } }
} as const;

function parseOptionalDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function mapExtraDutyRecord(record: any): ExtraDutyRecord {
  return {
    id: record.id,
    formNumber: record.formNumber,
    staffId: record.staffId,
    staffCode: record.staff?.code ?? record.staffCode ?? '',
    staffName: record.staff?.name ?? record.staffName ?? '',
    roster: record.roster ?? '',
    department: record.department ?? '',
    shiftDate: formatOvertimeDateTime(record.shiftDate),
    rosterAllocationId: record.rosterAllocationId ?? '',
    shiftTypeId: record.shiftTypeId ?? '',
    shiftLabel: record.shiftLabel ?? '',
    shiftStart: record.shiftStart ?? '',
    shiftEnd: record.shiftEnd ?? '',
    hours: Number(record.hours ?? 0),
    approverId: record.approverId ?? '',
    approverName: record.approverName ?? '',
    comment: record.comment ?? '',
    decisionComment: record.decisionComment ?? '',
    status: record.status ?? 'pending',
    createdByName: record.createdUser?.name ?? '',
    updatedByName: record.updatedUser?.name ?? '',
    createdAt: formatOvertimeDateTime(record.createdAt),
    updatedAt: formatOvertimeDateTime(record.updatedAt),
    createdBy: record.createdBy ?? null,
    updatedBy: record.updatedBy ?? null
  };
}

function buildExtraDutyWhere(
  params: GetExtraDutyParams
): Prisma.OvertimeExtraDutyWhereInput {
  const where: Prisma.OvertimeExtraDutyWhereInput = {};
  if (params.staffId) where.staffId = params.staffId;
  if (params.approverId) where.approverId = params.approverId;
  if (params.status && params.status !== 'all') where.status = params.status;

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

async function findBlockingRosterOtClaim(
  rosterAllocationId: string,
  excludeExtraDutyId?: string
): Promise<boolean> {
  const status = { in: [...ROSTER_OT_BLOCKING_CLAIM_STATUSES] };
  const [extraDuty, night, overnight] = await Promise.all([
    prisma.overtimeExtraDuty.findFirst({
      where: {
        rosterAllocationId,
        status,
        ...(excludeExtraDutyId ? { id: { not: excludeExtraDutyId } } : {})
      },
      select: { id: true }
    }),
    prisma.overtimeNight.findFirst({
      where: { rosterAllocationId, status },
      select: { id: true }
    }),
    prisma.overtimeOvernight.findFirst({
      where: { rosterAllocationId, status },
      select: { id: true }
    })
  ]);
  return Boolean(extraDuty || night || overnight);
}

async function resolveExtraDutyAllocation(input: {
  rosterAllocationId: string;
  staffId: string;
  shiftDate: Date;
}) {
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
        select: {
          code: true,
          name: true,
          startTime: true,
          endTime: true,
          isNightShift: true,
          isOvernight: true
        }
      }
    }
  });

  if (!allocation) {
    return {
      ok: false as const,
      message: 'Selected roster duty was not found for this staff and date',
      issues: {
        rosterAllocationId: ['Load the roster again and pick an extra duty']
      }
    };
  }

  const reviewKind = rosterOtReviewKindForDuty({
    allocationSource: allocation.allocationSource ?? 'adhoc',
    otHours: Number(allocation.otHours ?? 0),
    nightOt: Number(allocation.nightOt ?? 0),
    isNightShift: Boolean(allocation.shiftType?.isNightShift),
    isOvernight: Boolean(allocation.shiftType?.isOvernight)
  });
  if (reviewKind !== 'extra_duty') {
    return {
      ok: false as const,
      message: 'Selected duty is not an extra duty',
      issues: {
        rosterAllocationId: ['Pick a published extra duty']
      }
    };
  }

  const hours = Number(allocation.otHours ?? 0);
  if (hours <= 0) {
    return {
      ok: false as const,
      message: 'This extra duty has no OT hours to approve',
      issues: {
        rosterAllocationId: ['The roster extra duty has no OT hours']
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
    ok: true as const,
    allocation: {
      id: allocation.id,
      shiftTypeId: allocation.shiftTypeId,
      roster: allocation.roster ?? '',
      department: allocation.department ?? '',
      shiftLabel,
      shiftStart: startTime,
      shiftEnd: endTime,
      hours,
      shiftDate: civilDay
    }
  };
}

export async function getExtraDutyRecords(params: GetExtraDutyParams): Promise<{
  success: boolean;
  data?: { records: ExtraDutyRecord[]; totalRecords: number };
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
    const where = buildExtraDutyWhere(params);

    const [records, totalRecords] = await Promise.all([
      prisma.overtimeExtraDuty.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: [{ createdAt: 'desc' }],
        include: extraDutyInclude
      }),
      prisma.overtimeExtraDuty.count({ where })
    ]);
    const withUsers = await resolveAuthUsers(records);
    return {
      success: true,
      data: {
        records: withUsers.map(mapExtraDutyRecord),
        totalRecords
      },
      message: 'Extra duty OT forms fetched successfully'
    };
  } catch (error: any) {
    console.error('getExtraDutyRecords error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch extra duty OT forms' }
    };
  }
}

export async function getExtraDutyRecordsForExport(
  params: Omit<GetExtraDutyParams, 'page' | 'limit'>
): Promise<{ data: ExtraDutyRecord[]; totalRecords: number }> {
  const where = buildExtraDutyWhere(params);
  const records = await prisma.overtimeExtraDuty.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }],
    include: extraDutyInclude
  });
  const withUsers = await resolveAuthUsers(records);
  const data = withUsers.map(mapExtraDutyRecord);
  return { data, totalRecords: data.length };
}

export async function createExtraDutyRecord(
  payload: ExtraDutyPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ExtraDutyRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = extraDutyPayloadSchema.safeParse(payload);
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
      select: { id: true, code: true, name: true, employmentDetails: true }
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

    const linked = await resolveExtraDutyAllocation({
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

    if (await findBlockingRosterOtClaim(linked.allocation.id)) {
      return {
        success: false,
        error: {
          message:
            'This roster duty already has a pending or approved overtime claim',
          issues: {
            rosterAllocationId: [
              'Approve, reject, or cancel the existing claim first'
            ]
          }
        }
      };
    }

    const generated = await generateRecordCode(
      ROSTER_OT_REVIEW_CODE_PREFIX.extra_duty
    );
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

    const record = await prisma.overtimeExtraDuty.create({
      data: {
        formNumber: generated.code,
        staffId: data.staffId,
        staffCode: staff.code,
        staffName: staff.name,
        roster: linked.allocation.roster || staffRosterSnapshot(staff),
        department: linked.allocation.department,
        shiftDate: linked.allocation.shiftDate,
        rosterAllocationId: linked.allocation.id,
        shiftTypeId: linked.allocation.shiftTypeId,
        shiftLabel: linked.allocation.shiftLabel,
        shiftStart: linked.allocation.shiftStart,
        shiftEnd: linked.allocation.shiftEnd,
        hours: linked.allocation.hours,
        approverId: data.approverId || null,
        approverName,
        status: 'pending',
        comment: data.comment ?? null,
        ...(auditUser?.id && {
          createdBy: auditUser.id,
          updatedBy: auditUser.id
        })
      },
      include: extraDutyInclude
    });

    return {
      success: true,
      data: mapExtraDutyRecord(record),
      message: 'Extra duty OT form created successfully'
    };
  } catch (error: any) {
    console.error('createExtraDutyRecord error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: { message: 'Form number already exists. Please try again.' }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create extra duty OT form' }
    };
  }
}

export async function updateExtraDutyRecord(
  id: string,
  payload: ExtraDutyPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ExtraDutyRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid extra duty OT ID' } };
    }
    const parsed = extraDutyPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const existing = await prisma.overtimeExtraDuty.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Extra duty OT form not found' }
      };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: { message: 'Only pending extra duty OT forms can be edited' }
      };
    }

    const data = parsed.data;
    const auditUser = toAuditUser(user);
    const staff = await prisma.staff.findUnique({
      where: { id: data.staffId },
      select: { id: true, code: true, name: true, employmentDetails: true }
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

    const linked = await resolveExtraDutyAllocation({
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
    if (await findBlockingRosterOtClaim(linked.allocation.id, id)) {
      return {
        success: false,
        error: {
          message:
            'This roster duty already has a pending or approved overtime claim',
          issues: {
            rosterAllocationId: [
              'Approve, reject, or cancel the existing claim first'
            ]
          }
        }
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

    const record = await prisma.overtimeExtraDuty.update({
      where: { id },
      data: {
        staffId: data.staffId,
        staffCode: staff.code,
        staffName: staff.name,
        roster: linked.allocation.roster || staffRosterSnapshot(staff),
        department: linked.allocation.department,
        shiftDate: linked.allocation.shiftDate,
        rosterAllocationId: linked.allocation.id,
        shiftTypeId: linked.allocation.shiftTypeId,
        shiftLabel: linked.allocation.shiftLabel,
        shiftStart: linked.allocation.shiftStart,
        shiftEnd: linked.allocation.shiftEnd,
        hours: linked.allocation.hours,
        approverId: data.approverId || null,
        approverName,
        comment: data.comment ?? null,
        ...(auditUser?.id && { updatedBy: auditUser.id })
      },
      include: extraDutyInclude
    });
    const [withUsers] = await resolveAuthUsers([record]);
    return {
      success: true,
      data: mapExtraDutyRecord(withUsers),
      message: 'Extra duty OT form updated successfully'
    };
  } catch (error: any) {
    console.error('updateExtraDutyRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update extra duty OT form' }
    };
  }
}

export async function deleteExtraDutyRecord(id: string): Promise<{
  success: boolean;
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid extra duty OT ID' } };
    }
    const existing = await prisma.overtimeExtraDuty.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Extra duty OT form not found' }
      };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: { message: 'Only pending extra duty OT forms can be deleted' }
      };
    }
    await prisma.overtimeExtraDuty.delete({ where: { id } });
    return { success: true, message: 'Extra duty OT form deleted successfully' };
  } catch (error: any) {
    console.error('deleteExtraDutyRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete extra duty OT form' }
    };
  }
}

export async function decideExtraDutyRecord(
  id: string,
  payload: OvertimeDecisionPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: ExtraDutyRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid extra duty OT ID' } };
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

    const existing = await prisma.overtimeExtraDuty.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Extra duty OT form not found' }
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

    const record = await prisma.overtimeExtraDuty.update({
      where: { id },
      data: {
        status: parsed.data.nextStatus,
        approverId: decisionApproverId,
        approverName,
        approvedAt: new Date(),
        decisionComment: parsed.data.decisionComment,
        updatedBy: auditUser.id
      },
      include: extraDutyInclude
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
      data: mapExtraDutyRecord(withUsers),
      message: `Extra duty OT form ${verb} successfully`
    };
  } catch (error: any) {
    console.error('decideExtraDutyRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update overtime decision' }
    };
  }
}
