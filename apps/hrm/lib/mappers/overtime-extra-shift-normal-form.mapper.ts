import {
  dateTimePartsToDate,
  type DateTimeParts
} from '@/components/custom/custom-datetime-parts';
import type { ExtraShiftNormalPayload } from '@/types/overtime';

export type ExtraShiftNormalFormValueInput = {
  staffId: string;
  shiftDate: Date | null;
  fromParts: DateTimeParts;
  toParts: DateTimeParts;
  approverId: string;
  approvedDate: Date | null;
  comment: string;
  rosterAllocationId?: string;
  shiftTypeId?: string;
  shiftTypeLabel?: string;
  shiftStart?: string;
  shiftEnd?: string;
};

export function extraShiftNormalFormValuesToPayload(
  values: ExtraShiftNormalFormValueInput,
  extras?: {
    rosterAllocationId?: string | null;
    shiftTypeId?: string | null;
    shiftTypeLabel?: string | null;
    shiftStart?: string | null;
    shiftEnd?: string | null;
  }
): ExtraShiftNormalPayload | { error: string } {
  if (!values.shiftDate) {
    return { error: 'Shift date is required' };
  }

  const fromAt = dateTimePartsToDate(values.fromParts);
  const toAt = dateTimePartsToDate(values.toParts);
  if (!fromAt || !toAt) {
    return { error: 'From and To times must be complete dates' };
  }

  return {
    staffId: values.staffId,
    shiftDate: values.shiftDate,
    rosterAllocationId:
      extras?.rosterAllocationId ?? values.rosterAllocationId ?? null,
    shiftTypeId: extras?.shiftTypeId ?? values.shiftTypeId ?? null,
    shiftTypeLabel: extras?.shiftTypeLabel ?? values.shiftTypeLabel ?? null,
    shiftStart: extras?.shiftStart ?? values.shiftStart ?? null,
    shiftEnd: extras?.shiftEnd ?? values.shiftEnd ?? null,
    fromAt,
    toAt,
    approverId: values.approverId || null,
    approvedDate: values.approvedDate ?? null,
    comment: values.comment?.trim() ? values.comment.trim() : null
  };
}
