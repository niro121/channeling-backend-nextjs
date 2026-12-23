import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import {
  driverAppGetSession,
  driverAppUpdateProfile
} from '@/lib/courier/driver-auth.service';

/**
 * GET /api/courier/driver/profile — same as auth/me (user + driver).
 * PATCH /api/courier/driver/profile — update name only ({ name }). Email is not editable.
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
    return NextResponse.json({ user: result.user, driver: result.driver });
  } catch (e) {
    console.error('courier driver profile get error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body: { name?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const name = typeof body?.name === 'string' ? body.name : '';
    const result = await driverAppUpdateProfile(auth.authUserId, auth.driverId, { name });
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ user: result.user, driver: result.driver });
  } catch (e) {
    console.error('courier driver profile patch error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
