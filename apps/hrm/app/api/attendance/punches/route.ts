import { NextRequest, NextResponse } from 'next/server';
import {
  applyAttendanceRateLimitHeaders,
  consumeAttendanceIngestRateLimit,
  getAttendanceRequestIp,
  type RateLimitResult
} from '@/lib/attendance-ingest-rate-limit';
import { ingestAttendancePunch } from '@/services/attendance-services/punch-ingest.service';
import { ensureDefaultAttendanceDevice } from '@/services/attendance-services/device.service';
import { DEFAULT_ATTENDANCE_DEVICE_CODE } from '@/types/attendance';

function extractApiKey(req: NextRequest): string | null {
  const headerKey = req.headers.get('x-attendance-api-key')?.trim();
  if (headerKey) return headerKey;

  const auth = req.headers.get('authorization')?.trim();
  if (auth?.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

function assertDeviceApiKey(req: NextRequest): NextResponse | null {
  const expected = process.env.ATTENDANCE_DEVICE_API_KEY?.trim();
  if (!expected) {
    return NextResponse.json(
      {
        error:
          'ATTENDANCE_DEVICE_API_KEY is not configured on the server'
      },
      { status: 503 }
    );
  }

  const provided = extractApiKey(req);
  if (!provided || provided !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return null;
}

function rateLimitedResponse(rate: RateLimitResult): NextResponse {
  const res = NextResponse.json(
    {
      error: 'rate_limit_exceeded',
      message: 'Too many punch ingest requests. Retry after the window resets.',
      retryAfterSec: !rate.ok ? rate.retryAfterSec : undefined
    },
    { status: 429 }
  );
  applyAttendanceRateLimitHeaders(res.headers, rate);
  return res;
}

/**
 * Device / gateway punch ingest.
 * Auth: `X-Attendance-Api-Key` or `Authorization: Bearer <ATTENDANCE_DEVICE_API_KEY>`
 *
 * Body: { deviceCode, externalPunchId, rfid, punchedAt, direction?, source?, rawPayload? }
 *
 * Rate limits (in-memory, per process): per client IP, then per deviceCode.
 * Env: ATTENDANCE_INGEST_RATE_LIMIT, ATTENDANCE_INGEST_DEVICE_RATE_LIMIT,
 * ATTENDANCE_INGEST_RATE_LIMIT_WINDOW_SEC (`0` disables a bucket).
 */
export async function POST(req: NextRequest) {
  const authError = assertDeviceApiKey(req);
  if (authError) return authError;

  const ip = getAttendanceRequestIp(req.headers);
  const ipRate = consumeAttendanceIngestRateLimit('ingest', `ip:${ip}`);
  if (!ipRate.ok) {
    return rateLimitedResponse(ipRate);
  }

  try {
    const body = await req.json();

    const deviceCode =
      typeof body?.deviceCode === 'string' ? body.deviceCode.trim() : '';
    if (deviceCode) {
      const deviceRate = consumeAttendanceIngestRateLimit(
        'device',
        `device:${deviceCode}`
      );
      if (!deviceRate.ok) {
        return rateLimitedResponse(deviceRate);
      }
    }

    // Convenience for local smoke tests: auto-create DEV-LOCAL if that code is used.
    if (deviceCode === DEFAULT_ATTENDANCE_DEVICE_CODE) {
      await ensureDefaultAttendanceDevice();
    }

    const result = await ingestAttendancePunch(body);
    if (!result.success) {
      const res = NextResponse.json(
        {
          error: result.error?.message || 'Ingest failed',
          issues: result.error?.issues
        },
        { status: 400 }
      );
      applyAttendanceRateLimitHeaders(res.headers, ipRate);
      return res;
    }

    const res = NextResponse.json({
      success: true,
      duplicate: result.duplicate ?? false,
      burstSuppressed: result.burstSuppressed ?? false,
      data: result.data,
      dayId: result.dayId ?? null,
      message: result.message
    });
    applyAttendanceRateLimitHeaders(res.headers, ipRate);
    return res;
  } catch (error: any) {
    console.error('POST /api/attendance/punches error:', error);
    return NextResponse.json(
      { error: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}
