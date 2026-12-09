import {
  dateTimePartsToDate,
  type DateTimeParts
} from '@/components/custom/custom-datetime-parts';
import type { DayOffPhPayload, DayOffPhType } from '@/types/overtime';

export type DayOffPhFormValueInput = {
  staffId: string;
  shiftDate: Date | null;
  shiftType: DayOffPhType | '';
  fromParts: DateTimeParts;
  toParts: DateTimeParts;
  approverId: string;
  approvedDate: Date | null;
  comment?: string;
  rosterAllocationId?: string;
  holidayId?: string;
  shiftStart?: string;
  shiftEnd?: string;
};

export function dayOffPhFormValuesToPayload(
  values: DayOffPhFormValueInput,
  extras?: {
    rosterAllocationId?: string | null;
    holidayId?: string | null;
    shiftStart?: string | null;
    shiftEnd?: string | null;
  }
): DayOffPhPayload | { error: string } {
  if (!values.shiftDate) {
    return { error: 'Shift date is required' };
  }

  if (values.shiftType !== 'DO' && values.shiftType !== 'PH') {
    return { error: 'Type must be DO or PH' };
  }

  const fromAt = dateTimePartsToDate(values.fromParts);
  const toAt = dateTimePartsToDate(values.toParts);
  if (!fromAt || !toAt) {
    return { error: 'From and To times must be complete dates' };
  }

  return {
    staffId: values.staffId,
    shiftDate: values.shiftDate,
    shiftType: values.shiftType,
    rosterAllocationId:
      extras?.rosterAllocationId ?? values.rosterAllocationId ?? null,
    holidayId: extras?.holidayId ?? values.holidayId ?? null,
    shiftStart: extras?.shiftStart ?? values.shiftStart ?? null,
    shiftEnd: extras?.shiftEnd ?? values.shiftEnd ?? null,
    fromAt,
    toAt,
    approverId: values.approverId || null,
    approvedDate: values.approvedDate ?? null,
    comment: values.comment?.trim() ? values.comment.trim() : null
  };
}
