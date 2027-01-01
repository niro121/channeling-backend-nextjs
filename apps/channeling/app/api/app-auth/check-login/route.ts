import { appAuthRoute } from "@/lib/app-auth-route"
import { appCheckLogin } from "@/services/app-auth.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** App sign-in: { identifier, password } → allowedMethods for the second step. */
export const POST = appAuthRoute(({ app, text }) =>
  appCheckLogin(app, text("identifier").trim(), text("password"))
)
