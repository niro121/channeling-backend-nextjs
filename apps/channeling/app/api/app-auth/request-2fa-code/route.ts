import { appAuthRoute } from "@/lib/app-auth-route"
import { appRequestCode } from "@/services/app-auth.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** App sign-in: { identifier, password, method } → sends an SMS, or returns twoFactorToken for the authenticator app (with set-up details the first time). */
export const POST = appAuthRoute(({ app, text }) =>
  appRequestCode(app, text("identifier").trim(), text("password"), text("method"))
)
