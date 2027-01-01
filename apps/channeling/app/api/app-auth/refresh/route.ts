import { appAuthRoute } from "@/lib/app-auth-route"
import { appRefresh } from "@/services/app-auth.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** App sign-in: { refreshToken } → new access and refresh tokens. The old refresh token stops working. */
export const POST = appAuthRoute(({ app, clientId, text }) => appRefresh(app, text("refreshToken"), clientId))
