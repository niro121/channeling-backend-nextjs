'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import { getOvertimeFormOptions } from '@/services/overtime-services/overtime-shared';
import {
  createOvernightOtRecord,
  decideOvernightOtRecord,
  deleteOvernightOtRecord,
  getOvernightOtRecords,
  getOvernightOtRecordsForExport,
  updateOvernightOtRecord
} from '@/services/overtime-services/overtime-overnight.service';
import type {
  GetOvernightOtParams,
  OvernightOtPayload,
  OvertimeDecisionPayload
} from '@/types/overtime';
import { ROSTER_OT_REVIEW_ROUTES } from '@/types/overtime';

const OVERNIGHT_OT_PATH = ROSTER_OT_REVIEW_ROUTES.overnight_ot;

function stripClientHours<T extends Record<string, unknown>>(data: T): T {
  const payload = { ...data };
  delete (payload as { hours?: unknown }).hours;
  delete (payload as { id?: unknown }).id;
  delete (payload as { formNumber?: unknown }).formNumber;
  delete (payload as { status?: unknown }).status;
  return payload;
}

export async function getOvernightOtRecordsAction(params: GetOvernightOtParams) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getOvernightOtRecords({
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
    console.error('getOvernightOtRecordsAction error', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting data. Please try again later'
      }
    };
  }
}

export async function getOvernightOtFormOptionsAction() {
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
    console.error('getOvernightOtFormOptionsAction error:', error);
    return {
      isError: true,
      data: { staff: [], approvers: [] },
      errors: { message: error.message ?? 'Failed to load form options' }
    };
  }
}

export async function getOvernightOtExport(
  params: Omit<GetOvernightOtParams, 'page' | 'limit'>
) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getOvernightOtRecordsForExport(params);
    return {
      success: true as const,
      data: result.data,
      message: result.totalRecords ? undefined : 'No overnight OT records found'
    };
  } catch (error: any) {
    return {
      success: false as const,
      data: [],
      message: error.message ?? 'No overnight OT records found'
    };
  }
}

export async function createOvernightOtAction(data: OvernightOtPayload) {
  await requirePermission('overtime-requests', 'add');
  try {
    const payload = stripClientHours({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await createOvernightOtRecord(
      payload as unknown as OvernightOtPayload,
      auditUser
    );
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to create overnight OT form',
          ...(result.error?.issues ?? {})
        }
      };
    }
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.overnight.created',
        entityType: 'OvertimeOvernight',
        entityId: result.data?.id,
        importance: 'medium'
      });
    }
    revalidatePath(OVERNIGHT_OT_PATH);
    return {
      isError: false,
      data: { saved: true, id: result.data?.id },
      errors: {}
    };
  } catch (error: any) {
    console.error('createOvernightOtAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function updateOvernightOtAction(id: string, data: OvernightOtPayload) {
  await requirePermission('overtime-requests', 'edit');
  try {
    const payload = stripClientHours({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await updateOvernightOtRecord(
      id,
      payload as unknown as OvernightOtPayload,
      auditUser
    );
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to update overnight OT form',
          ...(result.error?.issues ?? {})
        }
      };
    }
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.overnight.updated',
        entityType: 'OvertimeOvernight',
        entityId: id,
        importance: 'medium'
      });
    }
    revalidatePath(OVERNIGHT_OT_PATH);
    return { isError: false, data: { saved: true, id }, errors: {} };
  } catch (error: any) {
    console.error('updateOvernightOtAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function deleteOvernightOtAction(id: string) {
  await requirePermission('overtime-requests', 'delete');
  try {
    const result = await deleteOvernightOtRecord(id);
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to delete overnight OT form'
        }
      };
    }
    const auditUser = await getAuditUser();
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.overnight.deleted',
        entityType: 'OvertimeOvernight',
        entityId: id,
        importance: 'medium'
      });
    }
    revalidatePath(OVERNIGHT_OT_PATH);
    return { isError: false, data: { deleted: true }, errors: {} };
  } catch (error: any) {
    console.error('deleteOvernightOtAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function decideOvernightOtAction(
  id: string,
  payload: OvertimeDecisionPayload
) {
  await requirePermission('overtime-requests', 'edit');
  try {
    const auditUser = await getAuditUser();
    const result = await decideOvernightOtRecord(id, payload, auditUser);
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
        action: `overtime.overnight.${payload.decision}`,
        entityType: 'OvertimeOvernight',
        entityId: id,
        importance: 'medium'
      });
    }
    revalidatePath(OVERNIGHT_OT_PATH);
    revalidatePath(ROSTER_OT_REVIEW_ROUTES.hub);
    return { isError: false, data: { saved: true }, errors: {} };
  } catch (error: any) {
    console.error('decideOvernightOtAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}
