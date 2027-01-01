import { NextResponse } from "next/server"
import { requireManagementActor } from "@/lib/management-api-route"
import { MANAGEMENT_APP_ACCESS, MANAGEMENT_APP_RESOURCE } from "@/lib/management-app-auth"
import { roomInventoryCan } from "@/lib/room-inventory-access"
import { roomStaysCan } from "@/lib/room-checklist-access"
import { actorTaskPermissions, taskPermissionsFor } from "@/services/management/task-access.service"
import { actorAiPermissions } from "@/services/management/ai-access.service"
import { ayuToolsFor } from "@/lib/ayu-tool-access"
import { hasPermission } from "@/lib/permissions"
import { INSIGHT_RESOURCE } from "@/types/management-insights"

export const dynamic = "force-dynamic"

/**
 * GET /api/management/me — 200 when this user may use the Management app; 403 no_app_access otherwise.
 * `features` tells the app which optional sections to show (room inventory, room stays, packages, reports); `tasks` and `ai`
 * carry the Task Manager and AI assistant privileges; `overview` is for data the management app itself serves. Each section's API checks again.
 */
export async function GET(request: Request) {
  const auth = await requireManagementActor(request)
  if ("response" in auth) return auth.response
  const { actor } = auth
  const roomInventory = roomInventoryCan(actor.permissions, actor.isAdmin)
  const roomStays = roomStaysCan(actor.permissions, actor.isAdmin)
  const can = (resource: string, action: string) => actor.isAdmin || hasPermission(actor.permissions, resource, action)
  return NextResponse.json({
    success: true,
    isAdmin: actor.isAdmin,
    userId: actor.userId,
    name: actor.name,
    features: {
      roomInventory: { view: roomInventory.view, assign: roomInventory.assign, condition: roomInventory.condition },
      roomStays: {
        view: roomStays.view,
        checkIn: roomStays.checkIn,
        checkOut: roomStays.checkOut,
        contacts: roomStays.contacts,
        override: roomStays.override,
      },
      packages: { view: can("management-packages", "view"), edit: can("management-packages", "edit") },
      reports: { packageSales: can("management-reports", "package-sales") },
    },
    overview: {
      collectionCentres: can(INSIGHT_RESOURCE, "collection-centres"),
      wellness: can(INSIGHT_RESOURCE, "wellness"),
      kpis: can(INSIGHT_RESOURCE, "kpis"),
    },
    // Tasks and their notifications are for people of the management app, wherever they open them.
    tasks: can(MANAGEMENT_APP_RESOURCE, MANAGEMENT_APP_ACCESS) ? actorTaskPermissions(actor) : taskPermissionsFor(false, null),
    ai: { ...actorAiPermissions(actor), tools: ayuToolsFor(actor) },
  })
}
