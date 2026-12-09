'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { format } from 'date-fns';
import { RECEIPT_PAYMENT_METHOD } from '@archmage/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Textarea,
  useToast,
} from '@archmage/ui';
import { requestReceiptCancelApprovalAction } from '@/app/actions/patient-bills/bill-approval-request.actions';
import {
  emptyBillApprovalConfirmations,
  type BillApprovalConfirmations
} from '@/types/patient-bill-approval-request';
import {
  BillApprovalConfirmationsField,
  requiredBillApprovalConfirmationsChecked
} from '@/components/patient-bills/bill-approval-confirmations';
import type { PatientBillPaymentMethod } from '@/types/patient-bill';
import { formatLkr } from '@/lib/patient-bills/calculations';
import {
  hasRecordPaymentErrors,
  validatePaymentMethodFields,
} from '@/lib/patient-bills/payment-validations';
import {
  defaultRefundPaymentMethod,
  getAllowedRefundPaymentMethods,
} from '@/lib/patient-bills/refund-method-rules';
import { paymentMethodLabel } from '@/lib/receipts/helpers';
import {
  emptyRefundMethodValues,
  RefundMethodFields,
  type RefundMethodValues,
} from './refund-method-fields';

type CancelPatientBillReceiptDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receiptId: string;
  receiptNumber: string;
  amountPaid: number;
  billNumber?: string;
  /** Original payment method — used as default refund method when valid. */
  originalPaymentMethod?: PatientBillPaymentMethod | string | null;
  /** Original payment details — prefilled when refunding via the original method. */
  originalPaymentDetails?: OriginalPaymentDetails;
};

export type OriginalPaymentDetails = {
  bank?: string | null;
  bankId?: string | null;
  cardReference?: string | null;
  slipReference?: string | null;
  slipDate?: string | null;
};

function defaultRefundValues(
  original?: PatientBillPaymentMethod | string | null,
  details?: OriginalPaymentDetails
): RefundMethodValues {
  const method = defaultRefundPaymentMethod(original);
  const base = emptyRefundMethodValues(method);
  if (method === RECEIPT_PAYMENT_METHOD.CASH || !details) return base;

  return {
    ...base,
    bank: details.bank ?? '',
    bankId: details.bankId ?? '',
    cardReference: details.cardReference ?? '',
    slipReference: details.slipReference ?? '',
    slipDate: details.slipDate ? format(new Date(details.slipDate), 'yyyy-MM-dd') : '',
  };
}

export function CancelPatientBillReceiptDialog({
  open,
  onOpenChange,
  receiptId,
  receiptNumber,
  amountPaid,
  billNumber,
  originalPaymentMethod,
  originalPaymentDetails,
}: CancelPatientBillReceiptDialogProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState<RefundMethodValues>(() =>
    defaultRefundValues(originalPaymentMethod, originalPaymentDetails)
  );
  const [errors, setErrors] = useState<ReturnType<typeof validatePaymentMethodFields>>({});
  const [loading, setLoading] = useState(false);
  const [confirmations, setConfirmations] = useState<BillApprovalConfirmations>(() =>
    emptyBillApprovalConfirmations()
  );
  const allowedMethods = getAllowedRefundPaymentMethods(originalPaymentMethod);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setConfirmations(emptyBillApprovalConfirmations());
    setRefund(defaultRefundValues(originalPaymentMethod, originalPaymentDetails));
    setErrors({});
    // receiptId identifies the receipt; avoids resetting on new details object identity
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, originalPaymentMethod, receiptId]);

  const handleBanksError = useCallback(
    (message: string) => {
      toast({
        variant: 'destructive',
        title: 'Could not load banks',
        description: message,
      });
    },
    [toast]
  );

  const handleCancel = async () => {
    const trimmed = reason.trim();
    if (!trimmed) {
      toast({
        variant: 'destructive',
        title: 'Reason required',
        description: 'Please enter a reason for cancelling this receipt.',
      });
      return;
    }

    const methodErrors = validatePaymentMethodFields({
      paymentMethod: refund.refundPaymentMethod,
      bank: refund.bank,
      bankId: refund.bankId,
      cardReference: refund.cardReference,
      slipReference: refund.slipReference,
      slipDate: refund.slipDate,
    });
    setErrors(methodErrors);
    if (hasRecordPaymentErrors(methodErrors)) {
      toast({
        variant: 'destructive',
        title: 'Validation failed',
        description: 'Please complete the refund method details.',
      });
      return;
    }

    if (!requiredBillApprovalConfirmationsChecked(confirmations)) {
      toast({
        variant: 'destructive',
        title: 'Confirmation required',
        description: 'Tick the checklist before sending the request.',
      });
      return;
    }

    setLoading(true);
    try {
      const result = await requestReceiptCancelApprovalAction(receiptId, trimmed, confirmations, {
        refundPaymentMethod: refund.refundPaymentMethod,
        bank: refund.bank,
        bankId: refund.bankId || undefined,
        cardReference: refund.cardReference,
        slipReference: refund.slipReference,
        slipDate: refund.slipDate,
      });
      if (result.success) {
        toast({
          title: 'Cancellation requested',
          description: `An approver must approve cancelling ${receiptNumber} (${formatLkr(amountPaid)}, refund by ${paymentMethodLabel(refund.refundPaymentMethod)}). Complete it from the bill once it is approved.`,
        });
        onOpenChange(false);
        router.refresh();
      } else {
        toast({
          variant: 'destructive',
          title: 'Request failed',
          description: result.message,
        });
      }
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Something went wrong.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!loading) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md gap-0 p-0 overflow-hidden">
        <DialogHeader className="border-b px-4 py-3">
          <DialogTitle className="text-base">Request payment cancellation</DialogTitle>
        </DialogHeader>

        <div className="max-h-[70vh] space-y-3 overflow-y-auto px-4 py-3">
          <p className="text-sm text-muted-foreground">
            Ask to cancel <strong>{receiptNumber}</strong>
            {billNumber ? (
              <>
                {' '}
                on bill <strong>{billNumber}</strong>
              </>
            ) : null}{' '}
            for <strong>{formatLkr(amountPaid)}</strong>. A separate refund receipt is created
            only after an approver approves and you complete it on your own shift. Choose how the
            amount will be refunded.
          </p>

          <RefundMethodFields
            value={refund}
            onChange={(next) => {
              setRefund(next);
              setErrors({});
            }}
            errors={errors}
            disabled={loading}
            allowedMethods={allowedMethods}
            onBanksError={handleBanksError}
          />

          <div className="space-y-1">
            <Label htmlFor="cancel-reason-receipt" className="text-xs font-medium">
              Cancel reason (required)
            </Label>
            <Textarea
              id="cancel-reason-receipt"
              placeholder="e.g. Entered in error / wrong amount"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              className="resize-none text-sm"
              disabled={loading}
            />
          </div>

          <BillApprovalConfirmationsField
            idPrefix="cancel-receipt"
            value={confirmations}
            onChange={setConfirmations}
            disabled={loading}
          />
        </div>

        <DialogFooter className="border-t bg-muted/20 px-4 py-3 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            Back
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleCancel}
            disabled={
              loading ||
              !reason.trim() ||
              !requiredBillApprovalConfirmationsChecked(confirmations)
            }
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Sending…
              </>
            ) : (
              'Request cancellation'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
