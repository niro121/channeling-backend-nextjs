import { toValidDate } from '@/lib/utils/date';
import type {
  LeaveApplicationFormValues,
  LeaveApplicationPayload,
  LeaveApplicationRecord
} from '@/types/leave';

export function leaveApplicationFormValuesToPayload(
  values: LeaveApplicationFormValues,
  extras?: Partial<
    Pick<
      LeaveApplicationPayload,
      | 'lieuShiftLabel'
      | 'entitleSnapshot'
      | 'utilizedSnapshot'
      | 'balanceSnapshot'
      | 'shifts'
      | 'acknowledgedWarnings'
    >
  >
): LeaveApplicationPayload {
  return {
    staffId: values.staffId,
    leaveTypeId: values.leaveTypeId,
    fromDate: values.fromDate as Date,
    toDate: values.toDate as Date,
    requestedDate: values.requestedDate,
    comment: values.comment?.trim() ? values.comment.trim() : null,
    outWithCancel: Boolean(values.outWithCancel),
    lieuShiftId: values.lieuShiftId || null,
    lieuShiftLabel: extras?.lieuShiftLabel ?? null,
    entitleSnapshot: extras?.entitleSnapshot ?? null,
    utilizedSnapshot: extras?.utilizedSnapshot ?? null,
    balanceSnapshot: extras?.balanceSnapshot ?? null,
    shifts: extras?.shifts,
    ...(extras?.acknowledgedWarnings
      ? { acknowledgedWarnings: true }
      : {})
  };
}

export function leaveApplicationRecordToFormValues(
  record: LeaveApplicationRecord
): LeaveApplicationFormValues {
  return {
    formNumber: record.formNumber ?? '',
    staffId: record.staffId,
    leaveTypeId: record.leaveTypeId,
    // List API returns display strings (dd/MM/yyyy); parse those safely.
    fromDate: toValidDate(record.fromDate),
    toDate: toValidDate(record.toDate),
    requestedDate: toValidDate(record.requestedDate),
    approverId: record.approverId ?? '',
    approvedDate: toValidDate(record.approvedAt),
    lieuShiftId: record.lieuShiftId ?? '',
    comment: record.comment ?? '',
    outWithCancel: Boolean(record.outWithCancel)
  };
}
