'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle
} from '@archmage/ui';
import { cn } from '@/lib/utils';
import { buttonStyles } from '@/lib/utils/common-styles';
import { getRfidAttendanceExceptionsAction } from '@/app/actions/attendance-actions/rfid-attendance.actions';
import type {
  RfidAttendanceFilters,
  RfidExceptionKind,
  RfidExceptionRow,
  RfidExceptionsQueue
} from '@/types/attendance';

type SheetExceptionsProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: RfidAttendanceFilters;
  dateLabel?: string;
};

const KIND_FILTERS: { id: 'all' | RfidExceptionKind; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unmatched_rfid', label: 'Unmatched RFID' },
  { id: 'inactive_staff', label: 'Inactive staff' },
  { id: 'day_exception', label: 'Day exception' },
  { id: 'not_rostered', label: 'Not rostered' }
];

function kindBadgeClass(kind: RfidExceptionKind): string {
  switch (kind) {
    case 'unmatched_rfid':
      return 'border-amber-200 bg-amber-50 text-amber-900';
    case 'inactive_staff':
      return 'border-orange-200 bg-orange-50 text-orange-900';
    case 'not_rostered':
      return 'border-sky-200 bg-sky-50 text-sky-900';
    default:
      return 'border-rose-200 bg-rose-50 text-rose-900';
  }
}

export default function SheetExceptions({
  open,
  onOpenChange,
  filters,
  dateLabel
}: SheetExceptionsProps) {
  const [queue, setQueue] = useState<RfidExceptionsQueue | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | RfidExceptionKind>('all');

  useEffect(() => {
    if (!open) {
      setQueue(null);
      setError(null);
      setKindFilter('all');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      const result = await getRfidAttendanceExceptionsAction(filters);
      if (cancelled) return;
      setLoading(false);
      if (result.isError || !result.data) {
        setError(
          (result.errors as { message?: string })?.message ??
            'Could not load exceptions.'
        );
        return;
      }
      setQueue(result.data);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, filters]);

  const rows = useMemo(() => {
    if (!queue) return [] as RfidExceptionRow[];
    if (kindFilter === 'all') return queue.rows;
    return queue.rows.filter((row) => row.kind === kindFilter);
  }, [queue, kindFilter]);

  const dailyHref = filters.date
    ? `/attendance-daily?date=${encodeURIComponent(filters.date)}`
    : '/attendance-daily';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 sm:max-w-xl"
      >
        <SheetHeader className="border-b border-border px-1 pb-4 text-left">
          <SheetTitle>Exceptions queue</SheetTitle>
          <SheetDescription>
            Unmatched RFID taps, inactive staff, and flagged days for{' '}
            {queue?.dateLabel || dateLabel || 'this date'}. Punches stay
            immutable — enroll RFID or use Corrections / Daily Attendance.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-wrap gap-2 border-b border-border py-3">
          {KIND_FILTERS.map((item) => {
            const count =
              item.id === 'all'
                ? queue?.total ?? 0
                : queue?.counts[item.id] ?? 0;
            const active = kindFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setKindFilter(item.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted/50'
                )}
              >
                {item.label}
                <span className="tabular-nums opacity-80">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto py-3">
          {loading ? (
            <p className="px-1 py-8 text-center text-sm text-muted-foreground">
              Loading exceptions…
            </p>
          ) : error ? (
            <p className="px-1 py-8 text-center text-sm text-rose-700">{error}</p>
          ) : rows.length === 0 ? (
            <p className="px-1 py-8 text-center text-sm text-muted-foreground">
              No exceptions in this view.
            </p>
          ) : (
            <ul className="space-y-3">
              {rows.map((row) => (
                <li
                  key={row.id}
                  className="rounded-lg border border-border bg-card p-3 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span
                      className={cn(
                        'inline-flex rounded-md border px-2 py-0.5 text-xs font-medium',
                        kindBadgeClass(row.kind)
                      )}
                    >
                      {row.kindLabel}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {row.timeLabel}
                      {row.deviceCode ? ` · ${row.deviceCode}` : ''}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-medium text-foreground">
                    {row.staffName || '—'}
                    {row.staffCode ? (
                      <span className="ml-1 text-xs font-normal text-muted-foreground">
                        ({row.staffCode})
                      </span>
                    ) : null}
                  </p>
                  {row.rfid ? (
                    <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                      RFID {row.rfid}
                    </p>
                  ) : null}
                  {row.department ? (
                    <p className="text-xs text-muted-foreground">
                      {row.department}
                    </p>
                  ) : null}
                  <p className="mt-2 text-xs text-muted-foreground">{row.detail}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {row.kind === 'unmatched_rfid' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8"
                        asChild
                      >
                        <Link href="/staff">Enroll on Staff</Link>
                      </Button>
                    ) : null}
                    {row.staffId ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8"
                        asChild
                      >
                        <Link href={`/staff/${row.staffId}/edit`}>
                          Open staff
                        </Link>
                      </Button>
                    ) : null}
                    {row.dayId ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8"
                        asChild
                      >
                        <Link href={dailyHref}>Daily Attendance</Link>
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <SheetFooter className="mt-auto gap-2 border-t border-border pt-4 sm:flex-row sm:justify-between">
          <Button
            type="button"
            variant="outline"
            className={buttonStyles.cancel.normal}
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              asChild
            >
              <Link href={dailyHref}>Daily Attendance</Link>
            </Button>
            <Button
              type="button"
              size="sm"
              className={`h-9 ${buttonStyles.save}`}
              asChild
            >
              <Link href="/attendance-corrections">Add Correction</Link>
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
