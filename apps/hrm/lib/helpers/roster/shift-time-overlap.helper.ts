/**
 * HH:mm helpers for duty / roster allocation overlap checks.
 * Overnight shifts (end <= start) are treated as ending the next calendar day.
 */

export function parseHhMmToMinutes(value: string | null | undefined): number | null {
  if (!value?.trim()) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }
  return hours * 60 + minutes;
}

export type MinuteInterval = { start: number; end: number };

/** Normalize a shift window to [start, end) minutes from day start (end may be > 1440). */
export function shiftToInterval(
  startTime: string,
  endTime: string
): MinuteInterval | null {
  const start = parseHhMmToMinutes(startTime);
  const end = parseHhMmToMinutes(endTime);
  if (start === null || end === null) return null;
  if (end <= start) {
    return { start, end: end + 24 * 60 };
  }
  return { start, end };
}

export function intervalsOverlap(a: MinuteInterval, b: MinuteInterval): boolean {
  return a.start < b.end && b.start < a.end;
}

export function shiftsOverlap(input: {
  startTime: string;
  endTime: string;
  otherStartTime: string;
  otherEndTime: string;
}): boolean {
  const a = shiftToInterval(input.startTime, input.endTime);
  const b = shiftToInterval(input.otherStartTime, input.otherEndTime);
  if (!a || !b) return false;
  return intervalsOverlap(a, b);
}