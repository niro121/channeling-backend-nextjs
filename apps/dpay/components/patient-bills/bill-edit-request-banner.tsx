'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, Loader2, XCircle } from 'lucide-react';
import { Button, useToast } from '@archmage/ui';
import { withdrawPatientBillEditAction } from '@/app/actions/patient-bills/bill-edit-request.actions';
import type { BillEditRequestSummary } from '@/types/patient-bill-edit-request';
import { BillEditDiff } from './bill-edit-diff';

type BillEditRequestBannerProps = {
  billId: string;
  summary: BillEditRequestSummary;
  currentUserId?: string | null;
};

function formatWhen(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-GB');
}

/** Shows the pending edit request (with withdraw), or why the last one was rejected. */
export function BillEditRequestBanner({ billId, summary, currentUserId }: BillEditRequestBannerProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [withdrawing, setWithdrawing] = useState(false);
  const { open, latestClosed } = summary;

  if (open) {
    const isMine = Boolean(currentUserId) && open.requestedById === currentUserId;

    const handleWithdraw = async () => {
      setWithdrawing(true);
      try {
        const result = await withdrawPatientBillEditAction(open.id, billId);
        if (result.success) {
          toast({ title: 'Request withdrawn' });
          router.refresh();
        } else {
          toast({ variant: 'destructive', title: 'Could not withdraw', description: result.message });
        }
      } finally {
        setWithdrawing(false);
      }
    };

    return (
      <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="flex items-center gap-2 text-sm font-semibold text-amber-900">
              <Clock className="h-4 w-4" />
              Edit request pending approval
            </p>
            <p className="text-sm text-amber-900/80">
              Requested by {open.requestedByName} on {formatWhen(open.requestedAt)}. The bill keeps
              its current details until this is approved.
            </p>
            <p className="text-sm text-amber-900/80">
              <span className="font-medium">Remarks:</span> {open.remarks}
            </p>
          </div>
          {isMine ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleWithdraw}
              disabled={withdrawing}
            >
              {withdrawing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Withdraw request
            </Button>
          ) : null}
        </div>
        <BillEditDiff
          changedFields={open.changedFields}
          previousValues={open.previousValues}
          proposedValues={open.proposedValues}
        />
      </div>
    );
  }

  if (latestClosed && latestClosed.status === 'rejected') {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-red-900">
          <XCircle className="h-4 w-4" />
          Last edit request was rejected
        </p>
        <p className="mt-1 text-sm text-red-900/80">
          {latestClosed.rejectedByName ? `${latestClosed.rejectedByName}: ` : ''}
          {latestClosed.rejectReason}
        </p>
      </div>
    );
  }

  return null;
}
