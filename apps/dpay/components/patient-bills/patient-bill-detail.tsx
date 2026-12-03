'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Loader2, Pencil, Printer, RotateCcw, Undo2 } from 'lucide-react';
import { BackButton, Button, useToast } from '@archmage/ui';
import type { PatientBillDetail } from '@/types/patient-bill';
import type { BillEditRequestSummary } from '@/types/patient-bill-edit-request';
import { BILL_APPROVAL_STATUS, type BillApprovalSummary } from '@/types/patient-bill-approval-request';
import { getReceiptLetterheadAction } from '@/app/actions/receipts/receipts.actions';
import { printFinalBill } from '@/lib/patient-bills/print-final-bill';
import { copyBannerLabel } from '@/lib/patient-bills/print-copies';
import { markPatientBillPrintedAction } from '@/app/actions/patient-bills/patient-bills.actions';
import { formatLkr } from '@/lib/patient-bills/calculations';
import { isVoidablePaymentReceipt } from '@/lib/receipts/helpers';
import { countActiveLineItems } from '@/lib/patient-bills/line-item-status';
import { CancelActionButton } from '@/components/ui/cancel-action-button';
import { StatusBadge } from './status-badge';
import { BillDetailSummaryCards } from './bill-detail-summary-cards';
import { BillLineItemsTable } from './bill-line-items-table';
import { BillActivityTimeline } from './bill-activity-timeline';
import { BillPaymentHistory } from './bill-payment-history';
import { PaymentDetailsDialog, printPatientReceipt } from './payment-details-dialog';
import { RecordPaymentDialog } from './record-payment-dialog';
import { CancelPatientBillDialog } from './cancel-patient-bill-dialog';
import { ClosePatientBillDialog } from './close-patient-bill-dialog';
import { ReopenPatientBillDialog } from './reopen-patient-bill-dialog';
import { RequestOriginalCopyDialog } from './request-original-copy-dialog';
import { RefundOverpaymentDialog } from './refund-overpayment-dialog';
import { BillEditRequestBanner } from './bill-edit-request-banner';
import { BillApprovalBanner } from './bill-approval-banner';

type PatientBillDetailViewProps = {
  bill: PatientBillDetail;
  editRequests?: BillEditRequestSummary;
  approvals?: BillApprovalSummary;
  currentUserId?: string | null;
  /** Admins may reverse close status. */
  canReopenClosedBill?: boolean;
};

export function PatientBillDetailView({
  bill,
  editRequests,
  approvals,
  currentUserId,
  canReopenClosedBill = false,
}: PatientBillDetailViewProps) {
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const { toast } = useToast();
  const [printing, setPrinting] = useState(false);
  const [originalCopyOpen, setOriginalCopyOpen] = useState(false);
  /** Refund receipt created by the last approved cancel / refund, so it can be printed. */
  const [refundSlipNumber, setRefundSlipNumber] = useState<string | null>(null);
  const [refundSlipOpen, setRefundSlipOpen] = useState(false);
  const refundSlipReceipt =
    refundSlipNumber === null
      ? null
      : (bill.receipts.find((r) => r.receiptNumber === refundSlipNumber) ?? null);
  /** Receipt id already auto-printed, so a refresh does not print the same slip twice. */
  const autoPrintedRefundSlipId = useRef<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!refundSlipReceipt) return;
    if (autoPrintedRefundSlipId.current === refundSlipReceipt.id) return;
    autoPrintedRefundSlipId.current = refundSlipReceipt.id;
    printPatientReceipt(refundSlipReceipt, bill.bxtNumber).catch((error: unknown) => {
      toast({
        variant: 'destructive',
        title: 'Could not print refund slip',
        description: error instanceof Error ? error.message : 'Use Print refund slip to try again.',
      });
    });
  }, [refundSlipReceipt, bill.bxtNumber, toast]);

  const handlePrintFinalBill = async () => {
    setPrinting(true);
    try {
      const receiptLocationId =
        bill.receipts.find((r) => (r.status ?? 'active') === 'active')?.locationId ??
        bill.receipts[0]?.locationId ??
        null;
      const letterhead = await getReceiptLetterheadAction(receiptLocationId);
      const printed = await markPatientBillPrintedAction(bill.id);
      if (!printed.success) {
        toast({ variant: 'destructive', title: 'Print not recorded', description: printed.message });
        return;
      }
      printFinalBill(
        bill,
        {
          locationName: letterhead.locationName,
          addressLine: letterhead.addressLine,
        },
        printed.copy
      );
      router.refresh();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Print failed',
        description: error instanceof Error ? error.message : 'Something went wrong.',
      });
    } finally {
      setPrinting(false);
    }
  };

  const isCancelled = bill.status === 'cancelled';
  const isClosed = bill.status === 'closed';
  const isDraft = bill.status === 'draft';
  const isLocked = isCancelled || isClosed;
  const canEdit = !isLocked;
  const hasPendingEditRequest = Boolean(editRequests?.open);
  /** A cancel / refund request is open: the bill is frozen until it is completed, withdrawn or rejected. */
  const hasOpenApproval = Boolean(approvals?.open);
  /** Any bill with charges can be closed, including with a patient due. */
  const canClose =
    !hasOpenApproval &&
    ['pending', 'partial', 'paid', 'over_paid'].includes(bill.status);
  /** A closed bill can still take payments that settle its patient due. */
  const canPay =
    !isCancelled && !isDraft && !hasOpenApproval && bill.outstandingAmount > 0;
  const overpaidAmount = Math.max(0, bill.paidAmount - bill.totalAmount);
  /** Excess refund stays available after close; blocked only for cancelled/draft. */
  const canRefundOverpayment =
    !isCancelled && !isDraft && !hasOpenApproval && overpaidAmount > 0;
  /** A bill with an active payment cannot be cancelled. Cancel the payment receipt first. */
  const hasActivePayments = bill.receipts.some(isVoidablePaymentReceipt);
  /** Closed bills cannot be cancelled (including after excess refund). */
  const canCancelBill =
    !isCancelled && !isClosed && !hasOpenApproval && !hasActivePayments;
  /** Admin-only reverse of close; blocked while a cancel/refund request is open. */
  const canReopen =
    canReopenClosedBill && isClosed && !hasOpenApproval;
  /** Next print is a duplicate, so another original needs approval. */
  const nextPrintIsDuplicate = isClosed && bill.printState.nextCopy === 'duplicate';
  const originalCopyRequest = approvals?.originalCopy ?? null;
  const originalCopyRequested =
    Boolean(originalCopyRequest) && originalCopyRequest?.status !== BILL_APPROVAL_STATUS.REJECTED;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-3 min-w-0">
          <BackButton href="/patient-bills" label="Back to Bills" />
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight">{bill.customerName}</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-bold">BHT</span>{' '}
              <span className="font-mono font-bold text-foreground">{bill.bxtNumber}</span>
              <span className="mx-2 text-border">·</span>
              <span className="font-medium">Bill</span>{' '}
              <span className="font-mono font-medium text-foreground">{bill.billNumber}</span>
              {bill.mrn ? (
                <>
                  <span className="mx-2 text-border">·</span>
                  <span className="font-medium">MRN</span>{' '}
                  <span className="font-mono font-medium text-foreground">{bill.mrn}</span>
                </>
              ) : null}
            </p>
            {isDraft ? (
              <p className="text-sm text-sky-800">
                Draft admission — use Add Item below to add doctor charges before recording payment.
              </p>
            ) : null}
            {isCancelled && bill.cancelReason ? (
              <p className="text-sm text-destructive">
                Cancel reason: {bill.cancelReason}
              </p>
            ) : null}
            {isClosed ? (
              <p className="text-sm text-indigo-800">
                This bill is closed and can no longer be edited or cancelled
                {canReopenClosedBill ? ' (an admin can reopen it)' : ''}.
                {overpaidAmount > 0
                  ? ' Excess payment can still be refunded separately below.'
                  : ''}
                {bill.outstandingAmount > 0
                  ? ` Patient due ${formatLkr(bill.outstandingAmount)} can still be collected below.`
                  : ''}
              </p>
            ) : null}
            {hasActivePayments && !isCancelled && !isClosed ? (
              <p className="text-sm text-muted-foreground">
                This bill has patient payments. Cancel the payment receipt before cancelling the bill.
              </p>
            ) : null}
            {overpaidAmount > 0 && !isCancelled ? (
              <p className="text-sm text-teal-800">
                This bill is over-paid by {formatLkr(overpaidAmount)}. Request a refund to settle the
                excess. A separate refund receipt is created once it is approved and you complete it.
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col items-stretch gap-3 shrink-0 sm:items-end">
          <StatusBadge
            status={bill.status}
            className="h-auto self-start px-3.5 py-1.5 text-sm font-semibold tracking-wide sm:self-end"
          />
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {canEdit &&
              (hasPendingEditRequest ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  type="button"
                  disabled
                  title="An edit request is already pending approval"
                >
                  <Pencil className="h-4 w-4" />
                  Edit Pending Approval
                </Button>
              ) : (
                <Button variant="outline" size="sm" className="gap-1.5" asChild>
                  <Link href={`/patient-bills/${bill.id}/edit`}>
                    <Pencil className="h-4 w-4" />
                    Request Edit
                  </Link>
                </Button>
              ))}
            {isClosed && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                type="button"
                onClick={handlePrintFinalBill}
                disabled={printing}
              >
                {printing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Printer className="h-4 w-4" />
                )}
                Print {copyBannerLabel(bill.printState.nextCopy)} Bill
              </Button>
            )}
            {nextPrintIsDuplicate &&
              (originalCopyRequested ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  type="button"
                  disabled
                  title="An original copy request is already open on this bill"
                >
                  Original Copy Requested
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  type="button"
                  onClick={() => setOriginalCopyOpen(true)}
                >
                  Request Original Copy
                </Button>
              ))}
            {canReopen && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                type="button"
                onClick={() => setReopenOpen(true)}
                title={
                  hasOpenApproval
                    ? 'A cancel or refund request is open on this bill'
                    : 'Reverse close status (admin)'
                }
              >
                <RotateCcw className="h-4 w-4" />
                Reopen
              </Button>
            )}
            {canClose && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                type="button"
                onClick={() => setCloseOpen(true)}
              >
                <CheckCircle2 className="h-4 w-4" />
                Close
              </Button>
            )}
            {canCancelBill && (
              <CancelActionButton
                label="Request Cancel"
                onClick={() => setCancelOpen(true)}
              />
            )}
            {canRefundOverpayment && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-teal-300 text-teal-800 hover:bg-teal-50 hover:text-teal-900"
                type="button"
                onClick={() => setRefundOpen(true)}
              >
                <Undo2 className="h-4 w-4" />
                Request refund {formatLkr(overpaidAmount)}
              </Button>
            )}
            {!isCancelled && !isDraft && (
              <Button
                size="sm"
                className="gap-1.5"
                disabled={!canPay}
                title={hasOpenApproval ? 'A cancel or refund request is open on this bill' : undefined}
                onClick={() => setPaymentOpen(true)}
              >
                Pay {formatLkr(bill.outstandingAmount)}
              </Button>
            )}
          </div>
        </div>
      </div>

      {editRequests ? (
        <BillEditRequestBanner
          billId={bill.id}
          summary={editRequests}
          currentUserId={currentUserId}
        />
      ) : null}

      {refundSlipReceipt ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
          <p className="text-sm text-emerald-900">
            Refund receipt <strong>{refundSlipReceipt.receiptNumber}</strong> was created.
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              className="gap-1.5 bg-emerald-800 hover:bg-emerald-900"
              onClick={() => setRefundSlipOpen(true)}
            >
              <Printer className="h-3.5 w-3.5" />
              Print refund slip
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setRefundSlipNumber(null)}>
              Dismiss
            </Button>
          </div>
        </div>
      ) : null}

      {approvals ? (
        <BillApprovalBanner
          billId={bill.id}
          summary={approvals}
          currentUserId={currentUserId}
          onCompleted={setRefundSlipNumber}
        />
      ) : null}

      <BillDetailSummaryCards
        totalAmount={bill.totalAmount}
        paidAmount={bill.paidAmount}
        outstandingAmount={bill.outstandingAmount}
        lineItemCount={countActiveLineItems(bill.lineItems)}
        receiptCount={bill.receipts.length}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BillLineItemsTable
            billId={bill.id}
            lineItems={bill.lineItems}
            totalAmount={bill.totalAmount}
            canManageItems={canEdit && !hasOpenApproval}
          />
        </div>
        <BillActivityTimeline
          billId={bill.id}
          relatedEntityIds={[
            ...bill.lineItems.map((item) => item.id),
            ...bill.receipts.map((receipt) => receipt.id),
          ]}
          createdAt={bill.createdAt}
          createdByName={bill.createdByName}
          updatedAt={bill.updatedAt}
          updatedByName={bill.updatedByName}
          outstandingAmount={bill.outstandingAmount}
          dueAtClose={bill.dueAtClose}
          receipts={bill.receipts}
          lineItems={bill.lineItems}
          status={bill.status}
          canceledAt={bill.canceledAt}
          canceledByName={bill.canceledByName}
          closedAt={bill.closedAt}
          closedByName={bill.closedByName}
        />
      </div>

      <BillPaymentHistory
        receipts={bill.receipts}
        bxtNumber={bill.bxtNumber}
        billNumber={bill.billNumber}
        billCancelled={isLocked}
        approvalOpen={hasOpenApproval}
      />

      <PaymentDetailsDialog
        receipt={refundSlipReceipt}
        bxtNumber={bill.bxtNumber}
        open={refundSlipOpen}
        onOpenChange={setRefundSlipOpen}
        title="Refund Receipt"
      />

      <RecordPaymentDialog bill={bill} open={paymentOpen} onOpenChange={setPaymentOpen} />
      <CancelPatientBillDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        billId={bill.id}
        billNumber={bill.billNumber}
        receiptCount={
          bill.receipts.filter(
            (r) =>
              (r.status ?? 'active') === 'active' &&
              !r.cancelReceiptNumber &&
              !r.refundOfReceiptId
          ).length
        }
        originalPaymentMethods={bill.receipts
          .filter(
            (r) =>
              (r.status ?? 'active') === 'active' &&
              !r.cancelReceiptNumber &&
              !r.refundOfReceiptId
          )
          .map((r) => r.paymentMethod)}
      />
      <RequestOriginalCopyDialog
        open={originalCopyOpen}
        onOpenChange={setOriginalCopyOpen}
        billId={bill.id}
        billNumber={bill.billNumber}
      />
      <ClosePatientBillDialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        bill={bill}
      />
      <ReopenPatientBillDialog
        open={reopenOpen}
        onOpenChange={setReopenOpen}
        bill={bill}
      />
      <RefundOverpaymentDialog
        open={refundOpen}
        onOpenChange={setRefundOpen}
        billId={bill.id}
        billNumber={bill.billNumber}
        overpaidAmount={overpaidAmount}
      />
    </div>
  );
}
