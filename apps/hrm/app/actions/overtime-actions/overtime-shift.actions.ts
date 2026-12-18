'use server';

import { requirePermission } from '@/lib/server-permissions';
import { processStaffShiftForOvertime } from '@/services/overtime-services/overtime-process-staff-shift.service';

export async function processStaffShiftAction(input: {
  staffId: string;
  shiftDate: Date | string;
}) {
  try {
    await requirePermission('overtime-requests', 'view');
    const result = await processStaffShiftForOvertime(input);
    if (!result.success || !result.data) {
      return {
        isError: true,
        data: null,
        errors: {
          message:
            result.error?.message ?? 'Failed to process staff shift'
        }
      };
    }
    return {
      isError: false,
      data: result.data,
      errors: {}
    };
  } catch (error: unknown) {
    console.error('processStaffShiftAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message:
          error instanceof Error
            ? error.message
            : 'Failed to process staff shift'
      }
    };
  }
}
