'use client';

import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Info, Printer } from 'lucide-react';
import { RECEIPT_PAYMENT_METHOD } from '@archmage/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@archmage/ui';
import type { PatientBillReceipt } from '@/types/patient-bill';
import { formatLkr } from '@/lib/patient-bills/calculations';
import {
  parsePaymentMethodCode,
  paymentMethodLabel,
  paymentReferenceDisplay,
} from '@/lib/receipts/helpers';
import { formatIssuedLocation } from '@/lib/location';
import {
  getPatientReceiptPrintSlipAction,
  getReceiptLetterheadAction,
  markPatientReceiptPrintedAction,
} from '@/app/actions/receipts/receipts.actions';
import { buildReceiptPrintHtml, printReceiptHtml } from '@/lib/receipts/print-receipt';
import { ReceiptStatusBadge } from '@/components/receipts/receipt-status-badge';

/** Records the print and opens the receipt / refund slip print. Used by the dialog and by auto-print. */
export async function printPatientReceipt(receipt: PatientBillReceipt, bxtNumber: string) {
  const [letterhead, printed, slip] = await Promise.all([
    getReceiptLetterheadAction(receipt.locationId),
    markPatientReceiptPrintedAction(receipt.id),
    getPatientReceiptPrintSlipAction(receipt.id),
  ]);
  printReceiptHtml(
    buildReceiptPrintHtml(receipt, bxtNumber, {
      locationName: letterhead.locationName,
      addressLine: letterhead.addressLine,
      isDuplicate: printed.success && printed.isDuplicate,
      slip: slip.kind,
      originalReceiptNumber: slip.originalReceiptNumber,
      createdByCode: slip.createdByCode,
      printedByCode: slip.printedByCode,
      canceledByCode: slip.canceledByCode,
      createdAt: slip.createdAt,
      patientName: slip.patientName,
    }),
    { width: '148mm', height: '210mm' }
  );
}

type PaymentDetailsDialogProps = {
  receipt: PatientBillReceipt | null;
  bxtNumber: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shown after recording a payment (e.g. "Payment recorded"). */
  title?: string;
};

function DetailRow({
  label,
  value,
  highlight,
  separated,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  separated?: boolean;
}) {
  return (
    <div
      className={`grid grid-cols-[9.5rem_1fr] items-start gap-3 py-2 border-b border-border/60 last:border-0 ${separated ? 'mt-2 border-t' : ''}`}
    >
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={`text-xs text-right font-medium ${highlight ? 'font-semibold text-emerald-700' : 'text-foreground'}`}
      >
        {value}
      </span>
    </div>
  );
}

export function PaymentDetailsDialog({
  receipt,
  bxtNumber,
  open,
  onOpenChange,
  title = 'Payment Details',
}: PaymentDetailsDialogProps) {
  const [printSlip, setPrintSlip] = useState<{
    createdByCode: string;
    printedByCode: string;
    canceledByCode: string;
    createdAt: string;
    patientName: string;
    kind: 'payment' | 'cancel' | 'refund';
  } | null>(null);

  useEffect(() => {
    if (!open || !receipt?.id) {
      setPrintSlip(null);
      return;
    }
    let cancelled = false;
    getPatientReceiptPrintSlipAction(receipt.id).then((slip) => {
      if (cancelled) return;
      setPrintSlip({
        createdByCode: slip.createdByCode,
        printedByCode: slip.printedByCode,
        canceledByCode: slip.canceledByCode,
        createdAt: slip.createdAt,
        patientName: slip.patientName,
        kind: slip.kind,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [open, receipt?.id]);

  const handlePrint = useCallback(async () => {
    if (!receipt) return;
    await printPatientReceipt(receipt, bxtNumber);
  }, [receipt, bxtNumber]);

  if (!receipt) return null;

  const paymentDate = format(new Date(receipt.paymentDate), 'yyyy-MM-dd HH:mm:ss');
  const remarks = receipt.remarks?.trim() || '—';
  const status = receipt.status ?? 'active';
  const cancelReason = receipt.cancelReason?.trim();
  const canceledAt = receipt.canceledAt
    ? format(new Date(receipt.canceledAt), 'yyyy-MM-dd HH:mm:ss')
    : null;
  const createdBy = printSlip?.createdByCode?.trim() || '—';
  const createdAt = printSlip?.createdAt
    ? format(new Date(printSlip.createdAt), 'yyyy-MM-dd HH:mm:ss')
    : null;
  const printedBy = printSlip?.printedByCode?.trim() || '—';
  const canceledBy = printSlip?.canceledByCode?.trim() || '—';
  const isRefundSlip = printSlip?.kind === 'refund';
  const patientName = printSlip?.patientName?.trim() || '';
  const code = parsePaymentMethodCode(receipt.paymentMethod);
  const bank = receipt.bank?.trim();
  const cardReference = receipt.cardReference?.trim();
  const slipReference = receipt.slipReference?.trim();
  const slipDate = receipt.slipDate
    ? format(new Date(receipt.slipDate), 'yyyy-MM-dd')
    : null;
  const hasMethodMeta = Boolean(bank || cardReference || slipReference || slipDate);
  const issuedLocation = formatIssuedLocation({
    locationName: receipt.locationName,
    locationCode: receipt.locationCode,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-w-[calc(100%-2rem)] gap-0 p-0 overflow-hidden">
        <DialogHeader className="border-b px-5 py-4 space-y-0">
          <DialogTitle className="text-base">{title}</DialogTitle>
        </DialogHeader>

        <div className="px-5 py-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Status</span>
            <ReceiptStatusBadge status={status} />
          </div>
          <div className="rounded-md border border-border/70 bg-muted/20 px-3">
            <DetailRow label="Receipt Number" value={receipt.receiptNumber} highlight />
            <DetailRow label="BHT Number" value={bxtNumber} />
            {patientName ? <DetailRow label="Patient" value={patientName} /> : null}
            {issuedLocation !== '—' ? (
              <DetailRow label="Issued Location" value={issuedLocation} />
            ) : null}
            <DetailRow label="Payment Date" value={paymentDate} />
            <DetailRow label="Amount Paid" value={formatLkr(receipt.amountPaid)} highlight />
            <DetailRow label="Outstanding" value={formatLkr(receipt.outstandingAfter)} />
            <DetailRow label="Payment Method" value={paymentMethodLabel(receipt.paymentMethod)} />
            {bank ? <DetailRow label="Bank" value={bank} /> : null}
            {code === RECEIPT_PAYMENT_METHOD.CREDIT_CARD && cardReference ? (
              <DetailRow label="Card Reference" value={cardReference} />
            ) : null}
            {code === RECEIPT_PAYMENT_METHOD.E_WALLET && cardReference ? (
              <DetailRow label="E-Wallet Reference" value={cardReference} />
            ) : null}
            {code === RECEIPT_PAYMENT_METHOD.SLIP && slipReference ? (
              <DetailRow label="Slip Reference" value={slipReference} />
            ) : null}
            {code === RECEIPT_PAYMENT_METHOD.CHECK && slipReference ? (
              <DetailRow label="Cheque Number" value={slipReference} />
            ) : null}
            {code === RECEIPT_PAYMENT_METHOD.SLIP && slipDate ? (
              <DetailRow label="Slip Date" value={slipDate} />
            ) : null}
            {code === RECEIPT_PAYMENT_METHOD.CHECK && slipDate ? (
              <DetailRow label="Cheque Date" value={slipDate} />
            ) : null}
            {!hasMethodMeta ? (
              <DetailRow label="Reference" value={paymentReferenceDisplay(receipt)} />
            ) : null}
            <DetailRow label="Remarks" value={remarks} />
            {status !== 'cancelled' ? (
              <>
                <DetailRow label={isRefundSlip ? 'Refund by' : 'Created By'} value={createdBy} />
                {createdAt ? (
                  <DetailRow label={isRefundSlip ? 'Refund at' : 'Created At'} value={createdAt} />
                ) : null}
              </>
            ) : null}
            {receipt.cancelReceiptNumber?.trim() ? (
              <DetailRow
                label="Refund Receipt"
                value={receipt.cancelReceiptNumber}
                highlight
              />
            ) : null}
            {status === 'refund' && cancelReason ? (
              <DetailRow label="Refund Reason" value={cancelReason} />
            ) : null}
            {status === 'cancelled' ? (
              <>
                {cancelReason ? (
                  <DetailRow label="Cancel Reason" value={cancelReason} />
                ) : null}
                {canceledAt ? (
                  <DetailRow label="Cancelled At" value={canceledAt} />
                ) : null}
                <DetailRow label="Cancelled By" value={canceledBy} />
              </>
            ) : null}
            <DetailRow label="Printed By" value={printedBy} separated />
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t px-5 py-3">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handlePrint}
            className="gap-1.5 bg-emerald-800 hover:bg-emerald-900"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Receipt
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PaymentDetailsButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="gap-1 h-7 px-2 text-xs"
      onClick={onClick}
    >
      <Info className="h-3 w-3" />
      Payment Details
    </Button>
  );
}
