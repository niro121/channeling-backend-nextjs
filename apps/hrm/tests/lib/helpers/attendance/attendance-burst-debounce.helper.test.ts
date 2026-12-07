import { afterEach, describe, expect, it } from 'vitest';
import {
  burstLookupRange,
  getAttendanceBurstDebounceMs,
  isWithinBurstWindow,
  shouldSuppressBurstPunch
} from '@/lib/helpers/attendance/attendance-burst-debounce.helper';

afterEach(() => {
  delete process.env.ATTENDANCE_INGEST_BURST_DEBOUNCE_MS;
});

describe('attendance burst debounce', () => {
  it('defaults to a 5s window', () => {
    expect(getAttendanceBurstDebounceMs()).toBe(5000);
  });

  it('reads ATTENDANCE_INGEST_BURST_DEBOUNCE_MS (0 disables)', () => {
    process.env.ATTENDANCE_INGEST_BURST_DEBOUNCE_MS = '1500';
    expect(getAttendanceBurstDebounceMs()).toBe(1500);
    process.env.ATTENDANCE_INGEST_BURST_DEBOUNCE_MS = '0';
    expect(getAttendanceBurstDebounceMs()).toBe(0);
  });

  it('detects punches inside the inclusive window', () => {
    const a = new Date('2025-08-15T08:12:03.000Z');
    const b = new Date('2025-08-15T08:12:07.000Z');
    expect(isWithinBurstWindow(a, b, 5000)).toBe(true);
    expect(isWithinBurstWindow(a, b, 3000)).toBe(false);
  });

  it('suppresses only device sources when a recent punch exists', () => {
    const candidate = new Date('2025-08-15T08:12:05.000Z');
    const recent = new Date('2025-08-15T08:12:03.000Z');

    expect(
      shouldSuppressBurstPunch({
        source: 'device',
        windowMs: 5000,
        candidatePunchedAt: candidate,
        recentPunchedAt: recent
      })
    ).toBe(true);

    expect(
      shouldSuppressBurstPunch({
        source: 'import',
        windowMs: 5000,
        candidatePunchedAt: candidate,
        recentPunchedAt: recent
      })
    ).toBe(false);

    expect(
      shouldSuppressBurstPunch({
        source: 'device',
        windowMs: 0,
        candidatePunchedAt: candidate,
        recentPunchedAt: recent
      })
    ).toBe(false);

    expect(
      shouldSuppressBurstPunch({
        source: 'device',
        windowMs: 5000,
        candidatePunchedAt: candidate,
        recentPunchedAt: null
      })
    ).toBe(false);
  });

  it('builds a symmetric lookup range', () => {
    const punchedAt = new Date('2025-08-15T08:12:03.000Z');
    expect(burstLookupRange(punchedAt, 0)).toBeNull();
    const range = burstLookupRange(punchedAt, 2000);
    expect(range?.from.toISOString()).toBe('2025-08-15T08:12:01.000Z');
    expect(range?.to.toISOString()).toBe('2025-08-15T08:12:05.000Z');
  });
});
