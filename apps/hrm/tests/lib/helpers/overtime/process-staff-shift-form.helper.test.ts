import { describe, expect, it } from 'vitest';
import {
  civilIsoPlusDays,
  defaultExtraTimeWindowParts,
  isOvernightShiftTimes,
  partsFromCivilAndHhMm
} from '@/lib/helpers/overtime/process-staff-shift-form.helper';

describe('isOvernightShiftTimes', () => {
  it('detects overnight windows', () => {
    expect(isOvernightShiftTimes('19:00', '07:00')).toBe(true);
    expect(isOvernightShiftTimes('08:30', '16:30')).toBe(false);
  });
});

describe('civilIsoPlusDays', () => {
  it('adds civil days across month boundaries', () => {
    expect(civilIsoPlusDays('2026-04-30', 1)).toBe('2026-05-01');
  });
});

describe('partsFromCivilAndHhMm', () => {
  it('builds clamped parts', () => {
    expect(partsFromCivilAndHhMm('2026-04-08', '16:30')).toEqual({
      year: '2026',
      month: '04',
      day: '08',
      hour: '16',
      minute: '30',
      second: '00'
    });
  });
});

describe('defaultExtraTimeWindowParts', () => {
  it('defaults outTime after shift end', () => {
    const window = defaultExtraTimeWindowParts({
      shiftDateIso: '2026-04-08',
      duty: { shiftStart: '08:30', shiftEnd: '16:30' },
      timeType: 'outTime'
    });
    expect(window.fromParts).toMatchObject({
      year: '2026',
      month: '04',
      day: '08',
      hour: '16',
      minute: '30'
    });
    expect(window.toParts).toMatchObject({
      hour: '17',
      minute: '30'
    });
  });

  it('defaults inTime before shift start', () => {
    const window = defaultExtraTimeWindowParts({
      shiftDateIso: '2026-04-08',
      duty: { shiftStart: '08:30', shiftEnd: '16:30' },
      timeType: 'inTime'
    });
    expect(window.fromParts).toMatchObject({ hour: '07', minute: '30' });
    expect(window.toParts).toMatchObject({ hour: '08', minute: '30' });
  });

  it('places overnight outTime on the next civil day', () => {
    const window = defaultExtraTimeWindowParts({
      shiftDateIso: '2026-04-08',
      duty: { shiftStart: '19:00', shiftEnd: '07:00' },
      timeType: 'outTime'
    });
    expect(window.fromParts).toMatchObject({
      day: '09',
      hour: '07',
      minute: '00'
    });
    expect(window.toParts).toMatchObject({
      day: '09',
      hour: '08',
      minute: '00'
    });
  });
});
