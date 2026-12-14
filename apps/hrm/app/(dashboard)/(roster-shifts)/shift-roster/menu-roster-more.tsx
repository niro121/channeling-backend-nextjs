'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { format, isValid, parseISO } from 'date-fns';
import { MoreHorizontal, Trash2 } from 'lucide-react';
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  useToast
} from '@archmage/ui';
import {
  clearShiftRosterDraftsAction,
  previewClearShiftRosterDraftsAction
} from '@/app/actions/roster-actions/shift-roster.actions';
import { usePermissions } from '@/components/hooks/use-permissions';
import type {
  ClearShiftRosterDraftsData,
  ClearShiftRosterDraftsRequest
} from '@/types/roster';

type MenuRosterMoreProps = {
  /** Loaded roster period, used when the URL has no dates yet. */
  fromDate: string;
  toDate: string;
  roster?: string;
  department?: string;
  unit?: string;
  /** The loaded period is published, so there is nothing to clear. */
  periodPublished: boolean;
};

function dayLabel(iso: string): string {
  const parsed = parseISO(iso);
  return isValid(parsed) ? format(parsed, 'dd MMM yyyy') : iso;
}

/**
 * Grid-toolbar "More" menu. Holds the rarely used, destructive "Clear drafts for this
 * range". It removes Shift Roster drafts only (never published, amended or other-module
 * duties) after a confirmation that shows exactly how many duties go.
 */
export default function MenuRosterMore({
  fromDate,
  toDate,
  roster,
  department,
  unit,
  periodPublished
}: MenuRosterMoreProps) {
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { has } = usePermissions();
  const canDelete = has('shift-roster', 'delete');

  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<ClearShiftRosterDraftsData | null>(
    null
  );
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const requestRef = useRef(0);

  const filters = {
    department: searchParams.get('department') ?? department,
    unit: searchParams.get('unit') ?? unit,
    roster: searchParams.get('roster') ?? roster,
    fromDate: searchParams.get('fromDate') ?? fromDate,
    toDate: searchParams.get('toDate') ?? toDate
  };
  const request: ClearShiftRosterDraftsRequest = filters;
  const requestKey = JSON.stringify(request);

  // The grid can also be narrowed by designation, grade and staff search. Those are not
  // applied by this action, so clearing under them would remove more than is on screen.
  const narrowedByUnsupportedFilter = Boolean(
    searchParams.get('designation') ||
      searchParams.get('staffGrade') ||
      searchParams.get('search')
  );

  useEffect(() => {
    if (!open) return;
    const ticket = ++requestRef.current;
    setPreviewLoading(true);
    setPreview(null);
    setPreviewError('');
    void (async () => {
      const result = await previewClearShiftRosterDraftsAction(
        JSON.parse(requestKey) as ClearShiftRosterDraftsRequest
      );
      if (ticket !== requestRef.current) return;
      setPreviewLoading(false);
      if (result.isError || !result.data) {
        setPreviewError(
          (typeof result.errors.message === 'string'
            ? result.errors.message
            : undefined) ?? 'Could not count the draft duties.'
        );
        return;
      }
      setPreview(result.data);
    })();
  }, [open, requestKey]);

  if (!canDelete || periodPublished) return null;

  const scopeParts = [
    filters.department ? 'department' : '',
    filters.unit ? 'unit' : '',
    filters.roster ? 'roster' : ''
  ].filter(Boolean);

  const clear = async () => {
    setClearing(true);
    try {
      const result = await clearShiftRosterDraftsAction(request);
      if (result.isError || !result.data) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (typeof result.errors.message === 'string'
              ? result.errors.message
              : undefined) ?? 'Could not clear the draft duties.'
        });
        return;
      }
      toast({
        variant: 'success',
        title: 'Draft duties cleared',
        description: `Deleted ${result.data.deletedCount} draft duty(ies) for ${result.data.staffCount} staff.${
          result.data.skippedLockedCount
            ? ` ${result.data.skippedLockedCount} other duty(ies) were left unchanged.`
            : ''
        }`
      });
      setOpen(false);
      router.refresh();
    } finally {
      setClearing(false);
    }
  };

  const nothingToClear = !!preview && preview.deletedCount === 0;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 gap-1.5"
          >
            <MoreHorizontal className="h-4 w-4" />
            More
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="text-xs uppercase text-muted-foreground">
            Draft duties
          </DropdownMenuLabel>
          <DropdownMenuItem
            disabled={narrowedByUnsupportedFilter}
            className="gap-2 text-destructive focus:text-destructive"
            onSelect={() => setOpen(true)}
          >
            <Trash2 className="h-4 w-4" />
            Clear drafts for this range
          </DropdownMenuItem>
          {narrowedByUnsupportedFilter ? (
            <p className="px-2 pb-1.5 text-xs text-muted-foreground">
              Clear the designation, grade and staff search filters first, so
              only what you see is cleared.
            </p>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!clearing) setOpen(next);
        }}
      >
        <AlertDialogContent className="sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Clear drafts for this range?</AlertDialogTitle>
            <AlertDialogDescription>
              Deletes the draft duties in{' '}
              <span className="font-semibold text-foreground">
                {dayLabel(filters.fromDate)} – {dayLabel(filters.toDate)}
              </span>
              . This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="rounded-md border border-border bg-muted/30 px-3 py-3 text-sm">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              What will happen
            </p>
            {previewLoading ? (
              <p className="text-muted-foreground">Counting…</p>
            ) : previewError ? (
              <p className="text-destructive">{previewError}</p>
            ) : preview ? (
              <p className="text-base font-semibold text-foreground">
                {preview.deletedCount === 0
                  ? 'There are no draft duties to clear.'
                  : `${preview.deletedCount} draft duty(ies) for ${preview.staffCount} staff will be deleted`}
              </p>
            ) : null}
            <ul className="mt-2 list-disc space-y-1.5 pl-4 text-foreground">
              <li>
                {scopeParts.length
                  ? `Limited to the loaded ${scopeParts.join(', ')} filter${
                      scopeParts.length > 1 ? 's' : ''
                    }.`
                  : 'No department, unit or roster filter is set, so every department is included.'}
              </li>
              <li>
                Published and amended duties, and Public Holiday, Night and
                Overnight duties, are never touched
                {preview && preview.skippedLockedCount > 0
                  ? ` (${preview.skippedLockedCount} in this range)`
                  : ''}
                .
              </li>
            </ul>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={
                clearing || previewLoading || !preview || nothingToClear
              }
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(event) => {
                event.preventDefault();
                void clear();
              }}
            >
              {clearing
                ? 'Clearing…'
                : preview && preview.deletedCount > 0
                  ? `Delete ${preview.deletedCount} draft duty(ies)`
                  : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
