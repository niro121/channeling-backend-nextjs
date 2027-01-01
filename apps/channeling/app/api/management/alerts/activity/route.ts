import { NextResponse } from "next/server"
import { logActivity } from "@/lib/activity-log"
import { requireManagementActor } from "@/lib/management-api-route"
import { hasPermission } from "@/lib/permissions"
import { INSIGHT_RESOURCE } from "@/types/management-insights"

export const dynamic = "force-dynamic"

const ACTIONS: Record<string, string> = {
  called: "managementAlerts.alert.called",
  known: "managementAlerts.alert.known",
  open: "managementAlerts.alert.reopened",
}

/**
 * POST /api/management/alerts/activity { status, alertId, name, reason?, source }
 * Alerts are saved in the management app's own database; this keeps what people do about them in the hospital's one
 * activity log. Needs management-overview.collection-centres. Called by the management app's server, also for Ayu Studio.
 */
export async function POST(request: Request) {
  const auth = await requireManagementActor(request, undefined, { orStudio: true })
  if ("response" in auth) return auth.response
  const { actor } = auth
  if (!actor.isAdmin && !hasPermission(actor.permissions, INSIGHT_RESOURCE, "collection-centres")) {
    return NextResponse.json({ success: false, errorCode: "forbidden", message: "Permission denied" }, { status: 403 })
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const status = String(body?.status)
  const { alertId, name, reason = null, source } = body ?? {}
  const valid =
    Object.hasOwn(ACTIONS, status) &&
    typeof alertId === "string" && /^[a-f0-9]{24}$/i.test(alertId) &&
    typeof name === "string" && name.length > 0 && name.length <= 300 &&
    (reason === null || (typeof reason === "string" && reason.length <= 100)) &&
    (source === "management-app" || source === "ayu-studio")
  if (!valid) return NextResponse.json({ success: false, errorCode: "invalid_input", message: "Invalid change" }, { status: 400 })

  await logActivity({
    userId: actor.userId,
    action: ACTIONS[status],
    entityType: "ManagementAlert",
    entityId: alertId,
    importance: "medium",
    metadata: { name, ...(reason ? { reason } : {}), source },
  })
  return NextResponse.json({ success: true })
}
