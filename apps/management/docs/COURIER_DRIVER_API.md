# Courier Driver Mobile App API

REST API for the courier driver Expo app. Drivers log in as **Auth DB Users** (admin/staff) who:

1. Belong to a Channeling **User Group** with `management-courier-drivers.drive = true`
2. Are linked to an active Management **Driver** row (`Driver.authUserId`)

Auth is **driver JWT only** (same idea as Channeling doctor-app): email/password → Bearer token.  
No Client ID / Client secret on the phone.

After login, use the **courier driver Bearer token** for protected routes. Do **not** use NextAuth session cookies from the PWA.

**Base URL:** `http://localhost:3003` (Management app; replace for staging/production).

All endpoints use `Content-Type: application/json` unless noted otherwise.

Routes live under `/api/` and are **not** protected by NextAuth session middleware (same pattern as Channeling `/api/doctor-app/*`).

---

## Overview

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `POST` | `/api/courier/driver/auth/login` | None | Login; returns Bearer JWT + user + driver |
| `GET` | `/api/courier/driver/auth/me` | Bearer | Current Auth user and linked Driver |
| `POST` | `/api/courier/driver/heartbeat` | Bearer | Presence ping (optional lat/lng; not continuous GPS) |
| `GET` | `/api/courier/driver/routes` | Bearer | Routes allocated to this driver |
| `GET` | `/api/courier/driver/rides` | Bearer | Assigned / active rides for this driver |
| `POST` | `/api/courier/driver/rides` | Bearer | Create + start ride on allocated route |
| `GET` | `/api/courier/driver/rides/:rideId` | Bearer | One ride with stops + centers |
| `POST` | `/api/courier/driver/rides/:rideId/start` | Bearer | Start ride (`ASSIGNED` → `IN_PROGRESS`) |
| `POST` | `/api/courier/driver/rides/:rideId/stops/:stopId/collect` | Bearer | Collect at stop (must be within `radiusMeters`) |
| `POST` | `/api/courier/driver/rides/:rideId/stops/:stopId/skip` | Bearer | Skip a pending stop |
| `POST` | `/api/courier/driver/rides/:rideId/complete` | Bearer | Finish ride (all stops collected or skipped) |
| `POST` | `/api/courier/driver/rides/:rideId/cancel` | Bearer | Cancel ride (`ASSIGNED` or `IN_PROGRESS`) |

---

## Prerequisites (Admin Setup)

1. In **Channeling** User Groups, enable **Management Courier Drivers → drive** on the driver’s group.
2. In **Management** → Courier Drivers, create a Driver linked to that Auth user (`authUserId`).
3. Optionally assign a vehicle.
4. Create a **Ride** assigned to that driver (Management rides UI / seed).

Only **active** Auth users (`status: 1`) with dashboard login types (admin/staff), active drive privilege, and an **active** Driver profile can log in.

---

## Authentication

### Token

JWT claims:

| Claim | Value |
|-------|--------|
| `sub` | Auth user id |
| `driverId` | Management Driver id |
| `iss` / `aud` | `archmage-courier-driver` |

Env:

- `COURIER_DRIVER_JWT_SECRET` (preferred), else `JWT_SECRET` / `NEXTAUTH_SECRET`
- `COURIER_DRIVER_TOKEN_EXPIRES_SEC` (optional; default 7 days)

Send on protected routes:

```http
Authorization: Bearer <access_token>
```

---

## Typical driver flow

```mermaid
sequenceDiagram
  participant App as Driver Expo
  participant API as Management API
  App->>API: POST /courier/driver/auth/login
  API-->>App: access_token + user + driver
  App->>API: GET /courier/driver/rides
  API-->>App: rides[]
  App->>API: POST /rides/:id/start
  App->>API: POST /rides/:id/stops/:stopId/collect {lat,lng}
  Note over API: Rejects if outside center.radiusMeters
  App->>API: POST /rides/:id/complete
```

---

## Endpoints

### Login

**POST** `/api/courier/driver/auth/login`

Body (use `email` **or** `username`):

```json
{
  "email": "driver@example.com",
  "password": "secret"
}
```

**200**

```json
{
  "access_token": "...",
  "token_type": "Bearer",
  "expires_in": 604800,
  "user": {
    "id": "...",
    "name": "...",
    "email": "...",
    "phone": null
  },
  "driver": {
    "id": "...",
    "displayName": "...",
    "licenseNo": null,
    "status": "OFFLINE",
    "active": true,
    "lastSeenAt": null,
    "lastLat": null,
    "lastLng": null,
    "vehicle": {
      "id": "...",
      "plateNo": "ABC-1234",
      "label": null,
      "type": null
    }
  }
}
```

**Errors:** `400` missing fields · `401` invalid credentials · `403` no drive privilege / no active driver profile  
(Driver Expo does **not** block on `mustChangePassword`; the admin-set first password is allowed.)

```bash
curl -X POST "http://localhost:3003/api/courier/driver/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"driver@example.com","password":"secret"}'
```

---

### Me

**GET** `/api/courier/driver/auth/me`

**200** `{ "user": {...}, "driver": {...} }` · **401** unauthorized · **403** driver missing

```bash
curl -X GET "http://localhost:3003/api/courier/driver/auth/me" \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

---

### Heartbeat

**POST** `/api/courier/driver/heartbeat`

Battery-friendly presence only — not a continuous GPS trail.

```json
{
  "lat": 6.0535,
  "lng": 80.221,
  "status": "ONLINE"
}
```

`status` optional: `ONLINE` | `OFFLINE`. Lat/lng optional.

**200** `{ "driver": {...} }`

```bash
curl -X POST "http://localhost:3003/api/courier/driver/heartbeat" \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"lat":6.0535,"lng":80.221,"status":"ONLINE"}'
```

---

### List rides

**GET** `/api/courier/driver/rides?status=active`

| `status` | Meaning |
|----------|---------|
| `active` (default) | `ASSIGNED` + `IN_PROGRESS` |
| `ASSIGNED` / `IN_PROGRESS` / `COMPLETED` / `CANCELED` | Exact filter |

**200** `{ "rides": [ /* ride detail objects */ ] }`

---

### Get ride

**GET** `/api/courier/driver/rides/:rideId`

**200**

```json
{
  "ride": {
    "id": "...",
    "code": "R-001",
    "status": "ASSIGNED",
    "scheduledAt": null,
    "startedAt": null,
    "completedAt": null,
    "route": { "id": "...", "name": "...", "code": null },
    "vehicle": { "id": "...", "plateNo": "...", "label": null, "type": null },
    "stops": [
      {
        "id": "...",
        "sequence": 1,
        "status": "PENDING",
        "collectedAt": null,
        "collectedLat": null,
        "collectedLng": null,
        "collectedAccuracy": null,
        "center": {
          "id": "...",
          "name": "...",
          "code": null,
          "address": null,
          "lat": 6.05,
          "lng": 80.22,
          "radiusMeters": 50
        }
      }
    ]
  }
}
```

---

### Start ride

**POST** `/api/courier/driver/rides/:rideId/start`

Idempotent if already `IN_PROGRESS`. Sets driver status `ON_TRIP`.

**200** `{ "ride": {...} }` · **409** wrong status

---

### Collect stop

**POST** `/api/courier/driver/rides/:rideId/stops/:stopId/collect`

```json
{
  "lat": 6.0535,
  "lng": 80.221,
  "accuracy": 12.5,
  "recordedAt": "2026-03-17T09:30:00.000Z",
  "forceOutsideRadius": false
}
```

| Rule | Result |
|------|--------|
| Ride not `IN_PROGRESS` | `409` `ride_not_in_progress` |
| Distance &gt; `center.radiusMeters` and `forceOutsideRadius` is not `true` | `422` `outside_radius` (+ `distanceMeters`, `radiusMeters`) |
| Distance &gt; radius with `forceOutsideRadius: true` | Allowed (GPS still stored; driver acknowledged) |
| `accuracy` &gt; 100m (when sent) | `422` `accuracy_too_low` |
| Already collected | `200` with `alreadyCollected: true` |

**200** `{ "ride": {...}, "alreadyCollected": false }`

```bash
curl -X POST "http://localhost:3003/api/courier/driver/rides/RIDE_ID/stops/STOP_ID/collect" \
  -H "Authorization: Bearer ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"lat":6.0535,"lng":80.221,"accuracy":10}'
```

---

### Skip stop

**POST** `/api/courier/driver/rides/:rideId/stops/:stopId/skip`

Marks `PENDING` → `SKIPPED`. Cannot skip a collected stop.

**200** `{ "ride": {...} }`

---

### Complete ride

**POST** `/api/courier/driver/rides/:rideId/complete`

All stops must be `COLLECTED` or `SKIPPED`. Sets driver back to `ONLINE`.

**200** `{ "ride": {...} }` · **422** `stops_pending` (+ `pendingStopIds`)

---

### List allocated routes

**GET** `/api/courier/driver/routes`

Returns active routes allocated to this driver (admin assigns these on the driver edit form). Each item includes `id`, `name`, `code`, `stopCount`.

**200** `{ "routes": [...] }`

---

### Create and start ride (self-start)

**POST** `/api/courier/driver/rides`

```json
{ "routeId": "..." }
```

Creates a ride from that route’s stops and starts it (`IN_PROGRESS`) immediately. Rules:

- Route must be allocated to this driver and active with ≥1 stop
- Driver may have **at most one** open ride (`ASSIGNED` or `IN_PROGRESS`) at a time

**201** `{ "ride": {...} }` · **403** `route_not_allocated` · **409** `ride_already_open`

---

### Cancel ride

**POST** `/api/courier/driver/rides/:rideId/cancel`

Allowed while ride is `ASSIGNED` or `IN_PROGRESS` (including mid-route with some collects). Sets ride to `CANCELED` and driver back to `ONLINE`. Idempotent if already canceled.

**200** `{ "ride": {...} }` · **409** if `COMPLETED` or other non-cancelable status

---

## Source layout (mirrors Channeling doctor-app)

| Concern | Path |
|---------|------|
| JWT helpers | `lib/courier-driver-auth.ts` |
| Auth / heartbeat services | `lib/courier/driver-auth.service.ts` |
| Ride lifecycle services | `lib/courier/driver-rides.service.ts` |
| HTTP routes | `app/api/courier/driver/**` |
| Geofence helper | `lib/courier/geo.ts` (`distanceMeters`) |

Channeling equivalent: `apps/channeling/app/api/doctor-app/**` + `lib/doctor-app-auth.ts` + `docs/DOCTOR_APP_API.md`.
