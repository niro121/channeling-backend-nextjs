/** Stay well under the shift UI's patience. A slow DPAY must not freeze the end-shift dialog. */
const DPAY_OPEN_APPROVALS_TIMEOUT_MS = 5_000

/**
 * Cancel / refund requests this cashier still has open in DPAY.
 * DPAY keeps them in its own database, so Channeling asks over the same internal link and
 * shared secret it uses for shift lines. Returns 0 when DPAY is not configured.
 * Throws when DPAY cannot be reached, so the caller decides whether to block.
 */
export async function fetchDpayOpenApprovalCount(input: {
  email?: string | null
  username?: string | null
}): Promise<number> {
  const baseUrl = process.env.DPAY_API_URL?.replace(/\/$/, "")
  const secret = process.env.DPAY_SHIFT_LINES_SECRET?.trim()
  if (!baseUrl || !secret) return 0

  const res = await fetch(`${baseUrl}/api/internal/open-approvals`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-dpay-shift-secret": secret,
    },
    body: JSON.stringify({ email: input.email ?? null, username: input.username ?? null }),
    cache: "no-store",
    signal: AbortSignal.timeout(DPAY_OPEN_APPROVALS_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`DPAY open approvals lookup failed (${res.status}).`)
  const data = (await res.json()) as { count?: number }
  const count = Number(data.count)
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
}
