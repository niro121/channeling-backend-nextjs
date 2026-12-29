import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { listDriverAllocatedRoutes } from '@/lib/courier/driver-rides.service';

/**
 * GET /api/courier/driver/routes
 * Active routes allocated to this driver (for self-start).
 */
export async function GET(request: Request) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const routes = await listDriverAllocatedRoutes(auth.driverId);
    return NextResponse.json({ routes });
  } catch (e) {
    console.error('courier driver routes list error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
