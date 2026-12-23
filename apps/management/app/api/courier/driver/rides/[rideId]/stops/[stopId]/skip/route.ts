import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { skipDriverRideStop } from '@/lib/courier/driver-rides.service';

/**
 * POST /api/courier/driver/rides/:rideId/stops/:stopId/skip
 * Mark a pending stop as SKIPPED (required before finish if not collected).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ rideId: string; stopId: string }> }
) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { rideId, stopId } = await context.params;
    const result = await skipDriverRideStop(auth.driverId, rideId, stopId);
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ ride: result.ride });
  } catch (e) {
    console.error('courier driver skip error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
