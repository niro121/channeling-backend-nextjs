'use server';

import { revalidatePath } from 'next/cache';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getAuditUser } from '@/lib/audit-user';
import { requirePermission } from '@/lib/server-permissions';
import {
  mapTimeframePolicyChangeToUiRecord,
  mapTimeframePolicyToUiRecord
} from '@/lib/mappers/timeframe-policy-form.mapper';
import {
  getTimeframePolicy,
  listTimeframePolicyChanges,
  previewTimeframePolicyImpact,
  updateTimeframePolicy
} from '@/services/settings-services/timeframe-policy.service';
import type {
  TimeframePolicyChangeUiRecord,
  TimeframePolicyImpactPreview,
  TimeframePolicyPayload,
  TimeframePolicyUiRecord
} from '@/types/timeframe-policy';

export async function getTimeframePolicyAction(): Promise<{
  isError: boolean;
  data: TimeframePolicyUiRecord | null;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('settings', 'view');
    const result = await getTimeframePolicy();
    if (!result.success) {
      throw new Error(
        result.error?.message ?? 'Failed to load timeframe policy'
      );
    }
    return {
      isError: false,
      data: mapTimeframePolicyToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('getTimeframePolicyAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Error getting data. Please try again later'
      }
    };
  }
}

export async function listTimeframePolicyChangesAction(params?: {
  limit?: number;
}): Promise<{
  isError: boolean;
  data: TimeframePolicyChangeUiRecord[];
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('settings', 'view');
    const result = await listTimeframePolicyChanges(params);
    if (!result.success) {
      throw new Error(
        result.error?.message ?? 'Failed to load change history'
      );
    }
    return {
      isError: false,
      data: (result.data ?? []).map(mapTimeframePolicyChangeToUiRecord),
      errors: {}
    };
  } catch (error: any) {
    console.error('listTimeframePolicyChangesAction error:', error);
    return {
      isError: true,
      data: [],
      errors: {
        message: error.message ?? 'Error loading change history'
      }
    };
  }
}

export async function previewTimeframePolicyImpactAction(input: {
  rosterDayStartMinutes: number;
}): Promise<{
  isError: boolean;
  data: TimeframePolicyImpactPreview | null;
  errors: Record<string, unknown>;
}> {
  try {
    await requirePermission('settings', 'view');
    const result = await previewTimeframePolicyImpact(input);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: result.error?.issues
          ? result.error.issues
          : { message: result.error?.message ?? 'Failed to preview impact' }
      };
    }
    return { isError: false, data: result.data, errors: {} };
  } catch (error: any) {
    console.error('previewTimeframePolicyImpactAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Unable to preview impact.'
      }
    };
  }
}

export async function updateTimeframePolicyAction(
  data: TimeframePolicyPayload
): Promise<{
  isError: boolean;
  data: TimeframePolicyUiRecord | null;
  errors: Record<string, unknown>;
}> {
  await requirePermission('settings', 'edit');
  try {
    const auditUser = await getAuditUser();
    const result = await updateTimeframePolicy(data, auditUser);

    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: result.error?.issues
          ? result.error.issues
          : { message: result.error?.message ?? 'Failed to save policy' }
      };
    }

    if (auditUser?.id) {
      logActivityNonBlocking({
        userId: auditUser.id,
        action: 'timeframe-policy.updated',
        entityType: 'HrmTimeframePolicy',
        entityId: result.data.id,
        metadata: {
          rosterDayStartMinutes: result.data.rosterDayStartMinutes,
          minRestMinutes: result.data.minRestMinutes,
          changeReason: result.data.lastChangeReason
        },
        importance: 'high'
      });
    }

    revalidatePath('/timeframe-policy');
    return {
      isError: false,
      data: mapTimeframePolicyToUiRecord(result.data),
      errors: {}
    };
  } catch (error: any) {
    console.error('updateTimeframePolicyAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error.message ?? 'Unable to save timeframe policy.'
      }
    };
  }
}
