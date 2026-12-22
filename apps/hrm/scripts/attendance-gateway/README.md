# Attendance gateway sample (push adapter)

Minimal **vendor-agnostic** push adapter for Staff Attendance.

Full guide: [`docs/ATTENDANCE_DEVICE_GATEWAY.md`](../../docs/ATTENDANCE_DEVICE_GATEWAY.md)

## Run

```bash
cd apps/hrm
# ATTENDANCE_DEVICE_API_KEY must be set in .env
npm run gateway:attendance-sample
```

Useful variants:

```bash
node scripts/attendance-gateway/push-sample.mjs --rfid YOUR-STAFF-RFID
node scripts/attendance-gateway/push-sample.mjs --device GATE-01 --rfid A1B2C3D4
node scripts/attendance-gateway/push-sample.mjs --duplicate
```

Defaults: device `DEV-LOCAL` (auto-seeded by ingest), base URL `http://localhost:3001`.

## What to replace for production

1. Stop using `simulateVendorEvent()` — listen to your vendor SDK / ADMS / serial feed.
2. Keep `fromVendorEvent()` (or rewrite the property map) so every tap becomes the HRM DTO.
3. Keep `pushPunch()` retry behaviour (or swap in a durable queue).
4. Set `GATEWAY_DEVICE_CODE` to the code registered under **Staff Attendance → Devices**.

## Env

| Variable | Required | Default |
|----------|----------|---------|
| `ATTENDANCE_DEVICE_API_KEY` | yes | — |
| `ATTENDANCE_BASE_URL` | no | `http://localhost:3001` |
| `GATEWAY_DEVICE_CODE` | no | `DEV-LOCAL` |
| `ATTENDANCE_SMOKE_RFID` | no | `SMOKE-RFID-001` |
