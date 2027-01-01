import type {
  UnitFormValues,
  UnitPayload,
  UnitServiceRecord,
  UnitUiRecord
} from '@/types/unit';
import { emptyUnitFormValues } from '@/types/unit';

export { emptyUnitFormValues };

export function unitRecordToFormValues(record: UnitUiRecord): UnitFormValues {
  return {
    name: record.name,
    description: record.description,
    departmentId: record.departmentId,
    status: String(record.status)
  };
}

export function formValuesToUnitPayload(values: UnitFormValues): UnitPayload {
  return {
    name: values.name.trim(),
    description: values.description.trim(),
    departmentId: values.departmentId.trim(),
    status: Number.parseInt(values.status, 10)
  };
}

export function mapUnitToUiRecord(record: UnitServiceRecord): UnitUiRecord {
  return {
    id: record.id,
    name: record.name,
    code: record.code,
    description: record.description,
    departmentId: record.departmentId,
    departmentName: record.departmentName,
    departmentLabel: record.departmentLabel,
    institutionId: record.institutionId,
    institutionName: record.institutionName,
    institutionCode: record.institutionCode,
    status: record.status as 0 | 1,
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
