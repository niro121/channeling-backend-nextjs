'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format, parseISO } from 'date-fns';
import { ExternalLink, Pencil, RefreshCw, Trash2, X } from 'lucide-react';
import {
  Badge,
  Button,
  CustomAlertDialog,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  useToast
} from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import { removeRosterAllocationDraftAction } from '@/app/actions/roster-actions/shift-roster.actions';
import { cn } from '@/lib/utils';
import { buttonStyles } from '@/lib/utils/common-styles';
import { formatAuditDateTime } from '@/lib/utils/date';
import type { ShiftCell } from '@/types/roster';
import { useShiftRosterUi } from './shift-roster-ui-context';

type OwnerModule = NonNullable<ShiftCell['ownerModule']>;

/** Where a duty that this grid cannot change is maintained. */
const OWNER_INFO: Record<OwnerModule, { href: string; label: string; note: string }> = {
  roster_amendments: {
    href: '/roster-amendments',
    label: 'Roster Amendments',
    note: 'This duty is published or amended. Change it in Roster Amendments.'
  },
  public_holiday: {
    href: '/public-holiday-shifts',
    label: 'Public Holiday Shifts',
    note: 'This is a Public Holiday duty. Change it in Public Holiday Shifts.'
  },
  night: {
    href: '/night-shifts',
    label: 'Night Shifts',
    note: 'Night shift details are kept in Night Shifts.'
  },
  overnight: {
    href: '/overnight-shifts',
    label: 'Overnight Shifts',
    note: 'Overnight shift details are kept in Overnight Shifts.'
  }
};

function sourceLabel(shift: ShiftCell): string {
  if (shift.allocationSource === 'extra') return 'Extra duty (one-off)';
  if (shift.allocationSource === 'standing') return 'Standing assignment';
  return 'Ad-hoc duty';
}

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="text-sm text-foreground">{value || '—'}</p>
    </div>
  );
}

/**
 * Read-only duty details opened from a chip. Replace / Edit / Remove appear only
 * for drafts that Shift Roster owns; everything else points to its owning module.
 */
export default function SheetDutyDetails() {
  const { toast } = useToast();
  const router = useRouter();
  const { has } = usePermissions();
  const { detailTarget, closeDetails, openReplace, openExtra } =
    useShiftRosterUi();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [removing, setRemoving] = useState(false);

  const row = detailTarget?.row ?? null;
  const shift = detailTarget?.shift ?? null;
  const dateIso = detailTarget?.dateIso ?? '';
  const canEdit = has('shift-roster', 'edit');
  const canDelete = has('shift-roster', 'delete');
  const changeable = Boolean(shift?.editableHere);
  const isExtra = shift?.allocationSource === 'extra';
  const owner = shift?.ownerModule ? OWNER_INFO[shift.ownerModule] : null;
  const dayLabel = dateIso ? format(parseISO(dateIso), 'EEEE, dd MMM yyyy') : '';

  const handleRemove = async () => {
    if (!row || !shift) return;
    setRemoving(true);
    const result = await removeRosterAllocationDraftAction({
      allocationId: shift.allocationId,
      staffName: row.staffName,
      staffCode: row.staffCode,
      rosterDate: dateIso
    });
    setRemoving(false);
    setConfirmOpen(false);
    if (result.isError) {
      toast({
        variant: 'destructive',
        title: 'Could not remove',
        description:
          (result.errors as { message?: string })?.message ??
          'Duty could not be removed.'
      });
      return;
    }
    toast({
      variant: 'success',
      title: 'Removed',
      description: 'Draft duty removed.'
    });
    closeDetails();
    router.refresh();
  };

  return (
    <>
      <Sheet
        open={Boolean(detailTarget)}
        onOpenChange={(next) => {
          if (!next) closeDetails();
        }}
      >
        <SheetContent
          side="right"
          className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
        >
          <SheetHeader className="shrink-0 space-y-1 border-b border-border bg-background px-6 py-4 pr-14 text-left">
            <SheetTitle>Duty details</SheetTitle>
            <SheetDescription>
              {row && shift
                ? `${row.staffName} (${row.staffCode}) · ${dayLabel}`
                : 'Select a duty to see its details.'}
            </SheetDescription>
          </SheetHeader>

          {row && shift ? (
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4">
              <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-base font-semibold text-foreground">
                      {shift.label}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {shift.timeRange}
                    </p>
                  </div>
                  <Badge variant="secondary" className="rounded-full capitalize">
                    {String(shift.status)}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <MetaItem label="Source" value={sourceLabel(shift)} />
                  <MetaItem label="Hours" value={`${shift.hours}h`} />
                  <MetaItem label="OT hours" value={`${shift.otHours}h`} />
                  <MetaItem label="Duty place" value={shift.dutyLocation ?? ''} />
                  <MetaItem label="Supervisor" value={shift.supervisorName ?? ''} />
                  <MetaItem label="Roster note" value={shift.comments ?? ''} />
                </div>

                {shift.isLeave || shift.hasApprovedLeave ? (
                  <p className="rounded-md border border-dashed border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
                    Approved leave covers this duty.
                  </p>
                ) : null}
                {shift.holidayId ? (
                  <p className="rounded-md border border-dashed border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-950">
                    Public Holiday duty.
                  </p>
                ) : null}
              </section>

              <section
                className={cn(
                  'space-y-2 rounded-lg border px-4 py-3 text-sm',
                  changeable
                    ? 'border-border bg-background'
                    : 'border-dashed border-muted-foreground/40 bg-muted/30'
                )}
              >
                <p className="font-semibold text-foreground">
                  {changeable ? 'Changes here' : 'Read-only here'}
                </p>
                {changeable ? (
                  <p className="text-xs text-muted-foreground">
                    {isExtra
                      ? 'This is a draft extra duty. You can edit or remove it here.'
                      : 'This is a draft duty. You can replace or remove it here. Replacing it does not change its Shift Assignment.'}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {owner?.note ??
                      'This duty cannot be changed from the grid.'}
                  </p>
                )}
                {!changeable && owner ? (
                  <Link
                    href={owner.href}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary underline underline-offset-2"
                  >
                    Open {owner.label}
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                ) : null}
                {changeable && !isExtra && shift.allocationSource === 'standing' ? (
                  <Link
                    href="/shift-assignment"
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary underline underline-offset-2"
                  >
                    Open Shift Assignment
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                ) : null}
              </section>

              <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground sm:grid-cols-2">
                <p>
                  <span className="font-semibold text-foreground">Created by:</span>{' '}
                  {shift.createdUser?.name ?? '—'}
                  {shift.createdAt ? ` · ${formatAuditDateTime(shift.createdAt)}` : ''}
                </p>
                <p className="sm:text-right">
                  <span className="font-semibold text-foreground">Last updated:</span>{' '}
                  {shift.updatedUser?.name ?? '—'}
                  {shift.updatedAt ? ` · ${formatAuditDateTime(shift.updatedAt)}` : ''}
                </p>
              </div>
            </div>
          ) : null}

          <SheetFooter className="shrink-0 flex-row flex-wrap justify-end gap-2 border-t border-border bg-background px-6 py-4 sm:space-x-0">
            {row && shift && changeable && canDelete ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={removing}
                className="h-9 gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setConfirmOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove duty
              </Button>
            ) : null}
            {row && shift && changeable && canEdit ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 gap-1.5"
                onClick={() =>
                  isExtra
                    ? openExtra({ row, dateIso, shift })
                    : openReplace({ row, dateIso, shift })
                }
              >
                {isExtra ? (
                  <Pencil className="h-3.5 w-3.5" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {isExtra ? 'Edit extra duty' : 'Replace duty'}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={buttonStyles.cancel.normal}
              onClick={() => closeDetails()}
            >
              <X className="h-3.5 w-3.5" />
              Close
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <CustomAlertDialog
        open={confirmOpen}
        handleVisibilityChange={setConfirmOpen}
        loading={removing}
        title="Remove draft duty?"
        description={
          row && shift
            ? `This removes the ${shift.label} draft for ${row.staffName} (${row.staffCode}) on ${dayLabel}. Published and amended duties are not affected.`
            : ''
        }
        handleContinue={handleRemove}
        className={{ actionButton: buttonStyles.delete.danger, cancelButton: "h-9" }}
      />
    </>
  );
}
