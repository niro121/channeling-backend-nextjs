import { appAuthRoute } from "@/lib/app-auth-route"
import { appChangeInitialPassword } from "@/services/app-auth.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** App sign-in: first sign-in, { identifier, currentPassword, newPassword }. */
export const POST = appAuthRoute(({ app, text }) =>
  appChangeInitialPassword(app, text("identifier").trim(), text("currentPassword"), text("newPassword"))
)
