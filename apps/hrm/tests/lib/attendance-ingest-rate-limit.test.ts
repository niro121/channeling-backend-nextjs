import { afterEach, describe, expect, it } from 'vitest';
import {
  consumeAttendanceIngestRateLimit,
  getAttendanceRequestIp,
  resetAttendanceIngestRateLimitStore
} from '@/lib/attendance-ingest-rate-limit';

afterEach(() => {
  resetAttendanceIngestRateLimitStore();
  delete process.env.ATTENDANCE_INGEST_RATE_LIMIT;
  delete process.env.ATTENDANCE_INGEST_DEVICE_RATE_LIMIT;
  delete process.env.ATTENDANCE_INGEST_RATE_LIMIT_WINDOW_SEC;
});

describe('attendance ingest rate limit', () => {
  it('allows traffic under the limit and then blocks', () => {
    process.env.ATTENDANCE_INGEST_RATE_LIMIT = '2';
    process.env.ATTENDANCE_INGEST_RATE_LIMIT_WINDOW_SEC = '60';

    const a = consumeAttendanceIngestRateLimit('ingest', 'ip:1.1.1.1');
    const b = consumeAttendanceIngestRateLimit('ingest', 'ip:1.1.1.1');
    const c = consumeAttendanceIngestRateLimit('ingest', 'ip:1.1.1.1');

    expect(a.ok).toBe(true);
    expect(a.remaining).toBe(1);
    expect(b.ok).toBe(true);
    expect(b.remaining).toBe(0);
    expect(c.ok).toBe(false);
    if (!c.ok) {
      expect(c.retryAfterSec).toBeGreaterThanOrEqual(1);
    }
  });

  it('tracks buckets independently', () => {
    process.env.ATTENDANCE_INGEST_RATE_LIMIT = '1';
    process.env.ATTENDANCE_INGEST_DEVICE_RATE_LIMIT = '1';

    expect(consumeAttendanceIngestRateLimit('ingest', 'ip:a').ok).toBe(true);
    expect(consumeAttendanceIngestRateLimit('ingest', 'ip:a').ok).toBe(false);
    expect(consumeAttendanceIngestRateLimit('device', 'device:GATE-01').ok).toBe(
      true
    );
    expect(consumeAttendanceIngestRateLimit('device', 'device:GATE-01').ok).toBe(
      false
    );
  });

  it('disables a bucket when limit is 0', () => {
    process.env.ATTENDANCE_INGEST_RATE_LIMIT = '0';
    for (let i = 0; i < 5; i += 1) {
      expect(consumeAttendanceIngestRateLimit('ingest', 'ip:burst').ok).toBe(
        true
      );
    }
  });

  it('reads client IP from forwarded headers', () => {
    const headers = new Headers({
      'x-forwarded-for': '203.0.113.10, 10.0.0.1',
      'x-real-ip': '198.51.100.7'
    });
    expect(getAttendanceRequestIp(headers)).toBe('203.0.113.10');
  });
});
