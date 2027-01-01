import "server-only"
import crypto from "crypto"
import { SignJWT, jwtVerify } from "jose"
import prisma from "@/lib/prisma"
import { STUDIO_LOGIN_SCOPE, type ApiClientScope } from "@/lib/api-client-scopes"
import { getActorByUserId, type ManagementActor } from "@/lib/management-app-auth"
import { hasPermission } from "@/lib/permissions"

/**
 * One sign-in for every app that logs people in through an API: /api/app-auth/*. A person signs in with
 * their own account (services/app-auth.service.ts) and gets a short access token tied to an AppSession.
 * The session, client, user and permissions are re-read on every call, so revoking takes effect at once.
 *
 * To add an app: a scope in lib/api-client-scopes.ts, an entry here, and its own API client.
 */
export type AppId = "studio"

export type LoginApp = {
  id: AppId
  name: string
  /** The app's API client needs this scope; it is how a client ID is matched to its app. */
  scope: ApiClientScope
  /** The user-group switch that lets someone in. Admins always can. */
  access: { resource: string; action: string }
  /** Signed out after this long without use */
  idleMs: number
  /** Sign in again after this long, however often it is used */
  maxAgeMs: number
  /** The only /api/management routes its tokens open */
  routes: { GET: RegExp[]; POST: RegExp[] }
}

const HOUR = 3_600_000

export const LOGIN_APPS: Record<AppId, LoginApp> = {
  studio: {
    id: "studio",
    name: "Ayu Studio",
    scope: STUDIO_LOGIN_SCOPE,
    access: { resource: "ayu-studio", action: "access" },
    idleMs: 24 * HOUR,
    maxAgeMs: 30 * 24 * HOUR,
    routes: {
      GET: [/^\/api\/management\/me\/?$/, /^\/api\/management\/insights(?:\/[a-z-]+)?\/?$/],
      // Only adds a line to the activity log.
      POST: [/^\/api\/management\/exports\/?$/],
    },
  },
}

const ISSUER = "channeling-app-auth"
/** Each app has its own audience, so one app's token never opens another. */
const audience = (app: LoginApp) => `app:${app.id}`
export const APP_ACCESS_TTL_SEC = 15 * 60

export const noAppAccess = (app: LoginApp) => `You don't have access to ${app.name}. Please ask an admin.`

/** Its own secret on purpose, with no fallback: without it, app sign-in is off. */
export function appAuthSecret(): Uint8Array | null {
  const secret = process.env.APP_AUTH_JWT_SECRET
  return secret && secret.length >= 32 ? new TextEncoder().encode(secret) : null
}

/** Stands for the person's current password without revealing it. Passwords can change in several apps, so it is compared on every call. */
export function passwordMark(passwordHash: string): string {
  return crypto.createHmac("sha256", appAuthSecret() ?? "").update(`password:${passwordHash}`).digest("hex")
}

export async function signAppAccessToken(app: LoginApp, userId: string, sessionId: string): Promise<string> {
  const secret = appAuthSecret()
  if (!secret) throw new Error("APP_AUTH_JWT_SECRET is not set")
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(audience(app))
    .setIssuedAt()
    .setExpirationTime(`${APP_ACCESS_TTL_SEC}s`)
    .sign(secret)
}

/** Which app a client ID belongs to. Null when it is unknown, blocked, or has no app's scope. */
export async function appOfClient(clientId: string): Promise<LoginApp | null> {
  if (!clientId) return null
  const client = await prisma.apiClient.findUnique({
    where: { clientId },
    select: { isBlocked: true, scopes: true },
  })
  if (!client || client.isBlocked) return null
  return Object.values(LOGIN_APPS).find((app) => client.scopes.includes(app.scope)) ?? null
}

/** The person, with `hasAppAccess` answered for this app. */
export async function getAppActorByUserId(app: LoginApp, userId: string): Promise<ManagementActor | null> {
  const actor = await getActorByUserId(userId)
  return actor && { ...actor, hasAppAccess: actor.isAdmin || hasPermission(actor.permissions, app.access.resource, app.access.action) }
}

/** Who is calling a /api/management route with an app's token. Null when the token isn't valid, or that app may not call this route. */
export async function getAppCaller(request: Request): Promise<{ actor: ManagementActor; app: LoginApp } | null> {
  const secret = appAuthSecret()
  const auth = request.headers.get("authorization")
  if (!secret || !auth?.startsWith("Bearer ")) return null
  const { pathname } = new URL(request.url)
  const method = request.method
  if (method !== "GET" && method !== "POST") return null

  const token = auth.slice(7).trim()
  for (const app of Object.values(LOGIN_APPS)) {
    if (!app.routes[method].some((route) => route.test(pathname))) continue
    const claims = await jwtVerify(token, secret, { issuer: ISSUER, audience: audience(app), algorithms: ["HS256"] }).catch(() => null)
    const { sub: userId, sid: sessionId } = claims?.payload ?? {}
    if (typeof userId !== "string" || typeof sessionId !== "string") continue

    const session = await prisma.appSession.findUnique({ where: { id: sessionId } })
    if (!session || session.revoked || session.app !== app.id || session.userId !== userId || session.expiresAt <= new Date()) return null
    if ((await appOfClient(session.clientId))?.id !== app.id) return null
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } })
    if (!user || session.passwordMark !== passwordMark(user.password)) return null
    const actor = await getAppActorByUserId(app, userId)
    return actor && { actor, app }
  }
  return null
}
