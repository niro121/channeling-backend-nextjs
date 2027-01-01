import "server-only"
import crypto from "crypto"
import * as argon2 from "argon2"
import prisma from "@/lib/prisma"
import { logActivityNonBlocking } from "@/lib/activity-log"
import { changeInitialPassword } from "@/lib/helpers/auth/change-initial-password"
import { loginIdentifierOr } from "@/lib/helpers/auth/parse-login-identifier"
import {
  TWO_FACTOR_METHODS,
  TWO_FA_CODE_EXPIRY_MINUTES,
  TWO_FA_PENDING_EXPIRY_MINUTES,
} from "@/lib/helpers/2fa/constants"
import { send2faSms } from "@/lib/helpers/2fa/send-2fa-code"
import { generateTotpSecret, generateTotpURI, verifyTotp } from "@/lib/helpers/2fa/totp"
import { isDashboardLoginUserType } from "@/lib/roles"
import { LOCK_MINUTES, clearTries, giveBackTry, takeTry, unknownTry, wrongTry } from "@/lib/login-attempts"
import {
  APP_ACCESS_TTL_SEC,
  appAuthSecret,
  appOfClient,
  getAppActorByUserId,
  noAppAccess,
  passwordMark,
  signAppAccessToken,
  type LoginApp,
} from "@/lib/app-auth"

/**
 * Sign-in for the apps in lib/app-auth.ts. Same accounts and first-login password change as the web apps,
 * and the same 2FA fields on User. One difference: everyone needs a second step.
 */

const MINUTE = 60_000
/** A refresh whose reply got lost may be retried with the old token for this long. */
const RETRY_MS = MINUTE
const OBJECT_ID = /^[a-f0-9]{24}$/i

export class AppAuthError extends Error {
  constructor(readonly status: number, readonly errorCode: string, message: string) {
    super(message)
  }
}

const invalid = () => new AppAuthError(401, "invalid_credentials", "Wrong email, username or password.")
const tooMany = () =>
  new AppAuthError(429, "too_many_tries", `Too many wrong tries. Please wait ${LOCK_MINUTES} minutes, then try again.`)
const signedOut = () => new AppAuthError(401, "signed_out", "Please sign in again.")

function hash(value: string): string {
  const secret = appAuthSecret()
  if (!secret) throw new AppAuthError(503, "not_configured", "App sign-in isn't switched on yet.")
  return crypto.createHmac("sha256", secret).update(value).digest("hex")
}

function same(a: string, b: string): boolean {
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

/** Every auth route starts here: the feature is on, and the client ID belongs to one of our apps. */
export async function requireApp(clientId: string): Promise<LoginApp> {
  hash("") // throws when not configured
  const app = await appOfClient(clientId)
  if (!app) throw new AppAuthError(403, "client_blocked", "This app isn't allowed to sign in. Please contact IT.")
  return app
}

async function findUser(identifier: string) {
  const user = await prisma.user.findFirst({
    where: { OR: loginIdentifierOr(identifier), status: 1 },
    include: { userGroup: true },
  })
  return user && isDashboardLoginUserType(user.userType) ? user : null
}

type LoginUser = NonNullable<Awaited<ReturnType<typeof findUser>>>

function failed(app: LoginApp, userId: string, reason: string) {
  logActivityNonBlocking({
    userId,
    action: `${app.id}.signInFailed`,
    entityType: "AppSession",
    importance: "medium",
    metadata: { reason },
  })
}

/** Records a wrong password or code, and closes the sign-in for a while after too many. */
async function refuse(app: LoginApp, userId: string, reason: "password" | "code", error: AppAuthError): Promise<never> {
  failed(app, userId, reason)
  if (!(await wrongTry(userId))) throw error
  failed(app, userId, "too_many_tries")
  throw tooMany()
}

async function checkPassword(app: LoginApp, identifier: string, password: string): Promise<LoginUser> {
  if (!identifier || !password) {
    throw new AppAuthError(400, "invalid_input", "Enter your email or username and password.")
  }
  const user = await findUser(identifier)
  if (!user?.password) throw unknownTry(identifier) ? tooMany() : invalid()
  if (!(await takeTry(user.id))) throw tooMany()
  if (!(await argon2.verify(user.password, password))) await refuse(app, user.id, "password", invalid())
  await giveBackTry(user.id)
  return user
}

/** The password is right, so it's safe to say why this person still can't come in. */
async function requireReady(app: LoginApp, user: LoginUser): Promise<void> {
  if (user.mustChangePassword) {
    throw new AppAuthError(403, "password_change_required", "Choose a new password to continue.")
  }
  const actor = await getAppActorByUserId(app, user.id)
  if (!actor?.hasAppAccess) {
    failed(app, user.id, "no_access")
    throw new AppAuthError(403, "no_app_access", noAppAccess(app))
  }
}

/**
 * Ways this person can confirm it's them. Setting up an authenticator during sign-in is offered
 * only when there is no other way, so a stolen password alone can't add a new authenticator
 * to an account that has a phone number.
 */
function secondStep(user: LoginUser): { methods: string[]; setup: boolean } {
  const group = user.userGroup?.twoFactorMethods ?? []
  const allows = (m: string) => group.length === 0 || group.includes(m)
  const methods: string[] = []
  if (user.twoFactorSecret) methods.push(TWO_FACTOR_METHODS.AUTH_APP)
  if (user.phone?.trim() && allows(TWO_FACTOR_METHODS.SMS)) methods.push(TWO_FACTOR_METHODS.SMS)
  return methods.length ? { methods, setup: false } : { methods: [TWO_FACTOR_METHODS.AUTH_APP], setup: true }
}

export async function appCheckLogin(app: LoginApp, identifier: string, password: string) {
  const user = await checkPassword(app, identifier, password)
  await requireReady(app, user)
  return { allowedMethods: secondStep(user).methods }
}

export async function appRequestCode(app: LoginApp, identifier: string, password: string, method: string) {
  const user = await checkPassword(app, identifier, password)
  await requireReady(app, user)
  const { methods, setup } = secondStep(user)
  if (!methods.includes(method)) {
    throw new AppAuthError(400, "invalid_method", "Choose one of the options shown.")
  }

  if (method === TWO_FACTOR_METHODS.AUTH_APP) {
    const twoFactorToken = crypto.randomBytes(24).toString("hex")
    const secret = setup ? generateTotpSecret() : null
    await prisma.user.update({
      where: { id: user.id },
      data: {
        twoFactorTempCode: twoFactorToken,
        twoFactorExpires: new Date(Date.now() + TWO_FA_PENDING_EXPIRY_MINUTES * MINUTE),
        twoFactorPendingSecret: secret,
      },
    })
    return {
      twoFactorToken,
      needsSetup: setup,
      ...(secret ? { secret, uri: generateTotpURI({ secret, label: user.email, issuer: "Ruhunu" }) } : {}),
      message: "Enter the 6-digit code from your authenticator app.",
    }
  }

  const code = String(crypto.randomInt(100_000, 1_000_000))
  const sent = await send2faSms(user.phone!.trim(), code)
  if (!sent.success) {
    throw new AppAuthError(503, "sms_failed", "We couldn't send the SMS. Please try again.")
  }
  await prisma.user.update({
    where: { id: user.id },
    data: {
      twoFactorTempCode: code,
      twoFactorExpires: new Date(Date.now() + TWO_FA_CODE_EXPIRY_MINUTES * MINUTE),
      twoFactorPendingSecret: null,
    },
  })
  return { needsSetup: false, message: `We sent a code to the number ending ${user.phone!.trim().slice(-3)}.` }
}

export async function appLogin(app: LoginApp, input: {
  identifier: string
  password: string
  /** From request-2fa-code when using an authenticator app; empty for SMS */
  twoFactorToken: string
  code: string
  clientId: string
  deviceName: string
}) {
  const user = await checkPassword(app, input.identifier, input.password)
  await requireReady(app, user)

  const wrong = new AppAuthError(401, "invalid_code", "That code is wrong or has expired.")
  if (!/^\d{6}$/.test(input.code)) throw wrong
  if (!(await takeTry(user.id))) throw tooMany()
  const pending = user.twoFactorTempCode ?? ""
  if (!pending || !user.twoFactorExpires || user.twoFactorExpires <= new Date()) throw wrong

  const byApp = input.twoFactorToken !== ""
  const newSecret = byApp && !user.twoFactorSecret ? user.twoFactorPendingSecret : null
  const ok = byApp
    ? same(input.twoFactorToken, pending) && (await verifyTotp(input.code, user.twoFactorSecret ?? newSecret ?? ""))
    : same(input.code, pending)
  if (!ok) await refuse(app, user.id, "code", wrong)
  // Clearing the pending value claims it, so one code can't sign in twice. A new authenticator is
  // remembered, but twoFactorEnabled stays as it is, so web sign-ins don't change.
  const claimed = await prisma.user.updateMany({
    where: { id: user.id, twoFactorTempCode: pending },
    data: {
      twoFactorTempCode: null,
      twoFactorExpires: null,
      twoFactorPendingSecret: null,
      ...(newSecret ? { twoFactorSecret: newSecret } : {}),
    },
  })
  if (!claimed.count) throw wrong
  await clearTries(user.id)

  const secretPart = crypto.randomBytes(32).toString("base64url")
  const now = Date.now()
  const session = await prisma.appSession.create({
    data: {
      app: app.id,
      userId: user.id,
      clientId: input.clientId,
      deviceName: input.deviceName.trim().slice(0, 80) || "Unknown device",
      refreshHash: hash(`refresh:${secretPart}`),
      previousHash: "",
      passwordMark: passwordMark(user.password),
      rotatedAt: new Date(now),
      createdAt: new Date(now),
      expiresAt: new Date(now + app.idleMs),
    },
  })
  logActivityNonBlocking({
    userId: user.id,
    action: `${app.id}.signedIn`,
    entityType: "AppSession",
    entityId: session.id,
    metadata: { device: session.deviceName, method: byApp ? "authenticator" : "sms" },
  })
  return tokens(app, { ...user, twoFactorSecret: user.twoFactorSecret ?? newSecret }, session.id, secretPart)
}

async function tokens(
  app: LoginApp,
  user: Pick<LoginUser, "id" | "name" | "email" | "userType" | "twoFactorSecret" | "phone">,
  sessionId: string,
  secretPart: string
) {
  return {
    accessToken: await signAppAccessToken(app, user.id, sessionId),
    expiresIn: APP_ACCESS_TTL_SEC,
    refreshToken: `${sessionId}.${secretPart}`,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      userType: user.userType,
      hasAuthenticator: !!user.twoFactorSecret,
      hasPhone: !!user.phone?.trim(),
    },
  }
}

async function findSession(refreshToken: string) {
  const [id = "", secretPart = ""] = refreshToken.split(".")
  if (!OBJECT_ID.test(id) || !secretPart) return null
  const session = await prisma.appSession.findUnique({ where: { id } })
  return session ? { session, presented: hash(`refresh:${secretPart}`) } : null
}

export async function appRefresh(app: LoginApp, refreshToken: string, clientId: string) {
  const found = await findSession(refreshToken)
  if (!found) throw signedOut()
  const { session, presented } = found
  const now = Date.now()
  if (session.revoked || session.app !== app.id || session.clientId !== clientId || session.expiresAt.getTime() <= now) throw signedOut()

  const current = same(presented, session.refreshHash)
  const previous = same(presented, session.previousHash)
  if (!current && !previous) throw signedOut()
  if (previous && now - session.rotatedAt.getTime() > RETRY_MS) {
    await prisma.appSession.update({ where: { id: session.id }, data: { revoked: true, revokedWhy: "token_reused" } })
    logActivityNonBlocking({
      userId: session.userId,
      action: `${app.id}.sessionRevoked`,
      entityType: "AppSession",
      entityId: session.id,
      metadata: { device: session.deviceName },
    })
    throw signedOut()
  }

  const user = await prisma.user.findUnique({ where: { id: session.userId } })
  if (!user || user.status !== 1 || !isDashboardLoginUserType(user.userType) || user.mustChangePassword) throw signedOut()
  if (session.passwordMark !== passwordMark(user.password)) throw signedOut()

  const secretPart = crypto.randomBytes(32).toString("base64url")
  const rotated = await prisma.appSession.updateMany({
    where: { id: session.id, revoked: false, refreshHash: session.refreshHash },
    data: {
      refreshHash: hash(`refresh:${secretPart}`),
      // On a retry, keep the token the app still holds as "previous" and its first-use time.
      previousHash: presented,
      ...(current ? { rotatedAt: new Date(now) } : {}),
      expiresAt: new Date(Math.min(now + app.idleMs, session.createdAt.getTime() + app.maxAgeMs)),
    },
  })
  // Lost a race with another refresh: the app keeps its token and can simply retry.
  if (!rotated.count) throw new AppAuthError(409, "try_again", "Please try again.")
  return tokens(app, user, session.id, secretPart)
}

/** Always succeeds from the app's point of view; an unknown token has nothing to end. */
export async function appLogout(app: LoginApp, refreshToken: string): Promise<void> {
  const found = await findSession(refreshToken)
  if (!found || found.session.revoked || found.session.app !== app.id) return
  const { session, presented } = found
  if (!same(presented, session.refreshHash) && !same(presented, session.previousHash)) return
  await prisma.appSession.update({ where: { id: session.id }, data: { revoked: true, revokedWhy: "signed_out" } })
  logActivityNonBlocking({
    userId: session.userId,
    action: `${app.id}.signedOut`,
    entityType: "AppSession",
    entityId: session.id,
    importance: "medium",
    metadata: { device: session.deviceName },
  })
}

export async function appChangeInitialPassword(app: LoginApp, identifier: string, currentPassword: string, newPassword: string) {
  const user = await checkPassword(app, identifier, currentPassword)
  const result = await changeInitialPassword({
    identifier,
    currentPassword,
    newPassword,
    userType: user.userType,
  })
  if (!result.success) throw new AppAuthError(result.status, "password_not_changed", result.error)
}
