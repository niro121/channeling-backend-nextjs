/** Permission action (resource `approvals`) that lets a user approve or reject bill edit requests. */
export const APPROVE_PATIENT_BILL_EDIT = 'approve-patient-bill-edit';

export const BILL_EDIT_REQUEST_STATUS = {
  pending: 'pending',
  approved: 'approved',
  rejected: 'rejected',
  withdrawn: 'withdrawn',
} as const;

export type BillEditRequestStatus =
  (typeof BILL_EDIT_REQUEST_STATUS)[keyof typeof BILL_EDIT_REQUEST_STATUS];

/** Bill header fields that cannot be changed without an approved request. */
export const BILL_EDIT_FIELDS = [
  'bxtNumber',
  'admissionDate',
  'dischargeDate',
  'customerName',
  'mrn',
  'customerNicPhone',
  'customerAddress',
] as const;

export type BillEditField = (typeof BILL_EDIT_FIELDS)[number];

export const BILL_EDIT_FIELD_LABELS: Record<BillEditField, string> = {
  bxtNumber: 'BHT Number',
  admissionDate: 'Admission Date',
  dischargeDate: 'Discharge Date',
  customerName: 'Customer Name',
  mrn: 'MRN',
  customerNicPhone: 'NIC / Phone',
  customerAddress: 'Customer Address',
};

export type BillEditValues = {
  bxtNumber: string;
  /** ISO string. */
  admissionDate: string;
  /** ISO string or null. */
  dischargeDate: string | null;
  customerName: string;
  mrn: string;
  customerNicPhone: string;
  customerAddress: string;
};

export type RequestBillEditInput = {
  values: {
    bxtNumber: string;
    admissionDate: string | null;
    dischargeDate: string | null;
    customerName: string;
    mrn: string;
    customerNicPhone: string;
    customerAddress: string;
  };
  remarks: string;
};

export type BillEditRequestItem = {
  id: string;
  billId: string;
  billNumber: string;
  bxtNumber: string;
  customerName: string;
  billStatus: string;
  status: BillEditRequestStatus;
  changedFields: BillEditField[];
  previousValues: BillEditValues;
  proposedValues: BillEditValues;
  remarks: string;
  requestedById: string;
  requestedByName: string;
  requestedAt: string;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
  withdrawnAt: string | null;
  closedReason: string | null;
};

export type BillEditRequestSummary = {
  open: BillEditRequestItem | null;
  /** Most recent rejected or withdrawn request, shown until a new one is made. */
  latestClosed: BillEditRequestItem | null;
};

export function billEditStatusLabel(status: string): string {
  switch (status) {
    case BILL_EDIT_REQUEST_STATUS.pending:
      return 'Pending';
    case BILL_EDIT_REQUEST_STATUS.approved:
      return 'Approved';
    case BILL_EDIT_REQUEST_STATUS.rejected:
      return 'Rejected';
    case BILL_EDIT_REQUEST_STATUS.withdrawn:
      return 'Withdrawn';
    default:
      return status;
  }
}
