import type {
  StaffCategoryFormValues,
  StaffCategoryServiceRecord,
  StaffCategoryUiRecord
} from '@/types/staff-category';

export function emptyStaffCategoryFormValues(): StaffCategoryFormValues {
  return {
    name: '',
    code: '',
    description: '',
    status: '1'
  };
}

export function mapStaffCategoryToUiRecord(
  record: StaffCategoryServiceRecord
): StaffCategoryUiRecord {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    description: record.description,
    status: record.status,
    inUse: record.inUse,
    staffCount: record.staffCount,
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
