import { addDays, addMonths, differenceInCalendarDays, subMonths } from 'date-fns';

/**
 * Shift Roster "Copy from previous period". Pure rules shared by the preview and the
 * save so the dialog and the write can never disagree.
 */

export const COPY_PERIOD_SOURCES = [
  'previous_week',
  'previous_month',
  'same_length',
  'custom'
] as const;
export type CopyPeriodSource = (typeof COPY_PERIOD_SOURCES)[number];

export const COPY_PERIOD_SOURCE_LABELS: Record<CopyPeriodSource, string> = {
  previous_week: 'Previous week',
  previous_month: 'Previous month',
  same_length: 'Period before this one',
  custom: 'Custom dates'
};

export type CopyWindow = {
  sourceFrom: Date;
  sourceTo: Date;
  /** Where a duty on a source day lands in the target range. */
  toTargetDate: (sourceDate: Date) => Date;
};

export type ResolveCopyWindowResult =
  | ({ ok: true } & CopyWindow)
  | { ok: false; message: string };

/**
 * The source window to copy from, for the loaded target range.
 * - previous_week: the same days 7 days earlier, shifted forward 7 days.
 * - previous_month: the same days one month earlier, shifted forward one month.
 * - same_length: the period of the same length that ends the day before the range.
 * - custom: any source window; its first day lands on the range's first day.
 */
export function resolveCopyWindow(input: {
  source: CopyPeriodSource;
  fromDate: Date;
  toDate: Date;
  customFrom?: Date | null;
  customTo?: Date | null;
}): ResolveCopyWindowResult {
  const { source, fromDate, toDate } = input;

  if (source === 'previous_week') {
    return {
      ok: true,
      sourceFrom: addDays(fromDate, -7),
      sourceTo: addDays(toDate, -7),
      toTargetDate: (sourceDate) => addDays(sourceDate, 7)
    };
  }

  if (source === 'previous_month') {
    return {
      ok: true,
      sourceFrom: subMonths(fromDate, 1),
      sourceTo: subMonths(toDate, 1),
      toTargetDate: (sourceDate) => addMonths(sourceDate, 1)
    };
  }

  if (source === 'same_length') {
    const length = differenceInCalendarDays(toDate, fromDate) + 1;
    const sourceTo = addDays(fromDate, -1);
    return {
      ok: true,
      sourceFrom: addDays(sourceTo, -(length - 1)),
      sourceTo,
      toTargetDate: (sourceDate) => addDays(sourceDate, length)
    };
  }

  if (!input.customFrom || !input.customTo) {
    return { ok: false, message: 'Pick the dates to copy from.' };
  }
  if (input.customTo < input.customFrom) {
    return {
      ok: false,
      message: 'The copy-from end date must be on or after its start date.'
    };
  }
  const offset = differenceInCalendarDays(fromDate, input.customFrom);
  return {
    ok: true,
    sourceFrom: input.customFrom,
    sourceTo: input.customTo,
    toTargetDate: (sourceDate) => addDays(sourceDate, offset)
  };
}

export type CopyDecision = 'copy' | 'out_of_range' | 'weekly_off' | 'occupied';

/**
 * What happens to one source duty once it is shifted onto the target range.
 * Order matters: a day outside the range is never reported as weekly off.
 */
export function classifyCopyTarget(input: {
  targetDate: Date;
  rangeFrom: Date;
  rangeTo: Date;
  weeklyOff: boolean;
  /** The staff member already had a duty on that day before the copy started. */
  occupied: boolean;
}): CopyDecision {
  if (input.targetDate < input.rangeFrom || input.targetDate > input.rangeTo) {
    return 'out_of_range';
  }
  if (input.weeklyOff) return 'weekly_off';
  if (input.occupied) return 'occupied';
  return 'copy';
}

export type CopyCounts = {
  copied: number;
  skippedOccupied: number;
  skippedWeeklyOff: number;
  skippedOutOfRange: number;
  skippedRuleFailed: number;
};

export function emptyCopyCounts(): CopyCounts {
  return {
    copied: 0,
    skippedOccupied: 0,
    skippedWeeklyOff: 0,
    skippedOutOfRange: 0,
    skippedRuleFailed: 0
  };
}

export function totalSkipped(counts: CopyCounts): number {
  return (
    counts.skippedOccupied +
    counts.skippedWeeklyOff +
    counts.skippedOutOfRange +
    counts.skippedRuleFailed
  );
}

/** Human summary of the skips, e.g. "3 weekly-off day(s); 2 already-filled day(s)". */
export function describeCopySkips(counts: CopyCounts): string[] {
  return [
    counts.skippedWeeklyOff
      ? `${counts.skippedWeeklyOff} weekly-off day(s)`
      : '',
    counts.skippedOccupied
      ? `${counts.skippedOccupied} day(s) that already have a duty`
      : '',
    counts.skippedOutOfRange
      ? `${counts.skippedOutOfRange} duty(ies) that fall outside this range`
      : '',
    counts.skippedRuleFailed
      ? `${counts.skippedRuleFailed} duty(ies) that failed a roster rule`
      : ''
  ].filter(Boolean);
}
