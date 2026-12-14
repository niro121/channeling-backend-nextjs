import { describe, expect, it } from 'vitest';
import { colomboWallTimeToUtc } from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  buildDutyWindow,
  dutyFitsRosterDay,
  dutyWindowsOverlap,
  explainDutyWindow,
  explainShiftTypeWindow,
  minRestShortfallMinutes,
  rosterDayBounds,
  rosterDayOfInstant,
  rosterDayOfStart
} from '@/lib/helpers/timeframe-policy/timeframe-policy.helper';

describe('explainShiftTypeWindow', () => {
  it('allows shifts inside one roster day', () => {
    expect(explainShiftTypeWindow('07:00', '15:00').ok).toBe(true);
    expect(explainShiftTypeWindow('19:00', '07:00').ok).toBe(true);
    expect(explainShiftTypeWindow('07:00', '07:00').ok).toBe(true);
  });

  it('blocks shifts that cross 07:00', () => {
    expect(explainShiftTypeWindow('05:00', '13:00').ok).toBe(false);
    expect(explainShiftTypeWindow('06:00', '14:00').ok).toBe(false);
    expect(explainShiftTypeWindow('19:00', '08:00').ok).toBe(false);
  });

  it('gives the same answer as the dated check', () => {
    const dated = explainDutyWindow({
      civilDateUtc: new Date('2026-07-15T00:00:00.000Z'),
      startTime: '19:00',
      endTime: '08:00'
    });
    expect(explainShiftTypeWindow('19:00', '08:00').ok).toBe(dated.ok);
  });
});

const monday = new Date('2026-03-02T00:00:00.000Z'); // Monday
const sunday = new Date('2026-03-01T00:00:00.000Z');

function windowFor(civil: Date, start: string, end: string) {
  const built = buildDutyWindow({
    civilDateUtc: civil,
    startTime: start,
    endTime: end
  });
  if (!built) throw new Error(`invalid window ${start}-${end}`);
  return built;
}

describe('roster day membership', () => {
  it('keeps a start at or after 07:00 on that civil date', () => {
    expect(rosterDayOfStart(monday, '07:00')?.toISOString()).toBe(
      '2026-03-02T00:00:00.000Z'
    );
    expect(rosterDayOfStart(monday, '19:00')?.toISOString()).toBe(
      '2026-03-02T00:00:00.000Z'
    );
  });

  it('puts a start before 07:00 on the previous roster day', () => {
    expect(rosterDayOfStart(monday, '05:00')?.toISOString()).toBe(
      '2026-03-01T00:00:00.000Z'
    );
    expect(rosterDayOfStart(monday, '06:59')?.toISOString()).toBe(
      '2026-03-01T00:00:00.000Z'
    );
  });

  it('maps a punch instant onto the roster day (07:00 cutoff)', () => {
    const mon0530 = colomboWallTimeToUtc(monday, 5, 30);
    expect(rosterDayOfInstant(mon0530).toISOString()).toBe(
      '2026-03-01T00:00:00.000Z'
    );

    const tue0530 = colomboWallTimeToUtc(
      new Date('2026-03-03T00:00:00.000Z'),
      5,
      30
    );
    expect(rosterDayOfInstant(tue0530).toISOString()).toBe(
      '2026-03-02T00:00:00.000Z'
    );

    const mon0700 = colomboWallTimeToUtc(monday, 7, 0);
    expect(rosterDayOfInstant(mon0700).toISOString()).toBe(
      '2026-03-02T00:00:00.000Z'
    );
  });

  it('exposes roster-day bounds as [cutoff, next cutoff)', () => {
    const bounds = rosterDayBounds(monday);
    expect(bounds.start.toISOString()).toBe(
      colomboWallTimeToUtc(monday, 7, 0).toISOString()
    );
    expect(bounds.end.toISOString()).toBe(
      colomboWallTimeToUtc(
        new Date('2026-03-03T00:00:00.000Z'),
        7,
        0
      ).toISOString()
    );
  });
});

describe('roster window', () => {
  it('allows a day shift and a night shift that ends at 07:00', () => {
    expect(dutyFitsRosterDay(windowFor(monday, '07:00', '15:00'))).toBe(true);
    expect(dutyFitsRosterDay(windowFor(monday, '19:00', '07:00'))).toBe(true);
  });

  it('allows a 24-hour duty from 07:00 to 07:00', () => {
    expect(dutyFitsRosterDay(windowFor(monday, '07:00', '07:00'))).toBe(true);
  });

  it('allows an early duty that ends at or before 07:00', () => {
    expect(dutyFitsRosterDay(windowFor(monday, '05:00', '06:30'))).toBe(true);
    expect(dutyFitsRosterDay(windowFor(monday, '05:00', '07:00'))).toBe(true);
  });

  it('blocks a duty that crosses 07:00', () => {
    expect(explainDutyWindow({
      civilDateUtc: monday,
      startTime: '05:00',
      endTime: '13:00'
    }).ok).toBe(false);
    expect(explainDutyWindow({
      civilDateUtc: monday,
      startTime: '19:00',
      endTime: '08:00'
    }).ok).toBe(false);
    expect(explainDutyWindow({
      civilDateUtc: monday,
      startTime: '06:00',
      endTime: '14:00'
    }).ok).toBe(false);
  });

  it('rejects invalid clock times', () => {
    expect(
      buildDutyWindow({
        civilDateUtc: monday,
        startTime: '07:00',
        endTime: 'bad'
      })
    ).toBeNull();
  });
});

describe('cross-date overlap', () => {
  it('flags a night duty against an early duty on the next morning', () => {
    const night = windowFor(sunday, '19:00', '07:00');
    const early = windowFor(monday, '05:00', '06:30');
    expect(dutyWindowsOverlap(night, early)).toBe(true);
  });

  it('allows a night duty that ends at 07:00 against a 07:00 start', () => {
    const night = windowFor(sunday, '19:00', '07:00');
    const day = windowFor(monday, '07:00', '15:00');
    expect(dutyWindowsOverlap(night, day)).toBe(false);
  });

  it('still flags overlapping duties on the same day', () => {
    const morning = windowFor(monday, '07:00', '15:00');
    const afternoon = windowFor(monday, '14:00', '22:00');
    expect(dutyWindowsOverlap(morning, afternoon)).toBe(true);
  });
});

describe('minimum rest', () => {
  it('is off (shortfall is always 0)', () => {
    const previousEnd = new Date('2026-03-03T01:30:00.000Z'); // 07:00 Colombo
    const nextStart = new Date('2026-03-03T02:30:00.000Z'); // 08:00 Colombo
    expect(minRestShortfallMinutes(previousEnd, nextStart)).toBe(0);
  });

  it('reports shortfall when a positive minimum rest is passed', () => {
    const previousEnd = new Date('2026-03-03T01:30:00.000Z');
    const nextStart = new Date('2026-03-03T02:30:00.000Z');
    expect(
      minRestShortfallMinutes(previousEnd, nextStart, {
        rosterDayStartMinutes: 7 * 60,
        minRestMinutes: 120
      })
    ).toBe(60);
  });
});

describe('settings override', () => {
  it('uses a custom roster-day start when settings are passed', () => {
    const sixAm = { rosterDayStartMinutes: 6 * 60, minRestMinutes: 0 };
    expect(rosterDayOfStart(monday, '05:30', sixAm)?.toISOString()).toBe(
      '2026-03-01T00:00:00.000Z'
    );
    expect(rosterDayOfStart(monday, '06:00', sixAm)?.toISOString()).toBe(
      '2026-03-02T00:00:00.000Z'
    );
    expect(explainShiftTypeWindow('06:00', '14:00', sixAm).ok).toBe(true);
    expect(explainShiftTypeWindow('05:00', '13:00', sixAm).ok).toBe(false);
  });
});
