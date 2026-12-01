'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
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
  Checkbox,
  Label,
  useToast
} from '@archmage/ui';
import { fillNewRosterDraftAction } from '@/app/actions/roster-actions/shift-roster.actions';
import { usePermissions } from '@/components/hooks/use-permissions';
import DialogSoftWarnAck from '../dialog-soft-warn-ack';

type ButtonFillNewProps = {
  /** Loaded roster period, used when the URL has no dates yet. */
  fromDate: string;
  toDate: string;
  roster?: string;
  department?: string;
  unit?: string;
};

/**
 * Grid-toolbar "Fill from Assignments": creates draft duties from the saved Fixed
 * shift assignments for the loaded roster and range. By default only assignments with
 * Auto Assign on are used; the tick in the dialog also includes the ones with it off.
 */
export default function ButtonFillNew({
  fromDate,
  toDate,
  roster,
  department,
  unit
}: ButtonFillNewProps) {
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { has } = usePermissions();
  const canEdit = has('shift-roster', 'edit');

  const [introOpen, setIntroOpen] = useState(false);
  const [introLoading, setIntroLoading] = useState(false);
  const [includeManual, setIncludeManual] = useState(false);
  const [ackOpen, setAckOpen] = useState(false);
  const [ackWarnings, setAckWarnings] = useState<string[]>([]);
  const [ackLoading, setAckLoading] = useState(false);

  if (!canEdit) return null;

  const filters = {
    department: searchParams.get('department') ?? department,
    unit: searchParams.get('unit') ?? unit,
    roster: searchParams.get('roster') ?? roster,
    fromDate: searchParams.get('fromDate') ?? fromDate,
    toDate: searchParams.get('toDate') ?? toDate
  };

  const run = async (acknowledgedWarnings: boolean) => {
    const result = await fillNewRosterDraftAction({
      ...filters,
      ...(includeManual ? { includeManual: true } : {}),
      ...(acknowledgedWarnings ? { acknowledgedWarnings: true } : {})
    });

    if (result.isError) {
      const errorMap = result.errors as Record<
        string,
        string | string[] | boolean | undefined
      >;
      if (errorMap.requiresAck) {
        const softWarnings = Array.isArray(errorMap.softWarnings)
          ? errorMap.softWarnings.filter(
              (item): item is string => typeof item === 'string'
            )
          : [];
        setAckWarnings(
          softWarnings.length
            ? softWarnings
            : [
                typeof errorMap.message === 'string'
                  ? errorMap.message
                  : 'One or more staff have leave overlapping this roster. Continue anyway?'
              ]
        );
        setAckOpen(true);
        return;
      }
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          (typeof errorMap.message === 'string'
            ? errorMap.message
            : undefined) ?? 'Roster workflow action could not be completed.'
      });
      return;
    }

    const created =
      result.data && 'created' in result.data
        ? Number(result.data.created ?? 0)
        : 0;
    const count = (key: string) =>
      result.data && key in result.data
        ? Number((result.data as Record<string, unknown>)[key] ?? 0)
        : 0;
    const notes = [
      count('skippedOccupied')
        ? `${count('skippedOccupied')} occupied day(s)`
        : '',
      count('skippedWeeklyOff')
        ? `${count('skippedWeeklyOff')} weekly-off day(s)`
        : '',
      count('skippedHoliday')
        ? `${count('skippedHoliday')} holiday(s)`
        : '',
      count('skippedHardFail')
        ? `${count('skippedHardFail')} day(s) that failed a roster rule`
        : '',
      count('skippedNotAutoAssign')
        ? `${count('skippedNotAutoAssign')} standing assignment(s) with Auto Assign off (use the planned chip or "Allocate days" on the row)`
        : ''
    ].filter(Boolean);

    toast({
      variant: 'success',
      title: created === 0 ? 'Nothing was created' : 'Success',
      description: `Created ${created} draft cell(s)${
        count('flaggedOnLeave')
          ? `, ${count('flaggedOnLeave')} flagged as leave`
          : ''
      }${notes.length ? `. Skipped: ${notes.join('; ')}` : ''}.`
    });
    router.refresh();
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-9"
        onClick={() => {
          setIncludeManual(false);
          setIntroOpen(true);
        }}
      >
        Fill from Assignments
      </Button>

      <AlertDialog
        open={introOpen}
        onOpenChange={(next) => {
          if (!introLoading) setIntroOpen(next);
        }}
      >
        <AlertDialogContent className="sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Fill from Assignments</AlertDialogTitle>
            <AlertDialogDescription>
              Creates draft duties from the saved shift assignments for the
              loaded range{' '}
              <span className="font-semibold text-foreground">
                {filters.fromDate} – {filters.toDate}
              </span>
              .
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="rounded-md border border-border bg-muted/30 px-3 py-3 text-sm">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              What will happen
            </p>
            <ul className="list-disc space-y-2 pl-4 text-foreground">
              <li>
                Fills <span className="font-semibold">empty days only</span> —
                existing cells are left unchanged.
              </li>
              <li>
                Only <span className="font-semibold">active</span>,{' '}
                <span className="font-semibold">Fixed</span> assignments are
                used. By default that means the ones with{' '}
                <span className="font-semibold">Auto Assign</span> on.
                Assignments with Auto Assign off show as planned chips; fill
                them from the row, or tick the option below.
              </li>
              <li>
                <span className="font-semibold">Leave days</span> — template
                duties are still written; if approved leave covers a day the
                chip is flagged as leave. Leave is never prompted here.
              </li>
              <li>
                <span className="font-semibold">Weekly off days</span> — skipped
                silently and counted in the result message.
              </li>
            </ul>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border px-3 py-3">
            <Checkbox
              id="fill-include-manual"
              checked={includeManual}
              disabled={introLoading}
              onCheckedChange={(value) => setIncludeManual(value === true)}
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <Label
                htmlFor="fill-include-manual"
                className="cursor-pointer text-sm font-semibold text-foreground"
              >
                Include assignments with Auto Assign off
              </Label>
              <p className="text-xs text-muted-foreground">
                Leave this off to keep those staff out of the bulk fill.
              </p>
            </div>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={introLoading}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={introLoading}
              onClick={(event) => {
                event.preventDefault();
                void (async () => {
                  setIntroLoading(true);
                  try {
                    setIntroOpen(false);
                    await run(false);
                  } finally {
                    setIntroLoading(false);
                  }
                })();
              }}
            >
              {introLoading ? 'Starting…' : 'Continue'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DialogSoftWarnAck
        open={ackOpen}
        title="Leave / weekly off overlaps Fill from Assignments"
        warnings={ackWarnings}
        loading={ackLoading}
        onOpenChange={(next) => {
          if (!next) setAckWarnings([]);
          setAckOpen(next);
        }}
        onContinue={async () => {
          setAckLoading(true);
          setAckOpen(false);
          try {
            await run(true);
          } finally {
            setAckLoading(false);
          }
        }}
      />
    </>
  );
}
