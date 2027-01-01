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
  type GetOvernightOtParams,
  type OvernightOtPayload,
  type OvernightOtRecord,
  type OvertimeDecisionPayload
} from '@/types/overtime';
import {
  formatOvertimeDateTime,
  isOvertimePending,
  parseOvertimeDecisionPayload,
  resolveApproverName,
  staffRosterSnapshot
} from './overtime-shared';

const overnightOtPayloadSchema = z.object({
  staffId: z.string().min(1, 'Staff is required'),
  shiftDate: z.coerce.date(),
  rosterAllocationId: z.string().min(1, 'Overnight duty is required'),
  approverId: z.string().nullable().optional(),
  comment: z.string().nullable().optional()
});

const overnightOtInclude = {
  staff: { select: { id: true, name: true, code: true } }
} as const;

function parseOptionalDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function mapOvernightOtRecord(record: any): OvernightOtRecord {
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

function buildOvernightOtWhere(
  params: GetOvernightOtParams
): Prisma.OvertimeOvernightWhereInput {
  const where: Prisma.OvertimeOvernightWhereInput = {};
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
  excludeOvernightId?: string
): Promise<boolean> {
  const status = { in: [...ROSTER_OT_BLOCKING_CLAIM_STATUSES] };
  const [extraDuty, night, overnight] = await Promise.all([
    prisma.overtimeExtraDuty.findFirst({
      where: { rosterAllocationId, status },
      select: { id: true }
    }),
    prisma.overtimeNight.findFirst({
      where: { rosterAllocationId, status },
      select: { id: true }
    }),
    prisma.overtimeOvernight.findFirst({
      where: {
        rosterAllocationId,
        status,
        ...(excludeOvernightId ? { id: { not: excludeOvernightId } } : {})
      },
      select: { id: true }
    })
  ]);
  return Boolean(extraDuty || night || overnight);
}

async function resolveOvernightAllocation(input: {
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
        rosterAllocationId: ['Load the roster again and pick an overnight duty']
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
  if (reviewKind !== 'overnight_ot') {
    return {
      ok: false as const,
      message: 'Selected duty is not an overnight OT duty',
      issues: {
        rosterAllocationId: [
          'Pick a published overnight shift with OT hours that is not an extra duty and is not already a night OT duty'
        ]
      }
    };
  }

  const hours = Number(allocation.otHours ?? 0);
  if (hours <= 0) {
    return {
      ok: false as const,
      message: 'This overnight shift has no OT hours to approve',
      issues: {
        rosterAllocationId: ['The roster overnight shift has no OT hours']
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

export async function getOvernightOtRecords(params: GetOvernightOtParams): Promise<{
  success: boolean;
  data?: { records: OvernightOtRecord[]; totalRecords: number };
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
    const where = buildOvernightOtWhere(params);

    const [records, totalRecords] = await Promise.all([
      prisma.overtimeOvernight.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: [{ createdAt: 'desc' }],
        include: overnightOtInclude
      }),
      prisma.overtimeOvernight.count({ where })
    ]);
    const withUsers = await resolveAuthUsers(records);
    return {
      success: true,
      data: {
        records: withUsers.map(mapOvernightOtRecord),
        totalRecords
      },
      message: 'Overnight OT forms fetched successfully'
    };
  } catch (error: any) {
    console.error('getOvernightOtRecords error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch overnight OT forms' }
    };
  }
}

export async function getOvernightOtRecordsForExport(
  params: Omit<GetOvernightOtParams, 'page' | 'limit'>
): Promise<{ data: OvernightOtRecord[]; totalRecords: number }> {
  const where = buildOvernightOtWhere(params);
  const records = await prisma.overtimeOvernight.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }],
    include: overnightOtInclude
  });
  const withUsers = await resolveAuthUsers(records);
  const data = withUsers.map(mapOvernightOtRecord);
  return { data, totalRecords: data.length };
}

export async function createOvernightOtRecord(
  payload: OvernightOtPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: OvernightOtRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = overnightOtPayloadSchema.safeParse(payload);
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

    const linked = await resolveOvernightAllocation({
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
      ROSTER_OT_REVIEW_CODE_PREFIX.overnight_ot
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

    const record = await prisma.overtimeOvernight.create({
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
      include: overnightOtInclude
    });

    return {
      success: true,
      data: mapOvernightOtRecord(record),
      message: 'Overnight OT form created successfully'
    };
  } catch (error: any) {
    console.error('createOvernightOtRecord error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: { message: 'Form number already exists. Please try again.' }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create overnight OT form' }
    };
  }
}

export async function updateOvernightOtRecord(
  id: string,
  payload: OvernightOtPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: OvernightOtRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid overnight OT ID' } };
    }
    const parsed = overnightOtPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const existing = await prisma.overtimeOvernight.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Overnight OT form not found' }
      };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: { message: 'Only pending overnight OT forms can be edited' }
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

    const linked = await resolveOvernightAllocation({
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

    const record = await prisma.overtimeOvernight.update({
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
      include: overnightOtInclude
    });
    const [withUsers] = await resolveAuthUsers([record]);
    return {
      success: true,
      data: mapOvernightOtRecord(withUsers),
      message: 'Overnight OT form updated successfully'
    };
  } catch (error: any) {
    console.error('updateOvernightOtRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update overnight OT form' }
    };
  }
}

export async function deleteOvernightOtRecord(id: string): Promise<{
  success: boolean;
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid overnight OT ID' } };
    }
    const existing = await prisma.overtimeOvernight.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Overnight OT form not found' }
      };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: { message: 'Only pending overnight OT forms can be deleted' }
      };
    }
    await prisma.overtimeOvernight.delete({ where: { id } });
    return { success: true, message: 'Overnight OT form deleted successfully' };
  } catch (error: any) {
    console.error('deleteOvernightOtRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete overnight OT form' }
    };
  }
}

export async function decideOvernightOtRecord(
  id: string,
  payload: OvertimeDecisionPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: OvernightOtRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid overnight OT ID' } };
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

    const existing = await prisma.overtimeOvernight.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Overnight OT form not found' }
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

    const record = await prisma.overtimeOvernight.update({
      where: { id },
      data: {
        status: parsed.data.nextStatus,
        approverId: decisionApproverId,
        approverName,
        approvedAt: new Date(),
        decisionComment: parsed.data.decisionComment,
        updatedBy: auditUser.id
      },
      include: overnightOtInclude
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
      data: mapOvernightOtRecord(withUsers),
      message: `Overnight OT form ${verb} successfully`
    };
  } catch (error: any) {
    console.error('decideOvernightOtRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update overtime decision' }
    };
  }
}
