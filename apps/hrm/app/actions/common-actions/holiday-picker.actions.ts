'use server';

import { getAuditUser } from '@/lib/audit-user';
import { listCalendarHolidaysInYear } from '@/services/roster-services/holiday-duty-rule';

export type HolidayPickerDate = {
  dateKey: string;
  name: string;
};

/**
 * Auth-only holiday dates for HRM date-picker highlights.
 * Does not require holiday-calendar admin permission.
 */
export async function getHolidayDatesForPickerAction(year: number): Promise<{
  isError: boolean;
  data: HolidayPickerDate[] | null;
  errors: Record<string, unknown>;
}> {
  try {
    const user = await getAuditUser();
    if (!user?.id) {
      return {
        isError: true,
        data: null,
        errors: { message: 'Unauthorized' }
      };
    }

    const data = await listCalendarHolidaysInYear(year);
    return { isError: false, data, errors: {} };
  } catch (error: any) {
    console.error('getHolidayDatesForPickerAction error:', error);
    return {
      isError: true,
      data: null,
      errors: {
        message: error?.message ?? 'Failed to load holiday dates'
      }
    };
  }
}
