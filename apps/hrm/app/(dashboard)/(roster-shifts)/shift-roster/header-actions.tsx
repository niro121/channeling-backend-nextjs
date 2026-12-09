'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { format, parseISO, isValid } from 'date-fns';
import { Send } from 'lucide-react';
import {
  checkPublishRosterPendingHolidaysAction,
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
  Badge,
  Button,
  useToast
} from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import type { LoadRosterParams } from '@/types/roster';
import DialogSoftWarnAck from '../dialog-soft-warn-ack';

type ShiftRosterHeaderActionsProps = {
  initialFilters: LoadRosterParams;
  /** The loaded period has been published. */
  periodPublished?: boolean;
  /** At least one staff row is loaded, so a status is meaningful. */
  hasRoster?: boolean;
};

type SoftAckAction = 'publish';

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

/**
 * Period status. Every allocation saves as a draft the moment it is made, so there is no
 * separate "save" step; this chip says where the loaded period stands instead.
 */
function PeriodStatus({
  published,
  hasRoster
}: {
  published: boolean;
  hasRoster: boolean;
}) {
  if (!hasRoster) return null;
  return (
    <div className="flex items-center gap-2">
      <Badge
        className={
          published
            ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-100'
            : 'bg-amber-100 text-amber-800 hover:bg-amber-100'
        }
      >
        {published ? 'Published' : 'Draft'}
      </Badge>
      <span className="hidden text-xs text-muted-foreground sm:inline">
        {published
          ? 'Changes go through Roster Amendments'
          : 'All changes are saved as you make them'}
      </span>
    </div>
  );
}

export function ShiftRosterHeaderActions({
  initialFilters,
  periodPublished = false,
  hasRoster = false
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
  const [publishIntroOpen, setPublishIntroOpen] = useState(false);
  const [publishIntroLoading, setPublishIntroLoading] = useState(false);
  const [publishBlockOpen, setPublishBlockOpen] = useState(false);
  const [pendingHolidayCount, setPendingHolidayCount] = useState(0);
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
    const result = await publishRosterAction(payload);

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
          action === 'publish'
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

    toast({
      variant: 'success',
      title: 'Success',
      description: 'Roster published.'
    });
    router.refresh();
  };

  if (!canEdit) {
    return (
      <PeriodStatus published={periodPublished} hasRoster={hasRoster} />
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-3">
        <PeriodStatus published={periodPublished} hasRoster={hasRoster} />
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
