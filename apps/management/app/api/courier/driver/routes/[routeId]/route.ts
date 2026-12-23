import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { getDriverAllocatedRoute } from '@/lib/courier/driver-rides.service';

/**
 * GET /api/courier/driver/routes/:routeId
 * One allocated route with stop snapshot for the start-preview screen.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ routeId: string }> }
) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { routeId } = await context.params;
    const result = await getDriverAllocatedRoute(auth.driverId, routeId);
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ route: result.route });
  } catch (e) {
    console.error('courier driver route detail error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
