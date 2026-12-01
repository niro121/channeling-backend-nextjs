'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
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
import { requestOriginalCopyApprovalAction } from '@/app/actions/patient-bills/bill-approval-request.actions';
import {
  emptyBillApprovalConfirmations,
  type BillApprovalConfirmations,
} from '@/types/patient-bill-approval-request';
import {
  BillApprovalConfirmationsField,
  requiredBillApprovalConfirmationsChecked,
} from './bill-approval-confirmations';

type RequestOriginalCopyDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  billId: string;
  billNumber: string;
};

export function RequestOriginalCopyDialog({
  open,
  onOpenChange,
  billId,
  billNumber,
}: RequestOriginalCopyDialogProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [reason, setReason] = useState('');
  const [confirmations, setConfirmations] = useState<BillApprovalConfirmations>(() =>
    emptyBillApprovalConfirmations()
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setConfirmations(emptyBillApprovalConfirmations());
  }, [open]);

  const handleSubmit = async () => {
    const trimmed = reason.trim();
    if (!trimmed) {
      toast({
        variant: 'destructive',
        title: 'Reason required',
        description: 'Please enter why another original copy is needed.',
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
      const result = await requestOriginalCopyApprovalAction(billId, trimmed, confirmations);
      if (result.success) {
        toast({
          title: 'Original copy requested',
          description: 'An approver must approve it. Then complete it from the bill to print the original.',
        });
        onOpenChange(false);
        router.refresh();
      } else {
        toast({ variant: 'destructive', title: 'Request failed', description: result.message });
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
          <DialogTitle className="text-base">Request original copy</DialogTitle>
        </DialogHeader>

        <div className="max-h-[70vh] space-y-3 overflow-y-auto px-4 py-3">
          <p className="text-sm text-muted-foreground">
            Bill <strong>{billNumber}</strong> has already printed its original copy. Printing again
            gives a duplicate. An approver in the Approval Center must approve one more original copy.
          </p>

          <div className="space-y-1">
            <Label htmlFor="original-copy-reason" className="text-xs font-medium">
              Reason (required)
            </Label>
            <Textarea
              id="original-copy-reason"
              placeholder="e.g. Original copy lost by the patient"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              className="resize-none text-sm"
              disabled={loading}
            />
          </div>

          <BillApprovalConfirmationsField
            idPrefix="original-copy"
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
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={
              loading || !reason.trim() || !requiredBillApprovalConfirmationsChecked(confirmations)
            }
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Sending…
              </>
            ) : (
              'Request original copy'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
