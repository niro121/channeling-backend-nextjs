'use client';

import { cn } from '@/lib/utils';
import type { ShiftCell } from '@/types/roster';

const CHIP_STYLES: Record<string, string> = {
  D: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  E: 'border-orange-200 bg-orange-50 text-orange-900',
  N: 'border-violet-200 bg-violet-50 text-violet-900',
  O: 'border-border bg-muted/60 text-muted-foreground',
  L: 'border-dashed border-border bg-background text-muted-foreground'
};

const DEFAULT_CHIP = 'border-border bg-muted/40 text-foreground';
/**
 * Amber when duty Leave is on, or when approved leave covers this duty
 * (even if Leave checkbox is still off).
 */
const LEAVE_CHIP =
  'border-dashed border-amber-300 bg-amber-50 text-amber-950';
/** Rose when allocation is a gazetted public-holiday duty. */
const PH_CHIP =
  'border-dashed border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-100';

type ShiftChipProps = {
  shift: ShiftCell;
  onLeaveToggle?: () => void;
  onClick?: () => void;
  compact?: boolean;
  draggable?: boolean;
  onDragStart?: (event: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: (event: React.DragEvent<HTMLDivElement>) => void;
};

export function ShiftChip({
  shift,
  onLeaveToggle,
  onClick,
  compact,
  draggable,
  onDragStart,
  onDragEnd
}: ShiftChipProps) {
  const isPublicHoliday = Boolean(shift.holidayId);
  const isAmended = shift.status === 'amended';
  const chipStyle =
    shift.isLeave || shift.hasApprovedLeave
      ? LEAVE_CHIP
      : isPublicHoliday
        ? PH_CHIP
        : (CHIP_STYLES[shift.code] ?? DEFAULT_CHIP);

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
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
        compact && 'min-w-22 px-1.5 py-1',
        onClick &&
          'cursor-pointer hover:-translate-y-px hover:brightness-[0.98] hover:shadow-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40',
        draggable && 'cursor-grab active:cursor-grabbing'
      )}
    >
      <div className="flex items-start justify-between gap-1">
        <p className="text-xs font-semibold leading-tight">{shift.label}</p>
        <div className="flex shrink-0 items-center gap-0.5">
          {isAmended ? (
            <span className="rounded px-1 text-[9px] font-bold uppercase tracking-wide text-sky-800 dark:text-sky-200">
              Amd
            </span>
          ) : null}
          {isPublicHoliday && !(shift.isLeave || shift.hasApprovedLeave) ? (
            <span className="rounded px-1 text-[9px] font-bold uppercase tracking-wide text-rose-800 dark:text-rose-200">
              PH
            </span>
          ) : null}
        </div>
      </div>
      <p className="text-[10px] leading-tight opacity-80">{shift.timeRange}</p>
      <label
        className="mt-1 flex items-center gap-1 text-[10px] font-medium"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <input
          type="checkbox"
          className="h-3 w-3 rounded border-border"
          checked={shift.isLeave}
          onChange={onLeaveToggle}
          onClick={(e) => e.stopPropagation()}
        />
        Leave
      </label>
    </div>
  );
}
