# HR Administration ? Development Guide

Guidance for building **HR Administration** features in `apps/hrm`.  
Use with:

- `apps/hrm/docs/HRM_DEVELOPMENT_GUIDELINES.md` ? layered architecture, checklists
- `apps/hrm/docs/PERMISSION_FLOW.md` ? Auth User Group grants
- `apps/hrm/docs/ROSTER_SHIFTS_MANAGER_GUIDE.md` ? downstream consumer of `HolidayCalendar`; **Shift Types** is the current shift template master (Manage Shifts deferred ? §34)
- `apps/hrm/docs/LEAVE_MANAGER_GUIDE.md` ? future holiday-aware leave day counting
- `apps/hrm/docs/PAYROLL_MANAGER_GUIDE.md` — Payroll UI shells + dynamization (consumes Paysheet Components / HRM Variable / Salary Cycle)
- `apps/hrm/docs/STATUTORY_COMPLIANCE_GUIDE.md` — Staff EPF/ETF IDs + Variables + paysheet included-for → payroll → Statutory returns (design)

**Status:** HR Administration sidebar group is live.  
**Shipped (CRUD):** Holiday Calendar · Designations · Area / Staff Grade · Staff Specialities · Manage Rosters · **Paysheet Components** · **HRM Variable (EPF/ETF/PAYE)** · **Salary Cycle**.  
**Phase 0 UI:** **Change Staff** CS0–CS4 (effective-dated employment + Employment sync — §39).  
**Strategy:** **Module-wise** — plan and ship one HR Admin module at a time (doc → UI → CRUD). Do not pre-order a fixed P1→P5 queue; pick the next module when starting it.  
**Build path (each module):** Doc/types → UI-first master–detail → Prisma/Zod service → Actions → live CRUD.  
**Cross-manager integration** (Staff / Roster / Leave / Payroll consumers) stays deferred until the related master is ready (section 32).

### Coverage in this document

| Module | Status | Detail sections |
|--------|--------|-----------------|
| Holiday Calendar | Shipped | sections 2–12 |
| Designation Management | Shipped (D0–D5 + D6 Employment); D7 deferred | sections 13–18 |
| Area / Staff Grade | Shipped (G0–G5 + G6 Employment); G7 deferred | sections 19–24 |
| Manage Rosters | Shipped (R0–R7 + R6b + R9/R10 counts & inspect + Assigned Staff membership tab); R8 day-limit enforce still upcoming | sections 25–30 / §32 |
| Staff Specialities | Shipped | section 35 |
| Paysheet Components | Shipped (PC0–PC4); PC5 Payroll consumer deferred | section 36 |
| HRM Variable (EPF/ETF/PAYE) | Shipped (HV0–HV4); HV5 Payroll consumer deferred | section 37 |
| Salary Cycle | Shipped (SC0–SC4); SC5 consumers deferred | section 38 |
| Manage Shifts | Not required for current system — deferred / optional | section 34 |
| Change Staff | Phase 0 UI (CS0–CS4) | section 39 |
| Candidate masters + integration backlog | Catalog only (no fixed order) | sections 31–33 |

---



## 1. HR Administration (group overview)

HR Administration is the **master-data and configuration** area for hospital HR operations. It sits alongside existing sidebar groups (Administration, Leave Management, Overtime Management, Roster & Shifts) and owns reference data that other modules consume.

### Live sidebar

Collapsible group **HR Administration** (add links only when a module ships ? do not pre-populate unbuilt routes):


| Link               | Route                 | Resource             |
| ------------------ | --------------------- | -------------------- |
| Holiday Calendar   | `/holiday-calendar`   | `holiday-calendar`   |
| Designations       | `/designations`       | `designations`       |
| Area / Staff Grade | `/staff-grades`       | `staff-grades`       |
| Staff Specialities | `/staff-specialities` | `staff-specialities` |
| Change Staff       | `/change-staff`       | `change-staff`       |
| Manage Rosters     | `/manage-rosters`     | `manage-rosters`     |
| Paysheet Components | `/paysheet-components` | `paysheet-components` |
| HRM Variable (EPF/ETF/PAYE) | `/hrm-variables` | `hrm-variables` |
| Salary Cycle | `/salary-cycles` | `salary-cycles` |

**Settings (separate sidebar group):** Timeframe Policy at `/timeframe-policy` uses the shared `settings` permission (not HR Administration). See `PERMISSION_FLOW.md` and `RUHUNU_HOSPITAL_TIMEFRAME.md`.




### Concern map


| Concern                          | Owner                                           | Notes                                                                    |
| -------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------ |
| Holiday dates & types            | **Holiday Calendar**                            | Source of truth for PH / Poya / Mercantile days                          |
| Job designations                 | **Designation Management**                      | CRUD shipped; Staff/Roster select still placeholder                      |
| Area / staff grades              | **Area / Staff Grade**                          | CRUD shipped; Staff/Roster select still placeholder                      |
| Staff specialities               | **Staff Specialities**                          | CRUD + Staff General multi-select (`specialityIds`); HRM-only            |
| Effective-dated employment attrs | **Change Staff** (§39)                          | Phase 0 UI; history for dept/status/category/grade/designation/basic     |
| Roster groups (team/ward)        | **Manage Rosters**                              | Business code `CHN` ? period code `SR-n`; Staff/Roster still placeholder |
| Shift templates (timings, flags) | **Roster & Shifts ? Shift Types** (`ShiftType`) | Current system master ? **not** duplicated in HR Admin (see §34)         |
| Manage Shifts (legacy mock)      | **Deferred / optional** (§34)                   | Only if product requires roster-scoped catalogs + leave/prev-next rules  |
| Departments                      | **Backlog** (§31)                               | Placeholders in Staff, Manage Rosters, Roster filters                    |
| Units / wards                    | **Backlog** (§31)                               | Heavy use in Roster & Shifts; may nest under Department                  |
| Institutions                     | **Backlog** (§31)                               | Staff Employment placeholder                                             |
| Paysheet components               | **Paysheet Components** (section 36)        | System/Custom master; Assign Paysheet consumes later |
| EPF / ETF rates + PAYE slabs      | **HRM Variable** (section 37)               | Singleton rates + progressive slabs; payroll + Statutory guide |
| Government EPF/ETF/PAYE filings   | **Statutory** (`STATUTORY_COMPLIANCE_GUIDE.md`) | Design-only hub; aggregates payroll lines + Staff membership IDs |
| Salary cycle                     | **Salary Cycle** (section 38)               | Per-institution windows; payroll / overnight consumer later |
| Salary structures                | **Payroll** (`PAYROLL_MANAGER_GUIDE.md`)    | Phase 0 UI; dynamize as M1                                      |
| Shift templates for holidays     | Roster & Shifts (`ShiftType.holidayMode` + `holidayEligible`) | Consumes holiday dates; does not define them. **Observes** can be Public Holiday Eligible. **Works through** is rostered as a normal day and eligible is forced off |
| PH duty allocations              | Roster & Shifts                                 | Joins `RosterAllocation` ? `HolidayCalendar`                             |
| Leave day counting               | Leave                                           | Future: skip holidays when computing `days`                              |
| Payroll PH allowance             | External / future                               | Flags on allocations today; no payroll engine in v1                      |




### Delivery rule

```
1) Ship next HR Admin master (CRUD only)
2) Repeat until backlog masters for this wave are done
3) Then one integration wave ? Staff Employment + Roster filters + derived counts
```

---



## 2. Holiday Calendar ? product surface


| Route               | Resource key (planned) | Role                                                   |
| ------------------- | ---------------------- | ------------------------------------------------------ |
| `/holiday-calendar` | `holiday-calendar`     | Master list + detail editor for institutional holidays |


**Permission:** dedicated Auth User Group resource `holiday-calendar` (display name **Holiday Calendar**).  
Unlike Roster & Shifts (one resource for the whole group), HR Administration modules get **one resource per screen** so HR Officers can manage holidays without roster publish rights.

**Activity keys (planned):**


| Action     | Key                        |
| ---------- | -------------------------- |
| Page visit | `holiday-calendar.visited` |
| Create     | `holiday-calendar.created` |
| Update     | `holiday-calendar.updated` |
| Delete     | `holiday-calendar.deleted` |


---



## 3. Domain model (`prisma/schema.prisma`)

The collection already exists as a **v1 stub** owned by Roster until HR Administration ships:

```prisma
/// v1 Holiday Date stub (Roster-owned until HR Administration exists).
model HolidayCalendar {
  id     String   @id @default(auto()) @map("_id") @db.ObjectId
  code   String   @unique // HOL-n
  name   String
  typeId String // poya | mercantile | public
  date   DateTime

  allocations RosterAllocation[]

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  createdBy String?  @db.ObjectId
  updatedBy String?  @db.ObjectId

  @@unique([date])
  @@index([typeId])
}
```



### Field semantics


| Field         | Rule                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `code`        | Auto-generated via `generateRecordCode('HOL')` ? `HOL-1`, `HOL-2`, ? (`HOLIDAY_CALENDAR_CODE_PREFIX` in `types/roster.ts`) |
| `name`        | Display name (e.g. *Nikini Full Moon Poya Day*, *Christmas Day*)                                                           |
| `typeId`      | One of `poya`, `mercantile`, `public` (`HOLIDAY_TYPES` in `types/holiday-calendar.ts`)                                    |
| `date`        | **Calendar date** (00:00 → 24:00, not the 07:00 roster day). Store as UTC midnight or normalized local date — match existing roster date helpers |
| `allocations` | Reverse relation: `RosterAllocation.holidayId` ? this record                                                               |




### Locked product decisions


| Topic                        | Decision                                                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| One holiday per calendar day | Enforced by `@@unique([date])` ? editing date must check no other row owns that day                                                    |
| Holiday types                | Fixed enum v1: **Poya**, **Mercantile**, **Public** ? no free-text type                                                                |
| Ownership                    | **HR Administration** owns CRUD; Roster modules **read only**                                                                          |
| Delete                       | **Block** when `allocations` count > 0; show count in error message                                                                    |
| Date change                  | **Blocked when in use** (any PH allocation references `holidayId`); otherwise allowed if no duplicate date. Allocations keep `holidayId` FK — duty date on the cell remains authoritative |
| Default PH shift template    | **Not** stored on `HolidayCalendar` in v1 — document in Impact panel; wire via Shift Types Holiday Handling (`holidayMode`; `holidayEligible` only when the shift observes holidays) + Public Holiday Shifts |
| Payroll / leave side effects | **None** in v1 CRUD ? Impact panel is informational until Leave and Payroll integrations land                                          |




### Audit fields

`createdBy` / `updatedBy` are Auth User ObjectIds ? **no** cross-DB Prisma relation. Resolve display names via `resolveAuthUsers` (same pattern as Staff, Shift Types, Leave).

---



## 4. Holiday types

Defined in `apps/hrm/types/holiday-calendar.ts`:

```ts
export const HOLIDAY_TYPES = ['poya', 'mercantile', 'public'] as const;
```


| `typeId`     | UI label   | Typical use (Sri Lanka)                  |
| ------------ | ---------- | ---------------------------------------- |
| `poya`       | Poya       | Full-moon Buddhist holidays              |
| `mercantile` | Mercantile | Shop and office closure days             |
| `public`     | Public     | National / institutional public holidays |


Display labels live in `lib/helpers/holiday-type.helper.ts` (`HOLIDAY_TYPE_LABELS`) so Holiday Calendar and Public Holiday Shifts stay in sync.

---



## 5. Business rules (implement in service)



### 5.1 Create

1. Validate payload with Zod: `name` (required, max length), `typeId` (enum), `date` (coerce to date).
2. Normalize `date` to start-of-day (consistent with roster allocation dates).
3. Reject if another `HolidayCalendar` row exists for that calendar day.
4. Generate `code` via `generateRecordCode(HOLIDAY_CALENDAR_CODE_PREFIX)`.
5. Set `createdBy` / `updatedBy` from session.



### 5.2 Update

1. Same validation as create.
2. If `date` changes, re-check `@@unique([date])` excluding current id.
3. **In use:** if any `RosterAllocation` references this holiday (`holidayId`), **block date changes**. Name and type remain editable.
4. Set `updatedBy` from session.
5. Do **not** cascade-update `RosterAllocation.date` — allocation duty date is independent.



### 5.3 Delete

1. Count `RosterAllocation` rows where `holidayId = id`.
2. If count > 0 → return structured error: *"Cannot delete — N public holiday shift(s) reference this date."*
3. Otherwise hard-delete the row.
4. Schema belt-and-suspenders: `RosterAllocation.holiday` → `onDelete: Restrict` (Prisma Client emulation on Mongo), paired with the service guard above.



### 5.4 List / search

Support URL-driven filters (master list):


| Param            | Purpose                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| `year`           | Default current year; drives list and mini-calendar month                                          |
| `search`         | Case-insensitive match on `name` or `code`                                                         |
| `typeId`         | Filter by holiday type                                                                             |
| `page` / `limit` | Optional pagination if list grows large; master?detail may load full year without pagination in v1 |


Sort default: `date` **ascending** within the selected year.

---



## 6. Downstream impact (documented, wired later)

The detail panel **Impact** box explains cross-module behaviour. v1 stores holidays only; integrations are phased.


| Area                              | Current behaviour                                                 | After Holiday Calendar CRUD                                                                   |
| --------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| **Public Holiday Shifts**         | Reads `holidayCalendar.findMany` for filters/forms                | Same reads; options populated from HR-maintained data                                         |
| **Shift Types**                   | **Holiday Handling** on the Shift Types form                     | *Observes holidays:* off on gazetted dates unless the duty is a Public Holiday Shift, and only when **Public Holiday Eligible** is on. *Works through holidays:* rostered as a normal day; eligible is forced off. See `RUHUNU_HOSPITAL_TIMEFRAME.md` §8 |
| **Overtime (Day Off / PH Shift)** | Uses PH concept                                                   | Consumes same holiday dates when wired                                                        |
| **Leave application days**        | `computeLeaveApplicationDays` counts inclusive calendar days only | **Future:** subtract days that fall on `HolidayCalendar` (and optionally weekends per policy) |
| **Payroll PH allowance**          | `holidayAllowance` + `sendToPayroll` flags on allocations         | **Future:** payroll export reads allocation + holiday metadata                                |


Keep Impact copy visible in the UI so HR Officers understand why the calendar matters, even before Leave/Payroll hooks exist.

---



## 7. UI map ? master?detail (planned)

Match the **Manage Holiday** mock: left register, right detail + mini calendar ? **not** the table + sheet pattern used on Shift Types.

```
?? CommonManagerHeader ??????????????????????????????????????????????????????
? Holiday Calendar                                                          ?
? Manage institutional holidays used by roster, leave, and payroll.         ?
?????????????????????????????????????????????????????????????????????????????

?? ~35% Holidays ???????????????  ?? ~65% Holiday Detail ???????????????????
? Search                       ?  ? [ Save ]                               ?
? ???????????????????????????? ?  ? NAME *          [________________]    ?
? ? Christmas Day            ? ?  ? SELECT DAY TYPE * [ Poya ? ]          ?
? ? 2026-12-25 · Public      ? ?  ? HOLIDAY DATE *  [ 27/08/2026 ]        ?
? ? Nikini Poya (selected)   ? ?  ? ?? Impact ??????????????????????????  ?
? ? 2026-08-27 · Poya        ? ?  ? ? Payroll PH allowance?          ?  ?
? ???????????????????????????? ?  ? ? Shifts default to PH template? ?  ?
? [ + Add ]  [ Delete ]        ?  ? ? Leave requests skip counting?    ?  ?
?                              ?  ? ??????????????????????????????????  ?
? Year: ? 2026 ?               ?  ?              ?? Aug 2026 calendar ??  ?
????????????????????????????????  ?              ?  (selected date)    ?  ?
                                  ? Created by ? ? Updated by ?        ?  ?
                                  ????????????????????????????????????????  ?
```



### UX rules


| Rule          | Detail                                                                              |
| ------------- | ----------------------------------------------------------------------------------- |
| Selection     | Click list row ? load detail form (client state or URL `?id=` for deep link)        |
| Add           | Clears detail form; sets date from mini-calendar or today; does not save until Save |
| Delete        | Requires selected row; confirm dialog; disabled when allocations exist              |
| Save          | Create or update via server action; toast; refresh list; keep selection             |
| Mini calendar | Highlights selected `date`; clicking a day updates HOLIDAY DATE field               |
| Year control  | Filters left list; calendar opens on selected holiday month or current month        |
| Form stack    | **Formik + Yup** client-side; **Zod** in service (HRM standard)                     |




### Planned file layout

```
apps/hrm/
  app/(dashboard)/(hr-admin)/holiday-calendar/
    page.tsx                           # Server: access, load list + selected record
    holiday-calendar-workspace.tsx     # Client: master?detail shell
    section-holiday-list.tsx           # Left: search, year, list, Add/Delete
    section-holiday-detail.tsx         # Right: form, impact, calendar, audit
    section-holiday-impact.tsx         # Read-only impact panel
    holiday-calendar-ui-context.tsx    # Optional: selection / dirty state

  app/actions/hr-admin-actions/
    holiday-calendar.actions.ts

  services/hr-admin-services/
    holiday-calendar.service.ts

  lib/mappers/
    holiday-calendar-form.mapper.ts    # If form shape differs from payload

  lib/helpers/
    holiday-type.helper.ts             # HOLIDAY_TYPES + labels (shared with roster)

  types/
    holiday-calendar.ts                # Or extend types/roster.ts HolidayCalendar* types
```

**Reference implementations:**

- Workspace composition: `public-holiday-shifts-workspace.tsx`, `shift-types-workspace.tsx`
- Audit footer: Staff Additional Details tab, Shift Types history metadata
- Permissions / activity: `leave-types/page.tsx`, `shift-types/page.tsx`

Pages must **not** call Prisma directly.

---



## 8. Permissions checklist

When implementing Holiday Calendar:

1. Add `{ id: 'holiday-calendar', name: 'Holiday Calendar' }` to `apps/hrm/types/user-group.ts` ? `RESOURCES`
2. Map route in `apps/hrm/lib/permissions.ts` ? `ROUTE_TO_RESOURCE['/holiday-calendar'] = 'holiday-calendar'`
3. Sidebar: new **HR Administration** group in `desktop-sidebar.tsx`; gate with `hasAccess('/holiday-calendar')`
4. Page: `checkRouteAccess('/holiday-calendar')` ? redirect `/unauthorized-access`
5. Actions: `requirePermission('holiday-calendar', 'view'|'add'|'edit'|'delete')`
6. Client buttons: `usePermissions().has('holiday-calendar', ?)`
7. Grant on Auth User Group; user re-login to pick up permissions

**Do not** reuse `shift-roster` for holiday CRUD ? roster operators should not implicitly gain HR master-data write access.

---



## 9. Service / action contract (planned)



### Types (`types/holiday-calendar.ts` or `types/roster.ts`)

Existing types can be reused:

- `HolidayCalendarRecord`
- `HolidayCalendarPayload`
- `GetHolidayCalendarParams`

Extend with:

- `HolidayCalendarListItem` ? id, code, name, typeId, typeLabel, date (ISO string)
- `HolidayCalendarDetail` ? record + resolved audit users
- `HolidayCalendarFormOptions` ? `holidayTypes: { id, name }[]`



### Actions


| Action                                | Permission | Service call                 |
| ------------------------------------- | ---------- | ---------------------------- |
| `getHolidayCalendarListAction`        | view       | List by year + filters       |
| `getHolidayCalendarByIdAction`        | view       | Single record + audit users  |
| `createHolidayCalendarAction`         | add        | Create                       |
| `updateHolidayCalendarAction`         | edit       | Update                       |
| `deleteHolidayCalendarAction`         | delete     | Delete with allocation guard |
| `getHolidayCalendarFormOptionsAction` | view       | Type dropdown options        |


Each mutation: `revalidatePath('/holiday-calendar')`, `logActivityNonBlocking`, strip audit fields from client payload in the action layer.

### Refactor note (Roster)

After Holiday Calendar service is live, update `public-holiday-shift.service.ts` to import shared holiday type labels (and optionally a thin `listHolidaysForOptions()` helper) instead of duplicating `HOLIDAY_TYPE_LABELS`. **Do not** move CRUD into the roster service ? keep reads only there.

---



## 10. Development phases


| Phase                       | Deliverable                                                                  |
| --------------------------- | ---------------------------------------------------------------------------- |
| **H0 ? Doc & types**        | This guide; confirm types/constants; shared holiday-type helper              |
| **H1 ? Service**            | Zod schemas, CRUD, unique-date guard, delete guard, code generation          |
| **H2 ? Actions**            | Permissions, activity log, revalidate                                        |
| **H3 ? UI shell**           | Route, sidebar group, workspace layout, empty list/detail                    |
| **H4 ? Wire CRUD**          | List search/year, detail form, Save, Add, Delete, audit footer               |
| **H5 ? Calendar widget**    | Mini calendar synced with date field                                         |
| **H6 ? Roster integration** | Public Holiday Shifts reads from maintained data; smoke test PH shift create |
| **H7 ? Leave (future)**     | Holiday-aware `computeLeaveApplicationDays`                                  |
| **H8 ? Import (future)**    | Bulk seed for a year (CSV or admin import for Poya/Mercantile lists)         |


Ship **H0?H6** as v1. Defer bulk import and leave/payroll automation.

---



## 11. Testing checklist (manual)

- [ ] Create holiday for each type; code auto-generates `HOL-n`
- [ ] Duplicate date rejected with clear message
- [ ] Edit name/type when in use; date locked when PH shifts reference `holidayId`
- [ ] Delete blocked when Public Holiday Shift references `holidayId` (service + schema `onDelete: Restrict`)
- [ ] Delete succeeds when no allocations
- [ ] Year filter and search narrow the list correctly
- [ ] User without `holiday-calendar` permission cannot access route or mutate
- [ ] Public Holiday Shifts form dropdown lists new holidays after save

---



## 12. Related schema (read-only context)

`RosterAllocation` optional holiday fields (owned by Roster, not Holiday Calendar):

```
holidayId         ? FK HolidayCalendar
payRate           ? 1.50 | 2.00 | 2.50
holidayAllowance  ? Float
grantLieuLeave    ? Boolean
sendToPayroll     ? Boolean
```

`ShiftType.holidayMode` decides holiday handling, configured on **Shift Types**, not on `HolidayCalendar`. *Observes* uses `holidayEligible` for Public Holiday Shifts. *Works through* forces `holidayEligible` off. Holiday Calendar `date` stays a calendar day (00:00 → 24:00).

---



## 13. Designation Management ? product surface


| Route           | Resource key (planned) | Role                                                            |
| --------------- | ---------------------- | --------------------------------------------------------------- |
| `/designations` | `designations`         | Master list + detail editor for the hospital designation master |


**Permission:** dedicated Auth User Group resource `designations` (display name **Designations**).  
Keep this separate from `staff` and `shift-roster` so HR users can maintain the designation master without broader staff-edit or roster rights.

**Activity keys (planned):**


| Action     | Key                    |
| ---------- | ---------------------- |
| Page visit | `designations.visited` |
| Create     | `designations.created` |
| Update     | `designations.updated` |
| Delete     | `designations.deleted` |


---



## 14. Designation domain model (planned)

Designation Management becomes the source of truth for job titles used across the hospital.

### Proposed v1 fields


| Field                     | Rule                                                              |
| ------------------------- | ----------------------------------------------------------------- |
| `code`                    | Auto-generated human code (e.g. `D1000`, `D1001`)                 |
| `name`                    | Required designation title (e.g. *Assistant Maintenance Officer*) |
| `categoryId`              | Fixed selector value in v1; **not free text**                     |
| `description`             | Optional short note / summary                                     |
| `createdAt` / `updatedAt` | Audit timestamps                                                  |
| `createdBy` / `updatedBy` | Auth User ObjectIds resolved with `resolveAuthUsers`              |




### Locked product decisions


| Topic             | Decision                                                            |
| ----------------- | ------------------------------------------------------------------- |
| Workspace pattern | **Master?detail**, same family as Holiday Calendar                  |
| Category input    | `CustomSelectField`, not text entry                                 |
| Category values   | Fixed v1 options: **Clinical**, **Non-Clinical**                    |
| Code entry        | Treat as generated master code; show read-only in form              |
| Ownership         | HR Administration owns CRUD; Staff and Roster consume it            |
| Delete            | Block when downstream staff records still reference the designation |


---



## 15. Designation categories

Define category constants in a dedicated type module (for example `types/designation.ts`) and expose a shared labels/options helper for UI and services.

```ts
export const DESIGNATION_CATEGORIES = ['clinical', 'non-clinical'] as const;
export type DesignationCategoryId = (typeof DESIGNATION_CATEGORIES)[number];
```


| `categoryId`   | UI label     |
| -------------- | ------------ |
| `clinical`     | Clinical     |
| `non-clinical` | Non-Clinical |


Use a `CustomSelectField` with these options in the detail form. Do not allow ad-hoc category text in v1.

---



## 16. Designation UI map ? master?detail

Match the approved mock and the Holiday Calendar interaction style: left register, right detail form.

```
?? CommonManagerHeader ??????????????????????????????????????????????????????
? Designation Management                                                    ?
? Maintain the master list of job designations used across the hospital.    ?
?????????????????????????????????????????????????????????????????????????????

?? ~35% Designation List ??????????  ?? ~65% Designation Details ????????????
? Search                    [+]   ?  ? Designation Name * [______________] ?
? ??????????????????????????????? ?  ? Code              [ D1000 ]          ?
? ? Assistant Pharmacist  D1001 ? ?  ? Category *        [ Clinical ? ]     ?
? ? Billing Officer       D1004 ? ?  ? Description       [______________]   ?
? ? Consultant Physician  D1008 ? ?  ?                                     ?
? ??????????????????????????????? ?  ? [ Delete ]                 [ Save ]  ?
???????????????????????????????????  ????????????????????????????????????????
```



### UX rules


| Rule       | Detail                                                                           |
| ---------- | -------------------------------------------------------------------------------- |
| Selection  | Click list row ? load form in the right panel                                    |
| Add        | Clears form, highlights detail panel, scrolls/focuses form, does not save yet    |
| Category   | Use `CustomSelectField` only                                                     |
| Code       | Read-only display in detail form once record exists; blank / placeholder for new |
| Save       | Create or update via server action; toast; refresh list; keep selection          |
| Delete     | In detail header with confirm dialog; disabled while creating or when in use     |
| Audit      | Show Created by / Last updated footer using resolved auth users                  |
| Form stack | **Formik + Yup** client-side; **Zod** in service                                 |




### Planned file layout

```
apps/hrm/
  app/(dashboard)/(hr-admin)/designations/
    page.tsx
    designation-workspace.tsx
    designation-ui-context.tsx
    section-designation-list.tsx
    section-designation-detail.tsx
    sample-data.ts                    # UI-first only; remove once actions/service ship

  app/actions/hr-admin-actions/
    designation.actions.ts

  services/hr-admin-services/
    designation.service.ts

  lib/helpers/
    designation-category.helper.ts

  lib/mappers/
    designation-form.mapper.ts

  types/
    designation.ts
```

---



## 17. Designation development phases


| Phase                                  | Deliverable                                                               |
| -------------------------------------- | ------------------------------------------------------------------------- |
| **D0 ? Doc & types**                   | This guide section; category constants; UI types                          |
| **D1 ? UI shell**                      | Route, sidebar, breadcrumbs, workspace layout, sample data                |
| **D2 ? Interactive detail form**       | Search, Add highlight, selector-based category, Save/Delete, audit footer |
| **D3 ? Schema & service**              | Prisma model, Zod CRUD, unique name guard, `DES-n` code generation        |
| **D4 ? Actions**                       | Permissions, activity log, revalidate                                     |
| **D5 ? Wire CRUD**                     | Page + detail form use real actions; sample data removed from imports     |
| **D6 — Staff integration** | Staff Employment selects from designation master | **Done** (CS4) |
| **D7 ? Roster integration (deferred)** | Roster filters/snapshots consume designation master consistently          |


**D0–D6 shipped.** D7 (Roster filters) remains deferred (§32 INT-R1).

---



## 18. Designation testing checklist (manual)

- [ ] Register shows designation cards with name left and code right
- [ ] Search filters by designation name or code
- [ ] Add highlights the detail panel and focuses the form
- [ ] Category renders as a `CustomSelectField`, not as a text input
- [ ] Existing record shows read-only code in the form
- [ ] Save / Cancel / Delete buttons appear at the bottom of the detail form
- [ ] Delete is disabled for new records

---



## 19. Area / Staff Grade ? product surface


| Route           | Resource key   | Role                                                          |
| --------------- | -------------- | ------------------------------------------------------------- |
| `/staff-grades` | `staff-grades` | Master list + detail editor for hospital areas / staff grades |


**Permission:** dedicated Auth User Group resource `staff-grades` (display name **Area / Staff Grade**).  
Keep this separate from `staff` and `shift-roster`.

**Activity keys (planned):**


| Action     | Key                    |
| ---------- | ---------------------- |
| Page visit | `staff-grades.visited` |
| Create     | `staff-grades.created` |
| Update     | `staff-grades.updated` |
| Delete     | `staff-grades.deleted` |


---



## 20. Area / Staff Grade domain model (planned)

This module is the source of truth for **area / staff grade** records used later by Staff Employment and Roster filters.

Today Staff stores free-text `employmentDetails.employment.staffGrade` and Roster filters collect unique strings from staff. Those stay unchanged until a later integration phase.

### Proposed v1 fields


| Field                     | Rule                                                            |
| ------------------------- | --------------------------------------------------------------- |
| `code`                    | Auto-generated (`SG-n` via `generateRecordCode`)                |
| `name`                    | Required area name (e.g. *Staff Nurse Grade 1*, *Store Keeper*) |
| `gradeLevelId`            | Fixed selector value in v1; **not free text**                   |
| `createdAt` / `updatedAt` | Audit timestamps                                                |
| `createdBy` / `updatedBy` | Auth User ObjectIds resolved with `resolveAuthUsers`            |




### Locked product decisions


| Topic              | Decision                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| Workspace pattern  | **Master?detail**, same family as Designations                                                            |
| Grade Level input  | `CustomSelectField`, not text entry                                                                       |
| Grade Level values | Fixed v1 options aligned with Staff placeholders: **Grade I**, **Grade II**, **Grade III**, **Executive** |
| Code entry         | Generated master code; read-only on the form                                                              |
| Actions            | Cancel / Delete / Save at the **bottom of the detail form** (not list footer; no separate Update)         |
| Ownership          | HR Administration owns CRUD; Staff and Roster consume it later                                            |
| Integrations       | **Deferred** ? do not change Staff Employment or Roster in this build                                     |


---



## 21. Grade levels

Define in `types/staff-grade.ts` (canonical for this master). Staff?s `STAFF_GRADE_OPTIONS` remains a placeholder until integration.

```ts
export const STAFF_GRADE_LEVELS = ['grade_i', 'grade_ii', 'grade_iii', 'executive'] as const;
export type StaffGradeLevelId = (typeof STAFF_GRADE_LEVELS)[number];
```


| `gradeLevelId` | UI label  |
| -------------- | --------- |
| `grade_i`      | Grade I   |
| `grade_ii`     | Grade II  |
| `grade_iii`    | Grade III |
| `executive`    | Executive |


Use a `CustomSelectField` with these options. Do not allow ad-hoc grade text in v1.

---



## 22. Area / Staff Grade UI map ? master?detail

```
?? CommonManagerHeader ??????????????????????????????????????????????????????
? Area / Staff Grade Management                                             ?
? Configure staff areas and grades used across the roster and payroll.      ?
?????????????????????????????????????????????????????????????????????????????

?? ~35% Area List ???????????????  ?? ~65% Area Details ?????????????????????
? Search                  [+]   ?  ? Area Name *     [________________]    ?
? ????????????????????????????? ?  ? Code            [ SG-1 ]              ?
? ? Pharmacy Assistant        ? ?  ? Grade Level *   [ Grade I ? ]         ?
? ? Store Keeper (selected)   ? ?  ?                                       ?
? ? Staff Nurse Grade 1       ? ?  ? [ Cancel ] [ Delete ]        [ Save ] ?
? ????????????????????????????? ?  ?????????????????????????????????????????
?????????????????????????????????
```



### UX rules


| Rule        | Detail                                                                |
| ----------- | --------------------------------------------------------------------- |
| Selection   | Click list row ? load form in the right panel                         |
| Add         | Clears form, highlights detail panel, focuses name, does not save yet |
| Grade Level | Use `CustomSelectField` only                                          |
| Code        | Read-only once a record exists; placeholder for new                   |
| Save        | Create or update; toast; refresh list; keep selection                 |
| Delete      | Confirm dialog; disabled while creating                               |
| Audit       | Created by / Last updated footer                                      |
| Form stack  | **Formik + Yup** client-side; **Zod** in service                      |




### Planned file layout

```
apps/hrm/
  app/(dashboard)/(hr-admin)/staff-grades/
    page.tsx
    staff-grade-workspace.tsx
    staff-grade-ui-context.tsx
    section-staff-grade-list.tsx
    section-staff-grade-detail.tsx

  app/actions/hr-admin-actions/
    staff-grade.actions.ts

  services/hr-admin-services/
    staff-grade.service.ts

  lib/mappers/
    staff-grade-form.mapper.ts

  types/
    staff-grade.ts
```

---



## 23. Area / Staff Grade development phases


| Phase                                  | Deliverable                                                                 | Status          |
| -------------------------------------- | --------------------------------------------------------------------------- | --------------- |
| **G0 ? Doc & types**                   | This guide section; grade-level constants; UI types                         | **Done**        |
| **G1 ? UI shell**                      | Route, sidebar, breadcrumbs, workspace, sample data                         | **Done**        |
| **G2 ? Interactive detail form**       | Search, Add highlight, `CustomSelectField` grade, Save/Delete, audit footer | **Done**        |
| **G3 ? Schema & service**              | Prisma model, Zod CRUD, unique name, `SG-n` codes                           | **Done**        |
| **G4 ? Actions**                       | Permissions, activity log, revalidate                                       | **Done**        |
| **G5 ? Wire CRUD**                     | Page + detail form use real actions; sample data removed                    | **Done**        |
| **G6 — Staff integration** | Staff Employment `staffGrade` selects from this master | **Done** (CS4) |
| **G7 — Roster integration (deferred)** | Roster filters consume this master | Later — see §32 |


**G0–G6 shipped.** G7 (Roster filters) remains deferred (§32 INT-R2).

---



## 24. Area / Staff Grade testing checklist (manual)

- [ ] Register shows area cards with name and grade
- [ ] Search filters by name, code, or grade label
- [ ] Add highlights the detail panel and focuses the form
- [ ] Grade Level renders as a `CustomSelectField`, not as a text input
- [ ] Existing record shows read-only code in the form
- [ ] Save / Cancel / Delete buttons appear at the bottom of the detail form
- [ ] Delete is disabled for new records

---

---



## 25. Manage Rosters ? product surface


| Route             | Resource key     | Role                                                               |
| ----------------- | ---------------- | ------------------------------------------------------------------ |
| `/manage-rosters` | `manage-rosters` | Master list + detail editor for hospital roster groups (team/ward) |


**Permission:** dedicated Auth User Group resource `manage-rosters` (display name **Manage Rosters**).  
Keep this separate from `shift-roster` (operational scheduling) so HR can maintain the roster master without publish rights.

**Activity keys (planned):**


| Action     | Key                      |
| ---------- | ------------------------ |
| Page visit | `manage-rosters.visited` |
| Create     | `manage-rosters.created` |
| Update     | `manage-rosters.updated` |
| Delete     | `manage-rosters.deleted` |


---



## 26. Manage Rosters ↔ Roster & Shifts (mechanism)

**Simple explanation:** Manage Rosters is **not** a shift template. It defines a **roster group** (team/ward): department, business code (e.g. `CHN`), and how many shifts per person per day. **Shift Types** (in Roster & Shifts) are the actual shift templates (Morning, Night, etc.). **Shift Assignment** holds standing staff ↔ shift-type rules (FK `manageRosterId`). **Roster & Shifts** calendars allocate shifts on dates. In short: group rules in HR Admin → membership on Staff → standing rules → day duties.

Two different “roster codes” exist. Do **not** conflate them.

| Code | Owner | Example | Meaning |
|------|-------|---------|---------|
| **Roster group code** | **Manage Rosters** (HR Admin) | `CHN` | Stable business key for a team/ward roster (CHANNEL) |
| **Period code** | Roster & Shifts `ShiftRoster` | `SR-1` | Auto ID for one scheduling period (dept + unit + roster + date range) |

### How they connect (required)

```
Manage Rosters master          Staff Employment              Shift Assignment / calendars
(name, code CHN, dept,         membership                    standing rules + day cells
 shifts-per-person/day)
        │                              │                              │
        ├──────── store code ──────────┴── Staff.employment.roster ───┤
        │          "CHN"                                               │
        └──────── ObjectId FK ──────────── StaffShiftAssignment.manageRosterId
                                                                       ▼
                                              ShiftRoster period (SR-n) + RosterAllocation
                                              snapshot roster string = "CHN"
```

| Layer | Role |
|-------|------|
| **Manage Rosters** | Catalog of groups: CHANNEL / `CHN`, linked department, shifts-per-person-per-day rule |
| **Staff Employment** | Puts a staff member **in** a group (`employment.roster` = group **code**); locks membership when standing assignments exist |
| **Change Staff** | Effective-dated dept/status/etc.; soft-warns on dept when standing assignments exist; does **not** edit roster |
| **Shift Assignment** | Standing rules; roster-first; `manageRosterId` FK; overlap = same staff + same shift type |
| **Roster calendars** | Filters / snapshots that same **code**; periods with auto `SR-n`; allocate / publish (**INT-R4** day-limit enforced) |

**Yes — there must be a connection.** Manage Rosters is the group catalog; Roster & Shifts is the scheduling engine. They are not duplicates and must not be merged in the sidebar.

### Current state (today)

| Area | Today |
|------|--------|
| Manage Rosters CRUD | **Live** (R0–R5) with derived in-use lock (R9/R10 inspect) |
| Staff Employment roster | **Wired** — Manage Roster **codes** (INT-S3 / R6 / CS4); UI + server lock when assignments exist (**INT-H1**) |
| Standing assignments panel | **Wired** on Employment (read-only); manage in `/shift-assignment` |
| Roster & Shifts roster filters | Manage Roster **codes** (INT-R3 / R7) + legacy orphan dual-read |
| Shift Assignment FK | `manageRosterId` required on create; optional on legacy rows |
| `ShiftRoster.roster` / allocation snapshots | String = group **code** (no Prisma FK) |
| Manage Rosters `departmentId` | **Wired** Prisma `@relation` → `Department`; many rosters per dept |
| Day-limit enforce | **Done** INT-R4 / R8 (full calendar day on allocate / fill-copy / publish) |

### Locked storage key (do not reopen)

| Topic | Decision |
|-------|----------|
| Staff membership + calendar snapshots | **`ManageRoster.code`** (e.g. `CHN`) — **not** Mongo ObjectId |
| Standing assignment FK | `StaffShiftAssignment.manageRosterId` = Manage Roster **ObjectId** |
| UI display (Employment / filters) | Show `name` (and optionally `code`); option `id` = **code** |
| Shift Assignment roster picker | Option `id` = Manage Roster **ObjectId** (FK) |
| Period IDs | Stay `SR-n` only — never reuse group codes |
| Consumers outside this pair (e.g. Payroll filters) | Same **code** convention; do not invent a parallel ObjectId-based key |

### Locked product decisions (Manage Rosters screen)

| Topic | Decision |
|-------|----------|
| Workspace pattern | **Master–detail**, same family as Designations / Staff Grade |
| Roster code (`CHN`) | Required unique uppercase key; HR-entered **or** Generate from name + department; **locked after create**; **not** `generateRecordCode('SR')` |
| Period codes (`SR-n`) | Stay owned by Roster & Shifts; never reused here |
| Department | **Departments** master via Combobox (`departmentId` = ObjectId); **many rosters per department** |
| Shifts per person per day | Required positive integer (≥ 1); means **full calendar day**; Roster & Shifts enforces on allocate / fill-copy / publish (**INT-R4**) — **not** on standing-assignment create |
| In-use lock | **Derived** (no DB flag): if any `StaffShiftAssignment.manageRosterId` **or** Staff `employment.roster` = code → **block update + delete** (UI + service). Legacy null-FK rows counted + backfilled on update/delete (**INT-H3**) |
| Actions | Cancel / Delete / Save at the **bottom of the detail form** |
| Summary cards | Assigned staff / linked dept / active standing assignments — counts live; click **Assigned staff** / **Active shifts** → CustomDialog inspect lists (R9/R10) |
| Assigned Staff tab | Second workspace tab: filter + register staff on a roster group by writing `Staff.employment.roster` = Manage Roster **code** (Employment form unchanged; INT-H1 lock + move confirm when changing groups) |
| Do **not** | Fold Manage Rosters into Roster & Shifts sidebar; do **not** add HR Admin “Manage Shifts” (templates stay `/shift-types`) |

See also: `ROSTER_SHIFTS_MANAGER_GUIDE.md` §1.1 / §2C; `STAFF_MANAGER_GUIDE.md` §7.

---



## 27. Manage Rosters domain model



### Prisma `ManageRoster`


| Field                     | Rule                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `code`                    | Unique short roster code (e.g. `CHN`); required; uppercase; suggestable from name+dept; locked on edit |
| `name`                    | Required unique display name (e.g. *CHANNEL*)                                              |
| `departmentId`            | `Department.id` `@db.ObjectId` + Prisma `@relation`; required; active dept; **many** groups per dept |
| `shiftsPerPersonPerDay`   | Integer ≥ 1                                                                                |
| `createdAt` / `updatedAt` | Audit timestamps                                                                           |
| `createdBy` / `updatedBy` | Auth User ObjectIds via `resolveAuthUsers`                                                 |


Derived (UI / queries — **not** stored on the model; no `inUse` DB flag):


| Display                 | Source |
| ----------------------- | ------ |
| Assigned staff count    | Count Staff where `employment.roster` matches `code` (R9 / INT-R6) |
| Linked department label | Resolve `departmentId` → name |
| Active shifts           | Count of **active** `StaffShiftAssignment` rows for this `manageRosterId` |
| In-use (lock)           | Any assignment FK **or** staff membership on code → block update/delete; null-FK membership matches counted + backfilled (**INT-H3**) |
| Assigned staff list     | Inspect dialog: staff + nested standing-assignment table (R10 / INT-R10) |
| Active shifts list      | Inspect dialog: active shift types rolled up with assignment rows (R10) |


---



## 28. Manage Rosters UI map ? master?detail

```
?? CommonManagerHeader ??????????????????????????????????????????????????????
? Manage Rosters                                                            ?
? Master list of hospital rosters ? one roster per team/ward, mapped to a   ?
? department.                                                               ?
?????????????????????????????????????????????????????????????????????????????

?? ~35% Rosters ???????????????  ?? ~65% Roster Details ?????????????????????
? Search                      ?  ? Name *              [ CHANNEL ]         ?
? ??????????????????????????? ?  ? Department *        [ Channel ? ]       ?
? ? ACCOUNTS · 10 staff     ? ?  ? Shifts / person / day * [ 3 ]           ?
? ? CHANNEL · 32 staff (sel)? ?  ? Roster code         [ CHN ]             ?
? ? ADMINISTRATION · 29 ?   ? ?  ? ? Active shifts ? ? Linked dept ? ?    ?
? ??????????????????????????? ?  ? [ Cancel ] [ Delete ]         [ Save ]  ?
?                             ?  ? Created by ? · Last updated ?           ?
???????????????????????????????  ???????????????????????????????????????????
```



### UX rules


| Rule          | Detail                                                              |
| ------------- | ------------------------------------------------------------------- |
| Selection     | Click list row ? load detail form                                   |
| Add           | Clears form, highlights detail, focuses name; no persist until Save |
| Department    | Combobox from Departments master (`departmentId` = ObjectId)        |
| Roster code   | Unique; uppercase; Generate from name+dept on create; locked on edit |
| Summary cards | Show sample/derived stats under the form fields                     |
| Save / Delete | Bottom of detail form (confirm on delete)                           |
| Form stack    | **Formik + Yup** client; **Zod** in service                         |




### File layout

```
apps/hrm/
  app/(dashboard)/(hr-admin)/manage-rosters/
    page.tsx
    manage-roster-workspace.tsx
    manage-roster-ui-context.tsx
    section-manage-roster-list.tsx
    section-manage-roster-detail.tsx
    section-staff-roster-filters.tsx
    section-staff-roster-register.tsx
    sheet-staff-roster-assign.tsx

  app/actions/hr-admin-actions/
    manage-roster.actions.ts

  services/hr-admin-services/
    manage-roster.service.ts

  lib/mappers/
    manage-roster-form.mapper.ts

  types/
    manage-roster.ts
```

---



## 29. Manage Rosters development phases

| Phase | Deliverable | Status |
|-------|-------------|--------|
| **R0 — Doc & types** | This guide; code vs `SR-n` clarity; UI types | **Done** |
| **R1 — UI shell** | Route, sidebar, breadcrumbs, workspace | **Done** |
| **R2 — Interactive detail form** | Search, Add highlight, department select, Save/Delete, summary cards, audit | **Done** |
| **R3 — Schema & service** | Prisma `ManageRoster`, Zod CRUD, unique name + unique code | **Done** |
| **R4 — Actions** | Permissions, activity log, revalidate | **Done** |
| **R5 — Wire CRUD** | Live list + mutations; sample data removed | **Done** |
| **R6 — Staff integration** | Staff Employment roster select from Manage Rosters; store **code**; remove `ROSTER_OPTIONS` placeholders for this field | **Done** (with Change Staff CS4) — see §32 INT-S3 |
| **R6b — Department on Manage Rosters** | `departmentId` options from Departments master (drop placeholder enum); Combobox; many per dept | **Done** |
| **R7 — Roster & Shifts integration** | Roster filters/options load Manage Roster **codes**; snapshots keep string = code; keep `SR-n` for periods only | **Done** — see §32 INT-R3 + Roster guide §1.1 |
| **R8 — Rule enforcement** | Enforce `shiftsPerPersonPerDay` on allocate / publish where product requires | **Done** — INT-R4 |
| **R9 — Summary counts** | Assigned staff count (match `employment.roster` → code); active standing assignment count | **Done** — INT-R6 (+ active assignment count) |
| **R10 — Inspect dialogs** | Click **Active shifts** / **# Assigned staff** → CustomDialog with staff/assignment tables (read-only) | **Done** — INT-R10 |

**R0–R10 (+ R6b) shipped** for Manage Rosters. Post-review **INT-H1–H9** done (§32). Do not reopen Manage Rosters CRUD unless product asks.

---



## 30. Manage Rosters testing checklist (manual)

- [ ] Register shows roster name + staff count
- [ ] Search filters by name or roster code
- [ ] Add highlights the detail panel and focuses the form
- [ ] Department renders as a Combobox from Departments master
- [ ] Roster code is editable on create, unique, uppercased; locked after create
- [ ] Duplicate name or code shows a field error
- [ ] Summary cards render under the fields with live assigned-staff / active-assignment counts
- [ ] Clicking **Assigned staff** / **Active shifts** opens read-only inspect dialogs
- [ ] Save / Cancel / Delete buttons appear at the bottom of the detail form
- [ ] Delete is disabled for new records
- [ ] Create / update / delete persist after refresh
- [ ] When staff membership **or** standing assignments reference the roster → update + delete blocked (derived in-use)
- [x] After **INT-H3**: legacy null-`manageRosterId` assignments still keep the roster locked when membership/code matches

---



## 31. Candidate HR Admin modules (catalog — module-wise)

Track candidates here until each module gets its own detailed section.  
**Planning rule:** no fixed priority queue. When starting a module, document it, then UI-first, then CRUD.  
**Do not add sidebar links until at least the UI shell ships.** Prefer master–detail under `(hr-admin)/`, one Auth resource per screen.

### Catalog (unordered)

| Module (working name) | Likely route | Likely resource | Notes |
|----------------------|--------------|-----------------|-------|
| **Paysheet Components** | `/paysheet-components` | `paysheet-components` | **Shipped** (PC0–PC4) — see section 36; PC5 deferred |
| **HRM Variable (EPF/ETF/PAYE)** | `/hrm-variables` | `hrm-variables` | **Shipped** (HV0–HV4) — see section 37; HV5 deferred |
| **Salary Cycle** | `/salary-cycles` | `salary-cycles` | **Shipped** (SC0–SC4) — see section 38; SC5 deferred |
| **Departments** | `/departments` | `departments` | Unblocks Manage Rosters / Staff / Roster filters |
| **Units / Wards** | `/units` (TBD) | `units` (TBD) | Confirm nested under Department vs separate |
| **Institutions** | `/institutions` (TBD) | `institutions` (TBD) | Staff Employment placeholder — options today in `types/institution.ts` |
| **Salary Structures** | `/salary-structures` | `payroll` | Phase 0 UI done — see **PAYROLL_MANAGER_GUIDE.md** |
| **Allowances** | `/allowances` | `payroll` | Phase 0 UI done — see **PAYROLL_MANAGER_GUIDE.md** |
| **Deductions** | `/deductions` | `payroll` | Phase 0 UI done — see **PAYROLL_MANAGER_GUIDE.md** |
| **Payslips** | `/payslips` | `payroll` | Phase 0 UI done — see **PAYROLL_MANAGER_GUIDE.md** |
| **Bank Transfer File** | `/bank-transfer-file` | `payroll` | Phase 0 UI done — see **PAYROLL_MANAGER_GUIDE.md** |
| **Salary History** | `/salary-history` | `payroll` | Phase 0 UI done — see **PAYROLL_MANAGER_GUIDE.md** |
| **Manage Shifts** | `/manage-shifts` (TBD) | `manage-shifts` (TBD) | Deferred — see section 34 |

> **Positions:** Prefer **Designations** as the job-title master unless product requires a separate Positions screen.  
> **Manage Shifts:** Do not start until product locks Option A/B/C in section 34.

### Placeholder sources to replace later

| Consumer | Placeholder file / pattern | Replace with |
|----------|----------------------------|--------------|
| Staff Employment | `types/staff-employment-options.ts` | Live masters when each module ships |
| Manage Rosters | Departments master (Combobox) | — (wired) |
| Roster & Shifts | Filter option loaders / snapshots | Departments, Units, Designations, Rosters, Grades |
| Assign Paysheet | Component options | Paysheet Components master (after CRUD) |

### Per-module checklist (copy when starting)

- [ ] Guide section drafted (product surface, domain, UI map, phases)
- [ ] Types + constants (no sample data required for UI-first)
- [ ] Route + sidebar + breadcrumbs + permission resource
- [ ] Master–detail Formik/Yup UI (actions at bottom of detail)
- [ ] Prisma model + Zod service + unique guards / codes
- [ ] Server actions (permissions, activity log, revalidate)
- [ ] Wire live CRUD
- [ ] Leave consumer integration for section 32 unless explicitly in-scope

---



## 32. Cross-manager integration backlog (deferred)

**Gate:** Prefer completing P1?P3 (or the subset product locks for this wave) before a broad integration pass. Holiday Calendar already feeds Public Holiday Shifts; other masters do not yet replace Staff/Roster placeholders.

### Staff Manager (`/staff` ? Employment tab)


| ID         | Work                                                                           | Depends on        | Status        |
| ---------- | ------------------------------------------------------------------------------ | ----------------- | ------------- |
| **INT-S1** | Designation select from `Designation` master (store id)                        | Designations      | **Done** (Staff Employment CS4 / D6) |
| **INT-S2** | Staff grade select from `StaffGrade` master                                    | Staff Grades      | **Done** (Staff Employment CS4 / G6) |
| **INT-S3** | Roster select from `ManageRoster` master — store business **code** (e.g. `CHN`); option `id` = code; remove static `ROSTER_OPTIONS` for this field | Manage Rosters | **Done** (R6 / CS4) — locked key = code |
| **INT-S4** | Department select from Departments master                                      | Departments       | **Done** (Staff Employment CS4) |
| **INT-S5** | Institution select from `types/institution` (shared Channeling-aligned list); full Institutions CRUD still backlog | `institution.ts` | **Done** (Employment uses shared options; CRUD master still backlog) |
| **INT-S6** | Remove obsolete placeholder exports from `staff-employment-options.ts` after payroll label resolvers use masters | INT-S1–S5 + payroll services | Partial — Institution/Category re-exports removed; dept/grade/designation/roster placeholders remain for payroll fallbacks |




### Roster & Shifts


| ID         | Work                                                                                                                                         | Depends on                   | Status              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------- |
| **INT-R1** | Designation filters / snapshots use Designation master                                                                                       | Designations                 | Deferred (D7)       |
| **INT-R2** | Staff grade filters use Staff Grade master                                                                                                   | Staff Grades                 | Deferred (G7)       |
| **INT-R3** | Roster filters/options use Manage Roster **codes** (`CHN`); stop building roster options only from distinct free-text; keep `SR-n` for period IDs only | Manage Rosters + prefer INT-S3 first | **Done (R7)** — Shift + Duty roster filters via `buildManageRosterFilterOptions` (legacy orphans dual-read) |
| **INT-R4** | Enforce Manage Roster `shiftsPerPersonPerDay` where scheduling rules apply                                                                   | Manage Rosters + INT-R3      | **Done (R8)**       |
| **INT-R5** | Department / Unit filters and snapshots from masters                                                                                         | Departments (P1), Units (P2) | Blocked             |
| **INT-R6** | Manage Rosters summary: assigned staff count (match `employment.roster` → code)                                                              | INT-S3                       | **Done (R9)**       |
| **INT-R7** | Manage Rosters summary: active standing assignment count on `manageRosterId` (not global ShiftType master)                                   | Manage Rosters FK            | **Done (R9)**       |
| **INT-R8** | Confirm Holiday Calendar ownership notes in Roster guide (stub language is outdated)                                                         | Holiday Calendar             | Docs follow-up      |
| **INT-R9** | If Manage Shifts ships: wire Roster & Shifts to one shift master (deprecate dual editors)                                                    | §34 Option A/B               | Not started / gated |
| **INT-R10** | Manage Rosters detail: CustomDialog inspect for assigned staff (+ assignment table) and active shifts                                     | INT-R6 / INT-R7              | **Done (R10)**      |

**Manage Rosters ↔ Roster & Shifts upcoming order (locked for planning):**

1. ~~**INT-S3 / R6** — Staff Employment stores `ManageRoster.code` (CS4).~~ **Done**
2. ~~**INT-R3 / R7** — Roster & Shifts filter loaders use Manage Roster codes (dual-read legacy).~~ **Done**
3. ~~**INT-R6 / R9** + **INT-R10 / R10** — summary counts + inspect dialogs.~~ **Done**
4. ~~**INT-H1–H7** — post-review hardening (below).~~ **Done**
5. ~~**INT-R4 / R8** — Enforce shifts-per-person-per-day on allocate / fill / publish.~~ **Done**
6. ~~**INT-L2** — Leave soft-warn + Continue on allocate / fill / publish.~~ **Done**
7. ~~**INT-H8–H9** — concurrency / staff delete guards.~~ **Done**

Do **not** merge sidebar groups. Do **not** change `ShiftRoster` period identity (`SR-n`). Details for Roster implementers: `ROSTER_SHIFTS_MANAGER_GUIDE.md` §1.1. Staff Employment: `STAFF_MANAGER_GUIDE.md` §7.

### Post-review hardening backlog (**INT-H***) — required after Oct 2026 review

UI behaviour for Employment / Change Staff / Manage Rosters / Shift Assignment is largely shipped. These close **server-side** and data-integrity gaps so rules cannot be bypassed via action calls.

| ID | Work | Owner surface | Priority | Status |
|----|------|---------------|----------|--------|
| **INT-H1** | Server-side Employment roster lock: reject changing `employment.roster` when any `StaffShiftAssignment` exists for that staff | Staff Employment (`updateStaffEmployment`) | **Must** | **Done** |
| **INT-H2** | Server-side roster membership assert on Shift Assignment create / bulk / update: staff `employment.roster` must equal resolved Manage Roster **code** | Shift Assignment service | **Must** | **Done** |
| **INT-H3** | Legacy null `manageRosterId`: backfill from employment roster code where possible; include null-FK / membership-linked rows in Manage Rosters **in-use** so update/delete cannot ignore them | Manage Rosters + data repair | **Must** | **Done** |
| **INT-H4** | Employment Institution / Working Department soft warn: server softWarnings + client ack (parity with Change Staff `acknowledgedWarnings`) | Staff Employment | Should | **Done** |
| **INT-H5** | Reject inactive shift types on Shift Assignment create/update | Shift Assignment | Should | **Done** |
| **INT-H6** | Case-insensitive roster-code matching for membership / counts / scope pickers | Staff + Roster + Manage Rosters | Should | **Done** |
| **INT-H7** | Overlap ignores `inactive` standing rows; `active` + `pending` still block | Shift Assignment | Should | **Done** |
| **INT-R4** | Enforce `shiftsPerPersonPerDay` on allocate / fill / publish (full calendar day); not on standing-assignment create | Roster calendars (R8) | Later | **Done** |
| **INT-L2** | Leave soft-warn + Continue on allocate / fill / publish when staff has leave that calendar day; not on standing Shift Assignment | Roster calendars + Leave | Later | **Done** |
| **INT-H8** | Overlap / in-use check-then-write races (unique constraint or tighter transactional pattern if Mongo allows) | Shift Assignment / Manage Rosters | Later | **Done** — overlap re-check immediately before create/update write (Mongo standalone cannot use interactive txn for range-unique) |
| **INT-H9** | Staff delete guards when standing assignments / allocations exist | Staff | Later | **Done** — service refuse + schema `onDelete: Restrict` on `StaffShiftAssignment` / `RosterAllocation` → Staff (Prisma-emulated on Mongo) |

**Checklist (copy into sprint):**

- [x] **INT-H1** — Employment roster lock in service
- [x] **INT-H2** — Shift Assignment membership assert in service
- [x] **INT-H3** — Legacy `manageRosterId` backfill + in-use coverage
- [x] **INT-H4** — Employment org-change soft-ack on server
- [x] **INT-H5** — Inactive shift type rejected on assignment write
- [x] **INT-H6** — Case-insensitive roster code lookups
- [x] **INT-H7** — Overlap ignores `inactive`; `active`/`pending` still block
- [x] **INT-R4 / R8** — Day-limit on allocate / publish
- [x] **INT-L2** — Leave soft-warn + Continue on allocate / fill / publish (not standing assignment)
- [x] **INT-H8** — Concurrent overlap / in-use races (pre-write overlap re-check)
- [x] **INT-H9** — Staff delete guards




### Leave / other


| ID         | Work                                                                    | Depends on                | Status   |
| ---------- | ----------------------------------------------------------------------- | ------------------------- | -------- |
| **INT-L1** | Leave day counting skips `HolidayCalendar` dates where product requires | Holiday Calendar          | Deferred |
| **INT-L2** | Roster calendar allocate / fill / publish: if staff has approved or pending leave on that **calendar day** → **soft warn + Continue** (not hard block). Do **not** apply to standing Shift Assignment create. | Roster & Shifts + Leave | **Done** |
| **INT-P1** | Payroll / PH allowance consumes holiday + salary masters                | Salary Cycle / Structures | Future   |




### Integration wave checklist

- [ ] Product confirms which §31 masters are in-scope for the wave
- [ ] Staff Employment options loaded from live list actions (not static arrays)
- [ ] Stored keys documented (code vs ObjectId) per field
- [ ] Roster filter option loaders updated
- [ ] Derived counts on Manage Rosters verified
- [ ] Placeholder constants deleted or reduced to non-master enums only
- [ ] Manual QA on Staff create/edit + one Roster filter screen

---



## 33. How to pick the next module

1. Choose the next HR Admin module from the **section 31 catalog** (or a new product ask).
2. Add/expand its guide section, then ship UI-first, then CRUD.
3. Keep **section 32** integration deferred until the related masters exist.
4. **Do not** start Manage Shifts unless section 34 Option A or B is locked.
5. Pick the next module from the **section 31 catalog** when ready. Paysheet Components CRUD is shipped; **PC5** (Assign Paysheet link) stays deferred.

---



## 34. Manage Shifts ? product decision (deferred)

Legacy / product mocks show **Manage Shifts** under HR Administration (roster dropdown ? list of templates ? detail with day type, leave hours, previous/next shift, flags).  
That screen is **not required for the current HRM system to function.**

### Current system (locked for now)


| Concern                                                                        | Owner today                                                                    |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Shift **templates** (name, start/end, duration, night/overnight/holiday flags) | **Roster & Shifts ? Shift Types** (`ShiftType`, `/shift-types`, codes `SHF-n`) |
| Roster **groups** (CHANNEL / `CHN`)                                            | **HR Admin ? Manage Rosters**                                                  |
| Putting templates on staff × dates                                             | Shift Roster, Duty, Amendments, Night/Overnight/PH (all use `shiftTypeId`)     |
| Standing staff ? shift rule                                                    | Shift Assignment                                                               |


Operational chain already works:

```
ShiftType  ?  StaffShiftAssignment / RosterAllocation  ?  grids & registers
ManageRoster (group) is separate; period codes remain SR-n on ShiftRoster
```



### Layer map (mock vs current)

```
HR Administration                         Roster & Shifts
?????????????????                         ????????????????
Manage Rosters (groups)                   Shift Types ? current template master
Manage Shifts (mock only) ??optional???   (or extended ShiftType)
Staff membership / employment             Shift Assignment
                                          Shift Roster / Duty / Amendments
                                          Night / Overnight / PH registers
```


| Layer                    | Owns                         | Example                            |
| ------------------------ | ---------------------------- | ---------------------------------- |
| Manage Rosters           | Roster *groups*              | ACCOUNTS / CHANNEL ? `CHN`         |
| Manage Shifts (if built) | Shift *templates per roster* | For ACCOUNTS: `8.30-5`, `DO`, `PH` |
| Shift Types (today)      | Hospital-wide templates      | `SHF-1` Day 08:00?16:00            |
| Roster & Shifts ops      | Staff × date allocations     | Cell uses a template id            |




### When HR Admin Manage Shifts *would* be justified

Ship (or replace Shift Types) only if product locks **all or most** of:

1. Templates are **scoped per roster group** (ACCOUNTS catalog ? CHANNEL catalog).
2. **HR** owns the catalog with a separate permission from `shift-roster` publish/allocate.
3. Fields beyond current `ShiftType`: day type (Normal / DO / PH), leave hour full/half, previous/next shift, First / Last / Half / Hide flags ? as **master data**.



### When *not* to add it

- One hospital-wide shift list is enough.
- Extra rules can wait, or can be added as fields on existing `ShiftType`.
- Avoid **two editors** for the same concept (Manage Shifts + `/shift-types`).

**Default decision:** skip Manage Shifts in the HR Admin build wave; keep **Shift Types**; prefer **P1 Departments** next.

### If product later chooses to proceed ? options (pick one)


| Option                         | Approach                                                       | Roster & Shifts impact                                                                                     |
| ------------------------------ | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **A. Extend** `ShiftType`      | Add optional roster link + mock fields; keep `shiftTypeId` FKs | Light: option loaders may filter by roster; `/shift-types` may stay or become thinner                      |
| **B. New Manage Shifts model** | New collection under HR Admin; migrate FKs                     | Heavier: Assignment / Duty / Shift Roster / Amendments / Night / Overnight / PH option sources + migration |
| **C. Two masters**             | Both screens write templates                                   | **Avoid** ? drift risk                                                                                     |


Prefer **A or B, never C**.

### Roster & Shifts follow-up *only if* A or B ships


| Area                       | Change                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------- |
| **Shift Types**            | Largest: deprecate CRUD, read-only, or redirect to HR Admin (if B); or extend form (if A)   |
| **Shift Assignment**       | Shift options scoped to staff?s roster group when roster-scoped catalogs exist              |
| **Shift Roster / Duty**    | Allocate / filter options from the same master; validate template allowed for period roster |
| **Amendments**             | Amended shift must be in the allowed catalog                                                |
| **Night / Overnight / PH** | Map day-type / flags to existing night/overnight rules and Holiday Handling (`holidayMode`; `holidayEligible` only when the shift observes holidays) |
| **Shared helper**          | e.g. `getShiftOptionsForRoster(rosterCode)` for all consumers                               |
| **Delete guard**           | Block delete when allocations/assignments reference the template                            |
| **Docs / sidebar**         | One shift-master story in both guides                                                       |


**Until then:** no Roster & Shifts refactor is required for Manage Shifts; continue using global `ShiftType`.

### Mock field cheat-sheet (for a future spec)


| Mock field                    | Role                                | Today on `ShiftType`?                                      |
| ----------------------------- | ----------------------------------- | ---------------------------------------------------------- |
| Roster filter                 | Scope catalog to Manage Rosters row | No (global)                                                |
| Name / start / end / duration | Timing                              | Yes (similar)                                              |
| Day type                      | Normal / DO / PH-style              | Partial (Holiday Handling `holidayMode`; `holidayEligible` only when Observes; not a DO/PH day type) |
| Leave hour full / half        | Leave calculations                  | No                                                         |
| Previous / next shift         | Rotation chain                      | No                                                         |
| First / Last / Half / Hide    | Sequencing + UI visibility          | No                                                         |
| Night / Overnight flags       | Registers                           | Yes (`isNightShift`, `isOvernight`)                        |


---

## 35. Staff Specialities

| Route | Resource | Role |
| ----- | -------- | ---- |
| `/staff-specialities` | `staff-specialities` | Master list + detail editor for HR staff specialities |

**Separate from Channeling doctor specialities.** HRM-only; examples: *Cardiac Nursing*.

### Fields

| Field | Rule |
| ----- | ---- |
| `code` | Auto `SSP-n` |
| `name` | Unique required |
| `categoryId` | `clinical` / `nursing` / `admin` |
| `description` | Optional |
| `status` | `0` Inactive / `1` Active |
| `sortOrder` | Integer >= 0 (list + Staff select order) |

### Staff integration

Staff General stores `hrDetails.specialityIds: string[]` (master ObjectIds). Multi-select via `CustomMultiSelect`. Options load with `staff` view permission; inactive specialities still appear when already selected on a staff record. Delete blocked while any staff references the id.

---


## 36. Paysheet Components

| Route | Resource | Role |
|-------|----------|------|
| `/paysheet-components` | `paysheet-components` | Master list + detail for system and custom paysheet components |

**Permission:** dedicated Auth User Group resource `paysheet-components` (display name **Paysheet Components**).  
Keep separate from Payroll `payroll` (Assign Paysheet / generation).

**Activity keys:**

| Action | Key |
|--------|-----|
| Page visit | `paysheet-components.visited` |
| Create | `paysheet-components.created` |
| Update | `paysheet-components.updated` |
| Delete | `paysheet-components.deleted` |

### Locked product decisions

| Topic | Decision |
|-------|----------|
| Surface | **One route**, **two tabs**: System based / Custom — same form |
| Who creates | HR creates rows on **both** tabs |
| Layout | Master–detail; Cancel / Delete / Save at **bottom of detail** |
| Code | Auto `PSC-n` (UI shows Auto until CRUD) |
| Order no | Free integer; **unique per tab** (`kind`) |
| Types | Constants in `types/paysheet-component.ts`; store `typeId` |
| Included for | Constants in same file; store `includedForIds: string[]` |
| Percentage | Field shown when `typeId === percentage_allowance` |
| Sample data | **None** for UI-first |
| Downstream | Do **not** link Assign Paysheet / Salary Structures until this module CRUD is done |

### Constants (store ids)

**Kinds:** `system` | `custom`

**Types:** `basic_salary`, `fixed_allowance`, `percentage_allowance`, `fixed_deduction`, `loan`, `advance`, `ot`

**Included for:** `epf`, `etf`, `pay_tax`, `ot`, `no_pay`, `ph`, `allowances_ph_day_off`

### Domain (planned Prisma)

| Field | Rule |
|-------|------|
| `code` | Unique auto `PSC-n` |
| `name` | Required |
| `kind` | `system` \| `custom` |
| `typeId` | One of type constants |
| `orderNo` | Int; unique with `kind` |
| `percentage` | Nullable; required when percentage allowance |
| `includedForIds` | String array of included-for ids |
| Audit | `createdAt` / `updatedAt` / `createdBy` / `updatedBy` |

### UI map

```
CommonManagerHeader: Paysheet Components
Tabs: [ System based ] [ Custom ]

┌─ Components ──────────┐  ┌─ Component Detail ─────────────────────┐
│ Search                │  │ Name *                                 │
│ list (name, type,     │  │ Code (auto)     Order No *             │
│  order, code)         │  │ Component Type *   Percentage %?       │
│ [ + Add ]             │  │ Included for (toggle cards)            │
└───────────────────────┘  │ [ Cancel ] [ Delete ]        [ Save ]  │
                           │ Created by … · Last updated …          │
                           └────────────────────────────────────────┘
```

### File layout

```
apps/hrm/
  app/(dashboard)/(hr-admin)/paysheet-components/
    page.tsx
    paysheet-component-workspace.tsx
    paysheet-component-ui-context.tsx
    section-paysheet-component-list.tsx
    section-paysheet-component-detail.tsx
  types/paysheet-component.ts
  # later:
  app/actions/hr-admin-actions/paysheet-component.actions.ts
  services/hr-admin-services/paysheet-component.service.ts
  lib/mappers/paysheet-component-form.mapper.ts
```

### Development phases

| Phase | Deliverable | Status |
|-------|-------------|--------|
| **PC0 — Doc & types & UI shell** | Guide; constants; empty master–detail + tabs; nav/permissions | **Done** |
| **PC1 — Interactive polish** | Validation, % field, included-for toggles, order uniqueness (UI) | **Done** |
| **PC2 — Schema & service** | Prisma model, Zod CRUD, `PSC-n`, unique `(kind, orderNo)` | **Done** |
| **PC3 — Actions** | Permissions, activity log, revalidate | **Done** |
| **PC4 — Wire CRUD** | Live list + mutations; local preview removed | **Done** |
| **PC5 — Payroll consumer (deferred)** | Assign Paysheet options from this master | Later — see **PAYROLL_MANAGER_GUIDE.md** Wave 0 / M4 |

### Testing checklist (manual)

- [ ] Route `/paysheet-components` loads live data
- [ ] Tabs switch System / Custom and filter the list
- [ ] Add highlights detail and focuses name
- [ ] Component type select shows all seven constants
- [ ] Percentage field appears only for percentage allowance
- [ ] Included-for toggles select/deselect; ids persist after refresh
- [ ] Cancel / Delete / Save at bottom of detail
- [ ] Delete disabled for new records
- [ ] Duplicate order no on same tab shows a field error
- [ ] Create / update / delete persist after refresh

---

## 37. HRM Variable (EPF / ETF / PAYE)

Statutory contribution rates and progressive PAYE tax slabs used by payroll calculation.

| Item | Decision |
|------|----------|
| Route | `/hrm-variables` |
| Resource | `hrm-variables` (display: **HRM Variable (EPF/ETF/PAYE)**) |
| Layout | Summary cards + Statutory Rates form + PAYE slabs table (not master–detail list) |
| Rates | Singleton: EPF employee/company, ETF employee/company (0–100%) |
| PAYE slabs | Rows: `fromSalary`, `toSalary` (null = ∞), `taxRate`; no overlaps; at most one open-ended top slab |
| Sample data | **None** — empty rates / empty slabs until first save |
| Downstream | Do **not** wire Salary Processing / payslip math until HV5 |

### Domain (Prisma)

| Entity | Fields |
|--------|--------|
| `HrmVariable` (singleton `key=default`) | `epfEmployee`, `epfCompany`, `etfEmployee`, `etfCompany`; audit |
| `HrmPayeSlab` | `hrmVariableId`, `fromSalary`, `toSalary` (nullable), `taxRate`, `sortOrder`; audit |

### UI map

```
CommonManagerHeader: Manage HRM Variable

[ EPF Emp ] [ EPF Co ] [ ETF Emp ] [ ETF Co ]   ← summary cards

┌─ Statutory Rates ─────┐  ┌─ PAYE Tax Slabs ──────────────────────┐
│ EPF / ETF % fields    │  │ [ + Add Slab ]                         │
│ [ Save ]              │  │ From / To / Rate (%) → [ + Add ]       │
│ Created / Updated     │  │ Table: From | To | Rate | Delete       │
└───────────────────────┘  └────────────────────────────────────────┘
```

### File layout

```
apps/hrm/
  app/(dashboard)/(hr-admin)/hrm-variables/
    page.tsx
    hrm-variable-workspace.tsx
    hrm-variable-ui-context.tsx
    section-hrm-variable-summary.tsx
    section-statutory-rates.tsx
    section-paye-slabs.tsx
  types/hrm-variable.ts
  app/actions/hr-admin-actions/hrm-variable.actions.ts
  services/hr-admin-services/hrm-variable.service.ts
  lib/mappers/hrm-variable-form.mapper.ts
```

### Development phases

| Phase | Deliverable | Status |
|-------|-------------|--------|
| **HV0 — Doc & types & UI shell** | Guide; types; empty rates/slabs UI; nav/permissions | **Done** |
| **HV1 — Interactive polish** | Yup validation, overlap checks, summary sync (local) | **Done** |
| **HV2 — Schema & service** | Prisma singleton + slabs, Zod CRUD | **Done** |
| **HV3 — Actions** | Permissions, activity log, revalidate | **Done** |
| **HV4 — Wire CRUD** | Persist rates + slabs | **Done** |
| **HV5 — Payroll consumer (deferred)** | Salary Processing / payslips read live rates & slabs | Later — see **PAYROLL_MANAGER_GUIDE.md** Wave 0 / M9 |

### Testing checklist (manual)

- [ ] Route `/hrm-variables` loads persisted rates and slabs (or empty)
- [ ] Summary cards update after Save rates
- [ ] Statutory Save persists after refresh
- [ ] Add Slab validates range / overlap / single ∞ and persists
- [ ] Delete removes a slab and persists
- [ ] Auth User Group can grant `hrm-variables` (view / add / edit / delete)

---

## 38. Salary Cycle

Per-institution payroll period windows (salary, advance, OT, day-off / PH).

| Item | Decision |
|------|----------|
| Route | `/salary-cycles` |
| Resource | `salary-cycles` (display: **Salary Cycle**) |
| Scope | Per `institutionId` from `types/institution.ts` (`INSTITUTION_LIST`) |
| Unique key | `(institutionId, salaryFromDate, salaryToDate)` — no overlapping salary windows per institution |
| Layout | Institution selector + master–detail list + detail form |
| List actions | Add Cycle · Delete (alert-dialog) · Fill |
| Detail | Save + `ExportWrapper` (Excel / PDF / Print) |
| Sample data | **None** |
| Downstream | Salary Generation / Overnight still use synthetic months until SC5 |

### Windows

| Window | Fields | Required |
|--------|--------|----------|
| Salary | from / to (date) | Yes |
| Advance | from / to (date) | No |
| OT | from / to (datetime at CRUD; date picker in UI shell) | No |
| Day-off / PH | from / to (datetime at CRUD; date picker in UI shell) | No |

**Fill** (from salary-from month): advance 1st–20th; OT & Day-off/PH = 15th previous month 00:00 → 14th of salary month 23:59.

### Domain (Prisma)

| Field | Rule |
|-------|------|
| `institutionId` | Int (0–3) |
| `salaryFromDate` / `salaryToDate` | Required DateTime (normalized start/end of day) |
| `advanceFromDate` / `advanceToDate` | Optional |
| `otFromDate` / `otToDate` | Optional |
| `dayOffFromDate` / `dayOffToDate` | Optional |
| Unique | `(institutionId, salaryFromDate, salaryToDate)` + app-level overlap check |
| Audit | `createdAt` / `updatedAt` / `createdBy` / `updatedBy` |

### UI map

```
CommonManagerHeader: Manage Salary Cycle
[ Institution selector ]

┌─ Salary Cycles ─────┐  ┌─ Detail ─────────────────────────────────┐
│ Search              │  │ Institution · Cycle label · month banner │
│ list of ranges      │  │ Salary / Advance / OT / Day-off windows  │
│ [+ Add] [Delete]    │  │ [ Fill ] [ Save ] [ ExportWrapper ]      │
│ [ Fill ]            │  │ Created / Updated                        │
└─────────────────────┘  └──────────────────────────────────────────┘
```

### File layout

```
apps/hrm/
  app/(dashboard)/(hr-admin)/salary-cycles/
    page.tsx
    salary-cycle-workspace.tsx
    salary-cycle-ui-context.tsx
    section-salary-cycle-list.tsx
    section-salary-cycle-detail.tsx
  types/salary-cycle.ts
  app/actions/hr-admin-actions/salary-cycle.actions.ts
  services/hr-admin-services/salary-cycle.service.ts
  lib/mappers/salary-cycle-form.mapper.ts
```

### Development phases

| Phase | Deliverable | Status |
|-------|-------------|--------|
| **SC0 — Doc & types & UI shell** | Guide; types; empty master–detail; institution selector; nav | **Done** |
| **SC1 — Interactive polish** | Yup, Fill, overlap check, delete alert, ExportWrapper | **Done** |
| **SC2 — Schema & service** | Prisma + Zod CRUD | **Done** |
| **SC3 — Actions** | Permissions, activity log, revalidate | **Done** |
| **SC4 — Wire CRUD** | Live list + mutations | **Done** |
| **SC5 — Consumers (deferred)** | Salary Generation / Roster overnight options from this master | Later — see **PAYROLL_MANAGER_GUIDE.md** Wave 0 / M8 |

### Testing checklist (manual)

- [ ] Route `/salary-cycles` loads persisted cycles (or empty)
- [ ] Institution selector filters the list
- [ ] Add Cycle + Save persists after refresh
- [ ] Fill derives advance / OT / day-off from salary-from month
- [ ] Overlapping salary window is rejected by the service
- [ ] Delete shows alert-dialog then removes and persists
- [ ] ExportWrapper Excel / PDF / Print available after save
- [ ] Auth User Group can grant `salary-cycles`

---

---

## 39. Change Staff — product surface (Phase 0)

| Route | Resource key | Role |
|-------|--------------|------|
| `/change-staff` | `change-staff` | Effective-dated employment attribute changes + history grids |

**Permission:** dedicated Auth User Group resource `change-staff` (display name **Change Staff**).

### Locked product decisions

| Topic | Decision |
|-------|----------|
| Build order | Change Staff first; Staff Employment tab syncs later |
| History store (CRUD) | One collection keyed by `field` (dept / status / category / grade / designation / basic); UI shows six grids |
| Staff Basic | Numeric employment attribute with history; does **not** auto-edit PaysheetAssignment / SalaryStructure in v1 |
| Roster | **Not** on Change Staff — membership on Employment (Manage Roster **code**); day duties stay in Roster & Shifts |
| Cascade | Active From versions employment only; no silent rewrite of roster cells, standing assignments, or paysheet rows |
| Working department | Remains **editable**; soft-warn when standing `StaffShiftAssignment` rows exist (inline + CS3 Cancel/Continue); assignments are not moved |
| CS3 dialogs | **Hard block / notes:** HRM `InfoAlertDialog` (OK only). **Soft confirm:** `CustomAlertDialog` (Cancel + Continue) |
| Options | **Combobox** masters: Department, Designation, Staff Grade; **CustomSelect** consts: Employee Status, Staff Category |
| Staff picker | Live active Staff (`getChangeStaffMembers`) |
| CS4 Employment | Same snapshot fields + **basic** + roster code; Employment does **not** write `StaffEmploymentChange` history |
| Employment roster vs dept | Roster Combobox filtered by working department until locked by assignments; soft-warn (Cancel/Continue) if a mismatched orphan roster is saved; dept change does not clear a locked roster |

### File layout (Phase 0)

```
apps/hrm/
  app/(dashboard)/(hr-admin)/change-staff/
    page.tsx
    change-staff-workspace.tsx
    change-staff-ui-context.tsx
    section-change-staff-form.tsx
    section-change-staff-history.tsx
  types/change-staff.ts
  app/actions/hr-admin-actions/change-staff.actions.ts
  services/hr-admin-services/change-staff.service.ts
  components/common/info-alert-dialog.tsx   # OK-only hard-block / notes dialog
```

### Development phases

| Phase | Deliverable | Status |
|-------|-------------|--------|
| **CS0 — UI shell** | Route, nav, permission resource, Formik form, six history grids | **Done** |
| **CS1a — Schema** | Prisma `StaffEmploymentChange` + `StaffEmploymentInfo.basic` (under HR Admin in schema) | **Done** |
| **CS1b — Service** | Zod + close prior segment / open new from Active From; update current employment snapshot | **Done** |
| **CS2 — Actions + live staff** | Staff picker; master Combobox options; persist; activity log | **Done** |
| **CS3 — Guards** | Posted payroll hard block (`InfoAlertDialog`); cascade + roster/dept soft warns (`CustomAlertDialog`) | **Done** |
| **CS4 — Employment sync** | Staff Employment tab: same snapshot + **basic**; dept/designation/grade Combobox masters; **Working Department filtered by Institution**; roster = Manage Roster code (INT-S3); Employment saves snapshot only (no history rows) | **Done** |

### CS3 guard rules

| Guard | Severity | UI |
|-------|----------|----|
| Active From inside a `processed` / `on_hold` / `paid` payroll run that includes the staff | **Hard block** | `InfoAlertDialog` — OK only; change is refused |
| Dept / grade / designation / basic change | Soft note | Remind: roster membership & paysheet rows are not auto-updated |
| Working department change while staff has standing `StaffShiftAssignment` rows | Soft warn | Inline amber note + Cancel + Continue (`CustomAlertDialog`); assignments are not moved |
| New working dept ≠ Manage Roster dept for staff’s employment.roster (when roster resolves to ManageRoster) | Soft warn | Same Cancel + Continue dialog |

Server re-checks hard blocks on apply; soft warns require `acknowledgedWarnings: true` after Continue.

### Testing checklist (manual)

- [ ] Grant `change-staff` (view + edit) on Auth User Group; sidebar link appears
- [ ] Route `/change-staff` loads active staff; dept/designation/grade Comboboxes from masters
- [ ] Status / category use CustomSelect consts
- [ ] Changing staff reloads detail + history from DB
- [ ] Change with Active From closes prior open row and inserts new history; updates employment snapshot
- [ ] Reset restores current snapshot; success toast is `variant: 'success'`
- [ ] Active From in posted payroll for that staff → OK-only block dialog (`InfoAlertDialog`); no save
- [ ] Structural change → Cancel/Continue soft dialog; Continue persists; Cancel leaves form
- [ ] Working department change with standing shift assignments → inline amber note + soft warn in confirm dialog; Continue persists without moving assignments
- [ ] Staff Employment tab: dept / designation / grade Combobox from masters; roster from Manage Rosters codes
- [ ] Staff Basic on Employment reads/writes same snapshot as Change Staff; Employment save does **not** add history rows
- [ ] Changing roster on Employment stores uppercase Manage Roster **code**
- [ ] Employment: roster read-only when standing assignments exist; standing-assignments panel visible; Default Shift not edited
- [x] After **INT-H1**: Employment service rejects roster change while assignments exist

---

*Last updated: Nov 2026 — INT-H1–H9 / INT-R4 / INT-L2 done.*
