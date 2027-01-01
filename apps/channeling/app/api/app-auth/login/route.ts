import { appAuthRoute } from "@/lib/app-auth-route"
import { appLogin } from "@/services/app-auth.service"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** App sign-in: password + second step → access token, refresh token and the user. */
export const POST = appAuthRoute(({ app, clientId, text }) =>
  appLogin(app, {
    identifier: text("identifier").trim(),
    password: text("password"),
    twoFactorToken: text("twoFactorToken"),
    code: text("code").trim(),
    clientId,
    deviceName: text("deviceName"),
  })
)
