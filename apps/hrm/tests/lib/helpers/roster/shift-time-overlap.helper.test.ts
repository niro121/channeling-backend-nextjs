import { describe, expect, it } from 'vitest';
import {
  intervalsOverlap,
  parseHhMmToMinutes,
  shiftsOverlap,
  shiftToInterval
} from '@/lib/helpers/roster/shift-time-overlap.helper';

describe('parseHhMmToMinutes', () => {
  it('parses HH:mm and H:mm', () => {
    expect(parseHhMmToMinutes('00:00')).toBe(0);
    expect(parseHhMmToMinutes('07:00')).toBe(420);
    expect(parseHhMmToMinutes('7:05')).toBe(425);
    expect(parseHhMmToMinutes('23:59')).toBe(1439);
  });

  it('trims whitespace', () => {
    expect(parseHhMmToMinutes('  15:30 ')).toBe(930);
  });

  it('returns null for empty or missing values', () => {
    expect(parseHhMmToMinutes('')).toBeNull();
    expect(parseHhMmToMinutes('   ')).toBeNull();
    expect(parseHhMmToMinutes(null)).toBeNull();
    expect(parseHhMmToMinutes(undefined)).toBeNull();
  });

  it('returns null for out-of-range or malformed values', () => {
    expect(parseHhMmToMinutes('24:00')).toBeNull();
    expect(parseHhMmToMinutes('07:60')).toBeNull();
    expect(parseHhMmToMinutes('0700')).toBeNull();
    expect(parseHhMmToMinutes('07:00:00')).toBeNull();
    expect(parseHhMmToMinutes('ab:cd')).toBeNull();
  });
});

describe('shiftToInterval', () => {
  it('returns [start, end) for a same-day shift', () => {
    expect(shiftToInterval('07:00', '15:00')).toEqual({ start: 420, end: 900 });
  });

  it('pushes the end to the next day when end <= start (overnight)', () => {
    expect(shiftToInterval('19:00', '07:00')).toEqual({
      start: 1140,
      end: 1860
    });
  });

  it('treats identical start and end as a full 24 hours', () => {
    expect(shiftToInterval('07:00', '07:00')).toEqual({
      start: 420,
      end: 420 + 24 * 60
    });
  });

  it('returns null when either time is invalid', () => {
    expect(shiftToInterval('', '15:00')).toBeNull();
    expect(shiftToInterval('07:00', 'bad')).toBeNull();
  });
});

describe('intervalsOverlap', () => {
  it('detects partial overlap', () => {
    expect(
      intervalsOverlap({ start: 420, end: 900 }, { start: 840, end: 1320 })
    ).toBe(true);
  });

  it('detects containment', () => {
    expect(
      intervalsOverlap({ start: 420, end: 1320 }, { start: 600, end: 700 })
    ).toBe(true);
  });

  it('treats touching intervals as not overlapping (end exclusive)', () => {
    expect(
      intervalsOverlap({ start: 420, end: 900 }, { start: 900, end: 1320 })
    ).toBe(false);
    expect(
      intervalsOverlap({ start: 900, end: 1320 }, { start: 420, end: 900 })
    ).toBe(false);
  });

  it('returns false for separate intervals', () => {
    expect(
      intervalsOverlap({ start: 0, end: 60 }, { start: 120, end: 180 })
    ).toBe(false);
  });
});

describe('shiftsOverlap', () => {
  const overlap = (a: [string, string], b: [string, string]): boolean =>
    shiftsOverlap({
      startTime: a[0],
      endTime: a[1],
      otherStartTime: b[0],
      otherEndTime: b[1]
    });

  it('flags overlapping day shifts', () => {
    expect(overlap(['07:00', '15:00'], ['14:00', '22:00'])).toBe(true);
  });

  it('allows back-to-back shifts (15:00 end vs 15:00 start)', () => {
    expect(overlap(['07:00', '15:00'], ['15:00', '23:00'])).toBe(false);
  });

  it('flags a day shift inside an overnight shift on the same start day', () => {
    expect(overlap(['19:00', '07:00'], ['22:00', '23:00'])).toBe(true);
  });

  it('returns false when a time is invalid', () => {
    expect(overlap(['07:00', 'bad'], ['07:00', '15:00'])).toBe(false);
  });

  // Documents today's behaviour: both shifts are measured from their OWN day
  // start, so an overnight shift is not compared against next-morning duties.
  // Phase 2 (cross-date overlap) is expected to change this; update then.
  it('does not compare an overnight tail with the next morning (current behaviour)', () => {
    expect(overlap(['19:00', '07:00'], ['06:00', '14:00'])).toBe(false);
  });
});
