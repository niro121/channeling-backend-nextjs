import type { ApiEndpoint, ApiGroup } from "@/lib/api-reference"

export const MANAGEMENT_PLACEHOLDER = "https://MANAGEMENT_APP_ADDRESS"

function headersOf(group: ApiGroup, e: ApiEndpoint): Record<string, string> {
  return {
    ...(e.open ? {} : group.headers),
    ...(e.body ? { "Content-Type": "application/json" } : {}),
  }
}

export function curlOf(group: ApiGroup, e: ApiEndpoint, channelingUrl: string): string {
  const base = group.server === "channeling" ? channelingUrl : MANAGEMENT_PLACEHOLDER
  return [
    `curl -X ${e.method} "${base}${e.path}"`,
    ...Object.entries(headersOf(group, e)).map(([k, v]) => `  -H "${k}: ${v}"`),
    ...(e.body ? [`  -d '${JSON.stringify(e.body, null, 2)}'`] : []),
  ].join(" \\\n")
}

/** Postman puts a {{variable}} wherever a sample says YOUR_SOMETHING. */
const asVariables = (text: string) => text.replace(/YOUR_([A-Z_]+)/g, (_, name: string) => `{{${name.toLowerCase()}}}`)

export function postmanOf(groups: ApiGroup[], channelingUrl: string): string {
  const item = groups.map((group) => ({
    name: group.title,
    description: `Used by: ${group.usedBy}\n\n${group.access}`,
    item: group.endpoints.map((e) => ({
      name: e.title,
      request: {
        method: e.method,
        description: e.note ?? "",
        header: Object.entries(headersOf(group, e)).map(([key, value]) => ({ key, value: asVariables(value) })),
        url: `{{${group.server === "channeling" ? "baseUrl" : "managementUrl"}}}${e.path}`,
        ...(e.body ? { body: { mode: "raw", raw: asVariables(JSON.stringify(e.body, null, 2)), options: { raw: { language: "json" } } } } : {}),
      },
    })),
  }))
  const names = [...new Set([...JSON.stringify(item).matchAll(/\{\{([a-z_]+)\}\}/g)].map((m) => m[1]))]
  return JSON.stringify(
    {
      info: { name: "Ruhunu: all APIs", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
      variable: [
        { key: "baseUrl", value: channelingUrl },
        { key: "managementUrl", value: MANAGEMENT_PLACEHOLDER },
        ...names.map((key) => ({ key, value: "" })),
      ],
      item,
    },
    null,
    2
  )
}
