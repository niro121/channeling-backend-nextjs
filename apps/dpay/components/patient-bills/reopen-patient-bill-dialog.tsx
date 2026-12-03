'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useToast,
} from '@archmage/ui';
import type { PatientBillDetail } from '@/types/patient-bill';
import { reopenPatientBillAction } from '@/app/actions/patient-bills/patient-bills.actions';

type ReopenPatientBillDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bill: PatientBillDetail;
};

export function ReopenPatientBillDialog({
  open,
  onOpenChange,
  bill,
}: ReopenPatientBillDialogProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  const handleReopen = async () => {
    setLoading(true);
    try {
      const result = await reopenPatientBillAction(bill.id);
      if (result.success) {
        toast({
          title: 'Patient bill reopened',
          description: `${bill.billNumber} is open again and can be edited or cancelled. Close the bill again before printing the professional bill.`,
        });
        onOpenChange(false);
        router.refresh();
      } else {
        toast({
          variant: 'destructive',
          title: 'Reopen failed',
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reverse close status</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Reopen this closed bill? It will return to an open payment status based on amounts
          already recorded. Editing, cancelling, and receipt changes will be allowed again.
          Payments and line items are not changed. Professional bill printing stays unavailable
          until the bill is closed again.
        </p>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            No
          </Button>
          <Button type="button" onClick={handleReopen} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Reopening…
              </>
            ) : (
              'Yes, reopen'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
