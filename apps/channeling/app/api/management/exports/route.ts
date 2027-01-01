import { NextResponse } from "next/server"
import { logActivity } from "@/lib/activity-log"
import { requireManagementActor } from "@/lib/management-api-route"

export const dynamic = "force-dynamic"

const PAGES: Record<string, { action: string; entityType: string }> = {
  dashboard: { action: "studio.dashboard.exported", entityType: "Dashboard" },
  centres: { action: "studio.collectionCentres.exported", entityType: "CollectionCenter" },
  wellness: { action: "studio.wellness.exported", entityType: "HealthPackage" },
}
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** POST /api/management/exports { page: "dashboard" | "centres" | "wellness", from, to }: Ayu Studio saved a PDF. Only writes the activity log. */
export async function POST(request: Request) {
  const auth = await requireManagementActor(request)
  if ("response" in auth) return auth.response
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const { from, to } = body ?? {}
  const page = String(body?.page)
  if (!Object.hasOwn(PAGES, page) || typeof from !== "string" || typeof to !== "string" || !DAY.test(from) || !DAY.test(to)) {
    return NextResponse.json({ success: false, errorCode: "invalid_input", message: "Invalid export" }, { status: 400 })
  }
  await logActivity({
    userId: auth.actor.userId,
    ...PAGES[page],
    importance: "medium",
    metadata: { format: "pdf", from, to, source: "ayu-studio" },
  })
  return NextResponse.json({ success: true })
}
