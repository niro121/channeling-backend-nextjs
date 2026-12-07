# Attendance Device Gateway — Push Adapter Guide

Vendor-agnostic guide for connecting finger-scan / RFID readers to HRM.

HRM never talks to device SDKs. A **LAN gateway** (Windows service, small Node process, or vendor ADMS webhook) translates each tap into the punch ingest DTO and `POST`s it to HRM.

Related: `STAFF_ATTENDANCE_ARCHITECTURE.md` §4 · runnable sample: `scripts/attendance-gateway/`.

---

## 1. Why a gateway

| Constraint | Implication |
|------------|-------------|
| Hospital panels use proprietary LAN SDKs / ADMS | Browser and Next.js pages cannot open the reader |
| Live RFID dashboard needs near-realtime events | Prefer **push** over nightly CSV |
| Hardware vendor is not locked | HRM accepts one **neutral DTO**; adapters live outside the app |

**Preferred order:** Push gateway → Pull poller → CSV import (see architecture §4).

---

## 2. HRM contract (what the gateway must send)

| Piece | Value |
|-------|--------|
| **URL** | `{HRM_BASE_URL}/api/attendance/punches` |
| **Method** | `POST` |
| **Auth** | `X-Attendance-Api-Key: <ATTENDANCE_DEVICE_API_KEY>` **or** `Authorization: Bearer <same>` |
| **Content-Type** | `application/json` |

### Request body (ingest DTO)

```json
{
  "deviceCode": "GATE-01",
  "externalPunchId": "gate01-20250815-081203-991",
  "rfid": "A1B2C3D4",
  "punchedAt": "2025-08-15T08:12:03+05:30",
  "direction": "unknown",
  "source": "device",
  "rawPayload": { "vendorEventId": "…", "terminalSn": "…" }
}
```

| Field | Required | Notes |
|-------|----------|--------|
| `deviceCode` | yes | Must match an **active** row in Staff Attendance → Devices (or `DEV-LOCAL` for local smoke) |
| `externalPunchId` | yes | Stable unique id **per device**. Re-posts with the same id are ignored (`duplicate: true`) |
| `rfid` | yes | Exact value stored on Staff → Finger Print / RFID (trimmed) |
| `punchedAt` | yes | ISO-8601 instant; prefer Asia/Colombo offset `+05:30` |
| `direction` | no | `in` \| `out` \| `unknown` (default `unknown`) |
| `source` | no | `device` \| `manual` \| `import` (default `device`) |
| `rawPayload` | no | Vendor blob for audit; never used for day rules |

### Success response (HTTP 200)

```json
{
  "success": true,
  "duplicate": false,
  "data": { "id": "…", "matchStatus": "matched", "…": "…" },
  "dayId": "…",
  "message": "Punch ingested"
}
```

- `duplicate: true` — same `(device, externalPunchId)` already stored, **or** a burst near-duplicate was suppressed; **treat as success** (do not retry forever).
- `burstSuppressed: true` — distinct `externalPunchId`, but same device + RFID punched within the debounce window (default 5s; `ATTENDANCE_INGEST_BURST_DEBOUNCE_MS`). No second punch row is written.
- `matchStatus` on the punch may be `matched`, `unmatched`, or `inactive_staff`. Unmatched punches are still stored for ops.

### Error responses

| HTTP | Meaning |
|------|---------|
| 401 | Missing / wrong API key |
| 400 | Validation failed, unknown/inactive `deviceCode`, etc. |
| 429 | Rate limit exceeded (`error: rate_limit_exceeded`) — respect `Retry-After` |
| 503 | `ATTENDANCE_DEVICE_API_KEY` not configured on HRM |

**Rate limits (in-memory per HRM process):** per client IP (default 300 / 60s) and per `deviceCode` (default 120 / 60s). Configure with `ATTENDANCE_INGEST_RATE_LIMIT`, `ATTENDANCE_INGEST_DEVICE_RATE_LIMIT`, `ATTENDANCE_INGEST_RATE_LIMIT_WINDOW_SEC` (`0` disables a bucket). Gateways should back off on 429.

---

## 3. Gateway responsibilities

1. **Receive** vendor events (SDK callback, ADMS push, serial/TCP listener, or poller loop).
2. **Map** each event → ingest DTO (`deviceCode`, `externalPunchId`, `rfid`, `punchedAt`, …).
3. **POST** to HRM with the shared API key.
4. **Retry** on network / 5xx with backoff; **do not** retry endlessly on `duplicate: true` or 400 validation.
5. **Queue** locally if HRM is briefly down (file / SQLite / in-memory is fine for v1).
6. Prefer generating `externalPunchId` from vendor serial + event id so replays stay idempotent.

**Do not:**

- Call Prisma or Server Actions from the gateway.
- Rewrite punches after send (HRM punch log is immutable).
- Auto-update Duty Roster attendance (HR Confirm only).

---

## 4. Mapping vendor events → DTO

Pseudo-map (replace field names with your vendor SDK):

```text
vendor.terminalCode     → deviceCode          (or a fixed map: SN → GATE-01)
vendor.eventId          → externalPunchId     (or `${sn}-${timestampMs}-${seq}`)
vendor.userId / cardNo  → rfid
vendor.eventTime        → punchedAt           (ISO with offset)
vendor.inOutFlag        → direction           (map to in|out|unknown)
entire vendor object    → rawPayload          (optional)
```

If the panel cannot send IN/OUT, always send `"direction": "unknown"` — HRM pairs by punch order.

---

## 5. Install checklist (ops)

1. Commission the physical reader (power + LAN).
2. Register the device in **Staff Attendance → Devices** with the same `deviceCode` the gateway will send.
3. Set `ATTENDANCE_DEVICE_API_KEY` on the HRM server (see `apps/hrm/.env.example`).
4. Configure the gateway with `HRM_BASE_URL` + the same API key + device code map.
5. Enroll each staff **Finger Print / RFID** to the exact id the machine sends.
6. Acceptance: tap → Devices Last Seen updates → RFID Attendance live row → repeat same `externalPunchId` → `duplicate: true`.

Full ops steps: architecture doc §4.0.

---

## 6. Sample push adapter (this repo)

Location: `apps/hrm/scripts/attendance-gateway/`

| File | Role |
|------|------|
| `README.md` | How to run the sample |
| `push-sample.mjs` | Maps a **neutral vendor event** → DTO, POSTs with retries |

```bash
cd apps/hrm
# uses ATTENDANCE_DEVICE_API_KEY + optional ATTENDANCE_BASE_URL from .env
npm run gateway:attendance-sample
```

The sample simulates a vendor tap (no hardware). Replace `fromVendorEvent()` with your SDK listener when going live.

Local smoke without the sample gateway: `npm run smoke:attendance` (device code `DEV-LOCAL`).

---

## 7. Pull poller / CSV (fallbacks)

**Pull:** same DTO — poll vendor DB/API every N seconds, map rows, POST. Keep a high-water mark so you do not re-send old events (or rely on `externalPunchId` idempotency).

**CSV:** map columns to the same fields; set `"source": "import"`. Prefer a one-off script posting through the same ingest URL so day recompute stays consistent.

---

## 8. Security notes

- Store the API key only on the gateway host and HRM server — never in the browser or `NEXT_PUBLIC_*`.
- Prefer TLS to HRM in production.
- Per-device keys on `AttendanceDevice` are reserved for a later auth hardening step; ingest today uses the **global** env key.
- Ingest rate limiting is on (`429` + `Retry-After`).
- Burst debounce is on for `source: device`: same device + RFID within `ATTENDANCE_INGEST_BURST_DEBOUNCE_MS` (default 5000; `0` = off) returns `duplicate: true` + `burstSuppressed: true`.
