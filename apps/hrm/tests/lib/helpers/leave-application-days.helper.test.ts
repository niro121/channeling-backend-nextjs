import { afterEach, describe, expect, it } from 'vitest';
import {
  computeInclusiveCalendarDays,
  computeLeaveApplicationDays
} from '@/lib/helpers/leave-application-days.helper';

/** Colombo wall-clock instant, so the tests do not depend on the host timezone. */
function colombo(isoLocal: string): Date {
  return new Date(`${isoLocal}+05:30`);
}

describe('computeInclusiveCalendarDays (Asia/Colombo civil days)', () => {
  it('counts a single day as 1', () => {
    expect(
      computeInclusiveCalendarDays(
        colombo('2026-11-05T00:00:00'),
        colombo('2026-11-05T00:00:00')
      )
    ).toBe(1);
  });

  it('counts a multi-day range inclusively', () => {
    expect(
      computeInclusiveCalendarDays(
        colombo('2026-11-05T00:00:00'),
        colombo('2026-11-07T00:00:00')
      )
    ).toBe(3);
  });

  it('crosses a month boundary', () => {
    expect(
      computeInclusiveCalendarDays(
        colombo('2026-11-28T00:00:00'),
        colombo('2026-12-02T00:00:00')
      )
    ).toBe(5);
  });

  it('crosses a year boundary', () => {
    expect(
      computeInclusiveCalendarDays(
        colombo('2026-12-30T00:00:00'),
        colombo('2027-01-02T00:00:00')
      )
    ).toBe(4);
  });

  it('ignores the time of day on both dates', () => {
    expect(
      computeInclusiveCalendarDays(
        colombo('2026-11-05T23:00:00'),
        colombo('2026-11-06T01:00:00')
      )
    ).toBe(2);
  });

  it('treats late and early times on the same Colombo day as one day', () => {
    // 00:30 and 23:30 Colombo fall on different UTC dates but the same Colombo day.
    expect(
      computeInclusiveCalendarDays(
        colombo('2026-11-05T00:30:00'),
        colombo('2026-11-05T23:30:00')
      )
    ).toBe(1);
  });

  it('returns 0 when toDate is before fromDate', () => {
    expect(
      computeInclusiveCalendarDays(
        colombo('2026-11-07T00:00:00'),
        colombo('2026-11-05T00:00:00')
      )
    ).toBe(0);
  });

  it('returns 0 for invalid dates', () => {
    expect(
      computeInclusiveCalendarDays(
        new Date('invalid'),
        colombo('2026-11-05T00:00:00')
      )
    ).toBe(0);
  });
});

describe('computeInclusiveCalendarDays on a host with daylight saving', () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('still counts whole days across a host clock change', () => {
    // London springs forward on 29 Mar 2026. A local-clock count would see a 23-hour day.
    process.env.TZ = 'Europe/London';
    expect(
      computeInclusiveCalendarDays(
        colombo('2026-03-28T00:00:00'),
        colombo('2026-03-31T00:00:00')
      )
    ).toBe(4);
  });
});

describe('computeLeaveApplicationDays', () => {
  it('returns whole inclusive days (no half-day path)', () => {
    expect(
      computeLeaveApplicationDays({
        fromDate: colombo('2026-11-05T00:00:00'),
        toDate: colombo('2026-11-05T00:00:00')
      })
    ).toBe(1);
    expect(
      computeLeaveApplicationDays({
        fromDate: colombo('2026-11-05T00:00:00'),
        toDate: colombo('2026-11-09T00:00:00')
      })
    ).toBe(5);
  });
});
