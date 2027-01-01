import "server-only"
import { NextResponse } from "next/server"
import type { LoginApp } from "@/lib/app-auth"
import { AppAuthError, requireApp } from "@/services/app-auth.service"

export type AppAuthBody = { app: LoginApp; clientId: string; text: (key: string) => string }

/**
 * Wraps the /api/app-auth routes: finds the app from its client ID (X-Client-Id), reads the JSON body and
 * turns failures into { success: false, errorCode, message }. Passwords and codes are never logged.
 */
export function appAuthRoute(handler: (body: AppAuthBody) => Promise<object | void>) {
  return async function POST(request: Request) {
    try {
      const raw = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const text = (key: string) => (typeof raw?.[key] === "string" ? (raw[key] as string).slice(0, 500) : "")
      const clientId = (request.headers.get("x-client-id") ?? "").slice(0, 100)
      const app = await requireApp(clientId)
      const data = await handler({ app, clientId, text })
      return NextResponse.json({ success: true, ...(data ?? {}) }, { headers: { "Cache-Control": "no-store" } })
    } catch (error) {
      if (error instanceof AppAuthError) {
        return NextResponse.json(
          { success: false, errorCode: error.errorCode, message: error.message },
          { status: error.status }
        )
      }
      console.error("app auth", error)
      return NextResponse.json(
        { success: false, errorCode: "server_error", message: "Something went wrong. Please try again." },
        { status: 500 }
      )
    }
  }
}
