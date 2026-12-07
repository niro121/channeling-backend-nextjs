/**
 * Hospital time rules. One place for the roster day (pure / client-safe).
 *
 * Roster day: configured start (default 07:00) → same time next morning,
 * Asia/Colombo. A duty belongs to the roster day its start falls in. A duty
 * must fit inside that window (end is exclusive). Calendar day (00:00 → 24:00)
 * stays on leave balances, the Holiday Calendar, payroll and billing.
 *
 * Pass `settings` from `getActiveTimeframeSettings()` on the server. Without
 * settings, code defaults apply (safe for the Shift Types client form).
 */

import {
  addColomboCivilDays,
  colomboCivilDayUtc,
  colomboMinutesFromMidnight,
  colomboWallTimeToUtc
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import { parseHhMmToMinutes } from '@/lib/helpers/roster/shift-time-overlap.helper';
import {
  TIMEFRAME_POLICY_DEFAULTS,
  minutesToHhMm
} from '@/types/timeframe-policy';

/** Asia/Colombo minutes from midnight when the roster day starts (code default). */
export const ROSTER_DAY_START_MINUTES =
  TIMEFRAME_POLICY_DEFAULTS.rosterDayStartMinutes;

/** Least gap between duties, in minutes. 0 means the check is off (code default). */
export const MIN_REST_MINUTES = TIMEFRAME_POLICY_DEFAULTS.minRestMinutes;

export type TimeframeSettings = {
  rosterDayStartMinutes: number;
  minRestMinutes: number;
};

export const CODE_DEFAULT_TIMEFRAME_SETTINGS: TimeframeSettings = {
  rosterDayStartMinutes: ROSTER_DAY_START_MINUTES,
  minRestMinutes: MIN_REST_MINUTES
};

function resolveSettings(settings?: TimeframeSettings): TimeframeSettings {
  return settings ?? CODE_DEFAULT_TIMEFRAME_SETTINGS;
}

export function rosterWindowErrorMessage(
  settings?: TimeframeSettings
): string {
  const start = minutesToHhMm(
    resolveSettings(settings).rosterDayStartMinutes
  );
  return `This shift must fit inside one roster day (${start} to ${start}). A duty that runs past ${start}, or starts before ${start} and continues after it, is not allowed.`;
}

/** @deprecated Prefer rosterWindowErrorMessage() — kept for existing imports. */
export const ROSTER_WINDOW_ERROR = rosterWindowErrorMessage();

export type DutyClock = {
  /** UTC midnight of the civil date the duty is stored on (its start date). */
  civilDateUtc: Date;
  startTime: string;
  endTime: string;
};

export type DutyWindow = {
  start: Date;
  end: Date;
  /** UTC midnight of the roster day the start falls in. */
  rosterDayUtc: Date;
};

function clockParts(totalMinutes: number): { hours: number; minutes: number } {
  return {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60
  };
}

/** UTC midnight of the Colombo civil date, for stored duty dates and picker dates. */
export function asCivilDateUtc(value: Date): Date {
  return colomboCivilDayUtc(value);
}

/**
 * Roster day (UTC midnight of its civil date) for a start clock on a civil date.
 * A start at or after the roster-day start belongs to that civil date.
 * A start before it belongs to the previous roster day.
 */
export function rosterDayOfStart(
  civilDateUtc: Date,
  startTime: string,
  settings?: TimeframeSettings
): Date | null {
  const startMinutes = parseHhMmToMinutes(startTime);
  if (startMinutes == null) return null;
  const cutoff = resolveSettings(settings).rosterDayStartMinutes;
  const civil = asCivilDateUtc(civilDateUtc);
  if (startMinutes >= cutoff) return civil;
  return addColomboCivilDays(civil, -1);
}

/**
 * Roster day (UTC midnight of its civil date label) for a real instant.
 * Used by attendance punch → day mapping. A punch at or after the cutoff
 * belongs to that civil date's roster day; earlier belongs to the previous one.
 */
export function rosterDayOfInstant(
  instant: Date,
  settings?: TimeframeSettings
): Date {
  const civil = asCivilDateUtc(colomboCivilDayUtc(instant));
  const cutoff = resolveSettings(settings).rosterDayStartMinutes;
  if (colomboMinutesFromMidnight(instant) >= cutoff) return civil;
  return addColomboCivilDays(civil, -1);
}

/** Inclusive start and exclusive end instants of a roster day. */
export function rosterDayBounds(
  rosterDayUtc: Date,
  settings?: TimeframeSettings
): { start: Date; end: Date } {
  const cutoff = resolveSettings(settings).rosterDayStartMinutes;
  const hours = Math.floor(cutoff / 60);
  const minutes = cutoff % 60;
  const civil = asCivilDateUtc(rosterDayUtc);
  return {
    start: colomboWallTimeToUtc(civil, hours, minutes),
    end: colomboWallTimeToUtc(addColomboCivilDays(civil, 1), hours, minutes)
  };
}

/**
 * Absolute [start, end) for a duty stored on `civilDateUtc`.
 * When end is at or before start on the clock, the end is the next civil morning
 * (including a 24-hour duty whose start and end clocks match).
 */
export function buildDutyWindow(
  input: DutyClock,
  settings?: TimeframeSettings
): DutyWindow | null {
  const startMinutes = parseHhMmToMinutes(input.startTime);
  const endMinutes = parseHhMmToMinutes(input.endTime);
  if (startMinutes == null || endMinutes == null) return null;

  const resolved = resolveSettings(settings);
  const civil = asCivilDateUtc(input.civilDateUtc);
  const startClock = clockParts(startMinutes);
  const endClock = clockParts(endMinutes);
  const start = colomboWallTimeToUtc(civil, startClock.hours, startClock.minutes);
  const endCivil =
    endMinutes <= startMinutes ? addColomboCivilDays(civil, 1) : civil;
  const end = colomboWallTimeToUtc(endCivil, endClock.hours, endClock.minutes);
  const rosterDayUtc = rosterDayOfStart(civil, input.startTime, resolved);
  if (!rosterDayUtc || !(end.getTime() > start.getTime())) return null;

  return { start, end, rosterDayUtc };
}

/** True when [start, end) sits inside the roster day the start belongs to. */
export function dutyFitsRosterDay(
  window: DutyWindow,
  settings?: TimeframeSettings
): boolean {
  const cutoff = resolveSettings(settings).rosterDayStartMinutes;
  const hours = Math.floor(cutoff / 60);
  const minutes = cutoff % 60;
  const windowStart = colomboWallTimeToUtc(
    window.rosterDayUtc,
    hours,
    minutes
  );
  const windowEnd = colomboWallTimeToUtc(
    addColomboCivilDays(window.rosterDayUtc, 1),
    hours,
    minutes
  );
  return (
    window.start.getTime() >= windowStart.getTime() &&
    window.end.getTime() <= windowEnd.getTime()
  );
}

export function explainDutyWindow(
  input: DutyClock,
  settings?: TimeframeSettings
): { ok: true; window: DutyWindow } | { ok: false; message: string } {
  const resolved = resolveSettings(settings);
  const window = buildDutyWindow(input, resolved);
  if (!window || !dutyFitsRosterDay(window, resolved)) {
    return { ok: false, message: rosterWindowErrorMessage(resolved) };
  }
  return { ok: true, window };
}

/**
 * A shift type has no date of its own. Any civil date gives the same answer
 * (Asia/Colombo has no daylight saving), so the window check uses this one.
 */
const SHIFT_TYPE_CHECK_DATE_UTC = new Date(Date.UTC(2026, 0, 5));

/**
 * Window rule for a shift type's start and end times. The Shift Types form and
 * the shift-type service both call this, so the rule lives in one place.
 */
export function explainShiftTypeWindow(
  startTime: string,
  endTime: string,
  settings?: TimeframeSettings
): { ok: true; window: DutyWindow } | { ok: false; message: string } {
  return explainDutyWindow(
    {
      civilDateUtc: SHIFT_TYPE_CHECK_DATE_UTC,
      startTime,
      endTime
    },
    settings
  );
}

/** [start, end) overlap. Touching at the boundary is not an overlap. */
export function dutyWindowsOverlap(a: DutyWindow, b: DutyWindow): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}

/**
 * Minutes by which the gap is shorter than the minimum rest.
 * Always 0 while minimum rest is 0.
 */
export function minRestShortfallMinutes(
  previousEnd: Date,
  nextStart: Date,
  settings?: TimeframeSettings
): number {
  const minRest = resolveSettings(settings).minRestMinutes;
  if (minRest <= 0) return 0;
  const gap = Math.floor((nextStart.getTime() - previousEnd.getTime()) / 60000);
  if (gap >= minRest) return 0;
  return minRest - Math.max(gap, 0);
}

/** Civil dates that can hold a duty overlapping a duty stored on `civilDateUtc`. */
export function neighborCivilDates(civilDateUtc: Date): Date[] {
  const civil = asCivilDateUtc(civilDateUtc);
  return [
    addColomboCivilDays(civil, -1),
    civil,
    addColomboCivilDays(civil, 1)
  ];
}
