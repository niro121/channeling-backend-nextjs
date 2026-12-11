import type {
  ManageRosterFormValues,
  ManageRosterServiceRecord,
  ManageRosterUiRecord
} from '@/types/manage-roster';

export function emptyManageRosterFormValues(): ManageRosterFormValues {
  return {
    name: '',
    code: '',
    departmentId: '',
    shiftsPerPersonPerDay: '1'
  };
}

export function manageRosterRecordToFormValues(
  record: ManageRosterUiRecord
): ManageRosterFormValues {
  return {
    name: record.name,
    code: record.code,
    departmentId: record.departmentId,
    shiftsPerPersonPerDay: String(record.shiftsPerPersonPerDay)
  };
}

export function mapManageRosterToUiRecord(
  record: ManageRosterServiceRecord
): ManageRosterUiRecord {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    departmentId: record.departmentId,
    departmentName: record.departmentName,
    institutionId: record.institutionId,
    institutionName: record.institutionName,
    institutionCode: record.institutionCode,
    shiftsPerPersonPerDay: record.shiftsPerPersonPerDay,
    assignedStaffCount: record.assignedStaffCount,
    activeShiftCount: record.activeShiftCount,
    inUse: Boolean(record.inUse),
    shiftAssignmentRefCount: record.shiftAssignmentRefCount ?? 0,
    staffMembershipCount: record.staffMembershipCount ?? 0,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    createdByUser: {
      name: record.createdUser?.name ?? '—',
      role: undefined
    },
    updatedByUser: {
      name: record.updatedUser?.name ?? '—',
      role: undefined
    }
  };
}
