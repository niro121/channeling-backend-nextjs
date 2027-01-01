import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { cancelDriverRide } from '@/lib/courier/driver-rides.service';

/**
 * POST /api/courier/driver/rides/:rideId/cancel
 * Cancels an ASSIGNED or IN_PROGRESS ride owned by this driver. Sets driver ONLINE.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ rideId: string }> }
) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { rideId } = await context.params;
    const result = await cancelDriverRide(auth.driverId, rideId);
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ ride: result.ride });
  } catch (e) {
    console.error('courier driver ride cancel error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
