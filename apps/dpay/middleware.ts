import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";
import { userTypes } from "@/lib/roles";
import { canAccessRoute, getResourceFromRoute } from "@/lib/permissions";

const getSecret = () => {
  if (process.env.NEXTAUTH_SECRET) return process.env.NEXTAUTH_SECRET;
  if (process.env.NODE_ENV === 'production') throw new Error('NEXTAUTH_SECRET is required in production');
  return 'dpay-dev-secret';
};

const STATIC_PATHS = ['/favicon.ico', '/favicon', '/_next/static', '/_next/image'];
const STATIC_EXT = /\.(ico|png|jpg|jpeg|gif|svg|webp|woff2?|css|js)(\?.*)?$/i;

export default withAuth(
  function middleware(request) {
    const currentPath = request.nextUrl.pathname;
    if (STATIC_PATHS.some((p) => currentPath === p || currentPath.startsWith(p + '/'))) return NextResponse.next();
    if (STATIC_EXT.test(currentPath)) return NextResponse.next();

    const token = request.nextauth.token;
    if (!token) return NextResponse.redirect(new URL('/login', request.url));

    // Previous login superseded by a newer sign-in elsewhere.
    if (token.error === 'SessionInvalidated') {
      if (currentPath !== '/session-ended') {
        return NextResponse.redirect(new URL('/session-ended', request.url));
      }
      return NextResponse.next();
    }

    if (token.userType === userTypes.admin) return NextResponse.next();

    const resource = getResourceFromRoute(currentPath);
    if (!resource) return NextResponse.next();

    return canAccessRoute(token.permissions, currentPath)
      ? NextResponse.next()
      : NextResponse.rewrite(new URL('/unauthorized-access', request.url));
  },
  {
    secret: getSecret(),
    pages: { signIn: '/login' },
    callbacks: {
      authorized: ({ token }) => {
        // Keep invalidated sessions authorized so middleware can show /session-ended.
        if (token?.error === 'SessionInvalidated') return true;
        return !!token;
      },
    },
  }
);

export const config = {
  matcher: ['/((?!login|api/|favicon|_next/static|_next/image|.*\\.(?:ico|png|jpg|jpeg|gif|svg|woff2?)$).*)'],
};
