"use client"

import { Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"

export type ApiResult = { status: number; body: unknown }

export function ApiResponseBlock({ result }: { result: ApiResult | null }) {
  if (!result) return null
  return (
    <div className="space-y-2">
      <Label>Response ({result.status})</Label>
      <pre className="max-h-64 overflow-auto rounded-md border bg-muted/50 p-3 text-xs">
        {JSON.stringify(result.body, null, 2)}
      </pre>
    </div>
  )
}

export function CurlExampleBlock({
  curl,
  onCopy,
}: {
  curl: string
  onCopy: (text: string) => void
}) {
  return (
    <div className="border-t pt-4">
      <div className="mb-1 flex items-center justify-between">
        <Label className="text-xs">cURL request example</Label>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs"
          onClick={() => onCopy(curl)}
          disabled={!curl}
        >
          <Copy className="mr-1 h-3 w-3" />
          Copy
        </Button>
      </div>
      <pre className="max-h-40 overflow-auto rounded-md border bg-muted/50 p-3 text-xs">
        {curl || "(Detecting origin…)"}
      </pre>
    </div>
  )
}
