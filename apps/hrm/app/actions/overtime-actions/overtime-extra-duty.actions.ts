'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import { getOvertimeFormOptions } from '@/services/overtime-services/overtime-shared';
import {
  createExtraDutyRecord,
  decideExtraDutyRecord,
  deleteExtraDutyRecord,
  getExtraDutyRecords,
  getExtraDutyRecordsForExport,
  updateExtraDutyRecord
} from '@/services/overtime-services/overtime-extra-duty.service';
import type {
  ExtraDutyPayload,
  GetExtraDutyParams,
  OvertimeDecisionPayload
} from '@/types/overtime';
import { ROSTER_OT_REVIEW_ROUTES } from '@/types/overtime';

const EXTRA_DUTY_PATH = ROSTER_OT_REVIEW_ROUTES.extra_duty;

function stripClientHours<T extends Record<string, unknown>>(data: T): T {
  const payload = { ...data };
  delete (payload as { hours?: unknown }).hours;
  delete (payload as { id?: unknown }).id;
  delete (payload as { formNumber?: unknown }).formNumber;
  delete (payload as { status?: unknown }).status;
  return payload;
}

export async function getExtraDutyRecordsAction(params: GetExtraDutyParams) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getExtraDutyRecords({
      page: params.page ?? process.env.DEFAULT_PAGE ?? '0',
      limit: params.limit ?? process.env.DEFAULT_PER_PAGE ?? '10',
      staffId: params.staffId,
      approverId: params.approverId,
      fromDate: params.fromDate,
      toDate: params.toDate,
      status: params.status
    });
    if (!result.success) {
      throw new Error(
        result.error?.message ?? 'Error getting data. Please try again later'
      );
    }
    return {
      isError: false,
      data: {
        data: result.data?.records ?? [],
        totalRecords: result.data?.totalRecords ?? 0
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('getExtraDutyRecordsAction error', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting data. Please try again later'
      }
    };
  }
}

export async function getExtraDutyFormOptionsAction() {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getOvertimeFormOptions();
    return {
      isError: false,
      data: {
        staff: result.data?.staff ?? [],
        approvers: result.data?.approvers ?? []
      },
      errors: {}
    };
  } catch (error: any) {
    console.error('getExtraDutyFormOptionsAction error:', error);
    return {
      isError: true,
      data: { staff: [], approvers: [] },
      errors: { message: error.message ?? 'Failed to load form options' }
    };
  }
}

export async function getExtraDutyExport(
  params: Omit<GetExtraDutyParams, 'page' | 'limit'>
) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getExtraDutyRecordsForExport(params);
    return {
      success: true as const,
      data: result.data,
      message: result.totalRecords
        ? undefined
        : 'No extra duty OT records found'
    };
  } catch (error: any) {
    return {
      success: false as const,
      data: [],
      message: error.message ?? 'No extra duty OT records found'
    };
  }
}

export async function createExtraDutyAction(data: ExtraDutyPayload) {
  await requirePermission('overtime-requests', 'add');
  try {
    const payload = stripClientHours({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await createExtraDutyRecord(
      payload as unknown as ExtraDutyPayload,
      auditUser
    );
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to create extra duty OT form',
          ...(result.error?.issues ?? {})
        }
      };
    }
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.extra-duty.created',
        entityType: 'OvertimeExtraDuty',
        entityId: result.data?.id,
        importance: 'medium'
      });
    }
    revalidatePath(EXTRA_DUTY_PATH);
    return {
      isError: false,
      data: { saved: true, id: result.data?.id },
      errors: {}
    };
  } catch (error: any) {
    console.error('createExtraDutyAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function updateExtraDutyAction(id: string, data: ExtraDutyPayload) {
  await requirePermission('overtime-requests', 'edit');
  try {
    const payload = stripClientHours({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await updateExtraDutyRecord(
      id,
      payload as unknown as ExtraDutyPayload,
      auditUser
    );
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to update extra duty OT form',
          ...(result.error?.issues ?? {})
        }
      };
    }
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.extra-duty.updated',
        entityType: 'OvertimeExtraDuty',
        entityId: id,
        importance: 'medium'
      });
    }
    revalidatePath(EXTRA_DUTY_PATH);
    return { isError: false, data: { saved: true, id }, errors: {} };
  } catch (error: any) {
    console.error('updateExtraDutyAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function deleteExtraDutyAction(id: string) {
  await requirePermission('overtime-requests', 'delete');
  try {
    const result = await deleteExtraDutyRecord(id);
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to delete extra duty OT form'
        }
      };
    }
    const auditUser = await getAuditUser();
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.extra-duty.deleted',
        entityType: 'OvertimeExtraDuty',
        entityId: id,
        importance: 'medium'
      });
    }
    revalidatePath(EXTRA_DUTY_PATH);
    return { isError: false, data: { deleted: true }, errors: {} };
  } catch (error: any) {
    console.error('deleteExtraDutyAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function decideExtraDutyAction(
  id: string,
  payload: OvertimeDecisionPayload
) {
  await requirePermission('overtime-requests', 'edit');
  try {
    const auditUser = await getAuditUser();
    const result = await decideExtraDutyRecord(id, payload, auditUser);
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to update overtime decision',
          ...(result.error?.issues ?? {})
        }
      };
    }
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: `overtime.extra-duty.${payload.decision}`,
        entityType: 'OvertimeExtraDuty',
        entityId: id,
        importance: 'medium'
      });
    }
    revalidatePath(EXTRA_DUTY_PATH);
    revalidatePath(ROSTER_OT_REVIEW_ROUTES.hub);
    return { isError: false, data: { saved: true }, errors: {} };
  } catch (error: any) {
    console.error('decideExtraDutyAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}
