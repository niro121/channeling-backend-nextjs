'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import { getOvertimeFormOptions } from '@/services/overtime-services/overtime-shared';
import {
  createDayOffPhRecord,
  decideDayOffPhRecord,
  deleteDayOffPhRecord,
  getDayOffPhRecords,
  getDayOffPhRecordsForExport,
  updateDayOffPhRecord
} from '@/services/overtime-services/overtime-day-off-ph.service';
import type {
  DayOffPhPayload,
  GetDayOffPhParams,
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

export async function getDayOffPhRecordsAction(params: GetDayOffPhParams) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getDayOffPhRecords({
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
    console.error('getDayOffPhRecordsAction error', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting data. Please try again later'
      }
    };
  }
}

export async function getDayOffPhFormOptionsAction() {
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
    console.error('getDayOffPhFormOptionsAction error:', error);
    return {
      isError: true,
      data: { staff: [], approvers: [] },
      errors: {
        message: error.message ?? 'Failed to load form options'
      }
    };
  }
}

export async function createDayOffPhAction(data: DayOffPhPayload) {
  await requirePermission('overtime-requests', 'add');
  try {
    const payload = stripAuditFields({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await createDayOffPhRecord(
      payload as unknown as DayOffPhPayload,
      auditUser
    );

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to create Day Off / PH form',
          ...(result.error?.issues ?? {})
        }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.day-off-ph.created',
        entityType: 'OvertimeDayOffPh',
        entityId: result.data?.id,
        importance: 'medium'
      });
    }

    revalidatePath('/overtime-day-off-ph-shift');
    revalidatePath('/overtime-requests');
    return {
      isError: false,
      data: { saved: true, id: result.data?.id },
      errors: {}
    };
  } catch (error: any) {
    console.error('createDayOffPhAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function updateDayOffPhAction(
  id: string,
  data: DayOffPhPayload
) {
  await requirePermission('overtime-requests', 'edit');
  try {
    const payload = stripAuditFields({ ...data } as Record<string, unknown>);
    const auditUser = await getAuditUser();
    const result = await updateDayOffPhRecord(
      id,
      payload as unknown as DayOffPhPayload,
      auditUser
    );

    if (!result.success) {
      return {
        isError: true,
        data: null,
        errors: {
          message: result.error?.message ?? 'Failed to update Day Off / PH form',
          ...(result.error?.issues ?? {})
        }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.day-off-ph.updated',
        entityType: 'OvertimeDayOffPh',
        entityId: id,
        importance: 'medium'
      });
    }

    revalidatePath('/overtime-day-off-ph-shift');
    revalidatePath('/overtime-requests');
    return {
      isError: false,
      data: { saved: true, id },
      errors: {}
    };
  } catch (error: any) {
    console.error('updateDayOffPhAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Something went wrong. Please try again later'
      }
    };
  }
}

export async function deleteDayOffPhAction(
  id: string,
  deleteComment?: string
) {
  await requirePermission('overtime-requests', 'delete');
  try {
    const auditUser = await getAuditUser();
    const result = await deleteDayOffPhRecord(id);
    if (!result.success) {
      throw new Error(
        result.error?.message ?? 'Error deleting data. Please try again later'
      );
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'overtime.day-off-ph.deleted',
        entityType: 'OvertimeDayOffPh',
        entityId: id,
        metadata: deleteComment?.trim()
          ? { deleteComment: deleteComment.trim() }
          : undefined,
        importance: 'high'
      });
    }

    revalidatePath('/overtime-day-off-ph-shift');
    revalidatePath('/overtime-requests');
    return { isError: false, data: {}, errors: {} };
  } catch (error: any) {
    console.error('deleteDayOffPhAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error deleting data. Please try again later'
      }
    };
  }
}

export async function getDayOffPhExport(
  params: Omit<GetDayOffPhParams, 'page' | 'limit'>
) {
  await requirePermission('overtime-requests', 'view');

  try {
    const response = await getDayOffPhRecordsForExport(params);

    if (!response.data?.length) {
      return {
        success: false,
        message: 'No Day Off / PH shift records found',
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
    console.error('getDayOffPhExport error', error);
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

export async function decideDayOffPhAction(
  id: string,
  payload: OvertimeDecisionPayload
) {
  await requirePermission('overtime-requests', 'edit');

  try {
    const auditUser = await getAuditUser();
    const result = await decideDayOffPhRecord(id, payload, auditUser);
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
        action: `overtime.day-off-ph.${payload.decision}`,
        entityType: 'OvertimeDayOffPh',
        entityId: id,
        metadata: {
          decision: payload.decision,
          decisionComment: payload.decisionComment ?? null
        },
        importance: 'high'
      });
    }

    revalidatePath('/overtime-day-off-ph-shift');
    revalidatePath('/overtime-requests');
    return { isError: false, data: result.data, errors: {} };
  } catch (error: unknown) {
    console.error('decideDayOffPhAction error:', error);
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
