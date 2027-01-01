'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import { getOvertimeFormOptions } from '@/services/overtime-services/overtime-shared';
import {
  createNightOtRecord,
  decideNightOtRecord,
  deleteNightOtRecord,
  getNightOtRecords,
  getNightOtRecordsForExport,
  updateNightOtRecord
} from '@/services/overtime-services/overtime-night.service';
import type {
  GetNightOtParams,
  NightOtPayload,
  OvertimeDecisionPayload
} from '@/types/overtime';
import { ROSTER_OT_REVIEW_ROUTES } from '@/types/overtime';

const NIGHT_OT_PATH = ROSTER_OT_REVIEW_ROUTES.night_ot;

function stripClientHours<T extends Record<string, unknown>>(data: T): T {
  const payload = { ...data };
  delete (payload as { hours?: unknown }).hours;
  delete (payload as { id?: unknown }).id;
  delete (payload as { formNumber?: unknown }).formNumber;
  delete (payload as { status?: unknown }).status;
  return payload;
}

export async function getNightOtRecordsAction(params: GetNightOtParams) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getNightOtRecords({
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
    console.error('getNightOtRecordsAction error', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting data. Please try again later'
      }
    };
  }
}

export async function getNightOtFormOptionsAction() {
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
    console.error('getNightOtFormOptionsAction error:', error);
    return {
      isError: true,
      data: { staff: [], approvers: [] },
      errors: { message: error.message ?? 'Failed to load form options' }
    };
  }
}

export async function getNightOtExport(
  params: Omit<GetNightOtParams, 'page' | 'limit'>
) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getNightOtRecordsForExport(params);
    return {
      success: true as const,
      data: result.data,
      message: result.totalRecords ? undefined : 'No night OT records found'
    };
  } catch (error: any) {
    return {
      success: false as const,
      data: [],
      message: error.message ?? 'No night OT records found'
    };
  }
}

export async function createNightOtAction(data: NightOtPayload) {
  await requirePermission('overtime-requests', 'add');
  try {
    const payload = stripClientHours({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await createNightOtRecord(
      payload as unknown as NightOtPayload,
      auditUser
    );
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to create night OT form',
          ...(result.error?.issues ?? {})
        }
      };
    }
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.night.created',
        entityType: 'OvertimeNight',
        entityId: result.data?.id,
        importance: 'medium'
      });
    }
    revalidatePath(NIGHT_OT_PATH);
    return {
      isError: false,
      data: { saved: true, id: result.data?.id },
      errors: {}
    };
  } catch (error: any) {
    console.error('createNightOtAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function updateNightOtAction(id: string, data: NightOtPayload) {
  await requirePermission('overtime-requests', 'edit');
  try {
    const payload = stripClientHours({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await updateNightOtRecord(
      id,
      payload as unknown as NightOtPayload,
      auditUser
    );
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to update night OT form',
          ...(result.error?.issues ?? {})
        }
      };
    }
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.night.updated',
        entityType: 'OvertimeNight',
        entityId: id,
        importance: 'medium'
      });
    }
    revalidatePath(NIGHT_OT_PATH);
    return { isError: false, data: { saved: true, id }, errors: {} };
  } catch (error: any) {
    console.error('updateNightOtAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function deleteNightOtAction(id: string) {
  await requirePermission('overtime-requests', 'delete');
  try {
    const result = await deleteNightOtRecord(id);
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to delete night OT form'
        }
      };
    }
    const auditUser = await getAuditUser();
    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.night.deleted',
        entityType: 'OvertimeNight',
        entityId: id,
        importance: 'medium'
      });
    }
    revalidatePath(NIGHT_OT_PATH);
    return { isError: false, data: { deleted: true }, errors: {} };
  } catch (error: any) {
    console.error('deleteNightOtAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function decideNightOtAction(
  id: string,
  payload: OvertimeDecisionPayload
) {
  await requirePermission('overtime-requests', 'edit');
  try {
    const auditUser = await getAuditUser();
    const result = await decideNightOtRecord(id, payload, auditUser);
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
        action: `overtime.night.${payload.decision}`,
        entityType: 'OvertimeNight',
        entityId: id,
        importance: 'medium'
      });
    }
    revalidatePath(NIGHT_OT_PATH);
    revalidatePath(ROSTER_OT_REVIEW_ROUTES.hub);
    return { isError: false, data: { saved: true }, errors: {} };
  } catch (error: any) {
    console.error('decideNightOtAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}
