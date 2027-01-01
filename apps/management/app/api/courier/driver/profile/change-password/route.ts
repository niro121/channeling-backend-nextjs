import { NextResponse } from 'next/server';
import { getCourierDriverAuth } from '@/lib/courier-driver-auth';
import { driverAppChangePassword } from '@/lib/courier/driver-auth.service';

/**
 * POST /api/courier/driver/profile/change-password
 * Body: { currentPassword, newPassword, confirmPassword? }
 */
export async function POST(request: Request) {
  try {
    const auth = await getCourierDriverAuth(request.headers);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body: {
      currentPassword?: string;
      newPassword?: string;
      confirmPassword?: string;
    };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const result = await driverAppChangePassword(auth.authUserId, {
      currentPassword: typeof body.currentPassword === 'string' ? body.currentPassword : '',
      newPassword: typeof body.newPassword === 'string' ? body.newPassword : '',
      confirmPassword:
        typeof body.confirmPassword === 'string' ? body.confirmPassword : undefined
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ success: true, message: result.message });
  } catch (e) {
    console.error('courier driver change password error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
