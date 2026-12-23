import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { collectDriverRideStop } from '@/lib/courier/driver-rides.service';

/**
 * POST /api/courier/driver/rides/:rideId/stops/:stopId/collect
 * Collect at a stop. Rejects when outside center.radiusMeters (default 50m).
 * Body: { lat: number, lng: number, accuracy?: number, recordedAt?: string (ISO) }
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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const { rideId, stopId } = await context.params;
    const result = await collectDriverRideStop(auth.driverId, rideId, stopId, body);
    if (!result.success) {
      const resBody: Record<string, unknown> = { error: result.error };
      if ('code' in result && result.code) resBody.code = result.code;
      if ('issues' in result && result.issues) resBody.issues = result.issues;
      if ('distanceMeters' in result && result.distanceMeters != null) {
        resBody.distanceMeters = result.distanceMeters;
      }
      if ('radiusMeters' in result && result.radiusMeters != null) {
        resBody.radiusMeters = result.radiusMeters;
      }
      return NextResponse.json(resBody, { status: result.status });
    }

    return NextResponse.json({
      ride: result.ride,
      alreadyCollected: result.alreadyCollected
    });
  } catch (e) {
    console.error('courier driver collect error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
