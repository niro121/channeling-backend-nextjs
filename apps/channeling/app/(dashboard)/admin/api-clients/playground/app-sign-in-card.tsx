"use client"

import { useState } from "react"
import { Loader2, LogIn, Play } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ApiResponseBlock, CurlExampleBlock, type ApiResult } from "../api-blocks"

const FIELDS = {
  clientId: { label: "Client ID (scope: Ayu Studio)", placeholder: "From API clients. Not the secret", secret: false },
  identifier: { label: "Email or username", placeholder: "manager@example.lk", secret: false },
  password: { label: "Password", placeholder: "Their password", secret: true },
  method: { label: "Code by (1 = authenticator app, 2 = SMS)", placeholder: "2", secret: false },
  code: { label: "6-digit code", placeholder: "123456", secret: false },
  twoFactorToken: { label: "twoFactorToken", placeholder: "Filled in when you get a code for an authenticator app", secret: true },
  accessToken: { label: "Access token", placeholder: "Filled in when you sign in", secret: true },
  refreshToken: { label: "Refresh token", placeholder: "Filled in when you sign in", secret: true },
  from: { label: "From", placeholder: "YYYY-MM-DD, or empty for today", secret: false },
  to: { label: "To", placeholder: "YYYY-MM-DD", secret: false },
} as const
type Field = keyof typeof FIELDS
type Values = Record<Field, string>

type Step = { id: string; label: string; about: string; fields: Field[]; path: (v: Values) => string; body?: (v: Values) => object }

const credentials = (v: Values) => ({ identifier: v.identifier.trim(), password: v.password })
const range = (v: Values) => (v.from.trim() || v.to.trim() ? `?${new URLSearchParams({ from: v.from.trim(), to: v.to.trim() || v.from.trim() })}` : "")

const STEPS: Step[] = [
  {
    id: "check-login", label: "Check password", fields: ["identifier", "password"], path: () => "/api/app-auth/check-login", body: credentials,
    about: "Returns the ways this person can confirm it's them.",
  },
  {
    id: "code", label: "Get code", fields: ["identifier", "password", "method"], path: () => "/api/app-auth/request-2fa-code",
    body: (v) => ({ ...credentials(v), method: v.method.trim() }), about: "Sends an SMS, or prepares the authenticator app.",
  },
  {
    id: "login", label: "Sign in", fields: ["identifier", "password", "code", "twoFactorToken"], path: () => "/api/app-auth/login",
    body: (v) => ({ ...credentials(v), code: v.code.trim(), twoFactorToken: v.twoFactorToken.trim(), deviceName: "API playground" }),
    about: "Returns an access token for 15 minutes and a refresh token.",
  },
  { id: "me", label: "Who am I", fields: ["accessToken"], path: () => "/api/management/me", about: "The signed-in person and what they may see." },
  {
    id: "revenue", label: "Revenue", fields: ["accessToken", "from", "to"], path: (v) => `/api/management/insights/revenue${range(v)}`,
    about: "One dashboard card. The other cards are listed in All APIs.",
  },
  {
    id: "refresh", label: "Renew", fields: ["refreshToken"], path: () => "/api/app-auth/refresh", body: (v) => ({ refreshToken: v.refreshToken.trim() }),
    about: "Gives new tokens. The old refresh token stops working.",
  },
  {
    id: "logout", label: "Sign out", fields: ["refreshToken"], path: () => "/api/app-auth/logout", body: (v) => ({ refreshToken: v.refreshToken.trim() }),
    about: "Ends this sign-in at once.",
  },
]
const SAMPLE: Values = {
  clientId: "YOUR_CLIENT_ID", identifier: "manager@example.lk", password: "YOUR_PASSWORD", method: "2", code: "123456", twoFactorToken: "",
  accessToken: "YOUR_APP_ACCESS_TOKEN", refreshToken: "YOUR_REFRESH_TOKEN", from: "2026-12-01", to: "2026-12-07",
}
const OPTIONAL: Field[] = ["twoFactorToken", "from", "to"]

function headersOf(step: Step, v: Values): Record<string, string> {
  return step.body
    ? { "Content-Type": "application/json", "X-Client-Id": v.clientId.trim() }
    : { Authorization: `Bearer ${v.accessToken.trim()}` }
}

/** Tries the app sign-in (/api/app-auth), as Ayu Studio. */
export function AppSignInCard({ origin }: { origin: string }) {
  const [values, setValues] = useState<Values>({
    clientId: "", identifier: "", password: "", method: "2", code: "", twoFactorToken: "", accessToken: "", refreshToken: "", from: "", to: "",
  })
  const [results, setResults] = useState<Record<string, ApiResult>>({})
  const [loading, setLoading] = useState("")

  async function run(step: Step) {
    setLoading(step.id)
    let result: ApiResult
    try {
      const res = await fetch(step.path(values), {
        method: step.body ? "POST" : "GET",
        headers: headersOf(step, values),
        body: step.body && JSON.stringify(step.body(values)),
      })
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
      result = { status: res.status, body }
      if (res.ok) {
        const got = (["accessToken", "refreshToken", "twoFactorToken"] as const).filter((k) => typeof body[k] === "string")
        setValues((v) => ({
          ...v,
          ...(step.id === "code" ? { twoFactorToken: "" } : {}),
          ...(step.id === "logout" ? { accessToken: "", refreshToken: "" } : {}),
          ...Object.fromEntries(got.map((k) => [k, body[k]])),
        }))
      }
    } catch (e) {
      result = { status: 0, body: { error: "request_failed", error_description: String(e) } }
    }
    setResults((r) => ({ ...r, [step.id]: result }))
    setLoading("")
  }

  const input = (step: string, name: Field) => (
    <div key={name} className="space-y-2">
      <Label htmlFor={`app_${step}_${name}`}>{FIELDS[name].label}</Label>
      <Input
        id={`app_${step}_${name}`}
        type={FIELDS[name].secret ? "password" : "text"}
        autoComplete="off"
        placeholder={FIELDS[name].placeholder}
        value={values[name]}
        onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
        className="font-mono text-sm"
      />
    </div>
  )

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <LogIn className="h-5 w-5" />
          8. App sign-in (Ayu Studio)
        </CardTitle>
        <CardDescription>
          This is a real sign-in: it is logged, and 5 wrong tries close the app sign-in for that person for 15 minutes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {input("all", "clientId")}
        <Tabs defaultValue={STEPS[0].id} className="w-full">
          <TabsList className="grid h-auto w-full grid-cols-2 gap-1 bg-muted p-1 sm:grid-cols-4 lg:grid-cols-7">
            {STEPS.map((s) => (
              <TabsTrigger key={s.id} value={s.id} className="text-xs sm:text-sm">
                {s.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {STEPS.map((s) => {
            const ready = (s.body ? values.clientId.trim() : true) && s.fields.every((f) => OPTIONAL.includes(f) || values[f].trim())
            const curl = [
              `curl -X ${s.body ? "POST" : "GET"} "${origin}${s.path(SAMPLE)}"`,
              ...Object.entries(headersOf(s, SAMPLE)).map(([k, v]) => `  -H "${k}: ${v}"`),
              ...(s.body ? [`  -d '${JSON.stringify(s.body(SAMPLE), null, 2)}'`] : []),
            ].join(" \\\n")
            return (
              <TabsContent key={s.id} value={s.id} className="mt-4 space-y-4">
                <p className="text-sm text-muted-foreground">
                  {s.body ? "POST" : "GET"} {s.path(values).split("?")[0]}: {s.about}
                </p>
                <div className="grid gap-4 sm:grid-cols-2">{s.fields.map((f) => input(s.id, f))}</div>
                <Button onClick={() => void run(s)} disabled={!!loading || !ready}>
                  {loading === s.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
                  {s.label}
                </Button>
                <ApiResponseBlock result={results[s.id] ?? null} />
                <CurlExampleBlock curl={origin && curl} onCopy={(text) => void navigator.clipboard.writeText(text)} />
              </TabsContent>
            )
          })}
        </Tabs>
      </CardContent>
    </Card>
  )
}
