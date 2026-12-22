'use client';

import { cn } from '@/lib/utils';
import type { PlannedDutyCell, ShiftCell } from '@/types/roster';

const CHIP_STYLES: Record<string, string> = {
  D: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  E: 'border-orange-200 bg-orange-50 text-orange-900',
  N: 'border-violet-200 bg-violet-50 text-violet-900',
  O: 'border-border bg-muted/60 text-muted-foreground',
  L: 'border-dashed border-border bg-background text-muted-foreground'
};

const DEFAULT_CHIP = 'border-border bg-muted/40 text-foreground';
/**
 * Amber when the duty is flagged as leave (derived from approved leave),
 * or when approved leave covers this duty.
 */
const LEAVE_CHIP =
  'border-dashed border-amber-300 bg-amber-50 text-amber-950';
/** Rose when allocation is a gazetted public-holiday duty. */
const PH_CHIP =
  'border-dashed border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-100';
/** Sky outline for one-off extra duties (added from a cell "+"). */
const EXTRA_RING = 'ring-1 ring-sky-400/60';

type ShiftChipProps = {
  shift: ShiftCell;
  onClick?: () => void;
  compact?: boolean;
};

export function ShiftChip({ shift, onClick, compact }: ShiftChipProps) {
  const isPublicHoliday = Boolean(shift.holidayId);
  const isAmended = shift.status === 'amended';
  const isExtra = shift.allocationSource === 'extra';
  const onLeave = shift.isLeave || shift.hasApprovedLeave;
  const chipStyle = onLeave
    ? LEAVE_CHIP
    : isPublicHoliday
      ? PH_CHIP
      : (CHIP_STYLES[shift.code] ?? DEFAULT_CHIP);

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cn(
        'min-w-26 rounded-md border px-2 py-1.5 text-left shadow-sm transition-all',
        chipStyle,
        isExtra && EXTRA_RING,
        compact && 'min-w-22 px-1.5 py-1',
        onClick &&
          'cursor-pointer hover:-translate-y-px hover:brightness-[0.98] hover:shadow-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40'
      )}
    >
      <div className="flex items-start justify-between gap-1">
        <p className="text-xs font-semibold leading-tight">{shift.label}</p>
        <div className="flex shrink-0 items-center gap-0.5">
          {isExtra ? (
            <span className="rounded px-1 text-[9px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-200">
              Extra
            </span>
          ) : null}
          {isAmended ? (
            <span className="rounded px-1 text-[9px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-200">
              Amd
            </span>
          ) : null}
          {isPublicHoliday && !onLeave ? (
            <span className="rounded px-1 text-[9px] font-bold uppercase tracking-wide text-rose-800 dark:text-rose-200">
              PH
            </span>
          ) : null}
        </div>
      </div>
      <p className="text-[10px] leading-tight opacity-80">{shift.timeRange}</p>
      {onLeave ? (
        <p className="mt-1 text-[10px] font-medium">Leave (approved)</p>
      ) : null}
    </div>
  );
}

type PlannedChipProps = {
  planned: PlannedDutyCell;
  onClick?: () => void;
  /** Shown but not allocatable (e.g. the day limit is reached). */
  disabled?: boolean;
  disabledTitle?: string;
};

/**
 * Ghost chip: a standing Shift Assignment plans this duty, but it is not on the
 * roster yet. Dashed and muted so it never reads as a saved duty.
 */
export function PlannedChip({
  planned,
  onClick,
  disabled,
  disabledTitle
}: PlannedChipProps) {
  const clickable = Boolean(onClick) && !disabled;
  const body = (
    <>
      <p className="text-xs font-semibold leading-tight">{planned.shiftName}</p>
      <p className="text-[10px] leading-tight opacity-80">{planned.timeRange}</p>
      <p className="mt-1 text-[9px] font-semibold uppercase tracking-wide opacity-80 group-hover:opacity-100">
        {clickable ? 'Planned · Allocate' : 'Planned'}
      </p>
    </>
  );
  const base =
    'group min-w-26 rounded-md border border-dashed border-primary/40 bg-primary/5 px-2 py-1.5 text-left text-primary/80';

  if (!clickable) {
    return (
      <div
        className={cn(
          base,
          disabled &&
            'cursor-not-allowed border-border bg-muted/40 text-muted-foreground opacity-70'
        )}
        aria-disabled={disabled || undefined}
        title={
          disabled && disabledTitle
            ? `Planned by ${planned.assignmentCode}. ${disabledTitle}`
            : `Planned by ${planned.assignmentCode}. Not on the roster yet.`
        }
      >
        {body}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      title={`Planned by ${planned.assignmentCode}. Not on the roster yet. Click to allocate this day only.`}
      aria-label={`Planned ${planned.shiftName} ${planned.timeRange} from ${planned.assignmentCode}. Click to allocate this day only.`}
      className={cn(
        base,
        'transition-all hover:border-primary/70 hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40'
      )}
    >
      {body}
    </button>
  );
}
