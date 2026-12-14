/** Filter values sent from the Approval Requests Report page. '__all__' means no filter. */
export type ApprovalRequestsReportQuery = {
  /** YYYY-MM-DDTHH:mm (local time) or YYYY-MM-DD */
  dateFrom: string;
  dateTo: string;
  /** 'requested' | 'decided' */
  dateField?: string;
  /** '__all__' | 'bill_cancel' | 'receipt_cancel' | 'overpayment_refund' | 'original_copy' | 'bill_edit' */
  type?: string;
  /** '__all__' | 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'completed' */
  status?: string;
  /** '__all__' or User.id */
  requestedById?: string;
  /** '__all__' or User.id — matches approvedBy or rejectedBy */
  decidedById?: string;
};

/** One row of the report. Covers bill approval requests and bill edit requests. */
export type ApprovalRequestsReportRow = {
  id: string;
  type: string;
  typeLabel: string;
  /** 'pending' | 'approved' | 'rejected' | 'withdrawn' | 'completed' */
  status: string;
  statusLabel: string;
  paymentMode: string;
  details: string;
  detailsSub: string;
  /** Null for bill edit requests, which move no money. */
  amount: number | null;
  requestedByName: string;
  requestedAt: Date;
  withdrawnAt: Date | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  rejectedByName: string | null;
  rejectedAt: Date | null;
  completedAt: Date | null;
  completedReference: string | null;
  remarks: string;
  rejectReason: string | null;
};

export type ApprovalRequestsReportExportRow = {
  no: string;
  requestedAt: string;
  type: string;
  paymentMode: string;
  details: string;
  amount: string;
  requestedBy: string;
  status: string;
  approvedBy: string;
  approvedAt: string;
  rejectedBy: string;
  rejectedAt: string;
  withdrawnAt: string;
  completedAt: string;
  completedReference: string;
  remarks: string;
  rejectReason: string;
};

export type ApprovalRequestsReportResult = {
  success: boolean;
  data: ApprovalRequestsReportRow[];
  totalRecords: number;
  message?: string;
};
