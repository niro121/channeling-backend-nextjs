import { NextResponse } from "next/server"
import { logActivity } from "@/lib/activity-log"
import { requireManagementActor } from "@/lib/management-api-route"
import { hasPermission } from "@/lib/permissions"

export const dynamic = "force-dynamic"

const ACTIONS: Record<string, string> = {
  starred: "managementPackages.package.starred",
  unstarred: "managementPackages.package.unstarred",
  buyerChanged: "managementPackages.package.buyerChanged",
}
const BUYERS = ["company", "public", "from the name"]

/**
 * POST /api/management/packages/activity { change, packageId, name, from?, to?, source }
 * Packages are saved in the management app's own database; this keeps their changes in the hospital's one activity log.
 * Needs management-packages.edit. Called by the management app's server, also for changes made in Ayu Studio.
 */
export async function POST(request: Request) {
  const auth = await requireManagementActor(request, undefined, { orStudio: true })
  if ("response" in auth) return auth.response
  const { actor } = auth
  if (!actor.isAdmin && !hasPermission(actor.permissions, "management-packages", "edit")) {
    return NextResponse.json({ success: false, errorCode: "forbidden", message: "Permission denied" }, { status: 403 })
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const change = String(body?.change)
  const { packageId, name, from, to, source } = body ?? {}
  const valid =
    Object.hasOwn(ACTIONS, change) &&
    typeof packageId === "string" && /^[a-f0-9]{24}$/i.test(packageId) &&
    typeof name === "string" && name.length > 0 && name.length <= 300 &&
    (source === "management-app" || source === "ayu-studio") &&
    (change !== "buyerChanged" || (BUYERS.includes(from as string) && BUYERS.includes(to as string)))
  if (!valid) return NextResponse.json({ success: false, errorCode: "invalid_input", message: "Invalid change" }, { status: 400 })

  await logActivity({
    userId: actor.userId,
    action: ACTIONS[change],
    entityType: "HealthPackage",
    entityId: packageId,
    importance: "high",
    metadata: { name, ...(change === "buyerChanged" && { from, to }), source },
  })
  return NextResponse.json({ success: true })
}
