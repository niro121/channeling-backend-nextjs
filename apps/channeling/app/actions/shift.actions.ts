"use server"

import { getActiveShift, getCurrentShift, getActiveShiftsWithUserAndLocation, getShifts, getShiftById, getShiftUserOptions, getHandoverUserOptions, startShift as startShiftService, pauseShift as pauseShiftService, resumeShift as resumeShiftService, endShift as endShiftService, canEndShiftWithoutHandover as canEndShiftWithoutHandoverService, updateShiftEndsAt } from "@/services/shift.service"
import {
  processShiftHandover,
  approveHandover,
  rejectHandover,
  cancelHandover,
  getHandoversToMe,
  getHandoversApprovedByMeNotReconciled,
  getCompletedHandoversToMe,
  getMyHandoverHistory,
  getHandoverById,
  getHandoversReceivedByShift,
  getLinkedHandoversForShift,
  getIncludableHandoversForSender,
  getDirectIncludedHandovers,
  getNonCashHeldInReconciliation,
  countPendingIncomingHandovers,
  getExpectedHandoverCollection,
} from "@/services/shift-handover.service"
import { getTillBalanceBreakdown } from "@/services/accounting/balance.service"
import { getBulkCashierUsers, getReceivedFloatsForHandover, getOpenFloatsBlockingShiftEnd, openFloatsBlockingTotal } from "@/services/float-request.service"
import { getAccountBalance } from "@/services/accounting/balance-calc.service"
import prisma from "@/lib/prisma"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { revalidatePath } from "next/cache"
import { requirePermission, checkPermission } from "@/lib/server-permissions"
import { HANDOVER_STATUS } from "@/types/handover"
import { deriveHandoverCashierSummaryFilters, expectedHandoverAvailableFromTill } from "@/lib/handover-utils"
import { DPAY_NOT_RESPONDING } from "@/lib/dpay-shift-lines"
import { getCashierSummaryReportService } from "@/services/reports/cashier-summary.service"
import { ensureHandoverDocumentNumber } from "@/services/shift-handover-sequence"
import { listShiftBillAttachmentsForHandover } from "@/services/shift-bill-attachment.service"

// Shift creation: single "shift" resource; view permission allows all shift actions (start, pause, resume, end).
// Use under Channel Booking: grant "Shift (Channel Booking)" view to allow shift features.
const SHIFT_RESOURCE = "shift"

export async function getActiveShiftAction() {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return null
  return getActiveShift(session.user.id)
}

export async function getCurrentShiftAction() {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return null
  return getCurrentShift(session.user.id)
}

/** Current user's default location (userLocation) for starting a shift. */
export async function getMyDefaultLocationForShiftAction(): Promise<{ locationId: string; locationName: string } | null> {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return null
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { userLocationId: true, userLocation: { select: { id: true, name: true } } },
  })
  if (!user?.userLocation?.id) return null
  return { locationId: user.userLocation.id, locationName: user.userLocation.name }
}

export async function startShiftAction(locationId: string) {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized")
  const trimmed = locationId?.trim()
  if (!trimmed) {
    throw new Error("Location is required to start a shift. Set your default location in your profile.")
  }
  const shift = await startShiftService(session.user.id, trimmed)
  revalidatePath("/channel-booking")
  return shift
}

export async function pauseShiftAction(shiftId: string) {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized")
  const result = await pauseShiftService(shiftId, session.user.id)
  if (!result.success) throw new Error(result.message)
  revalidatePath("/channel-booking")
  return result
}

export async function resumeShiftAction(shiftId: string) {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized")
  const result = await resumeShiftService(shiftId, session.user.id)
  if (!result.success) throw new Error(result.message)
  revalidatePath("/channel-booking")
  return result
}

export async function endShiftAction(shiftId: string) {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized")
  const result = await endShiftService(shiftId, session.user.id)
  if (!result.success) throw new Error(result.message)
  revalidatePath("/channel-booking")
  return result
}

/** Whether the current user can end their shift with no handover (empty till, no Channeling or DPAY receipts, no handover received on this shift). */
export async function canEndShiftWithoutHandoverAction(): Promise<{
  success: true
  allowed: boolean
  reason?: string
}> {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized")
  const result = await canEndShiftWithoutHandoverService(session.user.id)
  return { success: true, ...result }
}

/** User options for handover recipient (active users excluding current). */
export async function getHandoverUserOptionsAction() {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: true, data: [] }
  const options = await getHandoverUserOptions(session.user.id)
  return { success: true, data: options }
}

/**
 * People who can receive a shift handover (Float Approve), excluding the current user.
 * Shift view is enough. Float Request is only required when requesting float.
 */
export async function getHandoverRecipientOptionsAction(): Promise<{
  success: boolean
  data: Awaited<ReturnType<typeof getBulkCashierUsers>>
  message?: string
}> {
  try {
    await requirePermission(SHIFT_RESOURCE, "view")
  } catch (err) {
    return { success: false, data: [], message: err instanceof Error ? err.message : "Access denied." }
  }
  const session = await getServerSession(authOptions)
  const currentUserId = session?.user?.id ?? null
  if (!currentUserId) return { success: false, data: [], message: "Unauthorized" }
  try {
    const users = await getBulkCashierUsers(currentUserId)
    return { success: true, data: users }
  } catch (e) {
    console.error("getHandoverRecipientOptionsAction error:", e)
    return {
      success: false,
      data: [],
      message: e instanceof Error ? e.message : "Failed to load handover recipients",
    }
  }
}

/** Single payload for submit shift handover (one arg = no serialization drop). */
export type SubmitShiftHandoverPayload = {
  shiftId: string
  toUserId: string
  amounts: {
    cashCents: number
    cardCents: number
    slipCents: number
    checkCents: number
    creditCents: number
    eWalletCents: number
  }
  /** Missing money, per method. Cannot exceed the amount left in the till. */
  shortAmounts?: {
    cashCents: number
    cardCents: number
    slipCents: number
    checkCents: number
    creditCents: number
    eWalletCents: number
  }
  /** Cash brought in to pay down the existing branch short. */
  settlementCents?: number
  discrepancyReason?: string
  enteredBreakdown?: {
    cashDenominations?: { value: number; count: number }[]
    cardEntries?: { reference: string; amountCents: number }[]
    slipEntries?: { reference: string; amountCents: number }[]
    checkEntries?: { reference: string; amountCents: number }[]
    creditEntries?: { reference: string; amountCents: number }[]
    eWalletEntries?: { reference: string; amountCents: number }[]
  }
  includedHandoverIds?: string[]
  attachmentIds?: string[]
}

/** Expected Total Collection (floats + Summary + previous − floats out) for the current user's shift. */
export async function getExpectedHandoverCollectionAction(shiftId: string) {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return { success: false as const, error: "Unauthorized" }
  }
  const trimmedShiftId = shiftId?.trim()
  if (!trimmedShiftId) {
    return { success: false as const, error: "Shift is required." }
  }
  const shift = await prisma.shift.findFirst({
    where: { id: trimmedShiftId, userId: session.user.id },
    select: { id: true, startedAt: true },
  })
  if (!shift) {
    return { success: false as const, error: "Shift not found or you are not the shift owner." }
  }
  return getExpectedHandoverCollection({
    cashierUserId: session.user.id,
    shiftId: trimmedShiftId,
    shiftStartedAt: shift.startedAt,
  })
}

/** Submit shift handover: create PENDING handover, set shift to handover pending. Journal created only when recipient approves. */
export async function submitShiftHandoverAction(payload: SubmitShiftHandoverPayload) {
  const { shiftId, toUserId, amounts, discrepancyReason, enteredBreakdown, includedHandoverIds, attachmentIds, shortAmounts, settlementCents } = payload
  console.log("[submitShiftHandoverAction] payload.includedHandoverIds:", includedHandoverIds, "length:", includedHandoverIds?.length)
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized")
  const result = await processShiftHandover(
    shiftId,
    session.user.id,
    toUserId,
    amounts,
    discrepancyReason,
    enteredBreakdown,
    includedHandoverIds,
    attachmentIds,
    shortAmounts,
    settlementCents
  )
  if (!result.success) throw new Error(result.error)
  revalidatePath("/channel-booking")
  revalidatePath("/shifts")
  revalidatePath("/handovers")
  revalidatePath("/my-till")
  return result
}

/** Approve and receive handover (recipient only). Records approver and datetime, optional comments; creates journal to recipient till, ends shift. Send to reconciliation is a separate step after approval. */
export async function approveHandoverAction(handoverId: string, approvalComments?: string) {
  await requirePermission("handover", "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized")
  const result = await approveHandover(handoverId, session.user.id, approvalComments)
  if (!result.success) throw new Error(result.error)
  revalidatePath("/channel-booking")
  revalidatePath("/shifts")
  revalidatePath("/handovers")
  revalidatePath("/reconciliation")
  revalidatePath("/my-till")
  return result
}

/** Reject handover (recipient only). Requires reason. Shift returns to active. */
export async function rejectHandoverAction(handoverId: string, rejectReason: string) {
  await requirePermission("handover", "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized")
  const result = await rejectHandover(handoverId, session.user.id, rejectReason)
  if (!result.success) throw new Error(result.error)
  revalidatePath("/channel-booking")
  revalidatePath("/shifts")
  revalidatePath("/handovers")
  return result
}

/** Cancel handover (sender only). Shift returns to active. */
export async function cancelHandoverAction(handoverId: string) {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) throw new Error("Unauthorized")
  const result = await cancelHandover(handoverId, session.user.id)
  if (!result.success) throw new Error(result.error)
  revalidatePath("/channel-booking")
  revalidatePath("/shifts")
  revalidatePath("/handovers")
  return result
}

/** Count of pending handovers assigned to the current user (to accept or reject). */
export async function getPendingIncomingHandoverCountAction(): Promise<{
  success: true
  count: number
}> {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: true, count: 0 }
  const count = await countPendingIncomingHandovers(session.user.id)
  return { success: true, count }
}

/** Open floats that block ending the current user's shift (pending approval or waiting to receive). */
export async function getOpenFloatsBlockingShiftEndAction(): Promise<{
  success: true
  blocking: Awaited<ReturnType<typeof getOpenFloatsBlockingShiftEnd>>
  count: number
}> {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return {
      success: true,
      blocking: {
        outgoingPending: 0,
        outgoingAwaitingReceive: 0,
        incomingPendingApproval: 0,
        incomingAwaitingReceive: 0,
      },
      count: 0,
    }
  }
  const blocking = await getOpenFloatsBlockingShiftEnd(session.user.id)
  return { success: true, blocking, count: await openFloatsBlockingTotal(blocking) }
}

export async function getOpenApprovalRequestsBlockingShiftEndAction(): Promise<{
  success: true
  count: number
  message: string | null
}> {
  await requirePermission(SHIFT_RESOURCE, "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) {
    return { success: true, count: 0, message: null }
  }
  const { countOpenApprovalsForUser, openApprovalsBlockingShiftMessage } = await import(
    "@/services/approval-request.service"
  )
  const count = await countOpenApprovalsForUser(session.user.id)
  const message = await openApprovalsBlockingShiftMessage(session.user.id)
  return { success: true, count, message }
}

/** Handovers pending for current user (handed over to me). */
export async function getHandoversToMeAction(): Promise<
  { success: true; data: Awaited<ReturnType<typeof getHandoversToMe>> } | { success: false; data: []; message: string }
> {
  try {
    await requirePermission("handover", "view")
  } catch (err) {
    return { success: false, data: [], message: err instanceof Error ? err.message : "Access denied." }
  }
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: true, data: [] }
  const list = await getHandoversToMe(session.user.id)
  return { success: true, data: list }
}

/** Handovers approved by me that are not yet sent to reconciliation. Requires Submit For Reconciliation permission. */
export async function getHandoversApprovedByMeNotReconciledAction(): Promise<
  | { success: true; data: Awaited<ReturnType<typeof getHandoversApprovedByMeNotReconciled>> }
  | { success: false; data: []; message: string }
> {
  try {
    await requirePermission("handover", "view")
    await requirePermission("reconciliation", "submit-for-reconciliation")
  } catch (err) {
    return { success: false, data: [], message: err instanceof Error ? err.message : "Access denied." }
  }
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: true, data: [] }
  const list = await getHandoversApprovedByMeNotReconciled(session.user.id)
  return { success: true, data: list }
}

/** Completed handovers received by me (approved or rejected) for history / reports. */
export async function getCompletedHandoversToMeAction(params?: {
  page?: number
  limit?: number
  dateFrom?: string | null
  dateTo?: string | null
  fromUserId?: string | null
}): Promise<
  | { success: true; data: Awaited<ReturnType<typeof getCompletedHandoversToMe>>["data"]; totalRecords: number }
  | { success: false; data: []; totalRecords: 0; message: string }
> {
  await requirePermission("handover", "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: false, data: [], totalRecords: 0, message: "Unauthorized" }
  const result = await getCompletedHandoversToMe(session.user.id, params ?? {})
  return { success: true, data: result.data, totalRecords: result.totalRecords }
}

/** Handovers I gave or received, searchable and paginated. */
export async function getMyHandoverHistoryAction(params?: {
  page?: number
  limit?: number
  dateFrom?: string | null
  dateTo?: string | null
  direction?: string | null
  status?: string | null
  otherUserId?: string | null
  search?: string | null
}): Promise<
  | { success: true; data: Awaited<ReturnType<typeof getMyHandoverHistory>>["data"]; totalRecords: number }
  | { success: false; data: []; totalRecords: 0; message: string }
> {
  await requirePermission("handover", "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: false, data: [], totalRecords: 0, message: "Unauthorized" }
  const result = await getMyHandoverHistory(session.user.id, params ?? {})
  return { success: true, data: result.data, totalRecords: result.totalRecords }
}

/** Active users for Completed-tab "Handed over by" filter (excludes current user). */
export async function getHandoverFromUserFilterOptionsAction(): Promise<
  | { success: true; data: { id: string; name: string }[] }
  | { success: false; data: []; message: string }
> {
  await requirePermission("handover", "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: false, data: [], message: "Unauthorized" }
  const options = await getHandoverUserOptions(session.user.id)
  return { success: true, data: options }
}

/** Handovers the current user (sender) has received and not yet forwarded. Shown in end-shift dialog so sender can include them in the chain. */
export async function getIncludableHandoversForSenderAction(): Promise<
  | { success: true; data: Awaited<ReturnType<typeof getIncludableHandoversForSender>> }
  | { success: false; data: []; message: string }
> {
  try {
    await requirePermission(SHIFT_RESOURCE, "view")
  } catch (err) {
    return { success: false, data: [], message: err instanceof Error ? err.message : "Access denied." }
  }
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: false, data: [], message: "Unauthorized" }
  const list = await getIncludableHandoversForSender(session.user.id)
  return { success: true, data: list }
}

/** Non-cash amounts held in open reconciliation (still on till but not transferable to next bulk). */
export async function getNonCashHeldInReconciliationAction(): Promise<
  | { success: true; data: Awaited<ReturnType<typeof getNonCashHeldInReconciliation>> }
  | { success: false; data: null; message: string }
> {
  try {
    await requirePermission(SHIFT_RESOURCE, "view")
  } catch (err) {
    return { success: false, data: null, message: err instanceof Error ? err.message : "Access denied." }
  }
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: false, data: null, message: "Unauthorized" }
  const data = await getNonCashHeldInReconciliation(session.user.id)
  return { success: true, data }
}

/** Handovers received by this shift (toShiftId = shiftId). Used to prepopulate non-cash entries in end-shift handover dialog. */
export async function getHandoversReceivedByShiftAction(shiftId: string) {
  try {
    await requirePermission(SHIFT_RESOURCE, "view")
  } catch (err) {
    return { success: false, data: [], message: err instanceof Error ? err.message : "Access denied." }
  }
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: false, data: [], message: "Unauthorized" }
  const list = await getHandoversReceivedByShift(shiftId)
  // Debug: also return handovers you approved (toUserId = you) so we can see if toShiftId matches current shift
  const handoversIApproved = await prisma.shiftHandover.findMany({
    where: { toUserId: session.user.id, status: 1 },
    select: { id: true, toShiftId: true, createdAt: true, fromUserId: true },
    orderBy: { createdAt: "desc" },
    take: 10,
  })
  return {
    success: true,
    data: list,
    debug: {
      requestedShiftId: shiftId,
      handoversReceivedByThisShift: list.length,
      handoversIApproved: handoversIApproved.map((h) => ({ id: h.id, toShiftId: h.toShiftId, createdAt: h.createdAt })),
    },
  }
}

/** Approved handovers received into the given shift (who they came from, amounts, linked chain). */
export async function getLinkedHandoversForShiftAction(shiftId: string) {
  try {
    await requirePermission(SHIFT_RESOURCE, "view")
  } catch (err) {
    return { success: false as const, data: [] as Awaited<ReturnType<typeof getLinkedHandoversForShift>>, message: err instanceof Error ? err.message : "Access denied." }
  }
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: false as const, data: [] as Awaited<ReturnType<typeof getLinkedHandoversForShift>>, message: "Unauthorized" }
  const data = await getLinkedHandoversForShift(shiftId)
  return { success: true as const, data }
}

/** Handover detail: sender/recipient may view; others need handover "view-any". */
export async function getHandoverDetailAction(handoverId: string) {
  await requirePermission("handover", "view")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: false, data: null, error: "Unauthorized" }
  const handover = await getHandoverById(handoverId)
  if (!handover) return { success: false, data: null, error: "Handover not found." }
  const isParty =
    handover.fromUserId === session.user.id || handover.toUserId === session.user.id
  if (!isParty) {
    const canViewAny = await checkPermission("handover", "view-any")
    if (!canViewAny) {
      return {
        success: false,
        data: null,
        error: "You don't have permission to view this handover.",
      }
    }
  }

  const actorIds = [
    handover.approvedBy,
    handover.rejectedBy,
    handover.cancelledBy,
    (handover as { reconciliationAssignedToUserId?: string | null }).reconciliationAssignedToUserId,
  ].filter((id): id is string => typeof id === "string" && id.trim() !== "")
  const uniqueActorIds = [...new Set(actorIds)]

  const shiftStartedAt = handover.shift?.startedAt ?? handover.createdAt
  const windowEnd = handover.shift?.endedAt ?? handover.approvedAt ?? handover.createdAt
  const ownSummaryFilters = deriveHandoverCashierSummaryFilters({
    fromUserId: handover.fromUserId,
    createdAt: handover.createdAt,
    shift: handover.shift,
  })

  const [tillBreakdown, includedHandovers, receivedFloats, actors, cashierSummaryResult, billAttachments] = await Promise.all([
    handover.status === HANDOVER_STATUS.PENDING
      ? Promise.all([
          getTillBalanceBreakdown(handover.fromUserId),
          getNonCashHeldInReconciliation(handover.fromUserId),
        ]).then(([till, held]) => ({
          ...till,
          ...expectedHandoverAvailableFromTill(till, held),
        }))
      : Promise.resolve(null),
    getDirectIncludedHandovers({
      handoverId: handover.id,
      shiftId: handover.shiftId,
      includedHandoverIds: (handover as { includedHandoverIds?: unknown }).includedHandoverIds,
    }),
    getReceivedFloatsForHandover({
      cashierUserId: handover.fromUserId,
      shiftId: handover.shiftId,
      shiftStartedAt,
      windowEnd,
    }),
    uniqueActorIds.length > 0
      ? prisma.user.findMany({
          where: { id: { in: uniqueActorIds } },
          select: { id: true, name: true, staff: { select: { code: true } } },
        })
      : Promise.resolve([] as { id: string; name: string | null; staff: { code: string } | null }[]),
    ownSummaryFilters
      ? getCashierSummaryReportService({
          userId: handover.fromUserId,
          dateFrom: ownSummaryFilters.dateFrom,
          dateTo: ownSummaryFilters.dateTo,
          format: "summary",
        })
          .then((r) =>
            r.success
              ? {
                  summary: { grandTotals: r.grandTotals, includedShifts: r.includedShifts },
                  error: null as string | null,
                }
              : { summary: null, error: r.message?.trim() || DPAY_NOT_RESPONDING }
          )
          .catch(() => ({ summary: null, error: DPAY_NOT_RESPONDING }))
      : Promise.resolve({ summary: null, error: null as string | null }),
    listShiftBillAttachmentsForHandover(handover.id),
  ])

  const actorById = new Map(actors.map((u) => [u.id, u]))
  const approvedByUser = handover.approvedBy ? actorById.get(handover.approvedBy) ?? null : null
  const rejectedByUser = handover.rejectedBy ? actorById.get(handover.rejectedBy) ?? null : null
  const cancelledByUser = handover.cancelledBy ? actorById.get(handover.cancelledBy) ?? null : null
  const assignedId = (handover as { reconciliationAssignedToUserId?: string | null }).reconciliationAssignedToUserId
  const reconciliationAssignedToUser = assignedId ? actorById.get(assignedId) ?? null : null

  const includedWithNumbers = await Promise.all(
    includedHandovers.map(async (h) => {
      if (h.handoverNoString) return h
      const no = await ensureHandoverDocumentNumber(h.id, h.shift?.locationId ?? handover.shift?.locationId ?? null)
      return no ? { ...h, handoverNoString: no } : h
    })
  )

  return {
    success: true,
    data: {
      handover,
      tillBreakdown,
      includedHandovers: includedWithNumbers,
      receivedFloats,
      cashierSummary: cashierSummaryResult.summary,
      cashierSummaryError: cashierSummaryResult.error,
      billAttachments,
      approvedByUser,
      rejectedByUser,
      cancelledByUser,
      reconciliationAssignedToUser,
    },
  }
}

/** List shifts for manager view. Requires shifts view permission. */
export async function getShiftsAction(params: {
  page?: string | number
  limit?: string | number
  dateFrom?: string | null
  dateTo?: string | null
  userId?: string | null
}) {
  await requirePermission("shifts", "view")
  const page = params.page != null ? Number(params.page) : 0
  const limit = params.limit != null ? Number(params.limit) : Number(process.env.DEFAULT_PER_PAGE ?? "10")
  const { data, totalRecords } = await getShifts({
    page,
    limit,
    dateFrom: params.dateFrom ?? null,
    dateTo: params.dateTo ?? null,
    userId: params.userId ?? null,
  })
  return { success: true, data, totalRecords }
}

/** Get one shift by id for detail page. Requires shifts view permission. */
export async function getShiftByIdAction(id: string) {
  await requirePermission("shifts", "view")
  const shift = await getShiftById(id)
  return { success: true, data: shift }
}

/**
 * Manager: change a shift's end date and time (endsAt). Requires shifts → edit.
 * Takes effect immediately and is written to the activity log with the reason.
 */
export async function updateShiftEndsAtAction(input: {
  shiftId: string
  endsAt: string
  reason: string
}): Promise<{ success: true } | { success: false; message: string }> {
  await requirePermission("shifts", "edit")
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return { success: false, message: "Unauthorized" }
  const shiftId = input.shiftId?.trim()
  if (!shiftId) return { success: false, message: "Shift is required." }

  const result = await updateShiftEndsAt(shiftId, new Date(input.endsAt), session.user.id, input.reason ?? "")
  if (result.success) {
    revalidatePath("/shifts")
    revalidatePath(`/shifts/${shiftId}`)
    revalidatePath("/channel-booking")
  }
  return result
}

/** User options for shifts filter dropdown. Requires shifts view permission. */
export async function getShiftUserOptionsAction() {
  await requirePermission("shifts", "view")
  const options = await getShiftUserOptions()
  return { success: true, data: options }
}

/** Active shifts with user, location, and float balance for bulk cashier dashboard. */
export async function getActiveShiftsWithFloatAction() {
  await requirePermission("bulk-cashier", "bulk-cashier-dashboard")
  const shifts = await getActiveShiftsWithUserAndLocation()
  type ShiftRow = Awaited<ReturnType<typeof getActiveShiftsWithUserAndLocation>>[number]
  if (shifts.length === 0) return []

  const userIds = [...new Set(shifts.map((s: ShiftRow) => String(s.userId)))] as string[]
  const accounts = await prisma.account.findMany({
    where: { type: "CASH", userId: { in: userIds }, isActive: true },
    select: { id: true, userId: true },
  })
  const userIdToAccountId = new Map(accounts.map((a) => [a.userId, a.id]))
  const uniqueAccountIds = [...new Set(accounts.map((a) => a.id))]
  const balances = await Promise.all(uniqueAccountIds.map((id) => getAccountBalance(id)))
  const accountIdToBalance = new Map(uniqueAccountIds.map((id, i) => [id, balances[i] ?? 0]))

  return shifts.map((s: ShiftRow) => {
    const accountId = userIdToAccountId.get(s.userId)
    const balanceCents = accountId ? accountIdToBalance.get(accountId) ?? 0 : 0
    return {
      id: s.id,
      userId: s.userId,
      userName: s.user.name,
      userEmail: s.user.email ?? null,
      locationId: s.locationId,
      locationName: s.location?.name ?? null,
      startedAt: s.startedAt,
      endsAt: s.endsAt,
      floatBalanceCents: balanceCents,
    }
  })
}
