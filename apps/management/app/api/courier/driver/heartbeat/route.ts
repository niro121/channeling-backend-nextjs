import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { driverAppHeartbeat } from '@/lib/courier/driver-auth.service';

/**
 * POST /api/courier/driver/heartbeat
 * Battery-friendly presence ping (optional lat/lng). Not continuous GPS tracking.
 * Body: { lat?: number, lng?: number, status?: 'ONLINE' | 'OFFLINE' }
 */
export async function POST(request: Request) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body: { lat?: number; lng?: number; status?: string } = {};
    try {
      body = await request.json();
    } catch {
      // empty body is fine
    }

    const lat = typeof body.lat === 'number' ? body.lat : undefined;
    const lng = typeof body.lng === 'number' ? body.lng : undefined;
    const status =
      body.status === 'ONLINE' || body.status === 'OFFLINE' ? body.status : undefined;

    if (lat !== undefined && (lat < -90 || lat > 90)) {
      return NextResponse.json({ error: 'Invalid lat' }, { status: 400 });
    }
    if (lng !== undefined && (lng < -180 || lng > 180)) {
      return NextResponse.json({ error: 'Invalid lng' }, { status: 400 });
    }

    const result = await driverAppHeartbeat(auth.driverId, { lat, lng, status });
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ driver: result.driver });
  } catch (e) {
    console.error('courier driver heartbeat error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
