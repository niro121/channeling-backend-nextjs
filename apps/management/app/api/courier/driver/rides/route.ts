import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import {
  createAndStartDriverRide,
  listDriverRides
} from '@/lib/courier/driver-rides.service';

/**
 * GET /api/courier/driver/rides
 * Assigned / in-progress rides for the logged-in driver.
 * Query: status=active (default) | ASSIGNED | IN_PROGRESS | COMPLETED | CANCELED
 */
export async function GET(request: Request) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') ?? 'active';

    const rides = await listDriverRides(auth.driverId, { status });
    return NextResponse.json({ rides });
  } catch (e) {
    console.error('courier driver rides list error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

/**
 * POST /api/courier/driver/rides
 * Body: { routeId }
 * Creates and starts a ride on an allocated route. One open ride at a time.
 */
export async function POST(request: Request) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const result = await createAndStartDriverRide(auth.driverId, body);
    if (!result.success) {
      const payload: Record<string, unknown> = { error: result.error };
      if ('code' in result && result.code) payload.code = result.code;
      if ('openRideId' in result && result.openRideId) payload.openRideId = result.openRideId;
      if ('issues' in result && result.issues) payload.issues = result.issues;
      return NextResponse.json(payload, { status: result.status });
    }

    return NextResponse.json({ ride: result.ride }, { status: 201 });
  } catch (e) {
    console.error('courier driver ride create error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
