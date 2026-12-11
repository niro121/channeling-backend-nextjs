'use client';

import React, { useState } from 'react';
import moment from 'moment';
import { Pencil } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/hooks/use-toast';
import { usePermissions } from '@/components/hooks/use-permissions';
import { updateShiftEndsAtAction } from '@/app/actions/shift.actions';

const MIN_REASON_LENGTH = 5;
const DATETIME_LOCAL_FORMAT = 'YYYY-MM-DDTHH:mm';

type EditShiftEndsAtButtonProps = {
  shiftId: string;
  startedAt: Date | string;
  endsAt: Date | string;
};

/** Shows "Edit end time" only to users with shifts → edit. The server action enforces the same check. */
export function EditShiftEndsAtButton({ shiftId, startedAt, endsAt }: EditShiftEndsAtButtonProps) {
  const { has } = usePermissions();
  const [open, setOpen] = useState(false);

  if (!has('shifts', 'edit')) return null;

  return (
    <>
      <Button variant="outline" size="sm" className="ml-auto" onClick={() => setOpen(true)}>
        <Pencil className="mr-2 h-4 w-4" />
        Edit end time
      </Button>
      {open && (
        <EditShiftEndsAtDialog
          shiftId={shiftId}
          startedAt={startedAt}
          endsAt={endsAt}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
}

type EditShiftEndsAtDialogProps = EditShiftEndsAtButtonProps & {
  onOpenChange: (open: boolean) => void;
};

// Mounted only while open, so the form starts fresh each time.
function EditShiftEndsAtDialog({ shiftId, startedAt, endsAt, onOpenChange }: EditShiftEndsAtDialogProps) {
  const { toast } = useToast();
  const currentValue = moment(endsAt).format(DATETIME_LOCAL_FORMAT);
  const [value, setValue] = useState(currentValue);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const parsed = value ? new Date(value) : null;
  const isValidDate = parsed !== null && !Number.isNaN(parsed.getTime());
  const isAfterStart =
    parsed !== null && isValidDate && parsed.getTime() > new Date(startedAt).getTime();
  const isUnchanged = value === currentValue;
  const isReasonValid = reason.trim().length >= MIN_REASON_LENGTH;
  const canSave = isValidDate && isAfterStart && !isUnchanged && isReasonValid && !saving;

  const handleSave = async () => {
    if (parsed === null || !isValidDate) return;
    setSaving(true);
    try {
      const result = await updateShiftEndsAtAction({
        shiftId,
        endsAt: parsed.toISOString(),
        reason: reason.trim(),
      });
      if (result.success) {
        toast({
          variant: 'success',
          title: 'Success',
          description: 'Shift end time updated.',
        });
        onOpenChange(false);
      } else {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: result.message,
        });
      }
    } catch (e: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: e instanceof Error ? e.message : 'Failed to update end time.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit shift end time</DialogTitle>
          <DialogDescription>
            The change takes effect immediately and is recorded in the activity log.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-4">
          <div className="grid gap-2">
            <Label>Current end</Label>
            <Input value={moment(endsAt).format('DD/MM/YYYY HH:mm')} readOnly className="bg-muted" />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="shiftEndsAt">
              New end date and time <span className="text-red-600">*</span>
            </Label>
            <Input
              id="shiftEndsAt"
              type="datetime-local"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className={!isAfterStart && isValidDate ? 'border-destructive' : undefined}
            />
            {isValidDate && !isAfterStart && (
              <p className="text-sm text-destructive">
                End date and time must be after the shift started ({moment(startedAt).format('DD/MM/YYYY HH:mm')}).
              </p>
            )}
            {isUnchanged && (
              <p className="text-sm text-muted-foreground">Choose a different date and time to save.</p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="shiftEndsAtReason">
              Reason <span className="text-red-600">*</span>
            </Label>
            <Textarea
              id="shiftEndsAtReason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is the end time being changed?"
              rows={3}
            />
            <p className="text-xs text-muted-foreground">At least {MIN_REASON_LENGTH} characters.</p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={!canSave}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
