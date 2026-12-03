/**
 * Known DPAY activity actions for the User Activity report reference popover.
 */
export const KNOWN_ACTIVITY_ACTIONS: Array<{
  action: string;
  importance: 'low' | 'medium' | 'high';
  when: string;
}> = [
  {
    action: 'reports.visited',
    importance: 'low',
    when: 'User opens the reports catalog',
  },
  {
    action: 'reports.user-activity.exported',
    importance: 'medium',
    when: 'User exports the user activity report',
  },
  {
    action: 'reports.approval-requests.exported',
    importance: 'medium',
    when: 'User exports the approval requests report',
  },
  {
    action: 'patient-bills.patient-bills.visited',
    importance: 'low',
    when: 'User views the patient bills list',
  },
  {
    action: 'patient-bills.patient-bill.visited',
    importance: 'low',
    when: 'User opens a patient bill detail page',
  },
  {
    action: 'patient-bills.patient-bill.created',
    importance: 'high',
    when: 'User creates a patient bill',
  },
  {
    action: 'patient-bills.patient-bill.updated',
    importance: 'high',
    when: 'User updates a patient bill (legacy full update)',
  },
  {
    action: 'patient-bills.patient-bill.updated.details',
    importance: 'high',
    when: 'Legacy: admission/customer details updated directly (now only via approved edit requests)',
  },
  {
    action: 'patient-bills.patient-bill.edit-request.requested',
    importance: 'high',
    when: 'User asks for approval to change a bill\'s BHT, dates or customer details',
  },
  {
    action: 'patient-bills.patient-bill.edit-request.approved',
    importance: 'high',
    when: 'Approver approves an edit request and the bill details are updated',
  },
  {
    action: 'patient-bills.patient-bill.edit-request.rejected',
    importance: 'high',
    when: 'Approver rejects a bill edit request',
  },
  {
    action: 'patient-bills.patient-bill.edit-request.withdrawn',
    importance: 'high',
    when: 'Requester withdraws a pending bill edit request',
  },
  {
    action: 'patient-bills.patient-bill.edit-request.closed',
    importance: 'medium',
    when: 'A pending edit request is closed because the bill was cancelled or closed',
  },
  {
    action: 'patient-bills.patient-bill.cancel-request.requested',
    importance: 'high',
    when: 'User asks for approval for a bill cancellation; nothing is posted yet',
  },
  {
    action: 'patient-bills.patient-bill.cancel-request.approved',
    importance: 'high',
    when: 'Approver approves a bill cancellation request; the requester can now complete it',
  },
  {
    action: 'patient-bills.patient-bill.cancel-request.rejected',
    importance: 'high',
    when: 'Approver rejects a bill cancellation request',
  },
  {
    action: 'patient-bills.patient-bill.cancel-request.withdrawn',
    importance: 'high',
    when: 'Requester withdraws a bill cancellation request',
  },
  {
    action: 'patient-bills.patient-bill.cancel-request.completed',
    importance: 'high',
    when: 'Requester completes an approved bill cancellation on their own shift',
  },
  {
    action: 'patient-bills.patient-bill.receipt-cancel-request.requested',
    importance: 'high',
    when: 'User asks for approval for a payment (receipt) cancellation; nothing is posted yet',
  },
  {
    action: 'patient-bills.patient-bill.receipt-cancel-request.approved',
    importance: 'high',
    when: 'Approver approves a payment (receipt) cancellation request; the requester can now complete it',
  },
  {
    action: 'patient-bills.patient-bill.receipt-cancel-request.rejected',
    importance: 'high',
    when: 'Approver rejects a payment (receipt) cancellation request',
  },
  {
    action: 'patient-bills.patient-bill.receipt-cancel-request.withdrawn',
    importance: 'high',
    when: 'Requester withdraws a payment (receipt) cancellation request',
  },
  {
    action: 'patient-bills.patient-bill.receipt-cancel-request.completed',
    importance: 'high',
    when: 'Requester completes an approved payment (receipt) cancellation on their own shift',
  },
  {
    action: 'patient-bills.patient-bill.overpayment-refund-request.requested',
    importance: 'high',
    when: 'User asks for approval for a excess payment refund; nothing is posted yet',
  },
  {
    action: 'patient-bills.patient-bill.overpayment-refund-request.approved',
    importance: 'high',
    when: 'Approver approves a excess payment refund request; the requester can now complete it',
  },
  {
    action: 'patient-bills.patient-bill.overpayment-refund-request.rejected',
    importance: 'high',
    when: 'Approver rejects a excess payment refund request',
  },
  {
    action: 'patient-bills.patient-bill.overpayment-refund-request.withdrawn',
    importance: 'high',
    when: 'Requester withdraws a excess payment refund request',
  },
  {
    action: 'patient-bills.patient-bill.overpayment-refund-request.completed',
    importance: 'high',
    when: 'Requester completes an approved excess payment refund on their own shift',
  },
  {
    action: 'patient-bills.patient-bill.original-copy-request.requested',
    importance: 'high',
    when: 'User asks for approval to print one more original copy of a closed bill',
  },
  {
    action: 'patient-bills.patient-bill.original-copy-request.approved',
    importance: 'high',
    when: 'Approver approves an original copy request; the requester can now complete it',
  },
  {
    action: 'patient-bills.patient-bill.original-copy-request.rejected',
    importance: 'high',
    when: 'Approver rejects an original copy request',
  },
  {
    action: 'patient-bills.patient-bill.original-copy-request.withdrawn',
    importance: 'high',
    when: 'Requester withdraws an original copy request',
  },
  {
    action: 'patient-bills.patient-bill.original-copy-request.completed',
    importance: 'high',
    when: 'Requester completes an approved original copy request, allowing the next print as an original',
  },
  {
    action: 'patient-bills.patient-bill.printed',
    importance: 'medium',
    when: 'The professional bill is printed; metadata shows whether it was the original or a duplicate',
  },
  {
    action: 'patient-bills.patient-bill.receipt.cancelled',
    importance: 'high',
    when: 'Approved payment cancellation completed; the receipt is voided with a refund receipt',
  },
  {
    action: 'patient-bills.patient-bill.line-item.created',
    importance: 'high',
    when: 'User adds a doctor charge line item',
  },
  {
    action: 'patient-bills.patient-bill.line-item.deleted',
    importance: 'high',
    when: 'User soft-deletes a line item',
  },
  {
    action: 'patient-bills.patient-bill.payment.recorded',
    importance: 'high',
    when: 'User records a patient bill payment',
  },
  {
    action: 'patient-bills.patient-bill.cancelled',
    importance: 'high',
    when: 'Approved bill cancellation completed; active receipts are voided with refunds (closed bills cannot be cancelled)',
  },
  {
    action: 'patient-bills.patient-bill.closed',
    importance: 'high',
    when: 'User closes a paid or over-paid patient bill (does not refund excess)',
  },
  {
    action: 'patient-bills.patient-bill.reopened',
    importance: 'high',
    when: 'Admin reverses close status so the bill is open again for edit / cancel / receipt changes',
  },
  {
    action: 'patient-bills.patient-bill.overpayment.refunded',
    importance: 'high',
    when: 'Approved excess refund completed on an open or closed over-paid bill; a dedicated refund receipt is created',
  },
];
