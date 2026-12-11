"use server"

import prisma from "@/lib/prisma"
import { SHIFT_STATUS } from "@/types/shift"
import { HANDOVER_STATUS, RECONCILIATION_STATUS } from "@/types/handover"
import { logActivity, logActivityNonBlocking } from "@/lib/activity-log"
import { getIO, shiftUpdateRoom } from "@/lib/socket-server"
import { formatUserDisplayName } from "@/lib/helpers/user-display.helper"
import { ShiftRequirementError, type ShiftRequirementErrorCode } from "@/lib/shift-requirement-error"
import { hasPermission } from "@/lib/permissions"
import { userTypes } from "@/lib/roles"
import {
  getEndsAtForHours,
  getShiftMaxHoursForRole,
} from "@/lib/shift-duration"
import { getUserTillsTotalCents } from "@/services/accounting/balance.service"
import { fetchDpayShiftLines, DPAY_NOT_RESPONDING } from "@/lib/dpay-shift-lines"
import {
  cancelOpenFloatRequestsOnEmptyShiftEnd,
  getOpenFloatsBlockingShiftEnd,
  openFloatsBlockingMessage,
} from "@/services/float-request.service"
import type { Permissions } from "@/types/user-group"
import type { ShiftEndsAtChange } from "@/lib/shift-ends-at-changes"
import { z } from "zod"

// ==== SHIFT: VALIDATION SCHEMAS ==== //
const startShiftSchema = z.object({
  userId: z.string().min(1, "User is required").trim(),
  locationId: z.string().min(1, "Location is required").trim(),
})

const shiftActionSchema = z.object({
  shiftId: z.string().min(1, "Shift is required").trim(),
  userId: z.string().min(1, "User is required").trim(),
})

// Shift model is on PrismaClient after prisma generate (see prisma/schema.prisma)
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- PrismaClient.shift exists after generate
const shiftModel = (prisma as any).shift

/** True when shift.endsAt has passed (shift must be handed over). */
function isShiftPastMaxDuration(
  shift: {
    endsAt: Date | string
    status?: number
    pausedAt?: Date | string | null
  },
  asOf: Date = new Date()
): boolean {
  const endsAt = typeof shift.endsAt === "string" ? new Date(shift.endsAt) : shift.endsAt
  // Time limit freezes while paused: compare against the pause moment, not wall clock.
  let effectiveAsOf = asOf
  if (shift.status === SHIFT_STATUS.PAUSED && shift.pausedAt) {
    const pausedAt =
      typeof shift.pausedAt === "string" ? new Date(shift.pausedAt) : shift.pausedAt
    if (!Number.isNaN(pausedAt.getTime())) effectiveAsOf = pausedAt
  }
  return endsAt.getTime() <= effectiveAsOf.getTime()
}

async function isBulkCashierUser(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      userType: true,
      userGroup: { select: { permissions: true } },
    },
  })
  if (!user) return false
  // Backend admin has all capabilities; use longer bulk duration when configured.
  if (user.userType === userTypes.admin) return true
  const permissions = (user.userGroup?.permissions ?? null) as Permissions | null
  return hasPermission(permissions, "bulk-cashier", "bulk-cashier-dashboard")
}

export async function getActiveShift(userId: string) {
  const now = new Date()
  const shift = await shiftModel.findFirst({
    where: {
      userId,
      status: SHIFT_STATUS.ACTIVE,
      endsAt: { gt: now },
    },
    orderBy: { startedAt: "desc" },
  })
  return shift
}

const OPEN_SHIFT_STATUSES = [
  SHIFT_STATUS.ACTIVE,
  SHIFT_STATUS.PAUSED,
  SHIFT_STATUS.HANDOVER_PENDING,
] as const

function openShiftStartConflictMessage(shift: { status: number; endsAt: Date | string }): string {
  if (shift.status === SHIFT_STATUS.HANDOVER_PENDING) {
    return "You have a handover pending. Cancel it from the top bar or wait for the recipient to approve before starting a new shift."
  }
  if (isShiftPastMaxDuration(shift)) {
    return "Your previous shift exceeded its time limit. Complete handover from the top bar before starting a new shift."
  }
  if (shift.status === SHIFT_STATUS.PAUSED) {
    return "You already have a paused shift. Resume or end it from the top bar before starting a new one."
  }
  return "You already have an active shift. End it from the top bar before starting a new one."
}

/** True when the user has an open shift (active, paused, or handover pending). */
export async function hasOpenShift(userId: string): Promise<boolean> {
  const shift = await shiftModel.findFirst({
    where: {
      userId,
      status: { in: [...OPEN_SHIFT_STATUSES] },
    },
    select: { id: true },
  })
  return !!shift
}

/**
 * Open (not ended) shift for the user, including past max duration.
 * Expired shifts stay "current" so the user cannot start another until handover completes.
 */
export async function getCurrentShift(userId: string) {
  const shift = await shiftModel.findFirst({
    where: {
      userId,
      status: { in: [...OPEN_SHIFT_STATUSES] },
    },
    orderBy: { startedAt: "desc" },
    include: {
      location: { select: { id: true, name: true, code: true } },
      handovers: {
        where: { status: HANDOVER_STATUS.PENDING },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          createdAt: true,
          cashCents: true,
          cardCents: true,
          slipCents: true,
          checkCents: true,
          creditCents: true,
          eWalletCents: true,
          totalCents: true,
          discrepancyReason: true,
          toUser: { select: { id: true, name: true } },
        },
      },
    },
  })
  return shift
}

export type ShiftRequirementFailure = {
  code: ShiftRequirementErrorCode
  message: string
}

/**
 * Why a till action cannot proceed, or null when the user has a usable ACTIVE shift.
 * Expired shifts are allowed only when `allowExpired` is set (float handover).
 */
export async function getShiftRequirementFailure(
  userId: string,
  options?: { allowExpired?: boolean }
): Promise<ShiftRequirementFailure | null> {
  const shift = await getCurrentShift(userId)
  if (!shift) {
    return {
      code: "NO_ACTIVE_SHIFT",
      message:
        "You must have an active shift to perform this action. Start or resume a shift from the top bar.",
    }
  }
  if (!options?.allowExpired && isShiftPastMaxDuration(shift)) {
    return {
      code: "SHIFT_EXPIRED",
      message: "Shift expired",
    }
  }
  if (shift.status === SHIFT_STATUS.HANDOVER_PENDING) {
    return { code: "HANDOVER_NOT_COMPLETE", message: "Handover not complete." }
  }
  if (shift.status !== SHIFT_STATUS.ACTIVE) {
    return {
      code: "SHIFT_PAUSED",
      message: "Your shift is paused. Resume your shift from the top bar to continue.",
    }
  }
  return null
}

/** Throws if the user does not have an ACTIVE shift. Expired shifts are allowed unless booking/ledger checks separately. */
export async function requireActiveShift(
  userId: string,
  options?: { allowExpired?: boolean }
): Promise<void> {
  const failure = await getShiftRequirementFailure(userId, options)
  if (!failure) return
  const message =
    failure.code === "SHIFT_EXPIRED"
      ? "Your shift time limit has ended. Complete handover from the top bar before continuing."
      : failure.message
  throw new ShiftRequirementError(message, failure.code)
}

/**
 * Manual end-time edits per shift, read from the activity log (action `shift.ends_at_changed`).
 * Oldest first. Returns an empty list for shifts that were never edited.
 */
async function loadShiftEndsAtChanges(shiftIds: string[]): Promise<Map<string, ShiftEndsAtChange[]>> {
  const byShift = new Map<string, ShiftEndsAtChange[]>()
  if (shiftIds.length === 0) return byShift
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PrismaClient.activityLog exists after generate
    const rows = await (prisma as any).activityLog.findMany({
      where: {
        action: "shift.ends_at_changed",
        entityType: "Shift",
        entityId: { in: shiftIds },
      },
      orderBy: { createdAt: "asc" },
      select: {
        entityId: true,
        userId: true,
        createdAt: true,
        metadata: true,
        user: { select: { id: true, name: true } },
      },
    })
    for (const row of rows as Array<{
      entityId: string | null
      userId: string
      createdAt: Date
      metadata: unknown
      user: { id: string; name: string | null } | null
    }>) {
      if (!row.entityId) continue
      const meta = (row.metadata ?? {}) as Record<string, unknown>
      if (typeof meta.previousEndsAt !== "string" || typeof meta.newEndsAt !== "string") continue
      const change: ShiftEndsAtChange = {
        previousEndsAt: meta.previousEndsAt,
        newEndsAt: meta.newEndsAt,
        reason: typeof meta.reason === "string" ? meta.reason : "",
        editedById: row.userId,
        editedByName: row.user?.name?.trim() || "Unknown user",
        editedAt: new Date(row.createdAt).toISOString(),
      }
      const list = byShift.get(row.entityId)
      if (list) list.push(change)
      else byShift.set(row.entityId, [change])
    }
  } catch (err) {
    // History is informational; never block the shift views if the log read fails.
    console.error("[Shift] Failed to load end-time change history:", err)
  }
  return byShift
}

export type GetShiftsParams = {
  page?: number
  limit?: number
  dateFrom?: string | null
  dateTo?: string | null
  userId?: string | null
}

/** List shifts for manager view: filter by date range and/or user; server-side pagination. */
export async function getShifts(params: GetShiftsParams) {
  const page = params.page ?? 0
  const limit = Math.min(Math.max(params.limit ?? 10, 1), 100)
  const where: { userId?: string; startedAt?: { gte?: Date; lte?: Date } } = {}
  if (params.userId && params.userId.trim()) {
    where.userId = params.userId.trim()
  }
  if (params.dateFrom || params.dateTo) {
    where.startedAt = {}
    if (params.dateFrom) {
      const from = new Date(params.dateFrom)
      from.setHours(0, 0, 0, 0)
      where.startedAt.gte = from
    }
    if (params.dateTo) {
      const to = new Date(params.dateTo)
      to.setHours(23, 59, 59, 999)
      where.startedAt.lte = to
    }
  }
  const [data, total] = await Promise.all([
    shiftModel.findMany({
      where,
      skip: page * limit,
      take: limit,
      orderBy: { startedAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
        location: { select: { id: true, name: true } },
        createdByUser: { select: { id: true, name: true } },
        handovers: { select: { id: true, discrepancyReason: true } },
      },
    }),
    shiftModel.count({ where }),
  ])
  return { data, totalRecords: total }
}

/** Get one shift by id with full detail for manager view. */
export async function getShiftById(id: string) {
  const shift = await shiftModel.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, name: true, email: true } },
      location: { select: { id: true, name: true } },
      createdByUser: { select: { id: true, name: true } },
      pausedByUser: { select: { id: true, name: true } },
      endedByUser: { select: { id: true, name: true } },
      floatRequests: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          floatNoString: true,
          status: true,
          amountRequested: true,
          requestedById: true,
          bulkCashierId: true,
          approvedAt: true,
          receivedAt: true,
          createdAt: true,
        },
      },
      handovers: {
        orderBy: { createdAt: "desc" },
        include: {
          fromUser: { select: { id: true, name: true } },
          toUser: { select: { id: true, name: true } },
        },
      },
    },
  })
  if (!shift) return shift
  const changesByShift = await loadShiftEndsAtChanges([shift.id])
  return { ...shift, endsAtChanges: changesByShift.get(shift.id) ?? [] }
}

/** Users who have at least one shift (for filter dropdown). Optionally all active users. */
export async function getShiftUserOptions() {
  const users = await prisma.user.findMany({
    where: { status: 1 },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: 500,
  })
  return users.map((u) => ({ id: u.id, name: u.name || u.id }))
}

/** Users who can receive a shift handover (active users, excluding the given user). */
export async function getHandoverUserOptions(excludeUserId: string) {
  const users = await prisma.user.findMany({
    where: { status: 1, id: { not: excludeUserId } },
    select: { id: true, name: true, staff: { select: { code: true } } },
    orderBy: { name: "asc" },
    take: 500,
  })
  return users.map((u) => ({
    id: u.id,
    name: formatUserDisplayName(u.name, u.id, u.staff?.code),
  }))
}

/** All active shifts (status=ACTIVE, endsAt>now) with user and location for bulk cashier dashboard. */
export async function getActiveShiftsWithUserAndLocation() {
  const now = new Date()
  const shifts = await shiftModel.findMany({
    where: {
      status: SHIFT_STATUS.ACTIVE,
      endsAt: { gt: now },
    },
    orderBy: { startedAt: "desc" },
    include: {
      user: { select: { id: true, name: true, email: true } },
      location: { select: { id: true, name: true } },
    },
  })
  return shifts
}

export async function startShift(userId: string, locationId: string) {
  const { userId: validUserId, locationId: validLocationId } = startShiftSchema.parse({ userId, locationId })
  const location = await prisma.location.findUnique({
    where: { id: validLocationId },
    select: { id: true, status: true, name: true },
  })
  if (!location || Number(location.status) !== 1) {
    throw new Error("Selected location is invalid or inactive.")
  }
  const user = await prisma.user.findUnique({
    where: { id: validUserId },
    select: {
      userLocationId: true,
      bookingLocations: { select: { locationId: true } },
    },
  })
  if (!user) throw new Error("User not found.")
  const allowedLocationIds = new Set<string>()
  if (user.userLocationId) allowedLocationIds.add(user.userLocationId)
  for (const row of user.bookingLocations) {
    if (row.locationId) allowedLocationIds.add(row.locationId)
  }
  if (!allowedLocationIds.has(validLocationId)) {
    throw new Error("You cannot start a shift at a location that is not assigned to your profile.")
  }

  const isBulkCashier = await isBulkCashierUser(validUserId)
  const maxHours = getShiftMaxHoursForRole(isBulkCashier)
  const now = new Date()
  const endsAt = getEndsAtForHours(now, maxHours)

  // Check + create in one transaction so two concurrent starts cannot both succeed.
  const shift = await prisma.$transaction(async (tx) => {
    const txShift = (tx as typeof prisma & { shift: typeof shiftModel }).shift
    const existing = await txShift.findFirst({
      where: {
        userId: validUserId,
        status: { in: [...OPEN_SHIFT_STATUSES] },
      },
      select: { id: true, status: true, endsAt: true },
      orderBy: { startedAt: "desc" },
    })
    if (existing) {
      throw new Error(openShiftStartConflictMessage(existing))
    }
    return txShift.create({
      data: {
        userId: validUserId,
        locationId: validLocationId,
        startedAt: now,
        endsAt,
        status: SHIFT_STATUS.ACTIVE,
        createdBy: validUserId,
      },
    })
  })
  logActivityNonBlocking({
    userId: validUserId,
    action: "shift.started",
    entityType: "Shift",
    entityId: shift.id,
    metadata: {
      startedAt: now.toISOString(),
      endsAt: endsAt.toISOString(),
      maxHours,
      isBulkCashier,
    },
  })
  return shift
}

export async function pauseShift(shiftId: string, userId: string) {
  const { shiftId: validShiftId, userId: validUserId } = shiftActionSchema.parse({ shiftId, userId })
  const shift = await shiftModel.findFirst({
    where: { id: validShiftId, userId: validUserId, status: SHIFT_STATUS.ACTIVE },
  })
  if (!shift) return { success: false, message: "Shift not found or not active" }
  const now = new Date()
  if (isShiftPastMaxDuration(shift, now)) {
    return {
      success: false,
      message: "Shift time limit has ended. Complete handover from the top bar.",
    }
  }
  await shiftModel.update({
    where: { id: validShiftId },
    data: { status: SHIFT_STATUS.PAUSED, pausedAt: now, pausedBy: validUserId, updatedAt: now },
  })
  logActivityNonBlocking({
    userId: validUserId,
    action: "shift.paused",
    entityType: "Shift",
    entityId: validShiftId,
    metadata: { pausedAt: now.toISOString() },
  })
  const io = getIO()
  if (io) io.to(shiftUpdateRoom(validUserId)).emit("shift-update", {})
  return { success: true }
}

export async function resumeShift(shiftId: string, userId: string) {
  const { shiftId: validShiftId, userId: validUserId } = shiftActionSchema.parse({ shiftId, userId })
  const shift = await shiftModel.findFirst({
    where: { id: validShiftId, userId: validUserId, status: SHIFT_STATUS.PAUSED },
  })
  if (!shift) return { success: false, message: "Shift not found or not paused" }
  const now = new Date()
  if (isShiftPastMaxDuration(shift, now)) {
    return {
      success: false,
      message: "Shift time limit has ended. Complete handover from the top bar — you cannot resume this shift.",
    }
  }
  // Exclude pause wall-clock from Running / time limit without a new schema field:
  // push startedAt and endsAt forward by how long the shift was paused.
  const pausedAt =
    shift.pausedAt instanceof Date
      ? shift.pausedAt
      : shift.pausedAt
        ? new Date(shift.pausedAt)
        : null
  const pauseMs =
    pausedAt && !Number.isNaN(pausedAt.getTime())
      ? Math.max(0, now.getTime() - pausedAt.getTime())
      : 0
  const startedAt =
    shift.startedAt instanceof Date ? shift.startedAt : new Date(shift.startedAt)
  const endsAt = shift.endsAt instanceof Date ? shift.endsAt : new Date(shift.endsAt)
  const nextStartedAt = new Date(startedAt.getTime() + pauseMs)
  const nextEndsAt = new Date(endsAt.getTime() + pauseMs)

  await shiftModel.update({
    where: { id: validShiftId },
    data: {
      status: SHIFT_STATUS.ACTIVE,
      startedAt: nextStartedAt,
      endsAt: nextEndsAt,
      pausedAt: null,
      pausedBy: null,
      updatedAt: now,
    },
  })
  logActivityNonBlocking({
    userId: validUserId,
    action: "shift.resumed",
    entityType: "Shift",
    entityId: validShiftId,
    metadata: {
      resumedAt: now.toISOString(),
      pauseMs,
      startedAt: nextStartedAt.toISOString(),
      endsAt: nextEndsAt.toISOString(),
    },
  })
  const io = getIO()
  if (io) io.to(shiftUpdateRoom(validUserId)).emit("shift-update", {})
  return { success: true }
}

const MIN_SHIFT_END_CHANGE_REASON_LENGTH = 5

/**
 * Manager edit: change a shift's end date and time (`endsAt`, the max-duration cutoff).
 * Takes effect immediately. Old and new values and the reason are written to the activity log.
 * Caller must check permission (shifts → edit).
 */
export async function updateShiftEndsAt(
  shiftId: string,
  newEndsAt: Date,
  actorUserId: string,
  reason: string
): Promise<{ success: true } | { success: false; message: string }> {
  const trimmedReason = reason.trim()
  if (trimmedReason.length < MIN_SHIFT_END_CHANGE_REASON_LENGTH) {
    return {
      success: false,
      message: `Enter a reason for the change (at least ${MIN_SHIFT_END_CHANGE_REASON_LENGTH} characters).`,
    }
  }
  if (Number.isNaN(newEndsAt.getTime())) {
    return { success: false, message: "Enter a valid end date and time." }
  }

  const shift = await shiftModel.findUnique({
    where: { id: shiftId },
    select: { id: true, userId: true, status: true, startedAt: true, endsAt: true },
  })
  if (!shift) return { success: false, message: "Shift not found." }
  if (Number(shift.status) === SHIFT_STATUS.HANDOVER_PENDING) {
    return { success: false, message: "End time cannot be changed while a handover is pending." }
  }
  if (newEndsAt.getTime() <= new Date(shift.startedAt).getTime()) {
    return { success: false, message: "End date and time must be after the shift started." }
  }
  if (newEndsAt.getTime() === new Date(shift.endsAt).getTime()) {
    return { success: false, message: "End date and time is unchanged." }
  }

  const now = new Date()
  // Guard on status so a handover started after the read above is not overwritten.
  const updated = await shiftModel.updateMany({
    where: { id: shiftId, status: { not: SHIFT_STATUS.HANDOVER_PENDING } },
    data: { endsAt: newEndsAt, updatedAt: now },
  })
  if (updated.count === 0) {
    return { success: false, message: "The shift changed while saving. Refresh and try again." }
  }

  await logActivity({
    userId: actorUserId,
    action: "shift.ends_at_changed",
    entityType: "Shift",
    entityId: shiftId,
    metadata: {
      cashierUserId: shift.userId,
      shiftStatus: Number(shift.status),
      previousEndsAt: new Date(shift.endsAt).toISOString(),
      newEndsAt: newEndsAt.toISOString(),
      reason: trimmedReason,
    },
    importance: "high",
  })

  const io = getIO()
  if (io) io.to(shiftUpdateRoom(shift.userId)).emit("shift-update", {})
  return { success: true }
}

/** Receipts posted on this shift. A later refund still leaves the original receipt. */
async function shiftHasReceipts(shiftId: string): Promise<boolean> {
  const count = await prisma.receipt.count({ where: { shiftId } })
  return count > 0
}

/** A handover was accepted onto this shift and has not been passed on. */
async function shiftHasAttachedHandover(shiftId: string): Promise<boolean> {
  const count = await prisma.shiftHandover.count({
    where: {
      toShiftId: shiftId,
      status: HANDOVER_STATUS.APPROVED,
      forwardedToHandoverId: null,
    },
  })
  return count > 0
}

/**
 * DPAY receipts, refunds, and doctor payments for this shift.
 * A failed or unconfigured lookup blocks the empty close so a DPAY-only shift is not ended unseen.
 */
async function shiftDpayActivityBlock(shiftId: string): Promise<{ blocked: boolean; reason?: string }> {
  try {
    const lines = await fetchDpayShiftLines([shiftId])
    if (lines.length > 0) {
      return {
        blocked: true,
        reason: "This shift has DPAY receipts. Complete a handover to end this shift.",
      }
    }
    return { blocked: false }
  } catch (error: unknown) {
    return {
      blocked: true,
      reason: error instanceof Error ? error.message : DPAY_NOT_RESPONDING,
    }
  }
}

/**
 * True when the shift can be closed with no ShiftHandover:
 * every till is empty (or missing), the shift has no Channeling or DPAY receipts,
 * no handover was accepted onto this shift, nothing else to forward,
 * no handovers waiting to accept, and no open float requests
 * (pending approval or approved but not yet received).
 */
export async function canEndShiftWithoutHandover(
  userId: string,
  shiftId?: string
): Promise<{
  allowed: boolean
  reason?: string
}> {
  const incomingHandovers = await prisma.shiftHandover.findMany({
    where: {
      toUserId: userId,
      status: {
        notIn: [HANDOVER_STATUS.APPROVED, HANDOVER_STATUS.REJECTED, HANDOVER_STATUS.CANCELLED],
      },
    },
    select: { status: true },
  })
  const pendingHandoversToMe = incomingHandovers.filter(
    (h) => Number(h.status) === HANDOVER_STATUS.PENDING
  ).length
  if (pendingHandoversToMe > 0) {
    return {
      allowed: false,
      reason:
        "You have handover(s) pending your acceptance. Accept or reject them from the Handovers page before ending your shift.",
    }
  }

  const openFloats = await getOpenFloatsBlockingShiftEnd(userId)
  const openFloatsError = await openFloatsBlockingMessage(openFloats, "end")
  if (openFloatsError) {
    return {
      allowed: false,
      reason: openFloatsError,
    }
  }

  const { openApprovalsBlockingShiftMessage } = await import("@/services/approval-request.service")
  const openApprovalsError = await openApprovalsBlockingShiftMessage(userId)
  if (openApprovalsError) {
    return {
      allowed: false,
      reason: openApprovalsError,
    }
  }

  const received = await prisma.shiftHandover.findMany({
    where: { toUserId: userId, status: HANDOVER_STATUS.APPROVED },
    select: { id: true, forwardedToHandoverId: true, reconciliationStatus: true },
    take: 50,
  })
  const mustForward = received.some((h) => {
    if (h.forwardedToHandoverId != null) return false
    const status = h.reconciliationStatus ?? RECONCILIATION_STATUS.PENDING
    const heldOrDone =
      status === RECONCILIATION_STATUS.IN_RECONCILIATION ||
      status === RECONCILIATION_STATUS.RECONCILED_APPROVED
    return !heldOrDone
  })
  if (mustForward) {
    return {
      allowed: false,
      reason: "You have received handover(s) that must be included in a handover before ending this shift.",
    }
  }

  let totalCents = 0
  try {
    totalCents = await getUserTillsTotalCents(userId)
  } catch {
    // No till / cannot create till (e.g. missing staff) → nothing to hand over.
    totalCents = 0
  }
  if (totalCents !== 0) {
    return {
      allowed: false,
      reason: "Till has a balance. Complete a handover to end this shift.",
    }
  }

  const receiptShiftId =
    shiftId ??
    (
      await shiftModel.findFirst({
        where: {
          userId,
          status: { in: [SHIFT_STATUS.ACTIVE, SHIFT_STATUS.PAUSED] },
        },
        select: { id: true },
        orderBy: { startedAt: "desc" },
      })
    )?.id
  if (receiptShiftId && (await shiftHasAttachedHandover(receiptShiftId))) {
    return {
      allowed: false,
      reason: "This shift received a handover. Complete a handover to end this shift.",
    }
  }
  if (receiptShiftId && (await shiftHasReceipts(receiptShiftId))) {
    return {
      allowed: false,
      reason: "This shift has receipts. Complete a handover to end this shift.",
    }
  }
  if (receiptShiftId) {
    const dpay = await shiftDpayActivityBlock(receiptShiftId)
    if (dpay.blocked) {
      return { allowed: false, reason: dpay.reason }
    }
  }

  return { allowed: true }
}

export async function endShift(shiftId: string, userId: string) {
  const { shiftId: validShiftId, userId: validUserId } = shiftActionSchema.parse({ shiftId, userId })
  const shift = await shiftModel.findFirst({
    where: {
      id: validShiftId,
      userId: validUserId,
      status: { in: [SHIFT_STATUS.ACTIVE, SHIFT_STATUS.PAUSED] },
    },
  })
  if (!shift) return { success: false, message: "Shift not found" }

  const emptyClose = await canEndShiftWithoutHandover(validUserId, validShiftId)
  if (!emptyClose.allowed) {
    return {
      success: false,
      message:
        emptyClose.reason ??
        (isShiftPastMaxDuration(shift)
          ? "Shift time limit has ended. Complete handover from the top bar — you cannot end this shift without handover."
          : "Cannot end this shift without a handover."),
    }
  }

  const now = new Date()
  await shiftModel.update({
    where: { id: validShiftId },
    data: { status: SHIFT_STATUS.ENDED, endedAt: now, endedBy: validUserId, updatedAt: now },
  })
  const cancelledFloat = await cancelOpenFloatRequestsOnEmptyShiftEnd(validUserId)
  logActivityNonBlocking({
    userId: validUserId,
    action: "shift.ended",
    entityType: "Shift",
    entityId: validShiftId,
    metadata: {
      endedAt: now.toISOString(),
      withoutHandover: true,
      pastMaxDuration: isShiftPastMaxDuration(shift),
      cancelledFloatRequestIds: cancelledFloat.cancelledIds,
    },
  })
  const io = getIO()
  if (io) io.to(shiftUpdateRoom(validUserId)).emit("shift-update", {})
  return { success: true }
}
