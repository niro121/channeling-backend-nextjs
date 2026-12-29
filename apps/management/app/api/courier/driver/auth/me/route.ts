import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { driverAppGetSession } from '@/lib/courier/driver-auth.service';

/**
 * GET /api/courier/driver/auth/me
 * Returns the logged-in Auth user and linked courier Driver (Bearer token).
 */
export async function GET(request: Request) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const result = await driverAppGetSession(auth.authUserId, auth.driverId);
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      user: result.user,
      driver: result.driver
    });
  } catch (e) {
    console.error('courier driver me error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
