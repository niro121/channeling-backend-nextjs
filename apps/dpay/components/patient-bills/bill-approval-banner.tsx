'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import { Button, useToast } from '@archmage/ui';
import {
  completeBillApprovalAction,
  withdrawBillApprovalAction
} from '@/app/actions/patient-bills/bill-approval-request.actions';
import { formatLkr } from '@/lib/patient-bills/calculations';
import { paymentMethodLabel } from '@/lib/receipts/helpers';
import {
  BILL_APPROVAL_STATUS,
  BILL_APPROVAL_TYPE,
  billApprovalFreezesBill,
  billApprovalTypeLabel,
  billApprovalTypeNoun,
  type BillApprovalRequestItem,
  type BillApprovalSummary
} from '@/types/patient-bill-approval-request';

type BillApprovalBannerProps = {
  billId: string;
  summary: BillApprovalSummary;
  currentUserId?: string | null;
  /** Called with the refund receipt number when an approved request is completed. */
  onCompleted?: (refundReceiptNumber: string) => void;
};

function formatWhen(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-GB');
}

export function completeButtonLabel(request: BillApprovalRequestItem): string {
  const amount = formatLkr(request.amount);
  if (request.type === BILL_APPROVAL_TYPE.BILL_CANCEL) {
    return request.amount > 0 ? `Cancel bill and refund ${amount}` : 'Cancel bill';
  }
  if (request.type === BILL_APPROVAL_TYPE.RECEIPT_CANCEL) return `Cancel payment and refund ${amount}`;
  if (request.type === BILL_APPROVAL_TYPE.ORIGINAL_COPY) return 'Allow original copy';
  return `Refund ${amount}`;
}

function RequestDetails({ request }: { request: BillApprovalRequestItem }) {
  return (
    <div className="space-y-0.5 text-sm">
      {request.receiptNumber ? (
        <p>
          <span className="font-medium">Receipt:</span> {request.receiptNumber}
        </p>
      ) : null}
      {request.amount > 0 ? (
        <p>
          <span className="font-medium">Amount:</span> {formatLkr(request.amount)}
          {request.refundPaymentMethod !== null
            ? ` · refund by ${paymentMethodLabel(request.refundPaymentMethod)}`
            : ''}
        </p>
      ) : null}
      <p>
        <span className="font-medium">Remarks:</span> {request.remarks}
      </p>
    </div>
  );
}

/** One open request (pending or approved), with the actions its requester can take. */
function OpenRequestBanner({
  billId,
  request,
  currentUserId,
  onCompleted
}: {
  billId: string;
  request: BillApprovalRequestItem;
  currentUserId?: string | null;
  onCompleted?: (refundReceiptNumber: string) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState<'complete' | 'withdraw' | null>(null);

  const isMine = Boolean(currentUserId) && request.requestedById === currentUserId;
  const isPending = request.status === BILL_APPROVAL_STATUS.PENDING;
  const freezes = billApprovalFreezesBill(request.type);
  const noun = billApprovalTypeNoun(request.type);

  const handleWithdraw = async () => {
    setBusy('withdraw');
    try {
      const result = await withdrawBillApprovalAction(request.id, billId);
      if (result.success) {
        toast({ title: 'Request withdrawn' });
        router.refresh();
      } else {
        toast({ variant: 'destructive', title: 'Could not withdraw', description: result.message });
      }
    } finally {
      setBusy(null);
    }
  };

  const handleComplete = async () => {
    setBusy('complete');
    try {
      const result = await completeBillApprovalAction(request.id);
      if (result.success) {
        toast({ title: 'Done', description: result.message });
        if (result.reference) onCompleted?.(result.reference);
        router.refresh();
      } else {
        toast({ variant: 'destructive', title: 'Could not complete', description: result.message });
      }
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Something went wrong.'
      });
    } finally {
      setBusy(null);
    }
  };

  if (isPending) {
    return (
      <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="flex items-center gap-2 text-sm font-semibold text-amber-900">
              <Clock className="h-4 w-4" />
              {billApprovalTypeLabel(request.type)} pending approval
            </p>
            <p className="text-sm text-amber-900/80">
              {isMine
                ? freezes
                  ? `Awaiting approval. You cannot end your shift until this is approved and completed, withdrawn, or rejected.`
                  : 'Awaiting approval.'
                : `Requested by ${request.requestedByName} on ${formatWhen(request.requestedAt)}.`}{' '}
              {freezes
                ? 'The bill cannot be paid or edited while this is open.'
                : 'The bill keeps printing as a duplicate until it is approved and completed.'}
            </p>
          </div>
          {isMine ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleWithdraw}
              disabled={busy !== null}
            >
              {busy === 'withdraw' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Withdraw request
            </Button>
          ) : null}
        </div>
        <div className="text-amber-900/90">
          <RequestDetails request={request} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
            <CheckCircle2 className="h-4 w-4" />
            {billApprovalTypeLabel(request.type)} approved
          </p>
          <p className="text-sm text-emerald-900/80">
            {isMine
              ? `Approved by ${request.approvedByName ?? 'an approver'} on ${formatWhen(request.approvedAt)}. ${
                  freezes
                    ? `Complete the ${noun} now. The refund is posted on your active shift.`
                    : 'Complete it to allow the original copy to be printed.'
                }`
              : `Requested by ${request.requestedByName}. Only they can complete this ${noun}.`}
          </p>
        </div>
        {isMine ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={handleComplete}
              disabled={busy !== null}
            >
              {busy === 'complete' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              {completeButtonLabel(request)}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleWithdraw}
              disabled={busy !== null}
            >
              {busy === 'withdraw' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Withdraw
            </Button>
          </div>
        ) : null}
      </div>
      <div className="text-emerald-900/90">
        <RequestDetails request={request} />
      </div>
    </div>
  );
}

function RejectedNotice({ request }: { request: BillApprovalRequestItem }) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-red-900">
        <XCircle className="h-4 w-4" />
        Last {billApprovalTypeNoun(request.type)} request was rejected
      </p>
      <p className="mt-1 text-sm text-red-900/80">
        {request.rejectedByName ? `${request.rejectedByName}: ` : ''}
        {request.rejectReason}
      </p>
    </div>
  );
}

/**
 * Open requests on this bill: cancel / refund requests (which freeze the bill) and original copy
 * requests (which do not). Also shows why the last request was rejected.
 */
export function BillApprovalBanner({
  billId,
  summary,
  currentUserId,
  onCompleted
}: BillApprovalBannerProps) {
  const { open, latestClosed, originalCopy } = summary;

  const openOriginalCopy =
    originalCopy && originalCopy.status !== BILL_APPROVAL_STATUS.REJECTED ? originalCopy : null;
  const rejected = [
    latestClosed && latestClosed.status === BILL_APPROVAL_STATUS.REJECTED ? latestClosed : null,
    originalCopy && originalCopy.status === BILL_APPROVAL_STATUS.REJECTED ? originalCopy : null
  ].filter((item): item is BillApprovalRequestItem => Boolean(item));

  if (!open && !openOriginalCopy && rejected.length === 0) return null;

  return (
    <div className="space-y-3">
      {open ? (
        <OpenRequestBanner
          billId={billId}
          request={open}
          currentUserId={currentUserId}
          onCompleted={onCompleted}
        />
      ) : null}
      {openOriginalCopy ? (
        <OpenRequestBanner
          billId={billId}
          request={openOriginalCopy}
          currentUserId={currentUserId}
        />
      ) : null}
      {rejected.map((request) => (
        <RejectedNotice key={request.id} request={request} />
      ))}
    </div>
  );
}
