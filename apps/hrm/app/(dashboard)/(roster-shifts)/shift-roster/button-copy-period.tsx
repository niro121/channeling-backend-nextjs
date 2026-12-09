'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { Copy } from 'lucide-react';
import {
  Button,
  Checkbox,
  DateRangePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  useToast
} from '@archmage/ui';
import {
  copyFromPreviousPeriodAction,
  previewCopyFromPreviousPeriodAction
} from '@/app/actions/roster-actions/shift-roster.actions';
import { usePermissions } from '@/components/hooks/use-permissions';
import {
  COPY_PERIOD_SOURCE_LABELS,
  COPY_PERIOD_SOURCES,
  describeCopySkips,
  type CopyPeriodSource
} from '@/lib/helpers/roster/copy-period';
import { cn } from '@/lib/utils';
import type {
  CopyFromPreviousPeriodData,
  CopyFromPreviousPeriodRequest
} from '@/types/roster';

type ButtonCopyPeriodProps = {
  /** Loaded roster period, used when the URL has no dates yet. */
  fromDate: string;
  toDate: string;
  roster?: string;
  department?: string;
  unit?: string;
};

const SOURCE_HINTS: Record<CopyPeriodSource, string> = {
  previous_week: 'The same days, 7 days earlier',
  previous_month: 'The same days, one month earlier',
  same_length: 'The period just before this one, same length',
  custom: 'Pick any dates to copy from'
};

function dayLabel(iso: string): string {
  const parsed = parseISO(iso);
  return isValid(parsed) ? format(parsed, 'dd MMM yyyy') : iso;
}

/** A sensible starting source for the loaded range: a week, a month, or the period before. */
function defaultSource(fromDate: string, toDate: string): CopyPeriodSource {
  const from = parseISO(fromDate);
  const to = parseISO(toDate);
  if (!isValid(from) || !isValid(to)) return 'previous_week';
  const length = differenceInCalendarDays(to, from) + 1;
  if (length === 7) return 'previous_week';
  if (length >= 28 && length <= 31) return 'previous_month';
  return 'same_length';
}

/**
 * Grid-toolbar "Copy from previous period". One dialog replaces Fill Old Roster and
 * Copy Previous Week / Month: pick where to copy from, see exactly what will be copied
 * and skipped, then confirm. Published duties are the source by default; drafts are opt-in.
 */
export default function ButtonCopyPeriod({
  fromDate,
  toDate,
  roster,
  department,
  unit
}: ButtonCopyPeriodProps) {
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { has } = usePermissions();
  const canCopy = has('shift-roster', 'add');

  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<CopyPeriodSource>('previous_week');
  const [customRange, setCustomRange] = useState<{
    from?: string;
    to?: string;
  }>({});
  const [includeDrafts, setIncludeDrafts] = useState(false);
  const [preview, setPreview] = useState<CopyFromPreviousPeriodData | null>(
    null
  );
  const [previewError, setPreviewError] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const requestRef = useRef(0);

  const filters = {
    department: searchParams.get('department') ?? department,
    unit: searchParams.get('unit') ?? unit,
    roster: searchParams.get('roster') ?? roster,
    fromDate: searchParams.get('fromDate') ?? fromDate,
    toDate: searchParams.get('toDate') ?? toDate
  };

  const request: CopyFromPreviousPeriodRequest = {
    ...filters,
    source,
    ...(source === 'custom'
      ? { customFrom: customRange.from, customTo: customRange.to }
      : {}),
    ...(includeDrafts ? { includeDrafts: true } : {})
  };
  const needsCustomDates =
    source === 'custom' && (!customRange.from || !customRange.to);

  const requestKey = JSON.stringify(request);

  // Keep the preview in step with the options. Stale responses are dropped.
  useEffect(() => {
    if (!open) return;
    if (needsCustomDates) {
      setPreview(null);
      setPreviewError('');
      setPreviewLoading(false);
      return;
    }
    const ticket = ++requestRef.current;
    setPreviewLoading(true);
    const timer = setTimeout(() => {
      void (async () => {
        const result = await previewCopyFromPreviousPeriodAction(
          JSON.parse(requestKey) as CopyFromPreviousPeriodRequest
        );
        if (ticket !== requestRef.current) return;
        setPreviewLoading(false);
        if (result.isError || !result.data) {
          setPreview(null);
          setPreviewError(
            (typeof result.errors.message === 'string'
              ? result.errors.message
              : undefined) ?? 'Could not check what would be copied.'
          );
          return;
        }
        setPreviewError('');
        setPreview(result.data);
      })();
    }, 250);
    return () => clearTimeout(timer);
  }, [open, requestKey, needsCustomDates]);

  if (!canCopy) return null;

  const openDialog = () => {
    setSource(defaultSource(filters.fromDate, filters.toDate));
    setCustomRange({});
    setIncludeDrafts(false);
    setPreview(null);
    setPreviewError('');
    setOpen(true);
  };

  const confirm = async () => {
    setSaving(true);
    try {
      const result = await copyFromPreviousPeriodAction(request);
      if (result.isError || !result.data) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            (typeof result.errors.message === 'string'
              ? result.errors.message
              : undefined) ?? 'Could not copy from the previous period.'
        });
        return;
      }
      const notes = describeCopySkips(result.data);
      toast({
        variant: 'success',
        title: result.data.copied === 0 ? 'Nothing was copied' : 'Success',
        description: `Copied ${result.data.copied} duty(ies) as draft${
          notes.length ? `. Skipped: ${notes.join('; ')}` : ''
        }.`
      });
      setOpen(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  const skipNotes = preview ? describeCopySkips(preview) : [];
  const canConfirm =
    !saving && !previewLoading && !!preview && preview.copied > 0;

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-9 gap-1.5"
        onClick={openDialog}
      >
        <Copy className="h-3.5 w-3.5" />
        Copy from previous period
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!saving) setOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Copy from previous period</DialogTitle>
            <DialogDescription>
              Copies duties onto the loaded range{' '}
              <span className="font-semibold text-foreground">
                {dayLabel(filters.fromDate)} – {dayLabel(filters.toDate)}
              </span>{' '}
              as drafts. Nothing is saved until you confirm.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-2">
              <Label className="text-xs uppercase text-muted-foreground">
                Copy from
              </Label>
              <div className="grid grid-cols-2 gap-2">
                {COPY_PERIOD_SOURCES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    disabled={saving}
                    onClick={() => setSource(value)}
                    className={cn(
                      'rounded-md border px-3 py-2 text-left text-sm transition-colors',
                      source === value
                        ? 'border-primary bg-primary/5 text-foreground'
                        : 'border-border hover:bg-accent'
                    )}
                  >
                    <span className="block font-medium">
                      {COPY_PERIOD_SOURCE_LABELS[value]}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {SOURCE_HINTS[value]}
                    </span>
                  </button>
                ))}
              </div>
              {source === 'custom' ? (
                <DateRangePicker
                  from={customRange.from}
                  to={customRange.to}
                  onChange={({ from, to }) => setCustomRange({ from, to })}
                />
              ) : null}
            </div>

            <div className="flex items-start gap-3 rounded-md border border-border px-3 py-3">
              <Checkbox
                id="copy-include-drafts"
                checked={includeDrafts}
                disabled={saving}
                onCheckedChange={(value) => setIncludeDrafts(value === true)}
                className="mt-0.5"
              />
              <div className="space-y-0.5">
                <Label
                  htmlFor="copy-include-drafts"
                  className="cursor-pointer text-sm font-semibold text-foreground"
                >
                  Also use draft duties from that period
                </Label>
                <p className="text-xs text-muted-foreground">
                  Off by default: only published duties are copied. Public
                  Holiday, Night and Overnight drafts are never copied.
                </p>
              </div>
            </div>

            <div className="rounded-md border border-border bg-muted/30 px-3 py-3 text-sm">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                What will happen
              </p>
              {needsCustomDates ? (
                <p className="text-muted-foreground">
                  Pick the dates to copy from.
                </p>
              ) : previewLoading && !preview ? (
                <p className="text-muted-foreground">Checking…</p>
              ) : previewError ? (
                <p className="text-destructive">{previewError}</p>
              ) : preview ? (
                <div
                  className={cn('space-y-2', previewLoading && 'opacity-60')}
                >
                  <p className="text-muted-foreground">
                    From{' '}
                    <span className="font-medium text-foreground">
                      {dayLabel(preview.sourceFrom)} –{' '}
                      {dayLabel(preview.sourceTo)}
                    </span>
                    : {preview.sourcePublished} published duty(ies)
                    {includeDrafts
                      ? `, ${preview.sourceDraft} draft`
                      : ''}
                    .
                  </p>
                  <p className="text-base font-semibold text-foreground">
                    {preview.copied} duty(ies) will be copied
                  </p>
                  {skipNotes.length ? (
                    <p className="text-muted-foreground">
                      Skipped: {skipNotes.join('; ')}.
                    </p>
                  ) : null}
                  {preview.draftAvailable > 0 ? (
                    <p className="rounded-md border border-amber-300/70 bg-amber-50 px-2 py-1.5 text-xs text-amber-950">
                      {preview.draftAvailable} draft duty(ies) in that period are
                      not included. Tick the option above to copy them too.
                    </p>
                  ) : null}
                  {preview.sourcePublished === 0 &&
                  preview.sourceDraft === 0 ? (
                    <p className="text-muted-foreground">
                      There are no duties in that period.
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    Only empty days are filled; days that already have a duty
                    are left unchanged. A roster rule can still block a day
                    when saving.
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!canConfirm}
              onClick={() => void confirm()}
            >
              {saving
                ? 'Copying…'
                : preview && preview.copied > 0
                  ? `Copy ${preview.copied} duty(ies)`
                  : 'Copy'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
