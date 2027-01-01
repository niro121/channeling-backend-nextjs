'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Row } from '@tanstack/react-table';
import { Check, Pencil, X } from 'lucide-react';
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
import { buttonStyles } from '@/lib/utils/common-styles';
import type { ExtraDutyRecord, OvertimeDecision } from '@/types/overtime';

type ExtraDutyRecordActionsProps = {
  row: Row<ExtraDutyRecord>;
  onEdit?: (record: ExtraDutyRecord) => void;
};

export default function ExtraDutyRecordActions({
  row,
  onEdit
}: ExtraDutyRecordActionsProps) {
  const record = row.original;
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const canEdit = has('overtime-requests', 'edit');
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
    try {
      setLoading(true);
      const result = await decideExtraDutyAction(record.id, {
        decision,
        decisionComment: decisionComment.trim() || null
      });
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
        title: 'Saved',
        description: `Extra duty OT ${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'cancelled'}.`
      });
      closeDialog();
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="flex items-center justify-end gap-2">
        {canEdit ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            aria-label={`Edit ${record.formNumber}`}
            onClick={() => onEdit?.(record)}
          >
            <Pencil className="h-4 w-4" />
          </Button>
        ) : null}
        {canEdit ? (
          <>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={!isPending || loading}
              className="h-8 w-8 rounded-full bg-red-500 text-white hover:bg-red-600 hover:text-white"
              aria-label={`Reject ${record.formNumber}`}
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
              className="h-8 w-8 rounded-full bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white"
              aria-label={`Approve ${record.formNumber}`}
              onClick={() => {
                setDecisionComment('');
                setDecision('approve');
              }}
            >
              <Check className="h-4 w-4" />
            </Button>
          </>
        ) : null}
        {canEdit && isPending ? (
          <Button
            type="button"
            variant="ghost"
            className="h-8 px-2 text-xs"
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
        open={decision !== null}
        onOpenChange={(open) => {
          if (!open && !loading) closeDialog();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {decision === 'approve'
                ? 'Approve these OT hours?'
                : decision === 'reject'
                  ? 'Reject these OT hours?'
                  : 'Cancel this OT form?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {record.formNumber} for {record.staffName} ({record.hours}h). The
              hour amount stays the roster figure.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {decision === 'reject' || decision === 'cancel' ? (
            <div className="space-y-2 py-2">
              <Label htmlFor="extra-duty-decision-comment">
                Decision comment
                <span className="text-red-600"> *</span>
              </Label>
              <textarea
                id="extra-duty-decision-comment"
                className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={decisionComment}
                onChange={(event) => setDecisionComment(event.target.value)}
                disabled={loading}
              />
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={loading}>Back</AlertDialogCancel>
            <AlertDialogAction
              disabled={loading}
              className={cn(
                decision === 'approve'
                  ? buttonStyles.save
                  : buttonStyles.delete.danger
              )}
              onClick={(event) => {
                event.preventDefault();
                void handleContinue();
              }}
            >
              Continue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
