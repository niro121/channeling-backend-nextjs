import { describe, expect, it } from 'vitest';
import {
  computeInclusiveCalendarDays,
  computeLeaveApplicationDays,
  isSameLocalDay,
  startOfLocalDay
} from '@/lib/helpers/leave-application-days.helper';

describe('startOfLocalDay', () => {
  it('strips the time part', () => {
    const result = startOfLocalDay(new Date(2026, 10, 5, 17, 45, 30));
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(10);
    expect(result.getDate()).toBe(5);
    expect(result.getHours()).toBe(0);
    expect(result.getMinutes()).toBe(0);
  });
});

describe('isSameLocalDay', () => {
  it('ignores the time of day', () => {
    expect(
      isSameLocalDay(new Date(2026, 10, 5, 1, 0), new Date(2026, 10, 5, 23, 0))
    ).toBe(true);
  });

  it('is false for different days', () => {
    expect(
      isSameLocalDay(new Date(2026, 10, 5, 23, 59), new Date(2026, 10, 6, 0, 1))
    ).toBe(false);
  });
});

describe('computeInclusiveCalendarDays', () => {
  it('counts a single day as 1', () => {
    expect(
      computeInclusiveCalendarDays(new Date(2026, 10, 5), new Date(2026, 10, 5))
    ).toBe(1);
  });

  it('counts a multi-day range inclusively', () => {
    expect(
      computeInclusiveCalendarDays(new Date(2026, 10, 5), new Date(2026, 10, 7))
    ).toBe(3);
  });

  it('crosses a month boundary', () => {
    expect(
      computeInclusiveCalendarDays(new Date(2026, 10, 28), new Date(2026, 11, 2))
    ).toBe(5);
  });

  it('crosses a year boundary', () => {
    expect(
      computeInclusiveCalendarDays(new Date(2026, 11, 30), new Date(2027, 0, 2))
    ).toBe(4);
  });

  it('ignores the time of day on both dates', () => {
    expect(
      computeInclusiveCalendarDays(
        new Date(2026, 10, 5, 23, 0),
        new Date(2026, 10, 6, 1, 0)
      )
    ).toBe(2);
  });

  it('returns 0 when toDate is before fromDate', () => {
    expect(
      computeInclusiveCalendarDays(new Date(2026, 10, 7), new Date(2026, 10, 5))
    ).toBe(0);
  });

  it('returns 0 for invalid dates', () => {
    expect(
      computeInclusiveCalendarDays(new Date('invalid'), new Date(2026, 10, 5))
    ).toBe(0);
  });
});

describe('computeLeaveApplicationDays', () => {
  it('returns whole inclusive days (no half-day path)', () => {
    expect(
      computeLeaveApplicationDays({
        fromDate: new Date(2026, 10, 5),
        toDate: new Date(2026, 10, 5)
      })
    ).toBe(1);
    expect(
      computeLeaveApplicationDays({
        fromDate: new Date(2026, 10, 5),
        toDate: new Date(2026, 10, 9)
      })
    ).toBe(5);
  });
});
