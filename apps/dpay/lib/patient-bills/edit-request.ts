import {
  BILL_EDIT_FIELDS,
  type BillEditField,
  type BillEditValues,
  type RequestBillEditInput,
} from '@/types/patient-bill-edit-request';
import { normalizeMrn, validateMrn } from '@/lib/patient-bills/mrn';
import {
  DISCHARGE_BEFORE_ADMISSION,
  isDischargeBeforeAdmission,
} from '@/lib/patient-bills/validations';

const BHT_REGEX = /^[A-Za-z0-9/-]{3,30}$/;

function toIso(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Reads the guarded fields of a bill row into the comparable shape. */
export function billToEditValues(bill: {
  bxtNumber: string;
  admissionDate: Date | string;
  dischargeDate: Date | string | null;
  customerName: string;
  mrn: string | null;
  customerNicPhone: string | null;
  customerAddress: string | null;
}): BillEditValues {
  return {
    bxtNumber: bill.bxtNumber.trim(),
    admissionDate: toIso(bill.admissionDate) ?? '',
    dischargeDate: toIso(bill.dischargeDate),
    customerName: bill.customerName.trim(),
    mrn: normalizeMrn(bill.mrn),
    customerNicPhone: (bill.customerNicPhone ?? '').trim(),
    customerAddress: (bill.customerAddress ?? '').trim(),
  };
}

/** Trims and normalises what the user typed so it compares cleanly with stored values. */
export function normalizeProposedValues(input: RequestBillEditInput['values']): BillEditValues {
  return {
    bxtNumber: input.bxtNumber.trim().toUpperCase(),
    admissionDate: toIso(input.admissionDate) ?? '',
    dischargeDate: toIso(input.dischargeDate),
    customerName: input.customerName.trim(),
    mrn: normalizeMrn(input.mrn),
    customerNicPhone: input.customerNicPhone.trim(),
    customerAddress: input.customerAddress.trim(),
  };
}

export function diffBillEditValues(previous: BillEditValues, next: BillEditValues): BillEditField[] {
  return BILL_EDIT_FIELDS.filter((field) => previous[field] !== next[field]);
}

export function billEditValuesEqual(a: BillEditValues, b: BillEditValues): boolean {
  return diffBillEditValues(a, b).length === 0;
}

/**
 * Validates proposed values. `mrnRequired` is true when the bill already has an MRN
 * (legacy bills without one are not forced to enter it).
 */
export function validateBillEditValues(
  values: BillEditValues,
  options: { mrnRequired: boolean }
): string | null {
  if (!values.bxtNumber) return 'BHT number is required.';
  if (!BHT_REGEX.test(values.bxtNumber)) {
    return 'BHT number must be 3-30 letters, numbers, "/" or "-" only.';
  }
  if (!values.admissionDate) return 'Admission date is required.';
  if (!values.customerName) return 'Customer name is required.';
  if (isDischargeBeforeAdmission(values.admissionDate, values.dischargeDate)) {
    return DISCHARGE_BEFORE_ADMISSION;
  }
  const mrnError = validateMrn(values.mrn, { required: options.mrnRequired });
  if (mrnError) return mrnError;
  return null;
}

export function formatBillEditValue(field: BillEditField, value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'admissionDate' || field === 'dischargeDate') {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  return value;
}
