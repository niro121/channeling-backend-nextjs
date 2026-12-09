import { format } from 'date-fns';
import { z } from 'zod';
import { authPrisma } from '@archmage/db-auth';
import type { Permissions } from '@archmage/shared';
import { hasPermission } from '@/lib/permissions';
import { userTypes } from '@/lib/roles';
import { getStaffOptions } from '@/services/staff-services/staff.service';
import {
  OVERTIME_DECISIONS,
  OVERTIME_STATUSES,
  type OvertimeDecision,
  type OvertimeDecisionPayload,
  type OvertimeStatus
} from '@/types/overtime';

export const overtimeStatusSchema = z.enum(OVERTIME_STATUSES);
export const overtimeDecisionSchema = z.enum(OVERTIME_DECISIONS);

export const overtimeDecisionPayloadSchema = z
  .object({
    decision: overtimeDecisionSchema,
    decisionComment: z.string().nullable().optional(),
    approverId: z.string().nullable().optional()
  })
  .superRefine((data, ctx) => {
    const comment = data.decisionComment?.trim() ?? '';
    if (
      (data.decision === 'reject' || data.decision === 'cancel') &&
      !comment
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'A decision comment is required for reject or cancel',
        path: ['decisionComment']
      });
    }
  });

export type OvertimeApproverOption = { id: string; name: string };

/** Maps a hub decision to the persisted status. */
export function statusForOvertimeDecision(
  decision: OvertimeDecision
): OvertimeStatus {
  if (decision === 'approve') return 'approved';
  if (decision === 'reject') return 'rejected';
  return 'cancelled';
}

export function parseOvertimeDecisionPayload(
  payload: OvertimeDecisionPayload
): {
  success: true;
  data: {
    decision: OvertimeDecision;
    decisionComment: string | null;
    approverId: string | null;
    nextStatus: OvertimeStatus;
  };
} | {
  success: false;
  error: { message: string; issues?: Record<string, string[]> };
} {
  const parsed = overtimeDecisionPayloadSchema.safeParse(payload);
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
  return {
    success: true,
    data: {
      decision: data.decision,
      decisionComment: data.decisionComment?.trim()
        ? data.decisionComment.trim()
        : null,
      approverId: data.approverId?.trim() ? data.approverId.trim() : null,
      nextStatus: statusForOvertimeDecision(data.decision)
    }
  };
}

/** Pending forms may be edited/deleted; terminal statuses are locked. */
export function isOvertimePending(status?: string | null): boolean {
  return (status ?? 'pending') === 'pending';
}

export function computeOvertimeHours(fromAt: Date, toAt: Date): number {
  let ms = toAt.getTime() - fromAt.getTime();
  if (ms < 0) ms += 24 * 60 * 60 * 1000;
  return Math.round((ms / (1000 * 60 * 60)) * 100) / 100;
}

export function formatOvertimeDateTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return format(date, 'yyyy-MM-dd HH:mm:ss');
}

export async function resolveApproverName(
  approverId?: string | null
): Promise<string | null> {
  if (!approverId) return null;
  const user = await authPrisma.user.findUnique({
    where: { id: approverId },
    select: { id: true, name: true }
  });
  return user?.name ?? null;
}

export function staffRosterSnapshot(staff: {
  employmentDetails?: {
    employment?: { roster?: string | null } | null;
  } | null;
}): string {
  return staff.employmentDetails?.employment?.roster?.trim() || '';
}

export function staffDepartmentSnapshot(staff: {
  employmentDetails?: {
    employment?: { department?: string | null } | null;
  } | null;
}): string {
  return staff.employmentDetails?.employment?.department?.trim() || '';
}

export async function getOvertimeApproverOptions(): Promise<{
  success: boolean;
  data?: OvertimeApproverOption[];
  message?: string;
  error?: { message?: string };
}> {
  try {
    const take =
      Number.parseInt(process.env.DEFAULT_PAGE_SIZE ?? '100', 10) || 100;

    const users = await authPrisma.user.findMany({
      where: { status: 1 },
      orderBy: { name: 'asc' },
      take: Math.min(Math.max(take, 50), 300),
      select: {
        id: true,
        name: true,
        userType: true,
        userGroup: { select: { permissions: true } }
      }
    });

    const options = users
      .filter((user) => {
        if (user.userType === userTypes.admin) return true;
        const permissions = user.userGroup?.permissions as Permissions | null;
        return (
          hasPermission(permissions, 'overtime-requests', 'edit') ||
          hasPermission(permissions, 'overtime-requests', 'view')
        );
      })
      .map((user) => ({ id: user.id, name: user.name }));

    return {
      success: true,
      data: options,
      message: 'Approver options fetched'
    };
  } catch (error: any) {
    console.error('getOvertimeApproverOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to fetch approver options' }
    };
  }
}

export async function getOvertimeFormOptions(): Promise<{
  success: boolean;
  data?: {
    staff: Array<{ id: string; name: string; code: string }>;
    approvers: OvertimeApproverOption[];
  };
  error?: { message?: string };
}> {
  try {
    const [staffResult, approverResult] = await Promise.all([
      getStaffOptions(),
      getOvertimeApproverOptions()
    ]);

    return {
      success: true,
      data: {
        staff: staffResult.data ?? [],
        approvers: approverResult.data ?? []
      }
    };
  } catch (error: any) {
    console.error('getOvertimeFormOptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load overtime form options' }
    };
  }
}
