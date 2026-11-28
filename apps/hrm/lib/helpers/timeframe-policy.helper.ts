/**
 * Hospital time rules (Phase 2). One place for the roster day.
 *
 * Roster day: 07:00 → 07:00 next morning, Asia/Colombo. A duty belongs to the
 * roster day its start falls in. A duty must fit inside that window
 * (end is exclusive, so ending exactly at 07:00 is allowed).
 * Calendar day (00:00 → 24:00) stays on leave balances, the Holiday Calendar,
 * payroll and billing.
 *
 * The 07:00 start is a code default until Ruhunu HR confirms it. Phase 3
 * moves it into a stored, audited setting. Minimum rest is 0 (no check).
 */

import {
  addColomboCivilDays,
  colomboCivilDayUtc,
  colomboWallTimeToUtc
} from '@/lib/helpers/attendance-timezone.helper';
import { parseHhMmToMinutes } from '@/lib/helpers/roster/shift-time-overlap.helper';

/** Asia/Colombo minutes from midnight when the roster day starts. */
export const ROSTER_DAY_START_MINUTES = 7 * 60;

/** Least gap between duties, in minutes. 0 means the check is off. */
export const MIN_REST_MINUTES = 0;

export const ROSTER_WINDOW_ERROR =
  'This shift must fit inside one roster day (07:00 to 07:00). A duty that runs past 07:00, or starts before 07:00 and continues after it, is not allowed.';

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
 * Roster day (UTC midnight of its civil date) for a start instant.
 * A start at or after 07:00 belongs to that civil date.
 * A start before 07:00 belongs to the previous civil date.
 */
export function rosterDayOfStart(civilDateUtc: Date, startTime: string): Date | null {
  const startMinutes = parseHhMmToMinutes(startTime);
  if (startMinutes == null) return null;
  const civil = asCivilDateUtc(civilDateUtc);
  if (startMinutes >= ROSTER_DAY_START_MINUTES) return civil;
  return addColomboCivilDays(civil, -1);
}

/**
 * Absolute [start, end) for a duty stored on `civilDateUtc`.
 * When end is at or before start on the clock, the end is the next civil morning
 * (including a 24-hour duty whose start and end clocks match).
 */
export function buildDutyWindow(input: DutyClock): DutyWindow | null {
  const startMinutes = parseHhMmToMinutes(input.startTime);
  const endMinutes = parseHhMmToMinutes(input.endTime);
  if (startMinutes == null || endMinutes == null) return null;

  const civil = asCivilDateUtc(input.civilDateUtc);
  const startClock = clockParts(startMinutes);
  const endClock = clockParts(endMinutes);
  const start = colomboWallTimeToUtc(civil, startClock.hours, startClock.minutes);
  const endCivil =
    endMinutes <= startMinutes ? addColomboCivilDays(civil, 1) : civil;
  const end = colomboWallTimeToUtc(endCivil, endClock.hours, endClock.minutes);
  const rosterDayUtc = rosterDayOfStart(civil, input.startTime);
  if (!rosterDayUtc || !(end.getTime() > start.getTime())) return null;

  return { start, end, rosterDayUtc };
}

/** True when [start, end) sits inside the roster day the start belongs to. */
export function dutyFitsRosterDay(window: DutyWindow): boolean {
  const windowStart = colomboWallTimeToUtc(
    window.rosterDayUtc,
    Math.floor(ROSTER_DAY_START_MINUTES / 60),
    ROSTER_DAY_START_MINUTES % 60
  );
  const windowEnd = colomboWallTimeToUtc(
    addColomboCivilDays(window.rosterDayUtc, 1),
    Math.floor(ROSTER_DAY_START_MINUTES / 60),
    ROSTER_DAY_START_MINUTES % 60
  );
  return (
    window.start.getTime() >= windowStart.getTime() &&
    window.end.getTime() <= windowEnd.getTime()
  );
}

export function explainDutyWindow(
  input: DutyClock
): { ok: true; window: DutyWindow } | { ok: false; message: string } {
  const window = buildDutyWindow(input);
  if (!window || !dutyFitsRosterDay(window)) {
    return { ok: false, message: ROSTER_WINDOW_ERROR };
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
  endTime: string
): { ok: true; window: DutyWindow } | { ok: false; message: string } {
  return explainDutyWindow({
    civilDateUtc: SHIFT_TYPE_CHECK_DATE_UTC,
    startTime,
    endTime
  });
}

/** [start, end) overlap. Touching at the boundary is not an overlap. */
export function dutyWindowsOverlap(a: DutyWindow, b: DutyWindow): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}

/**
 * Minutes by which the gap is shorter than the minimum rest.
 * Always 0 while `MIN_REST_MINUTES` is 0.
 */
export function minRestShortfallMinutes(previousEnd: Date, nextStart: Date): number {
  if (MIN_REST_MINUTES <= 0) return 0;
  const gap = Math.floor((nextStart.getTime() - previousEnd.getTime()) / 60000);
  if (gap >= MIN_REST_MINUTES) return 0;
  return MIN_REST_MINUTES - Math.max(gap, 0);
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
