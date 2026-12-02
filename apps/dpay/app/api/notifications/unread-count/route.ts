import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { getUnreadNotificationCount } from '@/services/notification.service';

const DEBUG = process.env.NODE_ENV === 'development';

/** GET: unread notification count for the current user (used by the bell + socket refresh). */
export async function GET(req: NextRequest) {
  try {
    const token = await getToken({
      req,
      secret:
        process.env.NEXTAUTH_SECRET ??
        (DEBUG ? 'dpay-dev-secret' : undefined),
    });
    const userId = token?.sub ?? null;

    if (!userId) {
      return NextResponse.json(
        { count: 0 },
        { headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
      );
    }

    const count = await getUnreadNotificationCount(userId);

    return NextResponse.json(
      { count },
      { headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  } catch (e) {
    console.error('GET /api/notifications/unread-count error:', e);
    return NextResponse.json(
      { count: 0 },
      { headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  }
}
