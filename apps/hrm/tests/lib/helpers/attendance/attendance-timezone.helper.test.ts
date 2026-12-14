import { describe, expect, it } from 'vitest';
import {
  addColomboCivilDays,
  colomboCivilDayUtc,
  colomboDateIsoToUtc,
  colomboDayEndInstant,
  colomboDayStartInstant,
  colomboMinutesFromMidnight,
  colomboWallTimeToUtc,
  getColomboParts,
  getColomboWeekdayId,
  parseHhMmToMinutes,
  toColomboDateIso
} from '@/lib/helpers/attendance/attendance-timezone.helper';

// Asia/Colombo is UTC+05:30 with no DST.
describe('Colombo civil day', () => {
  it('maps a morning punch to its own civil date', () => {
    const instant = new Date('2025-08-15T02:42:00.000Z'); // 08:12 +0530
    expect(toColomboDateIso(instant)).toBe('2025-08-15');
    expect(colomboCivilDayUtc(instant).toISOString()).toBe(
      '2025-08-15T00:00:00.000Z'
    );
  });

  it('rolls to the next civil date after 18:30 UTC (00:00 Colombo)', () => {
    expect(toColomboDateIso(new Date('2025-08-14T18:29:59.000Z'))).toBe(
      '2025-08-14'
    );
    expect(toColomboDateIso(new Date('2025-08-14T18:30:00.000Z'))).toBe(
      '2025-08-15'
    );
  });

  it('returns Colombo wall-clock parts', () => {
    expect(getColomboParts(new Date('2025-08-15T02:42:07.000Z'))).toEqual({
      year: 2025,
      month: 7,
      day: 15,
      hours: 8,
      minutes: 12,
      seconds: 7
    });
  });

  it('returns the Colombo weekday id', () => {
    expect(getColomboWeekdayId(new Date('2025-08-15T02:42:00.000Z'))).toBe(
      'friday'
    );
    // 20:00 UTC on Thursday is already Friday 01:30 in Colombo.
    expect(getColomboWeekdayId(new Date('2025-08-14T20:00:00.000Z'))).toBe(
      'friday'
    );
  });

  it('returns minutes from Colombo midnight', () => {
    expect(colomboMinutesFromMidnight(new Date('2025-08-15T02:42:00.000Z'))).toBe(
      8 * 60 + 12
    );
  });
});

describe('Colombo day bounds', () => {
  const civilDay = new Date('2025-08-15T00:00:00.000Z');

  it('starts the day at 00:00 Colombo (18:30 UTC the day before)', () => {
    expect(colomboDayStartInstant(civilDay).toISOString()).toBe(
      '2025-08-14T18:30:00.000Z'
    );
  });

  it('ends the day at the next Colombo midnight (exclusive)', () => {
    expect(colomboDayEndInstant(civilDay).toISOString()).toBe(
      '2025-08-15T18:30:00.000Z'
    );
  });

  it('converts a Colombo wall time on a civil day to a UTC instant', () => {
    expect(colomboWallTimeToUtc(civilDay, 8, 0).toISOString()).toBe(
      '2025-08-15T02:30:00.000Z'
    );
    expect(colomboWallTimeToUtc(civilDay, 23, 59, 59).toISOString()).toBe(
      '2025-08-15T18:29:59.000Z'
    );
  });
});

describe('Colombo civil date helpers', () => {
  it('parses yyyy-MM-dd into UTC midnight', () => {
    expect(colomboDateIsoToUtc('2025-08-15').toISOString()).toBe(
      '2025-08-15T00:00:00.000Z'
    );
    expect(colomboDateIsoToUtc('2025-08-15T10:00:00.000Z').toISOString()).toBe(
      '2025-08-15T00:00:00.000Z'
    );
  });

  it('adds whole civil days across month and year boundaries', () => {
    const start = new Date('2025-12-31T00:00:00.000Z');
    expect(addColomboCivilDays(start, 1).toISOString()).toBe(
      '2026-01-01T00:00:00.000Z'
    );
    expect(addColomboCivilDays(start, -1).toISOString()).toBe(
      '2025-12-30T00:00:00.000Z'
    );
  });
});

describe('attendance parseHhMmToMinutes', () => {
  it('accepts HH:mm and HH:mm:ss', () => {
    expect(parseHhMmToMinutes('08:30')).toBe(510);
    expect(parseHhMmToMinutes('08:30:45')).toBe(510);
  });

  it('returns null for invalid input', () => {
    expect(parseHhMmToMinutes('24:00')).toBeNull();
    expect(parseHhMmToMinutes('08:75')).toBeNull();
    expect(parseHhMmToMinutes('x')).toBeNull();
  });
});
