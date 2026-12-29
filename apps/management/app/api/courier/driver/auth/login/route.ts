import { NextResponse } from 'next/server';
import { driverAppLogin } from '@/lib/courier/driver-auth.service';

/**
 * POST /api/courier/driver/auth/login
 * Completes courier driver Expo login and returns a Bearer JWT.
 * Body: { email?: string, username?: string, password: string }
 * Use email or username (same value semantics as dashboard login).
 */
export async function POST(request: Request) {
  try {
    let body: { email?: string; username?: string; password?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const identifier =
      (typeof body?.email === 'string' && body.email.trim()) ||
      (typeof body?.username === 'string' && body.username.trim()) ||
      '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!identifier || !password) {
      return NextResponse.json(
        { error: 'Email/username and password required' },
        { status: 400 }
      );
    }

    const result = await driverAppLogin(identifier, password);
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      access_token: result.accessToken,
      token_type: result.tokenType,
      expires_in: result.expiresIn,
      user: result.user,
      driver: result.driver
    });
  } catch (e) {
    console.error('courier driver login error', e);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
