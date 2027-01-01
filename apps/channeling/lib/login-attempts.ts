import "server-only"
import prisma from "@/lib/prisma"

/**
 * Limits guessing at the app sign-in (/api/app-auth): after 5 wrong passwords or codes for one person, it is
 * closed for them for 15 minutes. One count for all the apps, so switching apps gives no extra tries. The web
 * sign-ins are not affected, and people already signed in stay in.
 */
export const MAX_TRIES = 5
export const LOCK_MINUTES = 15
const LOCK_MS = LOCK_MINUTES * 60_000

const lock = (userId: string) =>
  prisma.user.update({
    where: { id: userId },
    // The waiting code goes too, so guessing can't carry on with it afterwards.
    data: { appLoginLockedUntil: new Date(Date.now() + LOCK_MS), twoFactorTempCode: null, twoFactorExpires: null, twoFactorPendingSecret: null },
  })

/** Counts a try before the password or code is checked, so many at once can't slip through. False when closed. */
export async function takeTry(userId: string): Promise<boolean> {
  // `not: null` matters: MongoDB counts an empty date as earlier than any other.
  await prisma.user.updateMany({
    where: { id: userId, OR: [{ appLoginTries: null }, { appLoginTries: { isSet: false } }, { appLoginLockedUntil: { not: null, lte: new Date() } }] },
    data: { appLoginTries: 0, appLoginLockedUntil: null },
  })
  const user = await prisma.user.update({
    where: { id: userId },
    data: { appLoginTries: { increment: 1 } },
    select: { appLoginTries: true, appLoginLockedUntil: true },
  })
  if (user.appLoginLockedUntil) return false
  if ((user.appLoginTries ?? 0) <= MAX_TRIES) return true
  await lock(userId)
  return false
}

/** That try was wrong. True when it was the last one allowed and the sign-in is now closed. */
export async function wrongTry(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { appLoginTries: true } })
  if ((user?.appLoginTries ?? 0) < MAX_TRIES) return false
  await lock(userId)
  return true
}

/** The password was right: only that try is given back. Wrong codes still count until a sign-in is complete. */
export const giveBackTry = (userId: string) =>
  prisma.user.updateMany({ where: { id: userId, appLoginTries: { gt: 0 } }, data: { appLoginTries: { decrement: 1 } } })

export const clearTries = (userId: string) =>
  prisma.user.update({ where: { id: userId }, data: { appLoginTries: 0, appLoginLockedUntil: null } })

/** Names without an account get the same answers, so the limit doesn't show which accounts exist. */
const unknown = new Map<string, { tries: number; since: number }>()
export function unknownTry(identifier: string): boolean {
  const now = Date.now()
  const key = identifier.toLowerCase()
  const old = unknown.get(key)
  const entry = old && now - old.since < LOCK_MS ? old : { tries: 0, since: now }
  entry.tries++
  if (entry.tries === MAX_TRIES) entry.since = now
  unknown.delete(key)
  unknown.set(key, entry)
  if (unknown.size > 5_000) unknown.delete(unknown.keys().next().value!)
  return entry.tries >= MAX_TRIES
}
