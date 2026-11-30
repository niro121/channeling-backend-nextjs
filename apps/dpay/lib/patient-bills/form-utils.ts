import type { BillLineItem, PatientBillDraft } from '@/types/patient-bill';
import { DEFAULT_LINE_ITEM_DESCRIPTION } from '@/lib/patient-bills/line-item-defaults';

export function createEmptyLineItem(): BillLineItem {
  return {
    id: crypto.randomUUID(),
    doctorName: '',
    description: DEFAULT_LINE_ITEM_DESCRIPTION,
    amount: 0,
  };
}

export function createInitialDraft(): PatientBillDraft {
  return {
    bxtNumber: '',
    billNumber: '',
    admissionDate: new Date().toISOString(),
    dischargeDate: null,
    customerName: '',
    customerNicPhone: '',
    customerAddress: '',
    mrn: '',
    lineItems: [createEmptyLineItem()],
  };
}
