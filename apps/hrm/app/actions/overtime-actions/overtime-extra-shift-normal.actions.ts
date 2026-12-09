'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import { getOvertimeFormOptions } from '@/services/overtime-services/overtime-shared';
import {
  createExtraShiftNormalRecord,
  decideExtraShiftNormalRecord,
  deleteExtraShiftNormalRecord,
  getExtraShiftNormalRecords,
  getExtraShiftNormalRecordsForExport,
  updateExtraShiftNormalRecord
} from '@/services/overtime-services/overtime-extra-shift-normal.service';
import type {
  ExtraShiftNormalPayload,
  GetExtraShiftNormalParams,
  OvertimeDecisionPayload
} from '@/types/overtime';

function stripAuditFields<T extends Record<string, unknown>>(data: T): T {
  const payload = { ...data };
  delete (payload as any).id;
  delete (payload as any).formNumber;
  delete (payload as any).createdAt;
  delete (payload as any).updatedAt;
  delete (payload as any).createdBy;
  delete (payload as any).updatedBy;
  delete (payload as any).createdUser;
  delete (payload as any).updatedUser;
  delete (payload as any).status;
  delete (payload as any).approvedAt;
  delete (payload as any).approverName;
  delete (payload as any).hours;
  return payload;
}

export async function getExtraShiftNormalRecordsAction(
  params: GetExtraShiftNormalParams
) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getExtraShiftNormalRecords({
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
    console.error('getExtraShiftNormalRecordsAction error', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting data. Please try again later'
      }
    };
  }
}

export async function getExtraShiftNormalFormOptionsAction() {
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
    console.error('getExtraShiftNormalFormOptionsAction error:', error);
    return {
      isError: true,
      data: { staff: [], approvers: [] },
      errors: {
        message: error.message ?? 'Failed to load form options'
      }
    };
  }
}

export async function createExtraShiftNormalAction(
  data: ExtraShiftNormalPayload
) {
  await requirePermission('overtime-requests', 'add');
  try {
    const payload = stripAuditFields({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await createExtraShiftNormalRecord(
      payload as unknown as ExtraShiftNormalPayload,
      auditUser
    );

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message:
            result.error?.message ?? 'Failed to create extra shift form',
          ...(result.error?.issues ?? {})
        }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.extra-shift-normal.created',
        entityType: 'OvertimeExtraShiftNormal',
        entityId: result.data?.id,
        importance: 'medium'
      });
    }

    revalidatePath('/overtime-extra-shift-normal');
    revalidatePath('/overtime-requests');
    return {
      isError: false,
      data: { saved: true, id: result.data?.id },
      errors: {}
    };
  } catch (error: any) {
    console.error('createExtraShiftNormalAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function updateExtraShiftNormalAction(
  id: string,
  data: ExtraShiftNormalPayload
) {
  await requirePermission('overtime-requests', 'edit');
  try {
    const payload = stripAuditFields({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await updateExtraShiftNormalRecord(
      id,
      payload as unknown as ExtraShiftNormalPayload,
      auditUser
    );

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message:
            result.error?.message ?? 'Failed to update extra shift form',
          ...(result.error?.issues ?? {})
        }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.extra-shift-normal.updated',
        entityType: 'OvertimeExtraShiftNormal',
        entityId: id,
        importance: 'medium'
      });
    }

    revalidatePath('/overtime-extra-shift-normal');
    revalidatePath('/overtime-requests');
    return {
      isError: false,
      data: { saved: true, id },
      errors: {}
    };
  } catch (error: any) {
    console.error('updateExtraShiftNormalAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function deleteExtraShiftNormalAction(
  id: string,
  deleteComment?: string
) {
  await requirePermission('overtime-requests', 'delete');
  try {
    const auditUser = await getAuditUser();
    const result = await deleteExtraShiftNormalRecord(id);
    if (!result.success) {
      throw new Error(
        result.error?.message ?? 'Error deleting data. Please try again later'
      );
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.extra-shift-normal.deleted',
        entityType: 'OvertimeExtraShiftNormal',
        entityId: id,
        metadata: deleteComment?.trim()
          ? { deleteComment: deleteComment.trim() }
          : undefined,
        importance: 'high'
      });
    }

    revalidatePath('/overtime-extra-shift-normal');
    revalidatePath('/overtime-requests');
    return { isError: false, data: {}, errors: {} };
  } catch (error: any) {
    console.error('deleteExtraShiftNormalAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error deleting data. Please try again later'
      }
    };
  }
}

export async function getExtraShiftNormalExport(
  params: Omit<GetExtraShiftNormalParams, 'page' | 'limit'>
) {
  await requirePermission('overtime-requests', 'view');

  try {
    const response = await getExtraShiftNormalRecordsForExport(params);

    if (!response.data?.length) {
      return {
        success: false,
        message: 'No extra shift records found',
        data: [],
        totalRecords: 0
      };
    }

    return {
      success: true,
      data: response.data,
      totalRecords: response.totalRecords
    };
  } catch (error: unknown) {
    console.error('getExtraShiftNormalExport error', error);
    return {
      success: false,
      message:
        error instanceof Error
          ? error.message
          : 'Error getting data. Please try again later',
      data: [],
      totalRecords: 0
    };
  }
}

export async function decideExtraShiftNormalAction(
  id: string,
  payload: OvertimeDecisionPayload
) {
  await requirePermission('overtime-requests', 'edit');

  try {
    const auditUser = await getAuditUser();
    const result = await decideExtraShiftNormalRecord(id, payload, auditUser);
    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message:
            result.error?.message ?? 'Failed to update overtime decision',
          ...(result.error?.issues ?? {})
        }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: `overtime.extra-shift-normal.${payload.decision}`,
        entityType: 'OvertimeExtraShiftNormal',
        entityId: id,
        metadata: {
          decision: payload.decision,
          decisionComment: payload.decisionComment ?? null
        },
        importance: 'high'
      });
    }

    revalidatePath('/overtime-extra-shift-normal');
    revalidatePath('/overtime-requests');
    return { isError: false, data: result.data, errors: {} };
  } catch (error: unknown) {
    console.error('decideExtraShiftNormalAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message:
          error instanceof Error
            ? error.message
            : 'Failed to update overtime decision'
      }
    };
  }
}
