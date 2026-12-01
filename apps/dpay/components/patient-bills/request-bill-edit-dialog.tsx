'use client';

import { useEffect, useState } from 'react';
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
} from '@archmage/ui';
import { BillEditDiff } from './bill-edit-diff';
import type { BillEditField, BillEditValues } from '@/types/patient-bill-edit-request';

type RequestBillEditDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  billNumber: string;
  changedFields: BillEditField[];
  previousValues: BillEditValues;
  proposedValues: BillEditValues;
  submitting: boolean;
  onSubmit: (remarks: string) => void;
};

export function RequestBillEditDialog({
  open,
  onOpenChange,
  billNumber,
  changedFields,
  previousValues,
  proposedValues,
  submitting,
  onSubmit,
}: RequestBillEditDialogProps) {
  const [remarks, setRemarks] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (open) {
      setRemarks('');
      setTouched(false);
    }
  }, [open]);

  const missingRemarks = touched && !remarks.trim();

  const handleSubmit = () => {
    setTouched(true);
    if (!remarks.trim()) return;
    onSubmit(remarks.trim());
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg gap-0 p-0 overflow-hidden">
        <DialogHeader className="border-b px-4 py-3">
          <DialogTitle className="text-base">Submit edit for approval</DialogTitle>
        </DialogHeader>

        <div className="max-h-[70vh] space-y-3 overflow-y-auto px-4 py-3">
          <p className="text-sm text-muted-foreground">
            Bill <strong>{billNumber}</strong> will not change until an approver approves this
            request.
          </p>

          <BillEditDiff
            changedFields={changedFields}
            previousValues={previousValues}
            proposedValues={proposedValues}
          />

          <div className="space-y-2">
            <Label htmlFor="edit-request-remarks">
              Remarks <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="edit-request-remarks"
              rows={3}
              placeholder="Why does this bill need to change?"
              value={remarks}
              onChange={(event) => setRemarks(event.target.value)}
              className={missingRemarks ? 'border-destructive' : ''}
              disabled={submitting}
            />
            {missingRemarks ? (
              <p className="text-xs text-destructive">Remarks are required.</p>
            ) : null}
          </div>
        </div>

        <DialogFooter className="border-t px-4 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Back
          </Button>
          <Button type="button" size="sm" onClick={handleSubmit} disabled={submitting}>
            {submitting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Submit request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
