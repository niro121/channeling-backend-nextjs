'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Loader2, X } from 'lucide-react';
import {
  Badge,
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
import {
  approvePatientBillEditAction,
  rejectPatientBillEditAction,
  withdrawPatientBillEditAction,
} from '@/app/actions/patient-bills/bill-edit-request.actions';
import { BillEditDiff } from '@/components/patient-bills/bill-edit-diff';
import {
  BILL_EDIT_REQUEST_STATUS,
  billEditStatusLabel,
  type BillEditRequestItem,
} from '@/types/patient-bill-edit-request';
import { cn } from '@/lib/utils';

type ApprovalsContentProps = {
  view: 'attend' | 'mine';
  status: 'open' | 'all';
  canApprove: boolean;
  data: BillEditRequestItem[];
  total: number;
  page: number;
  limit: number;
};

const STATUS_CLASSES: Record<string, string> = {
  pending: 'border-transparent bg-amber-100 text-amber-900 hover:bg-amber-100',
  approved: 'border-transparent bg-emerald-100 text-emerald-800 hover:bg-emerald-100',
  rejected: 'border-transparent bg-red-100 text-red-800 hover:bg-red-100',
  withdrawn: 'border-transparent bg-slate-100 text-slate-800 hover:bg-slate-100',
};

function formatWhen(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-GB');
}

function hrefFor(params: { view: string; status: string; page?: number }): string {
  const query = new URLSearchParams({ type: 'edit', view: params.view, status: params.status });
  if (params.page && params.page > 1) query.set('page', String(params.page));
  return `/approvals?${query.toString()}`;
}

export function ApprovalsContent({
  view,
  status,
  canApprove,
  data,
  total,
  page,
  limit,
}: ApprovalsContentProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<BillEditRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectTouched, setRejectTouched] = useState(false);

  const pageCount = Math.max(1, Math.ceil(total / limit));

  const run = async (
    id: string,
    task: () => Promise<{ success: boolean; message?: string }>,
    successTitle: string
  ): Promise<boolean> => {
    setBusyId(id);
    try {
      const result = await task();
      if (result.success) {
        toast({ title: successTitle });
        router.refresh();
        return true;
      }
      toast({ variant: 'destructive', title: 'Action failed', description: result.message });
      return false;
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Something went wrong.',
      });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async () => {
    setRejectTouched(true);
    if (!rejecting || !rejectReason.trim()) return;
    const ok = await run(
      rejecting.id,
      () => rejectPatientBillEditAction(rejecting.id, rejectReason.trim()),
      'Request rejected'
    );
    if (ok) {
      setRejecting(null);
      setRejectReason('');
      setRejectTouched(false);
    }
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Requests to change a patient bill&apos;s BHT number, dates or customer details. A bill is only
        updated after an approver approves. You cannot approve your own request.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {canApprove ? (
          <Button asChild size="sm" variant={view === 'attend' ? 'default' : 'outline'}>
            <Link href={hrefFor({ view: 'attend', status: 'open' })}>To approve</Link>
          </Button>
        ) : null}
        <Button asChild size="sm" variant={view === 'mine' ? 'default' : 'outline'}>
          <Link href={hrefFor({ view: 'mine', status })}>My requests</Link>
        </Button>
        {view === 'mine' ? (
          <Button asChild size="sm" variant="ghost">
            <Link href={hrefFor({ view: 'mine', status: status === 'open' ? 'all' : 'open' })}>
              {status === 'open' ? 'Show all' : 'Show open only'}
            </Link>
          </Button>
        ) : null}
      </div>

      {data.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          {view === 'attend' ? 'No requests waiting for approval.' : 'No requests to show.'}
        </div>
      ) : (
        <div className="space-y-4">
          {data.map((request) => {
            const busy = busyId === request.id;
            const isPending = request.status === BILL_EDIT_REQUEST_STATUS.pending;
            return (
              <div key={request.id} className="space-y-3 rounded-lg border bg-card p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/patient-bills/${request.billId}`}
                        className="font-semibold hover:underline"
                      >
                        {request.customerName}
                      </Link>
                      <Badge className={cn(STATUS_CLASSES[request.status])}>
                        {billEditStatusLabel(request.status)}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      <span className="font-medium">BHT</span>{' '}
                      <span className="font-mono">{request.bxtNumber}</span>
                      <span className="mx-2">·</span>
                      <span className="font-medium">Bill</span>{' '}
                      <span className="font-mono">{request.billNumber}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Requested by {request.requestedByName} on {formatWhen(request.requestedAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {isPending && view === 'attend' && canApprove ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          className="gap-1.5"
                          disabled={busy}
                          onClick={() =>
                            run(
                              request.id,
                              () => approvePatientBillEditAction(request.id),
                              'Request approved. Bill updated.'
                            )
                          }
                        >
                          {busy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Check className="h-4 w-4" />
                          )}
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="gap-1.5 border-red-300 text-red-700 hover:bg-red-50"
                          disabled={busy}
                          onClick={() => {
                            setRejecting(request);
                            setRejectReason('');
                            setRejectTouched(false);
                          }}
                        >
                          <X className="h-4 w-4" />
                          Reject
                        </Button>
                      </>
                    ) : null}
                    {isPending && view === 'mine' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          run(
                            request.id,
                            () => withdrawPatientBillEditAction(request.id, request.billId),
                            'Request withdrawn'
                          )
                        }
                      >
                        Withdraw
                      </Button>
                    ) : null}
                  </div>
                </div>

                <BillEditDiff
                  changedFields={request.changedFields}
                  previousValues={request.previousValues}
                  proposedValues={request.proposedValues}
                />

                <div className="space-y-1 text-sm">
                  <p>
                    <span className="font-medium">Remarks:</span> {request.remarks}
                  </p>
                  {request.status === BILL_EDIT_REQUEST_STATUS.approved ? (
                    <p className="text-emerald-800">
                      Approved by {request.approvedByName ?? 'Unknown'} on{' '}
                      {formatWhen(request.approvedAt)}
                    </p>
                  ) : null}
                  {request.status === BILL_EDIT_REQUEST_STATUS.rejected ? (
                    <p className="text-red-800">
                      Rejected by {request.rejectedByName ?? 'Unknown'} on{' '}
                      {formatWhen(request.rejectedAt)}: {request.rejectReason}
                    </p>
                  ) : null}
                  {request.status === BILL_EDIT_REQUEST_STATUS.withdrawn ? (
                    <p className="text-muted-foreground">
                      {request.closedReason
                        ? `Closed: ${request.closedReason}`
                        : `Withdrawn on ${formatWhen(request.withdrawnAt)}`}
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pageCount > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Page {page} of {pageCount} · {total} requests
          </span>
          <div className="flex gap-2">
            <Button asChild size="sm" variant="outline" disabled={page <= 1}>
              <Link href={hrefFor({ view, status, page: page - 1 })}>Previous</Link>
            </Button>
            <Button asChild size="sm" variant="outline" disabled={page >= pageCount}>
              <Link href={hrefFor({ view, status, page: page + 1 })}>Next</Link>
            </Button>
          </div>
        </div>
      ) : null}

      <Dialog
        open={Boolean(rejecting)}
        onOpenChange={(next) => {
          if (!next && !busyId) setRejecting(null);
        }}
      >
        <DialogContent className="sm:max-w-md gap-0 p-0 overflow-hidden">
          <DialogHeader className="border-b px-4 py-3">
            <DialogTitle className="text-base">Reject edit request</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 px-4 py-3">
            <Label htmlFor="reject-reason">
              Reason <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="reject-reason"
              rows={3}
              placeholder="Tell the requester why this was rejected"
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
              className={rejectTouched && !rejectReason.trim() ? 'border-destructive' : ''}
            />
            {rejectTouched && !rejectReason.trim() ? (
              <p className="text-xs text-destructive">A rejection reason is required.</p>
            ) : null}
          </div>
          <DialogFooter className="border-t px-4 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRejecting(null)}
              disabled={Boolean(busyId)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={handleReject}
              disabled={Boolean(busyId)}
            >
              {busyId ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
