'use server';

import { requirePermission } from '@/lib/server-permissions';
import {
  getOvertimeHubItems,
  getOvertimeHubSummary
} from '@/services/overtime-services/overtime-hub.service';
import type { GetOvertimeHubParams } from '@/types/overtime';

export async function getOvertimeHubItemsAction(params: GetOvertimeHubParams = {}) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getOvertimeHubItems({
      status: params.status ?? 'pending',
      page: params.page ?? process.env.DEFAULT_PAGE ?? '0',
      limit: params.limit ?? process.env.DEFAULT_PAGE_SIZE ?? '100'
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
  } catch (error: unknown) {
    console.error('getOvertimeHubItemsAction error', error);
    return {
      isError: true,
      data: null,
      errors: {
        message:
          error instanceof Error
            ? error.message
            : 'Error getting data. Please try again later'
      }
    };
  }
}

export async function getOvertimeHubSummaryAction() {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await getOvertimeHubSummary();
    if (!result.success || !result.data) {
      throw new Error(
        result.error?.message ?? 'Failed to load overtime summary'
      );
    }
    return {
      isError: false,
      data: result.data,
      errors: {}
    };
  } catch (error: unknown) {
    console.error('getOvertimeHubSummaryAction error', error);
    return {
      isError: true,
      data: {
        pending: 0,
        approvedMonth: 0,
        totalHours: 0,
        costLabel: '—'
      },
      errors: {
        message:
          error instanceof Error
            ? error.message
            : 'Failed to load overtime summary'
      }
    };
  }
}
