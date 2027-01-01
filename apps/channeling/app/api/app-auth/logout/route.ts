import { appAuthRoute } from "@/lib/app-auth-route"
import { appLogout } from "@/services/app-auth.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** App sign-in: { refreshToken } → ends that device's sign-in. */
export const POST = appAuthRoute(({ app, text }) => appLogout(app, text("refreshToken")))
