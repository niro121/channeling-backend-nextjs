import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { completeDriverRide } from '@/lib/courier/driver-rides.service';

/**
 * POST /api/courier/driver/rides/:rideId/complete
 * Finishes an in-progress ride once every stop is COLLECTED or SKIPPED.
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
    const result = await completeDriverRide(auth.driverId, rideId);
    if (!result.success) {
      const body: Record<string, unknown> = { error: result.error };
      if ('code' in result && result.code) body.code = result.code;
      if ('pendingStopIds' in result && result.pendingStopIds) {
        body.pendingStopIds = result.pendingStopIds;
      }
      return NextResponse.json(body, { status: result.status });
    }

    return NextResponse.json({ ride: result.ride });
  } catch (e) {
    console.error('courier driver ride complete error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
