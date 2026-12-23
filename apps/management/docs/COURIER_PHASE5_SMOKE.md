# Courier Phase 5 — smoke checklist

End-to-end check: Management assign → Expo driver → Management progress.

## Prerequisites

1. Channeling User Group has **Management Courier Rides** (`management-courier-rides`) view/add/edit/delete as needed.
2. Driver Auth user has **Management Courier Drivers → drive**, linked Driver row, Expo can login.
3. Management on `:3003`; Expo `EXPO_PUBLIC_API_URL` points at Mac LAN IP.

## Steps

1. **Management** → Courier → Rides → **Assign** a route to the driver.
2. **Expo** → Sign in → see ride under My rides → **Start route**.
3. At a stop (or with mock GPS near center) → **Collect here** (or Skip).
4. Finish remaining stops → **Finish ride**.
5. **Management** → open the ride detail:
   - Status `COMPLETED` (or `IN_PROGRESS` mid-way)
   - Progress counts match Expo
   - Collected stops show timestamp / lat-lng
   - Driver presence shows last heartbeat if Expo opened the home screen

## Ops rules

| Action | When allowed |
|--------|----------------|
| Reassign driver | `ASSIGNED` only (+ edit permission) |
| Cancel ride | `ASSIGNED` or `IN_PROGRESS` (+ delete permission); confirm if collects exist |
| Assign new ride | add permission |

## Component audit (Management rides)

Aligned with `apps/channeling/docs/COMPONENT_AUDIT_SKELETON.md`:

- [x] List is server component; `checkRouteAccess('/courier/rides')`
- [x] URL `searchParams` → `getAllRides` → service pagination
- [x] Search + filters update URL
- [x] Assign = `/courier/rides/add` with Formik form; detail = `/courier/rides/[id]`
- [x] Actions gated: view / add / edit / delete via `management-courier-rides`
- [x] Assign toolbar hidden without `add`

### Known deviations (intentional)

- **Centers URL** stays `/centers` (not `/courier/centers`).
- **Rides** have no `/[id]/edit` route — lifecycle is assign → detail with reassign/cancel only.
- **Centers / routes / drivers** use hard delete (not soft deactivate); blocked when rides still reference the row.
