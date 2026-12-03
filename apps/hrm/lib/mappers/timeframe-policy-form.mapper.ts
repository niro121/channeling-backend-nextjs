import {
  emptyTimeframePolicyUiRecord,
  minutesToHhMm,
  type TimeframePolicyChangeServiceRecord,
  type TimeframePolicyChangeUiRecord,
  type TimeframePolicyFormValues,
  type TimeframePolicyServiceRecord,
  type TimeframePolicyUiRecord
} from '@/types/timeframe-policy';

export function mapTimeframePolicyToUiRecord(
  record: TimeframePolicyServiceRecord | null | undefined
): TimeframePolicyUiRecord {
  if (!record) return emptyTimeframePolicyUiRecord();

  return {
    id: record.id,
    rosterDayStartMinutes: record.rosterDayStartMinutes,
    minRestMinutes: record.minRestMinutes,
    timezone: record.timezone,
    attributionRule: record.attributionRule,
    effectiveFrom: record.effectiveFrom,
    lastChangeReason: record.lastChangeReason,
    createdAt: record.createdAt || null,
    updatedAt: record.updatedAt || null,
    createdByUser: {
      name: record.createdUser?.name ?? '—',
      role: undefined
    },
    updatedByUser: {
      name: record.updatedUser?.name ?? '—',
      role: undefined
    },
    isDefault: false
  };
}

export function mapTimeframePolicyToFormValues(
  record: TimeframePolicyUiRecord
): TimeframePolicyFormValues {
  return {
    rosterDayStartTime: minutesToHhMm(record.rosterDayStartMinutes),
    minRestMinutes: String(record.minRestMinutes),
    effectiveFrom: record.effectiveFrom
      ? record.effectiveFrom.slice(0, 10)
      : '',
    changeReason: ''
  };
}

export function mapTimeframePolicyChangeToUiRecord(
  record: TimeframePolicyChangeServiceRecord
): TimeframePolicyChangeUiRecord {
  return {
    id: record.id,
    before: record.before,
    after: record.after,
    changeReason: record.changeReason,
    createdAt: record.createdAt,
    createdByUser: {
      name: record.createdUser?.name ?? '—',
      role: undefined
    }
  };
}
