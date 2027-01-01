"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Download, FileText, Play } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ApiEndpoint, ApiGroup } from "@/lib/api-reference"
import { CurlExampleBlock } from "../api-blocks"
import { curlOf, postmanOf } from "./samples"

const linkClass = "inline-flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
const code = "rounded bg-muted px-1 py-0.5 font-mono text-xs"

function Json({ label, value }: { label: string; value: object }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <pre className="max-h-72 overflow-auto rounded-md border bg-muted/50 p-3 text-xs">{JSON.stringify(value, null, 2)}</pre>
    </div>
  )
}

function Endpoint({ group, e, baseUrl }: { group: ApiGroup; e: ApiEndpoint; baseUrl: string }) {
  return (
    <details className="group rounded-md border">
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 hover:bg-accent/50">
        <Badge variant="outline" className="w-16 justify-center font-mono">
          {e.method}
        </Badge>
        <span className="text-sm font-medium">{e.title}</span>
        <span className="break-all font-mono text-xs text-muted-foreground">{e.path.split("?")[0]}</span>
      </summary>
      <div className="space-y-4 border-t p-3">
        {e.note && <p className="text-sm text-muted-foreground">{e.note}</p>}
        {e.open && <p className="text-sm text-muted-foreground">No token needed.</p>}
        {!!e.fields?.length && (
          <ul className="space-y-1 text-sm">
            {e.fields.map((f) => (
              <li key={f.name}>
                <code className={code}>{f.name}</code> {f.required ? "(needed)" : "(optional)"}
                {f.note && ` ${f.note}`}
              </li>
            ))}
          </ul>
        )}
        <CurlExampleBlock curl={baseUrl && curlOf(group, e, baseUrl)} onCopy={(text) => void navigator.clipboard.writeText(text)} />
        {e.response && <Json label={`Sample answer (${e.status ?? 200})`} value={e.response} />}
        {!!e.errors?.length && (
          <ul className="space-y-1 text-sm">
            {e.errors.map(([status, meaning]) => (
              <li key={`${status}${meaning}`}>
                <code className={code}>{status}</code> {meaning}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  )
}

export function ApiReference({ groups }: { groups: ApiGroup[] }) {
  const [baseUrl, setBaseUrl] = useState("")
  const [search, setSearch] = useState("")
  useEffect(() => setBaseUrl(window.location.origin), [])

  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = groups
    .map((g) => ({
      ...g,
      endpoints: g.endpoints.filter((e) => {
        const text = `${g.title} ${e.method} ${e.path} ${e.title}`.toLowerCase()
        return words.every((w) => text.includes(w))
      }),
    }))
    .filter((g) => g.endpoints.length)

  function downloadPostman() {
    const url = URL.createObjectURL(new Blob([postmanOf(groups, baseUrl)], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "ruhunu-all-apis.postman_collection.json"
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border bg-muted/30 px-4 py-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search APIs"
          aria-label="Search APIs"
          className="h-9 w-full sm:max-w-xs"
        />
        <button type="button" onClick={downloadPostman} disabled={!baseUrl} className={linkClass}>
          <Download className="h-4 w-4" />
          Postman file (all APIs)
        </button>
        <Link href="/admin/api-clients/playground" className={linkClass}>
          <Play className="h-4 w-4" />
          Test API
        </Link>
        <Link href="/admin/api-clients/integration" className={linkClass}>
          <FileText className="h-4 w-4" />
          Integration guide
        </Link>
      </div>

      {!words.length && (
        <nav aria-label="API groups" className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <a key={g.id} href={`#${g.id}`} className="rounded-full border px-3 py-1 text-xs hover:bg-accent">
              {g.title}
            </a>
          ))}
        </nav>
      )}

      {shown.map((g) => (
        <Card key={g.id} id={g.id} className="w-full scroll-mt-20">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
              {g.title}
              <Badge variant="secondary">{g.server === "channeling" ? "Channeling server" : "Management app server"}</Badge>
            </CardTitle>
            <CardDescription>Used by: {g.usedBy}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">{g.access}</p>
            {g.endpoints.map((e) => (
              <Endpoint key={`${e.method} ${e.path}`} group={g} e={e} baseUrl={baseUrl} />
            ))}
            <p className="break-all text-xs text-muted-foreground">
              Errors look like <code className={code}>{JSON.stringify(g.errorShape)}</code>
            </p>
          </CardContent>
        </Card>
      ))}
      {!shown.length && <p className="text-sm text-muted-foreground">No API matches this search.</p>}
    </div>
  )
}
