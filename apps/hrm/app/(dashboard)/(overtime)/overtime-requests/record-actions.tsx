'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2, X } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Label,
  cn,
  useToast
} from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import { decideExtraDutyAction } from '@/app/actions/overtime-actions/overtime-extra-duty.actions';
import { decideNightOtAction } from '@/app/actions/overtime-actions/overtime-night.actions';
import { decideOvernightOtAction } from '@/app/actions/overtime-actions/overtime-overnight.actions';
import { buttonStyles } from '@/lib/utils/common-styles';
import type { OvertimeDecision, OvertimeHubItem } from '@/types/overtime';

type OvertimeRecordActionsProps = {
  record: OvertimeHubItem;
};

export default function OvertimeRecordActions({
  record
}: OvertimeRecordActionsProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const canDecide = has('overtime-requests', 'edit');
  const isPending = record.status === 'pending';
  const [decision, setDecision] = useState<OvertimeDecision | null>(null);
  const [decisionComment, setDecisionComment] = useState('');
  const [loading, setLoading] = useState(false);

  const closeDialog = () => {
    setDecision(null);
    setDecisionComment('');
  };

  const handleContinue = async () => {
    if (!decision) return;

    if (
      (decision === 'reject' || decision === 'cancel') &&
      !decisionComment.trim()
    ) {
      toast({
        variant: 'destructive',
        title: 'Comment required',
        description: 'Add a decision comment before rejecting or cancelling.'
      });
      return;
    }

    const payload = {
      decision,
      decisionComment: decisionComment.trim() || null
    };

    try {
      setLoading(true);
      const result =
        record.kind === 'extra_duty'
          ? await decideExtraDutyAction(record.id, payload)
          : record.kind === 'night_ot'
            ? await decideNightOtAction(record.id, payload)
            : record.kind === 'overnight_ot'
              ? await decideOvernightOtAction(record.id, payload)
              : {
                  isError: true,
                  errors: { message: 'This overtime source cannot be decided here.' }
                };

      if (result.isError) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (result.errors as { message?: string })?.message ??
            'Decision was not saved.'
        });
        return;
      }

      toast({
        variant: 'success',
        title: 'Success',
        description:
          decision === 'approve'
            ? 'Overtime approved.'
            : decision === 'reject'
              ? 'Overtime rejected.'
              : 'Overtime cancelled.'
      });
      closeDialog();
      router.refresh();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          error instanceof Error ? error.message : 'Decision was not saved.'
      });
    } finally {
      setLoading(false);
    }
  };

  if (!canDecide) return null;

  return (
    <>
      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          disabled={!isPending || loading}
          className="h-8 w-8 rounded-full bg-red-500 text-white hover:bg-red-600 hover:text-white disabled:bg-red-500/40 disabled:text-white"
          aria-label={`Reject overtime for ${record.staffName}`}
          onClick={() => {
            setDecisionComment('');
            setDecision('reject');
          }}
        >
          <X className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          disabled={!isPending || loading}
          className="h-8 w-8 rounded-full bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white disabled:bg-emerald-600/40 disabled:text-white"
          aria-label={`Approve overtime for ${record.staffName}`}
          onClick={() => {
            setDecisionComment('');
            setDecision('approve');
          }}
        >
          <Check className="h-4 w-4" />
        </Button>
        {isPending ? (
          <Button
            type="button"
            variant="ghost"
            className="h-8 px-2 text-xs"
            disabled={loading}
            onClick={() => {
              setDecisionComment('');
              setDecision('cancel');
            }}
          >
            Cancel
          </Button>
        ) : null}
      </div>

      <AlertDialog
        open={decision === 'reject' || decision === 'cancel'}
        onOpenChange={(open) => {
          if (!open && !loading) closeDialog();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {decision === 'cancel'
                ? 'Cancel overtime request?'
                : 'Reject overtime request?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will {decision === 'cancel' ? 'cancel' : 'reject'}{' '}
              {record.formNumber} for {record.staffName} ({record.hours}h). The
              hour amount stays the roster figure.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="ot-reject-comment" className="text-sm font-semibold">
              Decision comment
              <span className="text-red-600"> *</span>
            </Label>
            <textarea
              id="ot-reject-comment"
              className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={decisionComment}
              onChange={(event) => setDecisionComment(event.target.value)}
              placeholder="Reason for rejection"
              disabled={loading}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={loading}
              className={cn('cursor-pointer', buttonStyles.cancel.healthy)}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={loading}
              className={cn(
                'relative cursor-pointer gap-2',
                buttonStyles.delete.danger
              )}
              onClick={(event) => {
                event.preventDefault();
                void handleContinue();
              }}
            >
              {decision === 'cancel' ? 'Cancel form' : 'Reject'}
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={decision === 'approve'}
        onOpenChange={(open) => {
          if (!open && !loading) closeDialog();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Approve overtime request?</AlertDialogTitle>
            <AlertDialogDescription>
              This will approve {record.formNumber} for {record.staffName} (
              {record.hours}h).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-2">
            <Label
              htmlFor="ot-approve-comment"
              className="text-sm font-semibold"
            >
              Decision comment
            </Label>
            <textarea
              id="ot-approve-comment"
              className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={decisionComment}
              onChange={(event) => setDecisionComment(event.target.value)}
              placeholder="Optional note"
              disabled={loading}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={loading}
              className={cn('cursor-pointer', buttonStyles.cancel.healthy)}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={loading}
              className={cn(
                'relative cursor-pointer gap-2',
                buttonStyles.save
              )}
              onClick={(event) => {
                event.preventDefault();
                void handleContinue();
              }}
            >
              Approve
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
