'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { format, parseISO, isValid } from 'date-fns';
import { Save, Send, Sparkles } from 'lucide-react';
import {
  checkPublishRosterPendingHolidaysAction,
  fillNewRosterDraftAction,
  fillOldRosterDraftAction,
  publishRosterAction
} from '@/app/actions/roster-actions/shift-roster.actions';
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
  useToast
} from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import type { LoadRosterParams, RosterFilterOption } from '@/types/roster';
import DialogSoftWarnAck from '../dialog-soft-warn-ack';
import DialogCreateFixedRoster, {
  type CreateFixedRosterValues
} from './dialog-create-fixed-roster';

type ShiftRosterHeaderActionsProps = {
  initialFilters: LoadRosterParams;
  rosterOptions?: RosterFilterOption[];
  departmentOptions?: RosterFilterOption[];
  unitOptions?: RosterFilterOption[];
};

type SoftAckAction = 'fillNew' | 'fillOld' | 'publish' | 'createFixed';

type WorkflowFilters = {
  department?: string;
  unit?: string;
  roster?: string;
  fromDate: string;
  toDate: string;
};

function formatRangeLabel(fromDate: string, toDate: string): string {
  const formatOne = (value: string) => {
    if (!value) return '—';
    const parsed = parseISO(value);
    if (!isValid(parsed)) return value;
    return format(parsed, 'dd MMM yyyy');
  };
  return `${formatOne(fromDate)} – ${formatOne(toDate)}`;
}

export function ShiftRosterHeaderActions({
  initialFilters,
  rosterOptions = [],
  departmentOptions = [],
  unitOptions = []
}: ShiftRosterHeaderActionsProps) {
  const { toast } = useToast();
  const { has } = usePermissions();
  const router = useRouter();
  const searchParams = useSearchParams();
  const canEdit = has('shift-roster', 'edit');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmTitle, setConfirmTitle] = useState('Confirm');
  const [confirmWarnings, setConfirmWarnings] = useState<string[]>([]);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [fillIntroOpen, setFillIntroOpen] = useState(false);
  const [fillIntroLoading, setFillIntroLoading] = useState(false);
  const [publishIntroOpen, setPublishIntroOpen] = useState(false);
  const [publishIntroLoading, setPublishIntroLoading] = useState(false);
  const [publishBlockOpen, setPublishBlockOpen] = useState(false);
  const [pendingHolidayCount, setPendingHolidayCount] = useState(0);
  const [createFixedOpen, setCreateFixedOpen] = useState(false);
  const [createFixedLoading, setCreateFixedLoading] = useState(false);
  const pendingActionRef = useRef<SoftAckAction | null>(null);
  const pendingFiltersRef = useRef<WorkflowFilters | null>(null);

  const currentFilters: WorkflowFilters = {
    department: searchParams.get('department') ?? initialFilters.department,
    unit: searchParams.get('unit') ?? initialFilters.unit,
    roster: searchParams.get('roster') ?? initialFilters.roster,
    fromDate: searchParams.get('fromDate') ?? initialFilters.fromDate ?? '',
    toDate: searchParams.get('toDate') ?? initialFilters.toDate ?? ''
  };

  const rangeLabel = formatRangeLabel(
    currentFilters.fromDate,
    currentFilters.toDate
  );

  const publicHolidayPendingHref = (() => {
    const params = new URLSearchParams();
    params.set('status', 'pending_approval');
    if (currentFilters.fromDate) params.set('fromDate', currentFilters.fromDate);
    if (currentFilters.toDate) params.set('toDate', currentFilters.toDate);
    return `/public-holiday-shifts?${params.toString()}`;
  })();

  const openPublishFlow = async () => {
    setPublishIntroLoading(true);
    try {
      const check = await checkPublishRosterPendingHolidaysAction(
        currentFilters
      );
      if (check.isError) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (typeof check.errors.message === 'string'
              ? check.errors.message
              : undefined) ?? 'Could not check public holiday duties.'
        });
        return;
      }
      const pending = check.data?.pendingHolidayCount ?? 0;
      if (pending > 0) {
        setPendingHolidayCount(pending);
        setPublishBlockOpen(true);
        return;
      }
      setPublishIntroOpen(true);
    } finally {
      setPublishIntroLoading(false);
    }
  };

  const runWorkflow = async (
    action: SoftAckAction,
    acknowledgedWarnings = false,
    filtersOverride?: WorkflowFilters
  ) => {
    const filters = filtersOverride ?? currentFilters;
    pendingFiltersRef.current = filters;

    const payload = {
      ...filters,
      ...(acknowledgedWarnings ? { acknowledgedWarnings: true } : {})
    };
    const result =
      action === 'fillNew' || action === 'createFixed'
        ? await fillNewRosterDraftAction(payload)
        : action === 'fillOld'
          ? await fillOldRosterDraftAction(payload)
          : await publishRosterAction(payload);

    if (result.isError) {
      const errorMap = result.errors as Record<
        string,
        string | string[] | boolean | undefined
      >;

      const pendingBlock =
        errorMap.pendingHolidayBlock === 'true' ||
        (Array.isArray(errorMap.pendingHolidayBlock) &&
          errorMap.pendingHolidayBlock[0] === 'true');
      if (action === 'publish' && pendingBlock) {
        const countRaw = Array.isArray(errorMap.pendingHolidayCount)
          ? errorMap.pendingHolidayCount[0]
          : errorMap.pendingHolidayCount;
        const count = Number.parseInt(String(countRaw ?? '0'), 10) || 0;
        setPendingHolidayCount(count);
        setPublishBlockOpen(true);
        return;
      }

      if (errorMap.requiresAck) {
        const softWarnings = Array.isArray(errorMap.softWarnings)
          ? errorMap.softWarnings.filter(
              (item): item is string => typeof item === 'string'
            )
          : [];
        pendingActionRef.current = action;
        setConfirmTitle(
          action === 'createFixed'
            ? 'Leave / weekly off overlaps Create Fixed Roster'
            : action === 'fillNew'
              ? 'Leave / weekly off overlaps Fill New'
              : action === 'publish'
                ? 'Leave / weekly off overlaps publish'
                : 'Leave / weekly off overlaps'
        );
        setConfirmWarnings(
          softWarnings.length
            ? softWarnings
            : [
                typeof errorMap.message === 'string'
                  ? errorMap.message
                  : 'One or more staff have leave overlapping this roster. Continue anyway?'
              ]
        );
        setConfirmOpen(true);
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

    pendingActionRef.current = null;
    pendingFiltersRef.current = null;
    const created =
      result.data && 'created' in result.data
        ? Number(result.data.created ?? 0)
        : 0;
    const skippedOccupied =
      result.data && 'skippedOccupied' in result.data
        ? Number(result.data.skippedOccupied ?? 0)
        : 0;

    const fillCount = (key: string) =>
      result.data && key in result.data
        ? Number((result.data as Record<string, unknown>)[key] ?? 0)
        : 0;
    const fillNotes = [
      skippedOccupied ? `${skippedOccupied} occupied day(s)` : '',
      fillCount('skippedWeeklyOff')
        ? `${fillCount('skippedWeeklyOff')} weekly-off day(s)`
        : '',
      fillCount('skippedHoliday')
        ? `${fillCount('skippedHoliday')} holiday(s)`
        : '',
      fillCount('skippedHardFail')
        ? `${fillCount('skippedHardFail')} day(s) that failed a roster rule`
        : '',
      fillCount('skippedNotAutoAssign')
        ? `${fillCount('skippedNotAutoAssign')} standing assignment(s) with Auto Assign off (use the planned chip or "Allocate days" on the row)`
        : ''
    ].filter(Boolean);
    const filledMessage = `Created ${created} draft cell(s)${
      fillCount('flaggedOnLeave')
        ? `, ${fillCount('flaggedOnLeave')} flagged as leave`
        : ''
    }${fillNotes.length ? `. Skipped: ${fillNotes.join('; ')}` : ''}.`;

    toast({
      variant: 'success',
      title:
        (action === 'fillNew' || action === 'createFixed') && created === 0
          ? 'Nothing was created'
          : 'Success',
      description:
        action === 'fillNew' || action === 'createFixed'
          ? filledMessage
          : action === 'fillOld'
            ? `Copied ${
                result.data && 'copied' in result.data ? result.data.copied : 0
              } allocation(s).`
            : 'Roster published.'
    });
    router.refresh();
  };

  const handleCreateFixed = async (values: CreateFixedRosterValues) => {
    setCreateFixedLoading(true);
    try {
      setCreateFixedOpen(false);
      await runWorkflow('createFixed', false, {
        roster: values.roster,
        fromDate: values.fromDate,
        toDate: values.toDate,
        department: values.department,
        unit: values.unit
      });
    } finally {
      setCreateFixedLoading(false);
    }
  };

  if (!canEdit) return null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9"
          onClick={() => setFillIntroOpen(true)}
        >
          Fill New
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9"
          onClick={() => void runWorkflow('fillOld')}
        >
          Fill Old Roster
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 gap-1.5"
          onClick={() => setCreateFixedOpen(true)}
        >
          <Sparkles className="h-4 w-4" />
          Create Fixed Roster
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 gap-1.5"
          onClick={() =>
            toast({
              title: 'Save Draft',
              description:
                'Allocations are saved as draft when you allocate or edit.'
            })
          }
        >
          <Save className="h-4 w-4" />
          Save Draft
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-9 gap-1.5"
          disabled={publishIntroLoading}
          onClick={() => void openPublishFlow()}
        >
          <Send className="h-4 w-4" />
          {publishIntroLoading ? 'Checking…' : 'Publish Roster'}
        </Button>
      </div>

      <AlertDialog
        open={publishBlockOpen}
        onOpenChange={setPublishBlockOpen}
      >
        <AlertDialogContent className="sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Cannot publish — pending holiday duties
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingHolidayCount} public holiday duty
              {pendingHolidayCount === 1 ? '' : 'ies'} in{' '}
              <span className="font-semibold text-foreground">{rangeLabel}</span>{' '}
              {pendingHolidayCount === 1 ? 'is' : 'are'} still{' '}
              <span className="font-semibold text-foreground">
                Pending Approval
              </span>
              . Approve {pendingHolidayCount === 1 ? 'it' : 'them'} before
              publishing this roster.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-3 text-sm text-foreground">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-destructive">
              Required before publish
            </p>
            <p>
              Open Public Holiday Shifts, set each pending duty to{' '}
              <span className="font-semibold">Approved</span>, then return here
              and publish again.
            </p>
            <p className="mt-3">
              <Link
                href={publicHolidayPendingHref}
                className="font-semibold text-primary underline underline-offset-2 hover:text-primary/80"
                onClick={() => setPublishBlockOpen(false)}
              >
                Open Public Holiday Shifts (Pending Approval)
              </Link>
            </p>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={publishIntroOpen}
        onOpenChange={(next) => {
          if (!publishIntroLoading) setPublishIntroOpen(next);
        }}
      >
        <AlertDialogContent className="sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Publish this roster?</AlertDialogTitle>
            <AlertDialogDescription>
              Publishes draft duties for{' '}
              <span className="font-semibold text-foreground">{rangeLabel}</span>
              . Review the locks below before you continue.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="rounded-md border border-amber-300/70 bg-amber-50 px-3 py-3 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-100">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-200">
              Important — full period lock
            </p>
            <p>
              After publish,{' '}
              <span className="font-semibold">
                every day in this date range
              </span>{' '}
              is locked for direct assign / edit / delete — not only days that
              already have a duty. Empty days in the same week are locked too.
            </p>
          </div>

          <div className="rounded-md border border-border bg-muted/30 px-3 py-3 text-sm">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              What this means
            </p>
            <ul className="list-disc space-y-2 pl-4 text-foreground">
              <li>
                Further changes need{' '}
                <span className="font-semibold">Roster Amendments</span>{' '}
                (Approve applies the change).
              </li>
              <li>
                Public holiday duties must be{' '}
                <span className="font-semibold">Approved</span> first. Pending
                PH duties on this period will block publish.
              </li>
              <li>
                Rejected holiday duties stay rejected and are not published.
              </li>
            </ul>
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={publishIntroLoading}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={publishIntroLoading}
              onClick={(event) => {
                event.preventDefault();
                void (async () => {
                  setPublishIntroLoading(true);
                  try {
                    setPublishIntroOpen(false);
                    await runWorkflow('publish', false);
                  } finally {
                    setPublishIntroLoading(false);
                  }
                })();
              }}
            >
              {publishIntroLoading ? 'Publishing…' : 'Publish Roster'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={fillIntroOpen}
        onOpenChange={(next) => {
          if (!fillIntroLoading) setFillIntroOpen(next);
        }}
      >
        <AlertDialogContent className="sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Fill New from Auto Assign</AlertDialogTitle>
            <AlertDialogDescription>
              Creates draft duties for the loaded range{' '}
              <span className="font-semibold text-foreground">{rangeLabel}</span>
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
                Only staff with an{' '}
                <span className="font-semibold">active</span>,{' '}
                <span className="font-semibold">Fixed</span>,{' '}
                <span className="font-semibold">Auto Assign</span> standing
                assignment are included. Assignments with Auto Assign off show as
                planned chips; fill them from the row.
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

          <AlertDialogFooter>
            <AlertDialogCancel disabled={fillIntroLoading}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={fillIntroLoading}
              onClick={(event) => {
                event.preventDefault();
                void (async () => {
                  setFillIntroLoading(true);
                  try {
                    setFillIntroOpen(false);
                    await runWorkflow('fillNew', false);
                  } finally {
                    setFillIntroLoading(false);
                  }
                })();
              }}
            >
              {fillIntroLoading ? 'Starting…' : 'Continue'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DialogCreateFixedRoster
        open={createFixedOpen}
        loading={createFixedLoading}
        rosterOptions={rosterOptions}
        departmentOptions={departmentOptions}
        unitOptions={unitOptions}
        initial={{
          roster: currentFilters.roster ?? '',
          fromDate: currentFilters.fromDate,
          toDate: currentFilters.toDate,
          department: currentFilters.department,
          unit: currentFilters.unit
        }}
        onOpenChange={setCreateFixedOpen}
        onConfirm={(values) => void handleCreateFixed(values)}
      />

      <DialogSoftWarnAck
        open={confirmOpen}
        title={confirmTitle}
        warnings={confirmWarnings}
        loading={confirmLoading}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            pendingActionRef.current = null;
            pendingFiltersRef.current = null;
            setConfirmWarnings([]);
          }
          setConfirmOpen(nextOpen);
        }}
        onContinue={async () => {
          const action = pendingActionRef.current;
          if (!action) {
            setConfirmOpen(false);
            return;
          }
          setConfirmLoading(true);
          setConfirmOpen(false);
          try {
            await runWorkflow(
              action,
              true,
              pendingFiltersRef.current ?? undefined
            );
          } finally {
            setConfirmLoading(false);
          }
        }}
      />
    </>
  );
}
