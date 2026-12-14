import type {
  StaffSpecialityCategoryFormValues,
  StaffSpecialityCategoryServiceRecord,
  StaffSpecialityCategoryUiRecord
} from '@/types/staff-speciality-category';

export function emptyStaffSpecialityCategoryFormValues(): StaffSpecialityCategoryFormValues {
  return {
    name: '',
    code: '',
    description: '',
    status: '1'
  };
}

export function mapStaffSpecialityCategoryToUiRecord(
  record: StaffSpecialityCategoryServiceRecord
): StaffSpecialityCategoryUiRecord {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    description: record.description,
    status: record.status,
    inUse: record.inUse,
    specialityCount: record.specialityCount,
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
