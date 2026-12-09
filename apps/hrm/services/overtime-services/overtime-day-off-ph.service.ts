'use server';

import { z } from 'zod';
import prisma, { Prisma } from '@/lib/prisma';
import type { AuditUser } from '@/lib/audit-user';
import { toAuditUser } from '@/lib/audit-user';
import { generateRecordCode } from '@/lib/conventions/record-code-generator';
import { colomboCivilDayUtc } from '@/lib/helpers/attendance/attendance-timezone.helper';
import { resolveAuthUsers } from '@/lib/helpers/resolve-auth-users.helper';
import {
  DAY_OFF_CODE_PREFIX,
  DAY_OFF_PH_TYPES,
  PH_SHIFT_CODE_PREFIX,
  type DayOffPhPayload,
  type DayOffPhRecord,
  type DayOffPhType,
  type GetDayOffPhParams,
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

const dayOffPhPayloadSchema = z
  .object({
    staffId: z.string().min(1, 'Staff is required'),
    shiftDate: z.coerce.date(),
    shiftType: z.enum(DAY_OFF_PH_TYPES),
    rosterAllocationId: z.string().nullable().optional(),
    holidayId: z.string().nullable().optional(),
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
        shiftStart: string;
        shiftEnd: string;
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
        select: { startTime: true, endTime: true }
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

  return {
    ok: true,
    allocation: {
      id: allocation.id,
      roster: allocation.roster ?? '',
      shiftStart: allocation.shiftType?.startTime?.trim() ?? '',
      shiftEnd: allocation.shiftType?.endTime?.trim() ?? ''
    }
  };
}

function parseOptionalDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function mapDayOffPhRecord(record: any): DayOffPhRecord {
  const shiftType: DayOffPhType =
    record.shiftType === 'PH' ? 'PH' : 'DO';
  return {
    id: record.id,
    formNumber: record.formNumber,
    staffId: record.staffId,
    staffCode: record.staff?.code ?? record.staffCode ?? '',
    staffName: record.staff?.name ?? record.staffName ?? '',
    roster: record.roster ?? '',
    rosterAllocationId: record.rosterAllocationId ?? '',
    holidayId: record.holidayId ?? '',
    shiftType,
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

function buildDayOffPhWhere(
  params: GetDayOffPhParams
): Prisma.OvertimeDayOffPhWhereInput {
  const where: Prisma.OvertimeDayOffPhWhereInput = {};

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

const dayOffPhInclude = {
  staff: { select: { id: true, name: true, code: true } }
} as const;

export async function getDayOffPhRecords(params: GetDayOffPhParams): Promise<{
  success: boolean;
  data?: { records: DayOffPhRecord[]; totalRecords: number };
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
    const where = buildDayOffPhWhere(params);

    const [records, totalRecords] = await Promise.all([
      prisma.overtimeDayOffPh.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: [{ createdAt: 'desc' }],
        include: dayOffPhInclude
      }),
      prisma.overtimeDayOffPh.count({ where })
    ]);

    const withUsers = await resolveAuthUsers(records);
    return {
      success: true,
      data: {
        records: withUsers.map(mapDayOffPhRecord),
        totalRecords
      },
      message: 'Day Off / PH forms fetched successfully'
    };
  } catch (error: any) {
    console.error('getDayOffPhRecords error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch Day Off / PH forms' }
    };
  }
}

export async function getDayOffPhRecordsForExport(
  params: Omit<GetDayOffPhParams, 'page' | 'limit'>
): Promise<{
  data: DayOffPhRecord[];
  totalRecords: number;
}> {
  try {
    const where = buildDayOffPhWhere(params);
    const records = await prisma.overtimeDayOffPh.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      include: dayOffPhInclude
    });
    const withUsers = await resolveAuthUsers(records);
    const data = withUsers.map(mapDayOffPhRecord);
    return { data, totalRecords: data.length };
  } catch (error) {
    console.error('getDayOffPhRecordsForExport error', error);
    throw new Error('Error getting data');
  }
}

export async function createDayOffPhRecord(
  payload: DayOffPhPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: DayOffPhRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    const parsed = dayOffPhPayloadSchema.safeParse(payload);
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

    if (data.holidayId) {
      const holiday = await prisma.holidayCalendar.findUnique({
        where: { id: data.holidayId },
        select: { id: true }
      });
      if (!holiday) {
        return {
          success: false,
          error: {
            message: 'Holiday not found',
            issues: { holidayId: ['Selected holiday was not found'] }
          }
        };
      }
    }

    const prefix =
      data.shiftType === 'PH' ? PH_SHIFT_CODE_PREFIX : DAY_OFF_CODE_PREFIX;
    const generated = await generateRecordCode(prefix);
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
    const holidayId =
      data.shiftType === 'PH' ? data.holidayId?.trim() || null : null;
    const shiftStart =
      data.shiftStart?.trim() || linked.allocation?.shiftStart || '';
    const shiftEnd =
      data.shiftEnd?.trim() || linked.allocation?.shiftEnd || '';

    const record = await prisma.overtimeDayOffPh.create({
      data: {
        formNumber: generated.code,
        staffId: data.staffId,
        staffCode: staff.code,
        staffName: staff.name,
        roster: linked.allocation?.roster || staffRosterSnapshot(staff),
        shiftType: data.shiftType,
        shiftDate: data.shiftDate,
        rosterAllocationId: linked.allocation?.id ?? null,
        holidayId,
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
      include: dayOffPhInclude
    });

    return {
      success: true,
      data: mapDayOffPhRecord(record),
      message: 'Day Off / PH form created successfully'
    };
  } catch (error: any) {
    console.error('createDayOffPhRecord error:', error);
    if (error.code === 'P2002') {
      return {
        success: false,
        error: { message: 'Form number already exists. Please try again.' }
      };
    }
    return {
      success: false,
      error: { message: error.message || 'Failed to create Day Off / PH form' }
    };
  }
}

export async function updateDayOffPhRecord(
  id: string,
  payload: DayOffPhPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: DayOffPhRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid Day Off / PH ID' } };
    }

    const parsed = dayOffPhPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        success: false,
        error: {
          message: 'Validation failed',
          issues: parsed.error.flatten().fieldErrors as Record<string, string[]>
        }
      };
    }

    const existing = await prisma.overtimeDayOffPh.findUnique({
      where: { id },
      select: { id: true, status: true, formNumber: true, shiftType: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Day Off / PH form not found' }
      };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: { message: 'Only pending Day Off / PH forms can be edited' }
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

    if (data.holidayId) {
      const holiday = await prisma.holidayCalendar.findUnique({
        where: { id: data.holidayId },
        select: { id: true }
      });
      if (!holiday) {
        return {
          success: false,
          error: {
            message: 'Holiday not found',
            issues: { holidayId: ['Selected holiday was not found'] }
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
    const holidayId =
      data.shiftType === 'PH' ? data.holidayId?.trim() || null : null;
    const shiftStart =
      data.shiftStart?.trim() || linked.allocation?.shiftStart || '';
    const shiftEnd =
      data.shiftEnd?.trim() || linked.allocation?.shiftEnd || '';

    const record = await prisma.overtimeDayOffPh.update({
      where: { id },
      data: {
        staffId: data.staffId,
        staffCode: staff.code,
        staffName: staff.name,
        roster: linked.allocation?.roster || staffRosterSnapshot(staff),
        shiftType: data.shiftType,
        shiftDate: data.shiftDate,
        rosterAllocationId: linked.allocation?.id ?? null,
        holidayId,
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
      include: dayOffPhInclude
    });

    const [withUsers] = await resolveAuthUsers([record]);
    return {
      success: true,
      data: mapDayOffPhRecord(withUsers),
      message: 'Day Off / PH form updated successfully'
    };
  } catch (error: any) {
    console.error('updateDayOffPhRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update Day Off / PH form' }
    };
  }
}

export async function deleteDayOffPhRecord(id: string): Promise<{
  success: boolean;
  message?: string;
  error?: { message?: string };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid Day Off / PH ID' } };
    }

    const existing = await prisma.overtimeDayOffPh.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Day Off / PH form not found' }
      };
    }
    if (!isOvertimePending(existing.status)) {
      return {
        success: false,
        error: { message: 'Only pending Day Off / PH forms can be deleted' }
      };
    }

    await prisma.overtimeDayOffPh.delete({ where: { id } });
    return {
      success: true,
      message: 'Day Off / PH form deleted successfully'
    };
  } catch (error: any) {
    console.error('deleteDayOffPhRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to delete Day Off / PH form' }
    };
  }
}

export async function decideDayOffPhRecord(
  id: string,
  payload: OvertimeDecisionPayload,
  user?: AuditUser
): Promise<{
  success: boolean;
  data?: DayOffPhRecord;
  message?: string;
  error?: { message?: string; issues?: Record<string, string[]> };
}> {
  try {
    if (!id) {
      return { success: false, error: { message: 'Invalid Day Off / PH ID' } };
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

    const existing = await prisma.overtimeDayOffPh.findUnique({
      where: { id },
      select: { id: true, status: true }
    });
    if (!existing) {
      return {
        success: false,
        error: { message: 'Day Off / PH form not found' }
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

    const record = await prisma.overtimeDayOffPh.update({
      where: { id },
      data: {
        status: parsed.data.nextStatus,
        approverId: decisionApproverId,
        approverName,
        approvedAt: new Date(),
        decisionComment: parsed.data.decisionComment,
        updatedBy: auditUser.id
      },
      include: dayOffPhInclude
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
      data: mapDayOffPhRecord(withUsers),
      message: `Day Off / PH form ${verb} successfully`
    };
  } catch (error: any) {
    console.error('decideDayOffPhRecord error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to update overtime decision' }
    };
  }
}
