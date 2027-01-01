import { NextResponse } from "next/server"
import { logActivityNonBlocking } from "@/lib/activity-log"
import { requireManagementActor } from "@/lib/management-api-route"
import { actorAiPermissions } from "@/services/management/ai-access.service"
import {
  allowedInsightModules,
  getChannelInsight,
  isInsightModule,
  resolveInsightRange,
} from "@/services/management/channel-insights.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * GET /api/management/insights/:module?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Needs management-overview.<module> in the user's channeling group (admins see all).
 * Lookups made by Ayu in Ayu Studio (X-Studio-Source: ayu) also need "Chat with Ayu" and are logged.
 */
export async function GET(request: Request, context: { params: Promise<{ module: string }> }) {
  const auth = await requireManagementActor(request)
  if ("response" in auth) return auth.response
  const { actor } = auth

  const { module } = await context.params
  if (!isInsightModule(module)) {
    return NextResponse.json({ success: false, errorCode: "not_found", message: "Unknown module" }, { status: 404 })
  }
  if (!allowedInsightModules(actor.permissions, actor.isAdmin).includes(module)) {
    return NextResponse.json({ success: false, errorCode: "forbidden", message: "Permission denied" }, { status: 403 })
  }

  const params = new URL(request.url).searchParams
  const resolved = resolveInsightRange(params.get("from"), params.get("to"))
  if (!resolved.ok) {
    return NextResponse.json({ success: false, errorCode: "invalid_input", message: resolved.message }, { status: 400 })
  }

  const byAyu = request.headers.get("x-studio-source") === "ayu"
  if (byAyu && !actorAiPermissions(actor).chat) {
    return NextResponse.json({ success: false, errorCode: "no_ayu_access", message: "Permission denied" }, { status: 403 })
  }

  try {
    const data = await getChannelInsight(module, resolved.range)
    if (byAyu) {
      logActivityNonBlocking({
        userId: actor.userId,
        action: "ayu.tool.used",
        entityType: "AyuTool",
        importance: "low",
        metadata: { tool: `insight:${module}`, from: resolved.range.from, to: resolved.range.to, source: "ayu-studio" },
      })
    }
    return NextResponse.json({ success: true, range: resolved.range, data })
  } catch (error) {
    console.error(`management insights ${module}`, error)
    return NextResponse.json(
      { success: false, errorCode: "server_error", message: "Could not load this module." },
      { status: 500 }
    )
  }
}
