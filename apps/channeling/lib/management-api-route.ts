import "server-only"
import { NextResponse } from "next/server"
import { canAccessRoute, hasPermission } from "@/lib/permissions"
import { getManagementActor, type ManagementActor } from "@/lib/management-app-auth"
import { getAppCaller, LOGIN_APPS, noAppAccess } from "@/lib/app-auth"

/**
 * Auth for every /api/management/* route: a valid management user token, the
 * management-app.access privilege (else 403 "no_app_access"), plus the same route gate
 * the web app applies (checkRouteAccess). Tokens from the app sign-in (Ayu Studio) work
 * too, but only on the routes listed for that app in lib/app-auth.ts, and with that app's own access switch. Business rules stay in the services.
 */
export async function requireManagementActor(
  request: Request,
  /** Web-app route this endpoint mirrors; omit for user-level endpoints (e.g. push settings). */
  route?: string,
  /** Also for people who only have Ayu Studio: the management app's server writes the activity log for them. */
  { orStudio = false } = {}
): Promise<{ actor: ManagementActor } | { response: NextResponse }> {
  const manager = await getManagementActor(request.headers)
  const caller = manager ? null : await getAppCaller(request)
  const actor = manager ?? caller?.actor
  if (!actor) {
    return { response: NextResponse.json({ success: false, errorCode: "unauthorized", message: "Unauthorized" }, { status: 401 }) }
  }
  const { resource, action } = LOGIN_APPS.studio.access
  if (!actor.hasAppAccess && !(orStudio && hasPermission(actor.permissions, resource, action))) {
    return {
      response: NextResponse.json(
        { success: false, errorCode: "no_app_access", message: caller ? noAppAccess(caller.app) : "You don't have access to the Management app." },
        { status: 403 }
      ),
    }
  }
  if (route && !actor.isAdmin && !canAccessRoute(actor.permissions, route)) {
    return { response: NextResponse.json({ success: false, errorCode: "forbidden", message: "Permission denied" }, { status: 403 }) }
  }
  return { actor }
}
