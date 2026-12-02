'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeftRight, Clock3, Pencil, Trash2 } from 'lucide-react';
import { Button, CustomAlertDialog, useToast } from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import { deleteDutyAllocationAction } from '@/app/actions/roster-actions/duty-roster.actions';
import { isDutyRowWriteLocked } from '@/lib/helpers/roster/duty-write-lock.helper';
import type { DutyRosterRow } from '@/types/roster';
import { useDutyRosterUi } from './duty-roster-ui-context';
import { buttonStyles } from '@/lib/utils/common-styles';

type DutyRecordActionsProps = {
  record: DutyRosterRow;
  /** Called after a successful delete (e.g. close / prune a parent dialog). */
  onDeleted?: (id: string) => void;
};

export default function DutyRecordActions({
  record,
  onDeleted
}: DutyRecordActionsProps) {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const { openEdit, openSwap, openHistory } = useDutyRosterUi();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const canEdit = has('shift-roster', 'edit');
  const canDelete = has('shift-roster', 'delete');
  const isLocked = isDutyRowWriteLocked(record);

  return (
    <>
      <div className="flex items-center justify-end gap-1.5">
        {canEdit ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-muted-foreground hover:text-foreground disabled:opacity-40"
            aria-label={
              isLocked
                ? `Swap blocked — published duty for ${record.staffName}`
                : `Swap duty for ${record.staffName}`
            }
            title={
              isLocked
                ? 'Published — use Roster Amendments to swap'
                : undefined
            }
            disabled={isLocked}
            onClick={() => openSwap(record)}
          >
            <ArrowLeftRight className="h-4 w-4" />
          </Button>
        ) : null}
        {canEdit ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            aria-label={
              isLocked
                ? `View locked duty for ${record.staffName}`
                : `Edit duty for ${record.staffName}`
            }
            title={
              isLocked
                ? 'Published — open to review; changes need Amendments'
                : undefined
            }
            onClick={() => openEdit(record)}
          >
            <Pencil className="h-4 w-4" />
          </Button>
        ) : null}
        {canDelete ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
            aria-label={
              isLocked
                ? `Delete blocked — published duty for ${record.staffName}`
                : `Delete duty for ${record.staffName}`
            }
            title={
              isLocked
                ? 'Published — use Roster Amendments instead of delete'
                : undefined
            }
            disabled={isLocked}
            onClick={() => setOpen(true)}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        ) : null}
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-8 w-8 text-muted-foreground hover:text-foreground"
          aria-label={`History for ${record.staffName}`}
          onClick={() => openHistory(record)}
        >
          <Clock3 className="h-4 w-4" />
        </Button>
      </div>

      <CustomAlertDialog
        open={open}
        handleVisibilityChange={setOpen}
        loading={loading}
        title="Delete duty assignment?"
        description={
          isLocked
            ? `This duty or its roster period is published. Use a roster amendment before removing ${record.staffName} (${record.staffCode}).`
            : `This will remove ${record.staffName} (${record.staffCode}) from this duty date.`
        }
        handleContinue={async () => {
          setLoading(true);
          const result = await deleteDutyAllocationAction(record.id);
          setLoading(false);
          if (result.isError) {
            toast({
              variant: 'destructive',
              title: 'Error',
              description:
                (result.errors as { message?: string })?.message ??
                'Duty allocation could not be deleted.'
            });
            return;
          }
          toast({
            variant: 'success',
            title: 'Success',
            description: 'Duty allocation deleted.'
          });
          setOpen(false);
          onDeleted?.(record.id);
          router.refresh();
        }}
        className={{ actionButton: buttonStyles.delete.danger }}
      />
    </>
  );
}
