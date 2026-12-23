import { SignJWT, jwtVerify } from 'jose';

/** Same pattern as channeling `lib/doctor-app-auth.ts` — dedicated issuer/audience for Expo. */
export const COURIER_DRIVER_JWT_ISSUER = 'archmage-courier-driver';
export const COURIER_DRIVER_JWT_AUDIENCE = 'archmage-courier-driver';

const DEFAULT_EXPIRES_IN_SEC =
  Number(process.env.COURIER_DRIVER_TOKEN_EXPIRES_SEC) || 60 * 60 * 24 * 7; // 7 days

function getJwtSecret(): Uint8Array {
  const secret =
    process.env.COURIER_DRIVER_JWT_SECRET ??
    process.env.JWT_SECRET ??
    process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error(
      'COURIER_DRIVER_JWT_SECRET, JWT_SECRET, or NEXTAUTH_SECRET must be set for courier driver tokens'
    );
  }
  return new TextEncoder().encode(secret);
}

export type CourierDriverTokenClaims = {
  authUserId: string;
  driverId: string;
};

export async function issueCourierDriverToken(
  claims: CourierDriverTokenClaims,
  expiresInSec: number = DEFAULT_EXPIRES_IN_SEC
): Promise<{ accessToken: string; expiresIn: number }> {
  const secret = getJwtSecret();
  const now = Math.floor(Date.now() / 1000);
  const exp = now + expiresInSec;
  const accessToken = await new SignJWT({ driverId: claims.driverId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.authUserId)
    .setIssuer(COURIER_DRIVER_JWT_ISSUER)
    .setAudience(COURIER_DRIVER_JWT_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(secret);
  return { accessToken, expiresIn: expiresInSec };
}

/** Auth user id + driver id from Bearer token, or null if missing/invalid. */
export async function getCourierDriverAuth(
  headers: Headers
): Promise<CourierDriverTokenClaims | null> {
  const auth = headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;

  try {
    const secret = getJwtSecret();
    const { payload } = await jwtVerify(token, secret, {
      issuer: COURIER_DRIVER_JWT_ISSUER,
      audience: COURIER_DRIVER_JWT_AUDIENCE
    });
    const authUserId = payload.sub;
    const driverId = (payload as { driverId?: string }).driverId;
    if (!authUserId || typeof authUserId !== 'string') return null;
    if (!driverId || typeof driverId !== 'string') return null;
    return { authUserId, driverId };
  } catch {
    return null;
  }
}
