import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { getDriverRide } from '@/lib/courier/driver-rides.service';

/**
 * GET /api/courier/driver/rides/:rideId
 * One ride for the logged-in driver (with stops + centers).
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ rideId: string }> }
) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { rideId } = await context.params;
    const result = await getDriverRide(auth.driverId, rideId);
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ ride: result.ride });
  } catch (e) {
    console.error('courier driver ride get error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
