import type {
  DesignationFormValues,
  DesignationServiceRecord,
  DesignationUiRecord
} from '@/types/designation';

export function emptyDesignationFormValues(): DesignationFormValues {
  return {
    name: '',
    code: '',
    clinicalType: '',
    description: ''
  };
}

export function designationRecordToFormValues(
  record: DesignationUiRecord
): DesignationFormValues {
  return {
    name: record.name,
    code: record.code,
    clinicalType: record.clinicalType,
    description: record.description
  };
}

export function mapDesignationToUiRecord(
  record: DesignationServiceRecord
): DesignationUiRecord {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    clinicalType: record.clinicalType,
    description: record.description,
    inUse: record.inUse,
    staffCount: record.staffCount,
    vacancyRequestCount: record.vacancyRequestCount,
    jobPostCount: record.jobPostCount,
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
