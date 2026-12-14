import { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { authPrisma } from '@archmage/db-auth';
import * as argon2 from 'argon2';
import { Permissions } from '@archmage/shared';
import { verifyTotp } from '@/lib/helpers/2fa/totp';
import { isDashboardLoginUserType, userTypes } from '@/lib/roles';
import { assertDpayAppAccess } from '@/lib/auth-app-access';
import { bumpSessionVersion, getUserSessionVersion } from '@/lib/auth-session-version';

function assertCanSignIn(user: { userType: number; userGroup?: { app?: string | null; status?: number } | null }) {
  assertDpayAppAccess(user);
  if (user.userType !== userTypes.admin && user.userGroup?.status !== 1) {
    throw new Error('Invalid credentials');
  }
}

const getSecret = () => {
  if (process.env.NEXTAUTH_SECRET) return process.env.NEXTAUTH_SECRET;
  if (process.env.NODE_ENV === 'development') return 'dpay-dev-secret';
  throw new Error('NEXTAUTH_SECRET is required in production');
};

type AuthUserPayload = {
  id: string;
  userType: number;
  name: string;
  email: string;
  userLocationId: string | null;
  locationCode: string | null;
  permissions: Permissions | null;
  sessionVersion: number;
};

async function finalizeSuccessfulLogin(user: {
  id: string;
  userType: number;
  name: string;
  email: string;
  userLocationId: string | null;
  locationCode: string | null;
  permissions: Permissions | null;
}): Promise<AuthUserPayload> {
  const sessionVersion = await bumpSessionVersion(user.id);
  return { ...user, sessionVersion };
}

export const authOptions: NextAuthOptions = {
  session: {
    strategy: 'jwt',
    maxAge: 1 * 60 * 60
  },
  providers: [
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        username: { label: 'Username', type: 'text' },
        password: { label: 'Password', type: 'password' },
        twoFactorCode: { label: '2FA Code', type: 'text' },
        twoFactorToken: { label: '2FA Token', type: 'text' }
      },
      async authorize(credentials) {
        try {
          if (!credentials?.username || !credentials?.password) {
            throw new Error('Credentials are mandatory');
          }

          const loginIdentifier = credentials.username.trim();
          const userWhere = {
            OR: [
              { email: { equals: loginIdentifier, mode: 'insensitive' as const } },
              { username: { equals: loginIdentifier, mode: 'insensitive' as const } },
            ],
            status: 1
          };

          const has2FACode =
            typeof credentials.twoFactorCode === 'string' &&
            credentials.twoFactorCode.trim().length > 0;
          const twoFactorToken =
            typeof credentials.twoFactorToken === 'string'
              ? credentials.twoFactorToken.trim()
              : null;

          if (has2FACode) {
            const isAuthAppToken =
              typeof twoFactorToken === 'string' &&
              twoFactorToken.length > 10 &&
              !/^\d{6}$/.test(twoFactorToken);

            if (isAuthAppToken) {
              const user = await authPrisma.user.findFirst({
                where: {
                  twoFactorTempCode: twoFactorToken,
                  twoFactorExpires: { gt: new Date() },
                  status: 1
                },
                include: { userGroup: true }
              });
              if (!user) throw new Error('Invalid or expired 2FA. Please try again.');
              if (!isDashboardLoginUserType(user.userType)) throw new Error('Invalid credentials');
              assertCanSignIn(user);

              const totpSecret = user.twoFactorSecret ?? user.twoFactorPendingSecret ?? process.env.TOTP_SECRET;
              if (!totpSecret) throw new Error('Invalid or expired 2FA. Please try again.');

              const valid = await verifyTotp(credentials.twoFactorCode, totpSecret);
              if (!valid) throw new Error('Invalid 2FA code.');

              const usedPendingSecret = Boolean(user.twoFactorPendingSecret);
              await authPrisma.user.update({
                where: { id: user.id },
                data: {
                  twoFactorTempCode: null,
                  twoFactorExpires: null,
                  ...(usedPendingSecret
                    ? { twoFactorSecret: user.twoFactorPendingSecret, twoFactorPendingSecret: null }
                    : {})
                }
              });

              return finalizeSuccessfulLogin({
                id: user.id,
                userType: user.userType,
                name: user.name,
                email: user.email,
                userLocationId: user.userLocationId ?? null,
                locationCode: user.locationCode ?? null,
                permissions: (user.userGroup?.permissions as Permissions | null) ?? null
              });
            }

            // SMS/EMAIL 2FA
            const user = await authPrisma.user.findFirst({ where: userWhere, include: { userGroup: true } });
            if (!user?.password) throw new Error('Invalid credentials');
            if (!await argon2.verify(user.password, credentials.password)) throw new Error('Invalid credentials');
            if (!isDashboardLoginUserType(user.userType)) throw new Error('Invalid credentials');
            assertCanSignIn(user);
            if (!user.twoFactorExpires || user.twoFactorExpires < new Date()) throw new Error('2FA code expired.');

            const storedCode = user.twoFactorTempCode != null ? String(user.twoFactorTempCode) : '';
            if (storedCode !== credentials.twoFactorCode.trim()) throw new Error('Invalid 2FA code.');

            await authPrisma.user.update({
              where: { id: user.id },
              data: { twoFactorTempCode: null, twoFactorExpires: null }
            });

            return finalizeSuccessfulLogin({
              id: user.id,
              userType: user.userType,
              name: user.name,
              email: user.email,
              userLocationId: user.userLocationId ?? null,
              locationCode: user.locationCode ?? null,
              permissions: (user.userGroup?.permissions as Permissions | null) ?? null
            });
          }

          // Password-only login
          const user = await authPrisma.user.findFirst({ where: userWhere, include: { userGroup: true } });
          if (!user?.password) throw new Error('Invalid credentials');
          if (!await argon2.verify(user.password, credentials.password)) throw new Error('Invalid credentials');
          if (!isDashboardLoginUserType(user.userType)) throw new Error('Invalid credentials');
          assertCanSignIn(user);
          if (user.mustChangePassword) return null;

          // Require 2FA when enabled on the user (ignore group settings)
          if (user.twoFactorEnabled) return null;

          return finalizeSuccessfulLogin({
            id: user.id,
            userType: user.userType,
            name: user.name,
            email: user.email,
            userLocationId: user.userLocationId ?? null,
            locationCode: user.locationCode ?? null,
            permissions: (user.userGroup?.permissions as Permissions | null) ?? null
          });
        } catch (error: any) {
          console.error('[dpay auth]', error);
        }
        return null;
      }
    })
  ],
  secret: getSecret(),
  pages: { signIn: '/login' },
  callbacks: {
    async jwt({ token, user }) {
      if (user && token) {
        token.id = user.id;
        token.userType = user.userType;
        token.userLocationId = user.userLocationId ?? null;
        token.locationCode = user.locationCode ?? null;
        token.permissions = user.permissions ?? null;
        // Prefer authorize payload; fall back to DB (NextAuth may omit custom user fields).
        let version = user.sessionVersion;
        if (version == null && user.id) {
          const dbUser = await getUserSessionVersion(user.id);
          version = dbUser?.sessionVersion ?? 0;
        }
        token.sessionVersion = version ?? 0;
        delete token.error;
        return token;
      }

      if (!token?.id) return token;

      // Already marked invalid — keep flag so middleware can show the block screen.
      if (token.error === 'SessionInvalidated') return token;

      try {
        const dbUser = await getUserSessionVersion(token.id as string);
        if (
          !dbUser ||
          dbUser.status !== 1 ||
          dbUser.sessionVersion !== (token.sessionVersion ?? 0)
        ) {
          return { ...token, error: 'SessionInvalidated' as const };
        }
      } catch (err) {
        console.error('[dpay auth] sessionVersion check failed:', err);
      }

      return token;
    },
    async session({ session, token }) {
      if (token?.error === 'SessionInvalidated') {
        session.error = 'SessionInvalidated';
        // Clear user so server actions treat this as unauthenticated until they hit /session-ended.
        delete (session as { user?: unknown }).user;
        return session;
      }
      if (session?.user) {
        session.user.id = token.id;
        session.user.userType = token.userType;
        session.user.userLocationId = token.userLocationId ?? null;
        session.user.locationCode = token.locationCode ?? null;
        session.user.permissions = token.permissions ?? null;
      }
      return session;
    }
  }
};
