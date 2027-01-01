/**
 * Checks the app sign-in (/api/app-auth), as Ayu Studio, over HTTP. It creates its own users, so it only runs on a throwaway
 * database on this machine whose name contains "studio_test".
 *
 *   MONGODB_URI=mongodb://127.0.0.1:27099/studio_test?replicaSet=rs0 BASE_URL=http://localhost:3105 \
 *   APP_AUTH_JWT_SECRET=<same as the server> npx tsx scripts/verify-app-auth.ts
 */
import assert from "node:assert/strict"
import crypto from "node:crypto"
import * as argon2 from "argon2"
import { PrismaClient } from "@prisma/client"
import { SignJWT } from "jose"
import { generateSync } from "otplib"

const uri = new URL(process.env.MONGODB_URI ?? "")
if (!["127.0.0.1", "localhost"].includes(uri.hostname) || !uri.pathname.includes("studio_test")) {
  throw new Error("Refusing to run: MONGODB_URI must be a local database named studio_test")
}
const BASE = process.env.BASE_URL ?? "http://localhost:3105"
const prisma = new PrismaClient()
const PASSWORD = "Correct-horse-1"
const CLIENT = "studio-test-client"

type Reply = { status: number; body: any }
async function post(path: string, body: object, clientId = CLIENT): Promise<Reply> {
  const res = await fetch(`${BASE}/api/app-auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Client-Id": clientId },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}
async function get(path: string, token: string, method = "GET"): Promise<Reply> {
  const res = await fetch(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${token}` } })
  return { status: res.status, body: await res.json().catch(() => null) }
}
const totp = (secret: string) => generateSync({ secret })
/** Codes change every 30 seconds; wait for the next one if this one is about to end. */
async function freshCode(secret: string): Promise<string> {
  const left = 30_000 - (Date.now() % 30_000)
  if (left < 8_000) await new Promise((r) => setTimeout(r, left + 200))
  return totp(secret)
}
const wrongCode = (secret: string) => (totp(secret) === "000000" ? "111111" : "000000")

let n = 0
async function check(name: string, fn: () => Promise<void>) {
  await fn()
  console.log(`ok ${++n}  ${name}`)
}

async function main() {
  await prisma.$runCommandRaw({ dropDatabase: 1 })
  const password = await argon2.hash(PASSWORD)
  const group = (name: string, permissions: object) =>
    prisma.userGroup.create({ data: { name, permissions, status: 1, twoFactorMethods: [] } as any })
  const full = await group("Managers", {
    "management-app": { access: true },
    "ayu-studio": { access: true },
    "management-overview": { revenue: true, bookings: true },
  })
  const none = await group("Management app only", { "management-app": { access: true }, "management-overview": { revenue: true } })
  const user = (name: string, extra: object = {}) =>
    prisma.user.create({
      data: { name, email: `${name}@example.test`, username: name, userType: 2, status: 1, password, userGroupId: full.id, ...extra } as any,
    })
  const manager = await user("manager")
  await user("noaccess", { userGroupId: none.id })
  await user("doctor", { userType: 3 })
  await user("inactive", { status: 0 })
  await user("newstaff", { mustChangePassword: true })
  await user("withphone", { phone: "0700000000" })
  await user("admin", { userType: 1 })
  const guessed = await user("guessed")
  const coded = await user("coded", { phone: "0700000001" })
  const changer = await user("changer")
  const client = (clientId: string, scopes: string[], isBlocked = false) =>
    prisma.apiClient.create({ data: { clientId, clientSecretHash: "x", name: clientId, actingUserId: manager.id, scopes, isBlocked } })
  await client(CLIENT, ["studio:login"])
  await client("blocked", ["studio:login"], true)
  await client("unscoped", [])

  const creds = (identifier: string) => ({ identifier, password: PASSWORD })
  const signIn = async (identifier: string): Promise<{ tokens: any; secret: string }> => {
    const asked = await post("request-2fa-code", { ...creds(identifier), method: "1" })
    assert.equal(asked.status, 200, JSON.stringify(asked.body))
    const secret = asked.body.secret ?? (await prisma.user.findFirst({ where: { username: identifier } }))!.twoFactorSecret!
    const res = await post("login", { ...creds(identifier), twoFactorToken: asked.body.twoFactorToken, code: await freshCode(secret), deviceName: "Test Mac" })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    return { tokens: res.body, secret }
  }

  await check("a blocked, unscoped or unknown client can't sign anyone in", async () => {
    for (const id of ["blocked", "unscoped", "nobody", ""]) assert.equal((await post("check-login", creds("manager"), id)).status, 403)
  })
  await check("wrong password, doctor and inactive accounts all get the same answer", async () => {
    const replies = [
      await post("check-login", { identifier: "manager", password: "nope" }),
      await post("check-login", creds("doctor")),
      await post("check-login", creds("inactive")),
      await post("check-login", creds("missing")),
    ]
    for (const r of replies) assert.deepEqual([r.status, r.body.errorCode], [401, "invalid_credentials"])
  })
  await check("the Management app's access doesn't open Ayu Studio", async () => {
    for (const r of [
      await post("check-login", creds("noaccess")),
      await post("request-2fa-code", { ...creds("noaccess"), method: "1" }),
      await post("login", { ...creds("noaccess"), code: "123456" }),
    ]) assert.deepEqual([r.status, r.body.errorCode], [403, "no_app_access"])
  })
  await check("password alone never signs in", async () => {
    assert.equal((await post("login", creds("manager"))).body.errorCode, "invalid_code")
  })
  await check("an account with a phone can't be given a new authenticator with just the password", async () => {
    assert.deepEqual((await post("check-login", creds("withphone"))).body.allowedMethods, ["2"])
    assert.equal((await post("request-2fa-code", { ...creds("withphone"), method: "1" })).status, 400)
  })
  await check("first sign-in changes the password, then continues", async () => {
    assert.equal((await post("check-login", creds("newstaff"))).body.errorCode, "password_change_required")
    const change = (newPassword: string) =>
      post("change-initial-password", { identifier: "newstaff", currentPassword: PASSWORD, newPassword })
    assert.equal((await change("weak")).status, 400)
    assert.equal((await change("Brand-new-pass-2")).status, 200)
    assert.equal((await post("check-login", { identifier: "newstaff", password: "Brand-new-pass-2" })).status, 200)
  })

  const { tokens: first, secret } = await signIn("manager")
  await check("signing in works, and web 2FA settings don't change", async () => {
    assert.equal(first.user.email, "manager@example.test")
    const u = await prisma.user.findUnique({ where: { id: manager.id } })
    assert.equal(u!.twoFactorEnabled, false)
    assert.equal(u!.twoFactorSecret, secret)
    const s = await prisma.appSession.findFirst({ where: { userId: manager.id } })
    assert.ok(!first.refreshToken.includes(s!.refreshHash))
  })
  await check("a challenge works once, and only for its own account", async () => {
    const asked = await post("request-2fa-code", { ...creds("manager"), method: "1" })
    assert.equal(asked.body.secret, undefined)
    const code = await freshCode(secret)
    assert.equal((await post("login", { ...creds("admin"), twoFactorToken: asked.body.twoFactorToken, code })).status, 401)
    const use = () => post("login", { ...creds("manager"), twoFactorToken: asked.body.twoFactorToken, code })
    const both = await Promise.all([use(), use()])
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 401])
  })
  await check("a wrong or expired code is refused", async () => {
    const asked = await post("request-2fa-code", { ...creds("manager"), method: "1" })
    const go = (code: string) => post("login", { ...creds("manager"), twoFactorToken: asked.body.twoFactorToken, code })
    assert.equal((await go(wrongCode(secret))).status, 401)
    await prisma.user.update({ where: { id: manager.id }, data: { twoFactorExpires: new Date(Date.now() - 1) } })
    assert.equal((await go(await freshCode(secret))).status, 401)
  })
  await check("an SMS code signs in once", async () => {
    // As request-2fa-code leaves it after sending; no SMS is sent from this test.
    await prisma.user.updateMany({
      where: { username: "withphone" },
      data: { twoFactorTempCode: "482913", twoFactorExpires: new Date(Date.now() + 60_000) },
    })
    const go = (code: string) => post("login", { ...creds("withphone"), code })
    assert.equal((await go("482914")).status, 401)
    assert.equal((await go("482913")).status, 200)
    assert.equal((await go("482913")).status, 401)
  })
  await check("the dashboard shows only the person's own cards", async () => {
    const me = await get("/api/management/me", first.accessToken)
    assert.deepEqual([me.status, me.body.userId], [200, manager.id])
    const list = await get("/api/management/insights", first.accessToken)
    assert.deepEqual(list.body.modules, ["revenue", "bookings"])
    assert.equal((await get("/api/management/insights/revenue", first.accessToken)).status, 200)
    assert.equal((await get("/api/management/insights/leakage", first.accessToken)).status, 403)
  })
  await check("Ayu's lookups need the Chat with Ayu privilege", async () => {
    const ask = async () =>
      (await fetch(`${BASE}/api/management/insights/revenue`, { headers: { Authorization: `Bearer ${first.accessToken}`, "X-Studio-Source": "ayu" } })).status
    assert.equal(await ask(), 403)
    const permissions = { ...(full.permissions as object), "management-ai": { chat: true } }
    await prisma.userGroup.update({ where: { id: full.id }, data: { permissions } })
    assert.equal(await ask(), 200)
  })
  await check("taking the switch away stops someone who is already signed in, and only in Studio", async () => {
    const before = (await prisma.userGroup.findUnique({ where: { id: full.id } }))!.permissions as Record<string, object>
    const set = (permissions: object) => prisma.userGroup.update({ where: { id: full.id }, data: { permissions } })
    await set({ ...before, "ayu-studio": { access: false } })
    for (const p of ["me", "insights", "insights/revenue"]) {
      const r = await get(`/api/management/${p}`, first.accessToken)
      assert.deepEqual([r.status, r.body.errorCode], [403, "no_app_access"], p)
    }
    assert.equal((await get("/api/management/exports", first.accessToken, "POST")).status, 403)
    const web = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(manager.id)
      .setIssuer("archmage-management").setAudience("channeling-management-api").setIssuedAt().setExpirationTime("60s")
      .sign(new TextEncoder().encode(process.env.MANAGEMENT_APP_JWT_SECRET))
    assert.equal((await get("/api/management/me", web)).status, 200)
    await set({ ...before, "management-app": { access: false } })
    assert.equal((await get("/api/management/me", first.accessToken)).status, 200)
    assert.equal((await get("/api/management/me", web)).status, 403)
    await set(before)
  })
  await check("Studio tokens don't open anything else", async () => {
    for (const p of ["approvals", "room-stays", "ai/stays", "tasks/people"]) {
      assert.equal((await get(`/api/management/${p}`, first.accessToken)).status, 401, p)
    }
    assert.equal((await get("/api/management/push", first.accessToken, "POST")).status, 401)
  })
  await check("the management PWA's own token still works", async () => {
    const token = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(manager.id)
      .setIssuer("archmage-management").setAudience("channeling-management-api").setIssuedAt().setExpirationTime("60s")
      .sign(new TextEncoder().encode(process.env.MANAGEMENT_APP_JWT_SECRET))
    assert.equal((await get("/api/management/me", token)).status, 200)
  })
  await check("a forged token is refused", async () => {
    const forged = await new SignJWT({ sid: first.refreshToken.split(".")[0] }).setProtectedHeader({ alg: "HS256" }).setSubject(manager.id)
      .setIssuer("channeling-app-auth").setAudience("app:studio").setIssuedAt().setExpirationTime("60s")
      .sign(crypto.randomBytes(32))
    assert.equal((await get("/api/management/me", forged)).status, 401)
  })
  await check("another app's token or session doesn't open Studio's routes", async () => {
    const sid = first.refreshToken.split(".")[0]
    const sign = (aud: string) => new SignJWT({ sid }).setProtectedHeader({ alg: "HS256" }).setSubject(manager.id)
      .setIssuer("channeling-app-auth").setAudience(aud).setIssuedAt().setExpirationTime("60s")
      .sign(new TextEncoder().encode(process.env.APP_AUTH_JWT_SECRET))
    assert.equal((await get("/api/management/me", await sign("app:studio"))).status, 200)
    assert.equal((await get("/api/management/me", await sign("app:riders"))).status, 401)
    await prisma.appSession.update({ where: { id: sid }, data: { app: "riders" } })
    assert.equal((await get("/api/management/me", first.accessToken)).status, 401)
    assert.equal((await post("refresh", { refreshToken: first.refreshToken })).status, 401)
    await prisma.appSession.update({ where: { id: sid }, data: { app: "studio" } })
  })
  await check("the old address is gone", async () => {
    const res = await fetch(`${BASE}/api/management/auth/check-login`, { method: "POST", headers: { "X-Client-Id": CLIENT }, body: "{}" })
    assert.equal(res.status, 404)
  })
  await check("refresh changes the token; a quick retry works; a late reuse ends the sign-in", async () => {
    const next = await post("refresh", { refreshToken: first.refreshToken })
    assert.equal(next.status, 200)
    assert.notEqual(next.body.refreshToken, first.refreshToken)
    const retry = await post("refresh", { refreshToken: first.refreshToken })
    assert.equal(retry.status, 200)
    const id = first.refreshToken.split(".")[0]
    await prisma.appSession.update({ where: { id }, data: { rotatedAt: new Date(Date.now() - 120_000) } })
    assert.equal((await post("refresh", { refreshToken: first.refreshToken })).status, 401)
    assert.equal((await post("refresh", { refreshToken: retry.body.refreshToken })).status, 401)
    assert.equal((await get("/api/management/me", retry.body.accessToken)).status, 401)
  })
  await check("5 wrong passwords close the sign-in for 15 minutes, for that person only", async () => {
    const wrong = (identifier: string) => post("check-login", { identifier, password: "nope" })
    for (const who of ["guessed", "nobody-here"]) {
      const statuses: number[] = []
      for (let i = 0; i < 6; i++) statuses.push((await wrong(who)).status)
      assert.deepEqual(statuses, [401, 401, 401, 401, 429, 429], who)
    }
    const right = await post("check-login", creds("guessed"))
    assert.deepEqual([right.status, right.body.errorCode], [429, "too_many_tries"])
    assert.equal((await post("check-login", creds("admin"))).status, 200)
    await prisma.user.update({ where: { id: guessed.id }, data: { appLoginLockedUntil: new Date(Date.now() - 1) } })
    assert.equal((await post("check-login", creds("guessed"))).status, 200)
    const many = await Promise.all(Array.from({ length: 20 }, () => wrong("guessed")))
    assert.ok(many.filter((r) => r.status === 401).length <= 5)
    assert.equal((await post("check-login", creds("guessed"))).status, 429)
  })
  await check("knowing the password doesn't allow guessing the code", async () => {
    await prisma.user.update({ where: { id: coded.id }, data: { twoFactorTempCode: "482913", twoFactorExpires: new Date(Date.now() + 60_000) } })
    const statuses: number[] = []
    for (let i = 0; i < 5; i++) {
      assert.equal((await post("check-login", creds("coded"))).status, 200)
      statuses.push((await post("login", { ...creds("coded"), code: `00000${i}` })).status)
    }
    assert.deepEqual(statuses, [401, 401, 401, 401, 429])
    assert.equal((await post("login", { ...creds("coded"), code: "482913" })).status, 429)
    assert.equal((await prisma.user.findUnique({ where: { id: coded.id } }))!.twoFactorTempCode, null)
  })
  await check("changing the password, in any app, ends open sign-ins", async () => {
    const { tokens } = await signIn("changer")
    assert.equal((await get("/api/management/me", tokens.accessToken)).status, 200)
    await prisma.user.update({ where: { id: changer.id }, data: { password: await argon2.hash("Another-pass-3") } })
    assert.equal((await get("/api/management/me", tokens.accessToken)).status, 401)
    assert.equal((await post("refresh", { refreshToken: tokens.refreshToken })).status, 401)
  })
  await check("signing out ends access at once", async () => {
    const { tokens } = await signIn("manager")
    assert.equal((await post("logout", { refreshToken: tokens.refreshToken })).status, 200)
    assert.equal((await get("/api/management/me", tokens.accessToken)).status, 401)
    assert.equal((await post("refresh", { refreshToken: tokens.refreshToken })).status, 401)
  })
  await check("an unused sign-in expires", async () => {
    const { tokens } = await signIn("admin")
    await prisma.appSession.update({ where: { id: tokens.refreshToken.split(".")[0] }, data: { expiresAt: new Date(Date.now() - 1) } })
    assert.equal((await post("refresh", { refreshToken: tokens.refreshToken })).status, 401)
  })
  await check("deactivating the person, or blocking the app, cuts access at once", async () => {
    const { tokens } = await signIn("admin")
    const me = () => get("/api/management/me", tokens.accessToken)
    assert.equal((await me()).status, 200)
    await prisma.user.updateMany({ where: { username: "admin" }, data: { status: 0 } })
    assert.equal((await me()).status, 401)
    assert.equal((await post("refresh", { refreshToken: tokens.refreshToken })).status, 401)
    await prisma.user.updateMany({ where: { username: "admin" }, data: { status: 1 } })
    assert.equal((await me()).status, 200)
    await prisma.apiClient.update({ where: { clientId: CLIENT }, data: { isBlocked: true } })
    assert.equal((await me()).status, 401)
    await prisma.apiClient.update({ where: { clientId: CLIENT }, data: { isBlocked: false } })
  })
  console.log(`\n${n} checks passed`)
}

main().catch((e) => { console.error(e); process.exitCode = 1 }).finally(() => prisma.$disconnect())
