import { redirect } from "next/navigation"
import { API_GROUPS } from "@/lib/api-reference"
import { checkRouteAccess } from "@/lib/server-permissions"
import { ApiReference } from "./api-reference-client"

export default async function ApiReferencePage() {
  const canView = await checkRouteAccess("/admin/api-clients")
  if (!canView) {
    redirect("/unauthorized-access")
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">All APIs</h1>
        <p className="text-muted-foreground text-sm">
          Every API that our apps and other systems use, with samples to copy. All names and figures here are made up.
        </p>
      </div>
      <ApiReference groups={API_GROUPS} />
    </div>
  )
}
