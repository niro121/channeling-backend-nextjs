import { format, parseISO } from 'date-fns';
import type {
  PublicHolidayBulkShiftPayload,
  PublicHolidayShiftPayload,
  PublicHolidayShiftRecord
} from '@/types/roster';

export type HolidayFormValues = {
  holidayId: string;
  holidayTypeId: string;
  staffId: string;
  shiftId: string;
  dutyDate: Date | null;
  workedHours: string;
  payRate: string;
  holidayAllowance: string;
  useWorkingDepartment: boolean;
  dutyLocationDepartmentId: string;
  dutyZoneId: string;
  dutyRoomId: string;
  status: string;
  grantLieuLeave: boolean;
  sendToPayroll: boolean;
  remarks: string;
};

function parseNumber(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function holidayRecordToFormValues(
  record: PublicHolidayShiftRecord,
  staffWorkingDepartmentId?: string
): HolidayFormValues {
  const workingDept = staffWorkingDepartmentId?.trim() || '';
  const useWorkingDepartment = workingDept
    ? record.dutyLocationDepartmentId === workingDept
    : true;

  return {
    holidayId: record.holidayId,
    holidayTypeId: record.holidayTypeId,
    staffId: record.staffId,
    shiftId: record.shiftTypeId,
    dutyDate: record.dutyDate ? parseISO(record.dutyDate.slice(0, 10)) : null,
    workedHours: record.workedHours.toFixed(2),
    payRate: record.payRate,
    holidayAllowance: record.holidayAllowance.toFixed(2).replace(/,/g, ''),
    useWorkingDepartment,
    dutyLocationDepartmentId: record.dutyLocationDepartmentId,
    dutyZoneId: record.dutyZoneId || '',
    dutyRoomId: record.dutyRoomId || '',
    status:
      record.status === 'draft' ? 'pending_approval' : record.status,
    grantLieuLeave: record.lieuLeave,
    sendToPayroll: record.sendToPayroll,
    remarks: record.remarks
  };
}

export function holidayFormValuesToPayload(
  values: HolidayFormValues,
  options?: { acknowledgedWarnings?: boolean }
): PublicHolidayShiftPayload {
  return {
    holidayId: values.holidayId,
    staffId: values.staffId,
    shiftTypeId: values.shiftId,
    workedHours: parseNumber(values.workedHours),
    payRate: values.payRate,
    holidayAllowance: parseNumber(values.holidayAllowance),
    dutyLocationDepartmentId: values.dutyLocationDepartmentId || null,
    dutyZoneId: values.dutyZoneId || null,
    dutyRoomId: values.dutyRoomId || null,
    grantLieuLeave: values.grantLieuLeave,
    sendToPayroll: values.sendToPayroll,
    status: values.status,
    remarks: values.remarks || null,
    ...(options?.acknowledgedWarnings
      ? { acknowledgedWarnings: true }
      : {})
  };
}

export function holidayFormValuesToBulkPayload(
  values: HolidayFormValues,
  staffIds: string[],
  options?: { acknowledgedWarnings?: boolean }
): PublicHolidayBulkShiftPayload {
  const { staffId: _ignored, ...rest } = holidayFormValuesToPayload(
    values,
    options
  );
  return {
    ...rest,
    staffIds,
    useWorkingDepartment: values.useWorkingDepartment,
    ...(values.useWorkingDepartment
      ? { dutyLocationDepartmentId: null }
      : {})
  };
}

export function formatHolidayExportDate(value: string): string {
  if (!value) return '';
  return format(parseISO(value.slice(0, 10)), 'yyyy-MM-dd');
}
