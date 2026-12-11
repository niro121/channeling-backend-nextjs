# Roster & Shifts Manager — Development Guide

Guidance for building roster and shift features in `apps/hrm`.
Use with `HRM_DEVELOPMENT_GUIDELINES.md` (layered architecture) and `PERMISSION_FLOW.md` (Auth User Group grants).
Leave / Overtime are the process references — see `LEAVE_MANAGER_GUIDE.md` and `OVERTIME_MANAGER_GUIDE.md`.

**Status:** All eight Roster & Shifts screens are operational. Phase 0 UI maps below are **historical layout specs** — prefer §1.1, §5 domain table, §10, and **§11** for current behaviour.  
**Domain (Phase 1 map):** locked in this doc (17 Aug 2026); uniqueness refined to **staff × date × shiftType** + time-overlap (see locked domain + §5).  
**D1:** Six collections in `schema.prisma` + `types/roster.ts`; `prisma db push` applied locally.  
**D6:** Shift Roster workflow is live on `/shift-roster` (publish, Fill from Assignments, Copy from previous period with preview, Clear drafts for this range, autosaved drafts guarded on published dates).  
**D7:** Duty Roster **complete** on `/duty-roster` (same `RosterAllocation` store; standing / ad-hoc assign, place FKs, swap / replace / attendance; List/Days/Weeks/Months; leave + weekly-off soft warn; write lock on published cell **or** period via `writeLocked`).  
**D8:** Roster Amendments is live on `/roster-amendments` (CRUD; Approve applies to published cells; Reject leaves roster unchanged).  
**D9:** Night Shifts is live on `/night-shifts` (derived from `RosterAllocation` where `ShiftType.isNightShift`; consecutive nights computed; Add refuses same staff+date+**shiftType**).  
**D10:** Overnight Shifts is live on `/overnight-shifts` (derived from `RosterAllocation` where `ShiftType.isOvernight`; day-split hours stored; Recalculate Splits rewrites fields; Add refuses same staff+date+shiftType; conflict strip + leave/weekly-off soft warn like Night).  
**Build path:** UI first (done), then **Types/Zod → Service → Actions → wire UI**. Vertical slices, one collection or read/write path at a time.  
Pages must not call Prisma. No business rules in components. Remaining work is module-wise in **§11** (Shift Roster Phase F leftovers; Fixed Roster / E2 deferred).

**Locked product decisions (Roster & Shifts group):**
- Sidebar group: **Roster & Shifts**
- **One permission resource** `shift-roster` for the whole group (`/roster-shifts` Guide, `/shift-roster`, `/shift-types`, `/shift-assignment`, `/duty-roster`, `/roster-amendments`, `/night-shifts`, `/overnight-shifts`, `/public-holiday-shifts`, …)
- In-app **Guide** at `/roster-shifts` (same pattern as `/attendance`, `/payroll`) — module order, responsibilities, process
- Shift Types codes: **`SHF-n`** via `generateRecordCode` (not fixed `D`/`E`/`N` system IDs) — auto on create/duplicate
- Shift Types Add / Edit / Duplicate / History: **right-side Sheets** on `/shift-types` (no separate add/edit routes)
- Shift Types: Total Working Hours **auto** from start / end / break; History sheet **Cancel only**
- Shift Types Duplicate: toolbar requires **exactly one** selected row (else toast)
- Shift Types rules: Night / Overnight are explicit boolean switches (not derived from a category label). **Holiday Handling** is required: *Observes holidays* (Public Holiday Eligible applies only then) or *Works through holidays* (eligible is forced off). The register shows Observes (rose) and Works through (sky) as badges
- Shift Types **Bulk Activate** stays disabled until the selection includes at least one inactive row
- Shift Types **in-use lock** (any assignment, allocation or amendment points at the type — same set as the delete guard): start time, end time, break duration, overnight, night shift, holiday handling and holiday eligibility are disabled on edit and rejected by the service. Name, chip label, status and the three attendance thresholds stay editable. To change a locked field, duplicate the type and deactivate the old one. Grace, late threshold and early exit stay editable with a warning: the next attendance recompute uses the new cut-offs, so existing days may be re-classified. Late threshold must be 0 or at least the grace period (0 = no Late (Major) tier)
- Shift Assignment: **`CommonDataTable`** register; Assign / Bulk / Edit / History sheets; no header Save / Remove Assignment
- Shift Assignment Bulk Assign: requires **≥1** selected row; History timeline + **Cancel only** (same as Shift Types)
- Shift Assignment / Duty Roster / Roster Amendments / Night Shifts / Overnight Shifts / Public Holiday Shifts sidebar: **leave expanded** (register pages, not focus calendar)
- Duty Roster: Daily list plus Weekly (Sun–Sat) / Monthly date-range lists; Print/PDF/Excel on table only
- Duty Roster status: Draft / Published / Amended (follows allocation / period); History Cancel-only timeline
- Roster Amendments: **`CommonDataTable`**; header New / Approve / Reject; table-only Print/PDF/Excel
- Roster Amendments Approve / Reject: **≥1** selected row; skip already Approved/Rejected
- Roster Amendments status: Draft / Pending Approval / Approved / Rejected; History Cancel-only timeline
- Night Shifts: **`CommonDataTable`**; header Add only; table-only Print/PDF/Excel; consecutive nights **> 3** red badge
- Night Shifts status: **Draft / Published / Amended** (allocation status — no separate approval workflow)
- Night Shifts Overnight / Public Holiday: sibling routes, not tabs on this page
- Overnight Shifts: **`CommonDataTable`**; header Add + Recalculate Splits (live); table-only Print/PDF/Excel
- Overnight Shifts: Auto Split at midnight (hours display for this register only — payroll holiday pay does not split at midnight; see `RUHUNU_HOSPITAL_TIMEFRAME.md` Option A); attendance allocation Start/End date; Status includes Amended
- Public Holiday Shifts: **`CommonDataTable`**; header Add + Bulk Assign Holiday Duty (≥1 selected); toolbar **Bulk Delete** (delete permission; published/amended skipped → Amendments); table-only Print/PDF/Excel
- Public Holiday Shifts: Holiday → Type + Duty Date; Shift → Worked Hours; Staff Combobox; duty place = working-dept switch + Duty Department / optional Location → Zone / Unit–Room cascade (Duty-parity, own FKs; Location UI-only)
- Public Holiday Shifts: conflict strip (same shift type / day limit hard-block; other duties info); leave soft-warn Continue via `acknowledgedWarnings`
- Public Holiday Shifts: Pay Rate badges 1.50x / 2.00x / 2.50x; Lieu Leave Yes/No; Send to Payroll on form only; filter Status uses Selector
- Public Holiday Shifts status: **Pending Approval** (default) / **Approved** / **Rejected** (user-selectable); **Published** / **Amended** system-only (Publish Roster / Amendment Approve). No Draft. Publish blocks while any PH duty on the period is still Pending. Fill / Auto Assign **skips** Holiday Calendar dates. Shift Roster grid includes staff with duties even without a standing assignment; PH chips use a distinct rose style
- Shift Roster sample week: **current calendar week** (Sun–Sat)
- Shift Roster **Staff details** toggle (grid toolbar): shows or hides the Department / Unit / Designation columns; remembered per browser; default on in Weekly view and off in Monthly; also applies to Print, Excel and PDF
- `/shift-roster` auto-collapses the desktop sidebar (Channeling focus-page pattern)
- Shift Types register: **`CommonDataTable`** (flat CRUD). Roster grid stays module-specific.
- **Phase 0 layouts accepted for dynamic work** — do not reopen screen structure; minor style / component polish is allowed

**Locked domain (dynamic — 17 Aug 2026):**
- **One allocation store:** Shift Roster (week grid) and Duty Roster (daily list) are two views of `RosterAllocation` (staff × calendar date). Do not persist Duty as a second copy.
- **Shift Assignment** is its own collection (`StaffShiftAssignment`) — standing rule / rotation over a date range. It feeds Fill / Auto Assign; it is not a calendar cell.
- Duty-only facts (location, supervisor, attendance, comments) live **on the allocation**.
- After **Publish**, cells are immutable except via **Roster Amendments** (apply on Approve). Draft periods stay editable.
- **Statuses:** period header Draft → Published; each cell follows the period, **Amended** after an approved amendment; Assignment Active / Pending / Inactive; Night / Overnight / Holiday **do not** get a second independent workflow — they show the allocation (and payroll flags).
- Night / Overnight / Holiday are **registers of allocations** (shift-type flags or holiday date). **Add** creates a `RosterAllocation` when the same staff + date + **shift type** is free (multi-shift day OK up to INT-R4; same type / time overlap blocked). Status pills follow the allocation / period — **not** a second approval engine.
- Holiday dates: owned by **HR Administration** (`HolidayCalendar` CRUD on `/holiday-calendar`). Public Holiday Shifts **reads** that master. **Manage Rosters** filter/codes (**INT-R3 / R7**) and Staff Employment roster codes (**INT-S3**) are **done** — see **§1.1**. Other masters (department, unit, designation, grade) remain on the HR Admin integration backlog.
- **Grant Lieu Leave:** when the duty is Approved / published / amended, Roster syncs a `LieuLeaveGrant` and credits **+1** to the single Leave Types **Lieu** bank (`isLieuLeave`, must be published; **calendar year of the duty date** = 1 Jan–31 Dec Asia/Colombo). PH form shows a **preview card** (period + balance + after +1) when the switch is on. Un-flag / ineligible status / delete reverses unused grants. This is **not** Annual leave and **not** a leave application. **Send to Payroll** remains a flag only (no payroll engine in v1).
- Duty attendance: store Present / Late / Absent. RFID / finger-scan engine is in `STAFF_ATTENDANCE_ARCHITECTURE.md`. HR confirms sync from **Daily Attendance → Confirm to Duty Roster** (never auto from punches).
- Overnight: **store** Day 1 / Day 2 / Total hours + attendance allocation date; service still computes from start/end.
- **Uniqueness (allocations):** Prisma `@@unique([staffId, date, shiftTypeId])` — multiple different shift types on the same day are allowed up to Manage Rosters `shiftsPerPersonPerDay` (**INT-R4**); same shift type on the same day is blocked; overlapping duty time windows are also rejected. Standing Shift Assignment uniqueness is separate (same staff + same shift type + overlapping effective dates among active/pending).
- **Time policy (27 Nov 2026, Phase 2 built):** see `RUHUNU_HOSPITAL_TIMEFRAME.md`. The roster day starts at 07:00 (code default). A duty belongs to the day it starts on and must fit inside that 07:00 → 07:00 window. Overlap is checked across dates (start inclusive, end exclusive). INT-R4 counts that roster day. Leave and weekly-off warnings use the roster day. Minimum rest is off. Leave balances still deduct one per calendar leave day, counted on Asia/Colombo dates. Once a shift type is used by an assignment, allocation or amendment, start time, end time, break, overnight, night shift and holiday handling are locked (same rule family as delete); create a new shift type and deactivate the old one to change them. Grace, late threshold and early exit stay editable and apply on the next attendance recompute.
- Permissions: keep **one** `shift-roster` resource. `edit` = allocate / swap. `add` = Fill from Assignments and Copy from previous period. `delete` = Clear drafts for this range. `add` or `edit` = publish and amendment approve. View-only cannot publish.
- **Defer / upcoming:** OT Process Staff Shift roster **read** (after Overtime); Auto Assign E2/E3 (when product asks); **Manage Shifts** HR Admin screen (not required — keep Shift Types; §34). Create Fixed Roster (the separate header wizard) was removed; **Fill from Assignments** covers that fill.

---

## 1. Product surfaces

| Route | Resource key | Role |
|-------|----------------|------|
| `/roster-shifts` | `shift-roster` | In-app **Guide** (module order, responsibilities, end-to-end process) — same pattern as `/attendance`, `/payroll` |
| `/shift-roster` | `shift-roster` | Week/month grid **view** of allocations (plan, draft, publish, copy) |
| `/shift-types` | `shift-roster` | **Current** hospital-wide shift template master (`ShiftType`, `SHF-n`) — used by Assignment, Duty, Shift Roster, Night/Overnight/PH |
| `/shift-assignment` | `shift-roster` | Standing staff ↔ shift / rotation **rule** — own collection; feeds Fill / Auto Assign |
| `/duty-roster` | `shift-roster` | Daily **view** of the same allocations (assign, swap, replace, attendance) |
| `/roster-amendments` | `shift-roster` | Overlay on **published** allocations; apply on Approve |
| `/night-shifts` | `shift-roster` | Register: allocations whose shift type is night (hours, consecutive-night alerts) |
| `/overnight-shifts` | `shift-roster` | Register: allocations whose shift type is overnight (stored midnight split) |
| `/public-holiday-shifts` | `shift-roster` | Register: allocations on `HolidayCalendar` dates (pay rate, lieu, payroll flags). Shift dropdown = active Shift Types with **`holidayEligible`** (create/bulk require it; edit may keep a legacy non-eligible current shift) |

**Permission:** one Auth User Group grant — resource id `shift-roster`, display name **Roster & Shifts** — covers every route in this group (same pattern as OT → `overtime-requests`).

Sidebar: **Roster & Shifts** collapsible → **Guide** (first), Shift Roster, Shift Types, Shift Assignment, Duty Roster, Roster Amendments, Night Shifts, Overnight Shifts, Public Holiday Shifts.

### Lieu leave (cross-module)

| Step | Where | What happens |
|------|--------|----------------|
| 1 | Leave Types | **Add Lieu** once (single `isLieuLeave` type) and keep it published |
| 2 | Public Holiday Shifts | Assign duty + **Grant Lieu Leave** + status Approved / published / amended → `LieuLeaveGrant` + **+1** to Lieu entitlement (calendar year of duty) |
| 3 | Leave Application | Lieu type + **Process Lieu Shift** pick that duty → Management approve → consumes 1 day |

In-app: Roster Guide § Lieu leave; Leave Guide at `/leave`. **Grant Lieu ≠ pay** (`sendToPayroll` is separate).

Shift Roster v1 is **one screen** for calendar planning. Header actions stay on that page (dialogs / sheets). Bulk draft creation from saved assignments is **Fill from Assignments** on the grid toolbar.

Overtime **Process Staff Shift** still uses sample/toast until Overtime wires a published-roster **read** (Phase F / Overtime Manager — roster store is ready).

**Source of truth:**

```
ShiftType  (master)
    │
    ▼
StaffShiftAssignment  (standing rule: Fernando → 3-shift from 1 Jan)
    │  Fill / Auto Assign
    ▼
RosterAllocation  (actual day: Fernando + 11 Aug + Day)
    │
    ├── Shift Roster     week grid
    ├── Duty Roster      one day’s list (same rows)
    ├── RosterAmendment  change a published cell
    └── Night / Overnight / Holiday registers (filter + extra fields on the allocation)
HolidayCalendar  (HR Administration owns CRUD; Public Holiday Shifts joins allocations to these dates)
ManageRoster     (HR Administration — roster *groups* / business codes e.g. CHN; not period SR-n)
```

**Manage Shifts (HR Admin mock) vs Shift Types — locked decision for now**

Legacy mocks place **Manage Shifts** under HR Administration (templates filtered by roster group, leave hours, previous/next shift, etc.).  
**That module is not required for the current system.** Shift templates already live here as **Shift Types**.

| Topic | Decision |
|-------|----------|
| Template master today | **`ShiftType` / `/shift-types`** |
| Roster groups | **Manage Rosters** (HR Admin) — separate from templates |
| HR Admin Manage Shifts | **Deferred / optional** — see `HR_ADMINISTRATION_GUIDE.md` §34 |
| Dual masters | **Do not** run Manage Shifts CRUD alongside Shift Types |
| If product later needs roster-scoped catalogs | Prefer extend `ShiftType` (Option A) or replace with one HR master (Option B); then wire option loaders — details in §34 |

Until §34 Option A/B ships, **no Roster & Shifts refactor** is needed for Manage Shifts.

### 1.1 Manage Rosters connection (integration wave)

**Simple explanation:** Manage Rosters (HR Admin) is **not** a shift template. It defines a **roster group** (team/ward): department, business code (e.g. `CHN`), and how many shifts per person per day. **Shift Types** here are the actual shift templates (Morning, Night, etc.). **Shift Assignment** links staff ↔ shift type as standing rules. **Roster & Shifts** calendars then allocate those shifts on dates. In short: group rules in HR Admin → membership on Staff → standing rules in Shift Assignment → day duties in calendars.

Roster & Shifts **operational screens are complete**. **INT-H8–H9** and **D11 Public Holiday** done — remaining work is module-wise in **§11** (mainly Shift Roster polish). Do not reopen grid/register structure.

**Connection (required):**

```
Manage Rosters (CHN)
        →  Staff.employment.roster = "CHN"          (membership)
        →  StaffShiftAssignment.manageRosterId      (FK to group ObjectId)
        →  ShiftRoster / filters / allocation snapshots use "CHN"
           Period IDs stay SR-n
```

**Today:**

| Area | Status |
|------|--------|
| Staff Employment membership | Manage Roster **codes** (INT-S3) |
| Shift / Duty roster filters | Manage Rosters via `buildManageRosterFilterOptions` (INT-R3 / R7); legacy orphans dual-read |
| Shift Assignment | Roster-first UI; `manageRosterId` required on create; same-staff + same-shift-type overlap enforced |
| Day limit (`shiftsPerPersonPerDay`) | Stored on Manage Rosters; shown on Shift Assignment context card; **enforced** on allocate / fill-copy / publish (**INT-R4**). Multiple different shift types/day allowed up to the limit; same shift type / overlapping times blocked |

**Deliverables:**

| ID | Work | Status |
|----|------|--------|
| **INT-R3** | Load roster filter / create-period options from `ManageRoster` | **Done (R7)** |
| **INT-R3b** | New period + allocation snapshots write roster **code** | Keep string field; dual-read legacy during transition |
| **INT-R4** | Enforce `shiftsPerPersonPerDay` on allocate / fill / publish for the **roster day** (07:00 → 07:00). Cross-date overlap is enforced on every duty write | **Done** — `assertStaffDayShiftLimit` + `assertDutyTimeRules` |
| **INT-L2** | Leave Application overlap. **Shift Roster** allocate / extra duty: approved leave is a **hard block** (pending is information only; `isLeave` is synced from approved leave, not typed). Fill / Auto Assign / Copy still write the template chip and flag it as leave. Duty Roster, Night, Overnight, Public Holiday, Amendments, Swap and Replace still **soft warn + Continue**. Not on standing Shift Assignment create. Whole-day leave only | **Done** — Shift Roster hard block in `saveRosterAllocationDraft`; other modules `assertLeaveSoftWarn` |
| — | Weekly-off day on a covering standing assignment. **Shift Roster** Fill / Auto Assign / Copy **skip** the day and report the count. Manual allocate and extra duty still **soft warn + Continue**. Duty Swap / Replace and the other duty screens still soft warn | **Done** — `decideFillDay` skip + `assertWeeklyOffSoftWarn` |
| **INT-H2** | Server assert: assigned staff’s `employment.roster` = selected Manage Roster **code** (create / bulk / update) | **Done** |
| **INT-H3** | Legacy null `manageRosterId` — backfill + include in Manage Rosters in-use | **Done** (HR Admin) |
| **INT-H5** | Reject inactive shift types on assignment create/update | **Done** |
| **INT-H6** | Case-insensitive roster-code membership lookups | **Done** |
| **INT-H7** | Overlap ignores `inactive`; `active` + `pending` still block | **Done** |
| — | Do **not** change | `SR-n` period codes; one `shift-roster` permission; Shift Types as template master |

**Locked storage key:** staff membership + Roster & Shifts roster **strings** = `ManageRoster.code`. Standing assignment FK = Manage Roster **ObjectId** (`manageRosterId`). Do not invent a second key.

Full backlog: `HR_ADMINISTRATION_GUIDE.md` §26, §29, §32 (incl. **INT-H*** post-review hardening). Staff Employment lock: `STAFF_MANAGER_GUIDE.md` §4 / §7 (**INT-H1**).

---

## 2. UI map — Shift Roster (Phase 0)

> **Live status (Nov 2026):** header **+ Allocate Shift** range sheet (one staff member; from a shift assignment or ad-hoc; per-day preview with tick boxes; weekly off skipped by default; approved leave flagged for standing and blocked for ad-hoc), Load Roster, Allocate / Edit (Duty-parity), View, Delete drafts, History, publish / fill / copy, weekly + monthly views, print / Excel / PDF (export scope dialog), read-only Duty details on chip click (Replace / Remove for Shift Roster drafts only; drag-and-drop removed), dashed **Planned** ghost chips on empty days a standing assignment covers (click to allocate that one day; staff, date and assignment are locked in the form), **Allocate shift +** on an empty day (staff and date locked, ad-hoc duty), row **Allocate days** sheet (identity and date range read-only; fills the whole row from its standing assignment even when Auto Assign is off, with an optional single duty place for all filled days), Fill from Assignments (formerly Fill New) result reports every skip reason, conflict detail card, Fill from Assignments + Auto Assign All (E1 Fixed; the separate Create Fixed Roster wizard was removed), **+ Extra duty** sheet on draft cells, approved-leave amber cells (no leave checkbox). Prefer this callout + §11.1 over Phase 0 “toast” rows below when they disagree.
>
> **Shift Roster leave and day rules:** approved leave hard-blocks a new or moved manual duty and extra duty. Pending leave is a hint only. `RosterAllocation.isLeave` is written from approved leave (and cleared when that leave is cancelled). Fill / Auto Assign / Copy skip weekly-off days and gazetted holidays the shift does not work through, write the template on approved-leave days, and flag that chip as leave. Manual allocate and extra duty still ask before saving on a weekly-off day. OT is derived: extra duty hours count as OT; template and manual duties do not. Extra duty uses the staff member’s home roster for `shiftsPerPersonPerDay`. On a published period, extra duty goes through Roster Amendments → Extra Duty. A gazetted holiday the shift observes without eligibility is a blocked cell with a link to Public Holiday Shifts; a works-through shift stays a normal day.

Match the Shift Roster mock. Compose like Overtime (`CommonManagerHeader` + count cards + sections).

```
┌─ CommonManagerHeader ─────────────────────────────────────────────────────┐
│ Shift Roster                                                              │
│ Calendar-based roster planning with drag-and-drop allocation,             │
│ weekly/monthly views, copy, publish and export.                           │
│   ( Draft | Published ) all changes are saved as you make them            │
│   [ Publish Roster ]                                                      │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Staff Rostered ─┐ ┌─ Shifts This Week ─┐ ┌─ Total Hours ─┐ ┌─ Conflicts ─┐
│       248        │ │       1,736        │ │    13,888     │ │      0      │
└──────────────────┘ └────────────────────┘ └───────────────┘ └─────────────┘

┌─ Search & Filters ────────────────────────────────────────────────────────┐
│ Department │ Unit │ Roster │ Date range │ Staff Search                    │
│ [ Load Roster ] [ Clear ]                                                 │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Week of 01 Sep 2025 – 07 Sep 2025     [ Weekly ] [ Monthly ]             │
│   [ + Allocate Shift ] [ Fill from Assignments ]                          │
│   [ Copy from previous period ] [ More ▾ ] [ Weekly ] [ Monthly ]         │
│   ( Staff details ) [ Print ▾ ] [ Excel ] [ PDF ]                         │
│ D Day │ E Evening │ N Night │ O Off │ L Leave                             │
│ ── custom roster grid (not CommonDataTable) ───────────────────────────── │
│ Staff ID │ Name │ Dept │ Unit │ Designation │ Sun…Sat │ Hours │ OT │ …    │
└───────────────────────────────────────────────────────────────────────────┘
```

Key files under `app/(dashboard)/(roster-shifts)/shift-roster/`:

| File | Role |
|------|------|
| `page.tsx` | Access check; load roster + form options; compose workspace |
| `header-actions.tsx` | Draft / Published badge with autosave note, and Publish Roster (the only header action) |
| `button-fill-new.tsx` | Fill from Assignments (formerly Fill New), on the grid toolbar: confirmation dialog with the "Include assignments with Auto Assign off" tick |
| `button-copy-period.tsx` | Copy from previous period, on the grid toolbar: source (previous week / month / period before this one / custom dates), "Also use draft duties" tick, live preview with skip reasons |
| `menu-roster-more.tsx` | Grid-toolbar More menu: "Clear drafts for this range" with a count confirmation |
| `section-roster-summary.tsx` | Four count cards (live) |
| `section-roster-filters.tsx` | Search & Filters card |
| `section-roster-grid.tsx` | Week/month header, legend, **module table**, pagination, audit footer |
| `roster-column-header.tsx` | Sortable header + per-column filter input |
| `shift-chip.tsx` | Chip (type, time range); Extra / Amd / PH badges; amber “Leave (approved)” when `isLeave` or approved leave covers the day. No leave checkbox. Click → Edit sheet |
| `shift-legend.tsx` | D / E / N / O / L badges |
| `record-actions.tsx` | View / Edit / Delete / History (sheets + delete confirm) |
| `shift-roster-workspace.tsx` | Client: filters, Staff details state, Load/Clear, sheets provider |
| `shift-roster-ui-context.tsx` | Open Add / Edit / View / History sheets |
| `sheet-roster-allocation-form.tsx` | Allocate / Edit sheet. No leave switch and no OT input. Total Hours follows the shift type `durationHours`. Approved leave blocks a new or moved duty |
| `sheet-extra-duty-form.tsx` | Extra duty on a draft cell: shift type + reason only. Saves `allocationSource: 'extra'` |
| `sheet-roster-allocation-history.tsx` | Change History sheet; **Cancel only** |
| `sheet-roster-staff-view.tsx` | View staff + duties for loaded week/month range; **Close only** |
| `sample-data.ts` | Historical Phase 0 mocks (not used by live Load Roster) |

### 2.1 Header

Reuse `CommonManagerHeader`:

- `title`: `Shift Roster`
- `description`: `Calendar-based roster planning with drag-and-drop allocation, weekly/monthly views, copy, publish and export.`
- `actions`: `ShiftRosterHeaderActions`

| Button | Style | Live |
|--------|-------|------|
| Fill from Assignments (toolbar; formerly Fill New) | Outline | **Live** — bulk-creates draft duties from saved active Fixed shift assignments → empty days (E1). By default only assignments with Auto Assign on; tick **Include assignments with Auto Assign off** in the dialog to use all of them (Auto Assign off is then only an opt-out of the default run). Skips weekly off and blocked holidays. Writes a leave-flagged chip on approved leave. Reports skip counts, including assignments left out because Auto Assign is off |
| Draft / Published badge | Badge + text | **Live** — Draft with "All changes are saved as you make them", or Published with "Changes go through Roster Amendments". There is no period-level save: each duty sheet's button (`Save Duty`, `Save Extra Duty`, `Create draft duty(ies)`) writes a draft immediately |
| Copy from previous period (toolbar) | Outline | **Live** — one dialog replaces Fill Old Roster and Copy Previous Week / Month. Sources: previous week, previous month, period before this one, custom dates. Published (and amended) duties are copied by default; tick **Also use draft duties** to include Shift Roster drafts. Extra duties are never copied. Only empty staff/days are filled, weekly-off days are skipped, approved leave flags the chip. A preview (same rules as the save) shows what will be copied and why anything is skipped. Needs add permission |
| More ▾ → Clear drafts for this range (toolbar) | Red menu item | **Live** — deletes Shift Roster drafts in the loaded range and department / unit / roster filters, after a confirmation with the count. Never touches published, amended, Public Holiday, Night or Overnight duties. Disabled while designation, grade or staff-search filters are set. Needs delete permission; audited as `shift.roster.draftsCleared` |
| Publish Roster | Primary green + send icon | **Live** — Pending PH pre-check (block dialog + link to `/public-holiday-shifts`); then confirm (full period lock); publish only Approved PH + non-PH drafts. Weekly-off soft warn before publish. Published period: hide Allocate and Extra duty (empty days show “Published” → Roster Amendments → Extra Duty). Server rejects direct saves when the date is inside a published period |

Gate write buttons with `usePermissions().has('shift-roster', 'edit')`.

### 2.2 Summary cards

Same grid as leave-management / overtime: `grid-cols-2 lg:grid-cols-4`, `Card` + `CardContent`.

| Card | Sample | Sub-text | Icon |
|------|--------|----------|------|
| Staff Rostered | `248` | Across 14 departments | People, teal circle |
| Shifts This Week | `1,736` | Weekly view – 01-07 Sep | Calendar, teal circle |
| Total Hours | `13,888` | Planned working hours | Clock, green circle |
| Conflicts | `0` | No overlapping allocations | Warning, orange circle |

**Live:** summary cards come from `loadRoster` / service counts (not sample).

### 2.3 Search & Filters

Dedicated card — **not** a `CommonDataTable` toolbar and **not** `FilterWrapper` URL search (roster load is explicit).

Row 1: Department, Unit, Roster, **DateRangePicker** (shared from/to), Staff Search  
Row 2: action buttons

| Control | Live |
|---------|------|
| Dropdowns / date range / search | URL + workspace; **Department / Unit (Room) / Designation / Staff Grade** from masters (+ legacy orphan dual-read); **Roster** via Manage Rosters (`buildManageRosterFilterOptions`) |
| **Load Roster** | Primary green — server load for filters + date range |
| Clear | Reset filters + reload default week |
| Staff details / Copy / Print | Moved to the grid toolbar (see 2.4): the Staff details switch, Copy from previous period, and the Print menu (filled or blank) |

### 2.4 Roster grid (module-specific table)

**Do not use `CommonDataTable`.** This is a staff × day calendar (chips, sticky columns, weekly/monthly, drag-and-drop). Build a dedicated table that **reuses the same visual structure**:

- Outer `Card`: `rounded-lg border border-border shadow-sm overflow-hidden`
- `CardHeader` title / description / `headingRight` actions
- Inner `Table` / `TableHeader` / `TableRow` / `TableHead` / `TableCell` from `@/components/ui/table`
- Rounded inner border (`overflow-hidden rounded-lg border border-border`)
- Pagination bar: “Showing x–y of n”, rows per page, Prev / page numbers / Next (same control language as `CommonDataTablePagination`, implemented locally)
- Status pills and circular icon actions consistent with other HRM tables
- **Column separators:** `border-r border-border` on cells (Channeling report table style)
- **On-column sorting:** click header to toggle asc/desc (staff fields, day shift code, hours, status)
- **Column filters:** compact text inputs under filterable headers; “Clear column filters” when any are active

#### Grid chrome

- Title: week/month label from loaded `fromDate`/`toDate`
- View toggle: **Weekly View** (primary) / **Monthly View** — monthly sets URL range to calendar month and reloads the same grid
- Toolbar order: **+ Allocate Shift**, **Fill from Assignments**, then **Weekly View** / **Monthly View**, then Print, Export Excel, Export PDF — live via export action + scope dialog (first 100 / 500 / all matching filters)
- Legend: shift-type colours from the loaded types, plus a row/cell legend (draft, published, amended, weekly off, approved leave, gazetted holiday). An approved-leave day shows an amber note and no Allocate or Extra duty. A gazetted holiday the shift only observes shows a rose block with a link to Public Holiday Shifts. Weekly off still offers Extra duty (with a confirm)

#### Columns

| Group | Columns |
|-------|---------|
| Staff (sticky left) | Staff ID, Staff Name, Department, Unit, Designation — sort icons in header |
| Days | Sun 01 Sep … Sat 07 Sep (weekly). Monthly: days of the selected month |
| Metrics | Total Hours, OT Hours |
| Status | Draft / Pending Approval / Published / Amended pills |
| Actions | View, Edit, Delete, History |

#### Shift chip

Reusable `ShiftChip`: label (`Day` / `Evening` / `Night` / `Off` / `Leave`), time range, **Leave** checkbox. **Click chip** → Edit Roster Allocation sheet. Empty day cell → Add sheet prefilled with staff + date.

Hint under the table: *Click a duty chip for its details. Use + Extra duty for a one-off duty on a day that already has a duty, or on a weekly off day.*  
**Live:** drag-and-drop is removed. A chip click opens read-only **Duty details**. Replace and Remove appear only for Shift Roster draft duties; published, amended, Public Holiday, Night and Overnight duties stay read-only here and show their owning module.

Status colors (align with leave + mock):

- **Published** — green (`bg-emerald-100 text-emerald-700`)
- **Draft** — gray (`bg-muted text-muted-foreground`)
- **Pending Approval** — orange (`bg-orange-100 text-orange-700`)
- **Amended** — sky (`bg-sky-100 text-sky-700`)

Footer (right): live conflict count pill (+ detail list when overlaps) + period published meta when present.  
Metadata: Created by / Last updated from Auth user resolve on period / cells.

### 2.5 Allocation sheets (Phase 0)

Right-side Sheets (same sticky-header pattern as Shift Types).

| Sheet | Opens from | Footer |
|-------|------------|--------|
| Allocate Shift | **+ Allocate Shift**; empty day cell (staff + date prefilled) | Cancel + Save Allocation |
| Allocate shifts (range) | Header **+ Allocate Shift** (sheet-allocate-shifts.tsx) | One staff member. Mode **From shift assignment** (staff and assignment pick each other) or **Ad-hoc** (shift type + duty place). Weekly or Monthly, starting from the grid's current view; the date range snaps to that week or month and stays inside the loaded period. Day-by-day preview with tick boxes, then **Create N draft duties** |
| Replace Duty | Chip click → Duty details → **Replace duty** (Shift Roster drafts only); row pencil opens the first draft's details | Cancel + Replace Duty (same save path and validation; updates the draft in place) |
| View Roster | Row eye | Staff header + duties for loaded week/month range; **Close only** |
| Change History | Row clock | **Cancel only** |

**Live form:** Duty-parity Allocate / Edit — standing/ad-hoc, duty place FKs, Leave + OT, published lock; leave soft-warn preview + Continue on save. Department on Shift Assignment is snapshotted from the selected Manage Roster (`departmentId`); Designation stays from staff employment; Unit remains assignment/staff snapshot. Grid falls back to `manageRoster.departmentId` when the assignment department field is empty. Delete stays list-only (row trash removes **draft** cells in loaded range; published/amended → Amendments).

### 2.6 Sample rows (Phase 0)

Historical Phase 0 note: ~6 sample staff rows for pagination demos. **Live grid** pages real staff from `loadRoster` for the filter range.

---

## 2B. UI map — Shift Types

**Role:** Shift Types is the **operational shift template master** for Roster & Shifts. It is **not** the same as the deferred HR Admin **Manage Shifts** mock (`HR_ADMINISTRATION_GUIDE.md` §34). Keep CRUD here unless product replaces this with a single HR-owned master.

Match the Shift Types mock. Compose: `CommonManagerHeader` + summary cards + Search & Filters card + **`CommonDataTable`** register (not the roster custom grid). Add / Edit / Duplicate / History open as **right Sheets** (`@archmage/ui` Sheet).

```
┌─ CommonManagerHeader ─────────────────────────────────────────────────────┐
│ Shift Types                                                               │
│ Shift master used by Shift Assignment, Duty Roster and Shift Roster…      │
│                                              [ + Add Shift ] → form sheet │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Total Shift Types ─┐ ┌─ Active ─┐ ┌─ Night / Overnight ─┐ ┌─ Holiday ─┐
│         24          │ │    21    │ │          6          │ │    15     │
└─────────────────────┘ └──────────┘ └─────────────────────┘ └───────────┘

┌─ Search & Filters ────────────────────────────────────────────────────────┐
│ Shift Code │ Shift Name │ Night Shift │ Overnight │ Status                │
│ [ Search ] [ Clear ]                                                      │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Shift Type Register (CommonDataTable) ───────────────────────────────────┐
│ [ Duplicate ] [ Bulk Activate ] [ Bulk Delete ]   [ Columns ] [ Print/PDF/XLS ] │
│ Code │ Name │ … │ Status │ Updated │ Created │ Actions (Edit/Del/History) │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Sheet (right) ───────────────────────────────────────────────────────────┐
│ Add / Edit / Duplicate Shift Type  OR  Change History (Cancel only)       │
└───────────────────────────────────────────────────────────────────────────┘
```

Key files under `app/(dashboard)/(roster-shifts)/shift-types/`:

| File | Role |
|------|------|
| `page.tsx` | Access check; loads summary and register from the shift type service |
| `shift-types-workspace.tsx` | Provider, header, filters, register, sheets |
| `shift-types-ui-context.tsx` | Open Add / Edit / Duplicate / History |
| `header-actions.tsx` | **+ Add Shift** → form sheet |
| `section-shift-type-summary.tsx` | Four count cards |
| `section-shift-type-filters.tsx` | Search & Filters (query string) |
| `section-shift-type-register.tsx` | `CommonDataTable` + toolbar |
| `columns.tsx` / `record-actions.tsx` | Columns + Edit / Delete / History |
| `sheet-shift-type-form.tsx` | Formik + Yup sheet; persists through the shift type service. Locks schedule and holiday fields when the type is in use, and shows the attendance cut-offs |
| `sheet-shift-type-history.tsx` | Activity history; **Cancel only** |

### 2B.1 Header (list)

- `title`: `Shift Types`
- `description`: `Shift master used by Shift Assignment, Duty Roster and Shift Roster. Defines timings, thresholds and allowance eligibility.`
- `actions`: **+ Add Shift** (primary) when `has('shift-roster', 'add')` → **Add Shift Type** sheet

Delete stays list-only (row + bulk). No Delete on the form sheet.

### 2B.2 Summary cards

| Card | Sample | Sub-text |
|------|--------|----------|
| Total Shift Types | `24` | Hospital-wide templates |
| Active | `21` | Available for assignment |
| Night / Overnight | `6` | Allowance eligible |
| Holiday Eligible | `15` | Gazetted holiday duty |

### 2B.3 Filters

Shift Code, Shift Name (search inputs), Night Shift / Overnight / Status (Combobox). **Search** applies filters; **Clear** resets.

### 2B.4 Register table

Use **`CommonDataTable`**. Columns: Shift Code, Shift Name, Start, End, Duration, Night Shift, Overnight, Holiday Eligible, **Holiday Handling** (Observes in rose, Works through in sky), Status, **Updated**, **Created**, Actions (Edit / Delete / History).

Updated / Created: same stacked format as Leave Types (`name` + `formatDateTime`).

Toolbar: **Duplicate Shift** (exactly one selected row → Duplicate sheet; else toast *Select one shift type*) + **Bulk Activate** (disabled until the selection includes an inactive row) + **Bulk Delete**; Columns + Print / PDF / Excel.

Yes/No + Active/Inactive as pills (same language as leave boolean badges).

### 2B.5 Codes & auto hours (locked)

- Human codes: **`SHF-1`, `SHF-2`, …** via `generateRecordCode('SHF')`
- Add / Duplicate: code field **disabled**, shows `Auto (SHF-n)` until persist
- Edit: show existing code (disabled)
- Do **not** reserve fixed `D`/`E`/`N`/`O`/`L` as system primary keys
- **Total Working Hours**: auto from start / end / break (overnight when Overnight is on or end ≤ start)

### 2B.6 Sheets

| Sheet | Opens from | Footer |
|-------|------------|--------|
| Add Shift Type | Header **+ Add Shift** | Cancel + Save Shift Type |
| Edit Shift Type | Row pencil | Cancel + Update Shift Type |
| Duplicate Shift Type | Toolbar **Duplicate Shift** (1 row selected) | Cancel + Duplicate Shift Type |
| Change History | Row clock | **Cancel only** |

Form fields: Code (auto), Name, Start / End, Break (minutes), Total Working Hours (auto), Grace / Late / Early-exit (minutes), **Shift Rules** card (switch per row: Overnight, Night Shift, Active Status), then **Holiday Handling** (required):

- **Observes holidays** (default): gazetted holidays are off for this shift. Auto Assign skips them. A holiday duty goes through Public Holiday Shifts, but only when **Public Holiday Eligible** is on. Manual Allocate of this shift on a holiday is blocked with a message.
- **Works through holidays** (e.g. nursing): treated like any normal day, including holidays. Auto Assign and manual Allocate both roster it. **Public Holiday Eligible** is forced off and the shift is not used in Public Holiday Shifts. No holiday pay or lieu is generated from the roster.

Shift Types register shows a **Holiday Handling** column (Observes / Works through badges). Footer audit Created / Last updated. Sheet header (title + close) stays fixed; only the form body scrolls.

Save / Update / Duplicate persist to `ShiftType`. While the type is in use, the form disables start time, end time, break, overnight, night shift and holiday handling, with one note to create a new type and deactivate this one. Under grace, late threshold and early exit, the form shows the cut-off times and, when the type is in use, a note that a change applies to attendance recomputed from now on. The service rejects a locked change and a late threshold below the grace period.

---

## 2C. UI map — Shift Assignment (Phase 0)

Compose: `CommonManagerHeader` + 4 summary cards + Search & Filters + **`CommonDataTable`** register. Assign / Bulk Assign / Edit / History open as **right Sheets**.

```
┌─ CommonManagerHeader ─────────────────────────────────────────────────────┐
│ Shift Assignment                                                          │
│ Link staff to shift types from the Shift Types master…                    │
│                         [ + Assign Shift ]  [ Bulk Assign ]               │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Assigned Staff ─┐ ┌─ Unassigned ─┐ ┌─ Rotation Patterns ─┐ ┌─ Expiring ─┐
│       238        │ │      10      │ │          6          │ │     17     │
└──────────────────┘ └──────────────┘ └─────────────────────┘ └────────────┘

┌─ Search & Filters ────────────────────────────────────────────────────────┐
│ Institution │ Department │ Unit │ Designation                             │
│ Staff Category │ Staff Grade │ Employee Status │ Staff Search             │
│ [ Search ] [ Clear ]                                                      │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Shift Assignment Register (CommonDataTable) ─────────────────────────────┐
│ [ Auto Assign All ]  N of M selected     [ Columns ] [ Print/PDF/XLS ]    │
│ ID │ Name │ Dept │ Unit │ … │ Assigned Shift │ From │ To │ Status │ …     │
│ Updated │ Created │ Actions (Edit / Delete / History)                     │
└───────────────────────────────────────────────────────────────────────────┘
```

Key files under `app/(dashboard)/(roster-shifts)/shift-assignment/`:

| File | Role |
|------|------|
| `page.tsx` | Access check + sample data |
| `shift-assignment-workspace.tsx` | Provider, header, filters, register, sheets |
| `shift-assignment-ui-context.tsx` | Open Assign / Edit / Bulk / History; selection count |
| `header-actions.tsx` | **Assign Shift** + **Bulk Assign** (≥1 selected) |
| `section-assignment-summary.tsx` | Four count cards |
| `section-assignment-filters.tsx` | Search & Filters (local Phase 0) |
| `section-assignment-register.tsx` | `CommonDataTable` + Auto Assign All + export |
| `columns.tsx` / `record-actions.tsx` | Columns + Edit / Delete / History |
| `sheet-assignment-form.tsx` | Assign / Edit / Bulk form sheet |
| `sheet-assignment-history.tsx` | Timeline history; **Cancel only** |
| `sample-data.ts` | Mock assignments + options + summary |

### 2C.1 Header

- No **Save** or **Remove Assignment** on the header (row delete stays on the register).
- **Bulk Assign** requires ≥1 selected row; else toast *Select staff*.

### 2C.2 Form sheets

| Sheet | Opens from | Notes |
|-------|------------|--------|
| Assign Shift | Header | Roster group first, then staff in that group |
| Bulk Assign Shift | Header | Roster group required; only selected staff in that group |
| Edit Shift Assignment | Row pencil | Prefill including `manageRosterId` |
| Change History | Row clock | Timeline like Shift Types; Cancel only |

Fields: Roster Group* (Manage Rosters FK — context card: name, code, department, institution, shifts/person/day), Staff* (assign/edit; scoped to roster code membership + active-rule count), Shift Type*, Rotation Pattern (**Fixed only** for now; the field shows Fixed and is disabled — other patterns return later with E2/E3), Effective From*, Effective To (optional), Weekly Off (Mon–Sun), Status (Active / Pending / Inactive), Auto Assign toggle. `StaffShiftAssignment.manageRosterId` → `ManageRoster`. Day-limit hard enforce remains INT-R4 on allocate/publish.

### 2C.2a Required behaviour (Shift Assignment)

| Rule | Required behaviour |
|------|-------------------|
| Roster-first | Select Manage Roster group before staff; staff options = members with `employment.roster` = group **code** |
| FK | Create always sets `manageRosterId`; update must keep a resolved roster (legacy null rows backfilled via employment code when edited) |
| Department snapshot | Create / update / bulk store `StaffShiftAssignment.department` = Manage Roster `departmentId` (not staff employment). Shift Roster grid falls back to `manageRoster.departmentId` when the stored field is empty |
| Overlap | Reject only **same staff + same shift type** with overlapping effective date ranges among `active`/`pending` rows (cross-type allowed; `inactive` ignored — INT-H7) |
| Day limit | Context card shows `shiftsPerPersonPerDay`; **do not** hard-block standing-rule create — allocate / fill-copy / publish enforced (**INT-R4**) |
| Leave Application | **Do not** hard-block standing Shift Assignment for leave. Shift Roster allocate and extra duty **hard-block** approved leave; Fill / Copy write a leave-flagged chip. Pending leave is information only. Other duty screens still soft warn + Continue. **Continue ≠ cancel leave** — if staff worked and leave should not count, HR **Cancels** the Leave Application (restores entitlement). Approving or cancelling leave syncs `isLeave` on existing roster cells |
| Weekly off | Standing `weeklyOffDay` is informational on assignment create. Shift Roster Fill / Auto Assign / Copy skip that weekday. Manual allocate, extra duty, Duty Swap and Replace: soft warn + Continue when the duty’s Asia/Colombo weekday matches any covering active/pending assignment’s weekly off |
| Rotation | **Fixed only.** Create and update reject any other value. A legacy row that already holds another pattern may keep it unchanged or be moved to Fixed |
| Delete | Blocked when roster duties still reference the assignment (`staffShiftAssignmentId`). Does **not** cascade-delete calendar cells. The message suggests the alternative: set **Effective To** or mark the assignment **Inactive** |
| Edit while in use | **Identity locked:** staff, shift type, roster group, Effective From. **Still editable:** Effective To, weekly off, auto-assign, status. **Effective To guard:** shortening it is blocked when a **published or amended** duty linked to the assignment falls after the new end date (the message names the first date). If only **draft** duties fall after it, the save succeeds with a warning and those drafts are kept (clear them in Shift Roster). Extending or removing the end date is never blocked. **Weekly off** changes apply to future fills and warnings only; existing duties are not changed |
| Shift Types | Templates only; delete blocked when assignments / allocations / amendments reference the type |

### 2C.2b Enforcement status

| Rule | UI | Server |
|------|----|--------|
| Staff must belong to selected roster | **Done** (scope API + sheet filter) | **Done (INT-H2)** |
| Same-type date overlap | Toast / form error | **Done** (`assertNoOverlap`; ignores `inactive`) |
| `manageRosterId` on create | Required field | **Done** |
| Inactive shift type rejected | Options may filter | **Done (INT-H5)** |

### 2C.3 Register

Columns include **Updated** and **Created** (Leave Types stacked format). Status pills: Active / Pending / Inactive.

---

## 2D. UI map — Duty Roster (Phase 0)

Daily department/unit duty list. Same permission as the rest of Roster & Shifts (`shift-roster`). Register page — **do not** auto-collapse the sidebar.

```
┌─ Header ──────────────────────────────────────────────────────────────────┐
│ Duty Roster                    [ Assign Staff ] [ Swap Shift ] [ Replace ]│
└───────────────────────────────────────────────────────────────────────────┘

┌─ On Duty Today ─┐ ┌─ Present ─┐ ┌─ Late Arrivals ─┐ ┌─ Unfilled Duties ─┐
│        42       │ │     38    │ │        3        │ │         4         │
└─────────────────┘ └───────────┘ └─────────────────┘ └───────────────────┘

┌─ Search & Filters ────────────────────────────────────────────────────────┐
│ Staff │ Department │ Unit │ Designation │ Grade │ Date │ Shift │ Roster   │
│ [ Load Duty Roster ] [ Clear ]                                            │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Duty Roster views ───────────────────────────────────────────────────────┐
│ List | Days | Weeks | Months                     [ Columns ] [ Print/… ]  │
│ List → staff-grouped table · Days/Weeks/Months → cards → CustomDialog     │
└───────────────────────────────────────────────────────────────────────────┘
```

Key files under `app/(dashboard)/(roster-shifts)/duty-roster/`:

| File | Role |
|------|------|
| `page.tsx` | Access check + live `RosterAllocation` list by date |
| `duty-roster-workspace.tsx` | Provider, header, filters, register, sheets, swap confirm |
| `duty-roster-ui-context.tsx` | Open Assign / Edit / Swap / Replace / History; swap confirm |
| `header-actions.tsx` | **Assign Staff**, **Swap Shift**, **Replace Staff** (no Print/Excel/PDF) |
| `section-duty-summary.tsx` | Four count cards |
| `section-duty-filters.tsx` | Mode-aware filters (date / year+month / year) + staff/dept/unit/shift/roster |
| `section-duty-register.tsx` | **List** — staff-grouped `CommonDataTable` + export |
| `section-duty-days-board.tsx` / `weeks` / `months` | Card browsers |
| `dialog-duty-range.tsx` | Drill-down dialog with staff-grouped duties |
| `section-duty-view-toolbar.tsx` | List / Days / Weeks / Months switcher |
| `section-duty-instructions.tsx` | Collapsible Duty Roster procedure |
| `columns.tsx` / `record-actions.tsx` | Columns + Swap / Edit / Delete / History |
| `sheet-duty-form.tsx` | Assign / Edit form |
| `sheet-duty-swap-form.tsx` | Swap sheet (two duty cards + confirm) |
| `sheet-duty-replace-form.tsx` | Replace sheet (handover + incoming cards + confirm) |
| `sheet-duty-history.tsx` | Timeline history; **Cancel only** |

### 2D.1 Header and views

- Print / PDF / Excel live on the **List** table toolbar only (not the page header).
- **List** (default): staff-grouped table for one **date**. **Days**: day cards for **year + month**. **Weeks**: week cards (Sun–Sat) for that month. **Months**: 12 cards for a **year**. Card click opens a staff-grouped duties dialog. List rows, cards, and the dialog show the same **Leave / Approved leave** (amber) and **Holiday** (rose) browse hints as Shift Roster (`isLeave` / approved Leave Application + gazetted `HolidayCalendar`).
- Filters change with mode. Optional Staff / Dept / Unit / Designation / Staff Grade / Shift / Roster always available (Designation / Grade from HR Admin masters + legacy dual-read).
- Header Swap / Replace open **full forms**. No table checkboxes.

### 2D.2 Form sheets

| Sheet | Opens from | Notes |
|-------|------------|--------|
| Assign Staff | Header | Mode switch → Staff* → Duty date* → Assigned shift* (or ad-hoc Shift Type*) → place → supervisor |
| Swap Shift | Header or row Swap | Dedicated swap sheet: current + partner duty cards; partner border accent; Save → `CustomAlertDialog` confirm → toast |
| Replace Staff | Header or row | Dedicated replace sheet: duty-to-hand-over + incoming preview cards; Save → confirm |
| Edit Duty | Row pencil | Prefill live allocation (standing / ad-hoc) |
| Change History | Row clock | Timeline like Shift Types; Cancel only |

Field behaviour (locked):

- **Mode:** **From standing assignment** (default) vs **Ad-hoc duty**. Standing loads covering `StaffShiftAssignment` rows for staff × duty date (fetched whenever staff/date change, even in ad-hoc). **No covering row** → auto-switch to ad-hoc (toast). **Coverage appears** (e.g. date moved into an effective window) → auto-switch back to standing (toast), unless the user manually forced ad-hoc for that staff×date.
- **Order:** Staff → Duty date (defaults to register filter / today) → Assigned shift (standing) or Shift Type (ad-hoc) → read-only context card → place → supervisor.
- **Start / End** auto from Shift Type / assignment (disabled).
- **Duty department***: switch **Use staff working department** (default on). Off → department combobox scoped to staff institution. Persists `dutyLocationDepartmentId` (+ name snapshot).
- **Deep-link:** `/duty-roster?dutyDate=&staffId=&allocationId=` (from Night / Overnight edit notes) filters the list and auto-opens Edit when the allocation is present.
- **Location** (optional UI filter) → **Zone** / **Unit–Room** cascade. Location is not stored on the allocation; only `dutyZoneId` / `dutyRoomId` persist. Zone options narrow by selected Location; picking a Zone auto-fills Location from the zone master.
- **Supervisor** staff combobox (excludes duty staff).
- Persist `allocationSource` (`standing` \| `adhoc`) + optional `staffShiftAssignmentId`.
- Status follows allocation / period (Draft / Published / Amended). INT-R4 / INT-L2 / weekly-off soft warn still apply on save.
- **Write lock:** row `writeLocked` is true when the cell is published/amended **or** its `shiftRosterId` period is published (same rule as the server). Swap / Delete are disabled; Edit opens read-only with an Amendments banner.

**Swap sheet (locked):** Only staff already on duty that date appear. Current staff locked when opened from a row; **Swap with** excludes the same staff. Two read-only cards — current duty (neutral border) and swap partner (sky accent border) with shift / times / department / location / roster / supervisor. Both must already have a cell (else use Replace). Save opens `CustomAlertDialog` (“Swap this duty shift?” + named summary) before persist. **INT-L2:** soft warn + Continue if **either** staff has approved/pending leave on that day. **Weekly off:** soft warn + Continue if either staff’s covering standing assignment weekly off matches the Asia/Colombo weekday.

**Replace sheet (locked):** Staff to replace must already have a duty; replacement must **not** (unique staff×date). Current staff locked from row. Two cards — **Duty to hand over** (neutral) and **Replacement preview** (amber accent: institution / working dept / roster / standing if any + “Will take over this duty” summary). Same staff excluded; on-duty staff excluded from replacement list. Save opens `CustomAlertDialog` (“Replace this duty staff?” + named summary) before persist. Shift/place stay on the cell; only `staffId` changes. **INT-L2:** soft warn + Continue if **replacement** staff has approved/pending leave on that day. **Weekly off:** soft warn + Continue if replacement’s covering standing weekly off matches that weekday.

Sticky sheet header.

### 2D.3 Register

Columns include **Updated** and **Created** (Leave Types stacked format). Default filter date = **today**.

---

## 2E. UI map — Roster Amendments (Phase 0)

Controlled change workflow for published duty rosters. Same permission as the rest of Roster & Shifts (`shift-roster`). Register page — **do not** auto-collapse the sidebar.

```
┌─ Header ──────────────────────────────────────────────────────────────────┐
│ Roster Amendments              [ New Amendment ] [ Approve ] [ Reject ]   │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Total Amendments ─┐ ┌─ Pending Approval ─┐ ┌─ Approved ─┐ ┌─ Rejected ─┐
│        142         │ │         9          │ │    121     │ │     12     │
└────────────────────┘ └────────────────────┘ └────────────┘ └────────────┘

┌─ Search & Filters ────────────────────────────────────────────────────────┐
│ No │ Staff │ Dept │ Unit │ Designation │ Grade │ Type │ From │ To │ Status │
│ Requested By │ [ Search ] [ Clear ]                                       │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Amendment Register (CommonDataTable) ────────────────────────────────────┐
│ N of M selected                          [ Columns ] [ Print/PDF/Excel ]  │
│ No │ Staff ID │ Name │ Date │ Original │ Amended │ Type │ Reason │ …      │
│ Status │ Updated │ Created │ Actions (Edit / Delete / History)            │
└───────────────────────────────────────────────────────────────────────────┘
```

Key files under `app/(dashboard)/(roster-shifts)/roster-amendments/`:

| File | Role |
|------|------|
| `page.tsx` | Access check + live list / filters / form options |
| `roster-amendments-workspace.tsx` | Provider, header, filters, register, sheets, confirm |
| `roster-amendments-ui-context.tsx` | Open New / Edit / History; selection; approve/reject |
| `header-actions.tsx` | **New Amendment**, **Approve**, **Reject** (no Print/Excel/PDF) |
| `section-amendment-summary.tsx` | Four count cards |
| `section-amendment-filters.tsx` | No / staff / dept / unit / designation / grade / type / from / to / status / requested by |
| `section-amendment-instructions.tsx` | Collapsible procedure |
| `section-amendment-register.tsx` | `CommonDataTable` + selection + export |
| `columns.tsx` / `record-actions.tsx` | Columns + Edit / Delete / History (locked rows hide edit/delete); leave / holiday badges |
| `sheet-amendment-form.tsx` | New / Edit form |
| `sheet-amendment-history.tsx` | Timeline history; **Cancel only** |

### 2E.1 Header

- Print / PDF / Excel live on the **table toolbar only** (not the page header).
- **Approve** / **Reject** require ≥1 selected row; else toast. Already Approved / Rejected rows toast as locked.
- Approve confirm applies the cell immediately (no staff/supervisor notify in v1). Reject opens a remarks dialog; remarks are **required** (server-enforced).

### 2E.2 Form sheets

| Sheet | Opens from | Notes |
|-------|------------|--------|
| New Amendment | Header | No selected-row requirement |
| Edit Amendment | Row pencil | Prefill sample; hidden on Approved / Rejected |
| Change History | Row clock | Timeline like Shift Types; Cancel only |

Field behaviour (locked — **type-driven form**):

- **Amendment No** auto `RA-n` / display auto-assigned (disabled).
- **Original Shift** auto from published cell lookup (disabled). Extra Duty may have no cell.
- Type shows a short hint strip; visible fields change with type:
  - **Shift Change** → **Published Duty** Combobox (`originalShiftTypeId`) + Amended Shift; summary card; conflict strip (same type / INT-R4 / overlap)
  - **Shift Swap** → **Published Duty** for primary + **Swap With Duty** Combobox (other published/amended duties that day; stores partner `staffId` + partner shift in `amendedShiftTypeId`); dual cards; conflict strip on **both** sides (partner gets primary shift; primary gets partner shift)
  - **Staff Replacement** → **Published Duty** + Replacement Staff Combobox (**free that day only**; same shift kept); dual cards; conflict strip on **replacement** staff for the kept shift
  - **Duty Cancellation** → **Shift to Cancel** Combobox (`originalShiftTypeId`); summary card; info-only conflict strip (remaining duties after cancel; never blocks); Approve deletes that specific cell
  - **Location Change** → **Published Duty** + Duty Department / optional Location → Zone / Unit–Room cascade; Approve writes Zone/Room FKs + dept name snapshot (no allocation `locationId`)
  - **Extra Duty** → Amended Shift; published cell optional; conflict strip (same type / INT-R4 / time overlap). **Approve always creates** a new `amended` allocation (never overwrites an existing cell that day)
- **INT-L2** leave + weekly-off soft warn + Continue (`acknowledgedWarnings`) on create/update **and header Approve**; Swap checks both staff; Replacement checks incoming partner too.
- **Requested By** select.
- Status: **Draft / Pending Approval / Approved / Rejected**. New defaults to Pending Approval.

Sticky sheet header. Save calls create/update actions.

### 2E.3 Register

Columns include **Updated** and **Created**. Default From / To empty.

---

## 2F. UI map — Night Shifts (Phase 0)

Night duty register derived from the Duty Roster. Same permission (`shift-roster`). Register page — **do not** auto-collapse the sidebar. Overnight Shifts and Public Holiday Shifts are sibling routes, not tabs here.

```
┌─ Header ──────────────────────────────────────────────────────────────────┐
│ Night Shifts                                              [ Add Night Shift ]│
└───────────────────────────────────────────────────────────────────────────┘

┌─ Night Shifts This Cycle ─┐ ┌─ Staff on Night Duty ─┐ ┌─ Allowance ─┐ ┌─ Alerts ─┐
│           612             │ │          94           │ │  LKR 1.48 M │ │    6     │
└───────────────────────────┘ └───────────────────────┘ └─────────────┘ └──────────┘

┌─ Procedure accordion ─────────────────────────────────────────────────────┐
│ Add/Edit conflict strip; browse filters; published → Amendments           │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Search & Filters ────────────────────────────────────────────────────────┐
│ From │ To │ Dept │ Unit │ Designation │ Grade │ Shift Type │ Staff │ Status│
│ [ Search ] [ Clear ]                                                      │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Night Shift Register (CommonDataTable) ──────────────────────────────────┐
│ Banner: consecutive nights > 3             [ Columns ] [ Print/PDF/Excel ]│
│ Staff │ Dept │ Unit │ Date (+ leave/holiday) │ Night Shift │ Hours │ …    │
│ Consecutive │ Payroll Ready │ Status │ Updated │ Created │ Actions        │
└───────────────────────────────────────────────────────────────────────────┘
```

Key files under `app/(dashboard)/(roster-shifts)/night-shifts/`:

| File | Role |
|------|------|
| `page.tsx` | Access check + server actions (list, filters, form options, export) |
| `night-shifts-workspace.tsx` | Provider, header, instructions, filters, register, sheets |
| `night-shifts-ui-context.tsx` | Open Add / Edit / History |
| `header-actions.tsx` | **Add Night Shift** (no Print/Excel/PDF) |
| `section-night-summary.tsx` | Four count cards |
| `section-night-instructions.tsx` | Procedure accordion |
| `section-night-filters.tsx` | From / To default empty; Dept/Unit/Designation/Grade masters |
| `section-night-register.tsx` | `CommonDataTable` + policy banner + export |
| `columns.tsx` / `record-actions.tsx` | Columns + leave/holiday badges + Edit / Delete / History |
| `sheet-night-shift-form.tsx` | Add / Edit form |
| `sheet-night-shift-history.tsx` | Timeline history; **Cancel only** |

Backend: `services/roster-services/night-shift.service.ts`, `app/actions/roster-actions/night-shift.actions.ts`, `types/roster.ts` (`NightShiftRecord`, etc.).

### 2F.1 Header and policy

- Print / PDF / Excel on the **table toolbar only**.
- Consecutive nights **> 3** show a red `n nights` badge. Orange banner under the register toolbar.

### 2F.2 Form sheets

| Sheet | Opens from | Notes |
|-------|------------|--------|
| Add Night Shift | Header | No selected-row requirement |
| Edit Night Shift | Row pencil | Prefill from live record; published/amended → form locked (use Roster Amendments) |
| Change History | Row clock | Timeline like Shift Types; Cancel only |

Field behaviour (locked):

- **Start / End** auto from Night Shift Type (disabled). Hours / OT / allowances editable on draft; consecutive nights **read-only** (computed in service).
- **Published / Amended lock (Duty-parity):** banner + fields / Save disabled; delete warns to use Roster Amendments (server rejects).
- **Send to Payroll** toggle maps to the Payroll Ready Yes/No badge.
- Status: **Draft / Published / Amended** (from allocation; not a separate approval dropdown).
- **Edit only:** note card links to the same cell on Duty Roster (`?dutyDate&staffId&allocationId`) to change **duty place / department** — Night does not own a department picker.

Sticky sheet header. Save calls create/update actions.

### 2F.3 Register

Columns include **Updated** and **Created**. Default From / To empty. Amber **Approved leave** and rose **Holiday** badges under Shift Date (Duty / Amendments parity). Filters: Department / Unit (masters + legacy dual-read), Designation / Staff Grade, Shift Type, status. No Salary Cycle filter in v1 (payroll cycle not wired).

---

## 2G. UI map — Overnight Shifts (Phase 0)

Cross-midnight shifts with day-split hours. Same permission (`shift-roster`). Register page — **do not** auto-collapse the sidebar.

```
┌─ Header ──────────────────────────────────────────────────────────────────┐
│ Overnight Shifts              [ Add Overnight Shift ] [ Recalculate Splits ]│
└───────────────────────────────────────────────────────────────────────────┘

┌─ Overnight Shifts ─┐ ┌─ Cross-Midnight Hrs ─┐ ┌─ Overnight OT ─┐ ┌─ Conflicts ─┐
│        248         │ │        2,412         │ │      386       │ │      3      │
└────────────────────┘ └──────────────────────┘ └────────────────┘ └─────────────┘

┌─ Procedure accordion ─────────────────────────────────────────────────────┐
│ Add/Edit conflict strip; browse filters; Recalculate Splits               │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Search & Filters ────────────────────────────────────────────────────────┐
│ From │ To │ Dept │ Unit │ Designation │ Grade │ Shift │ Alloc │ Staff │ … │
│ [ Search ] [ Clear ]                                                      │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Overnight Shift Register (CommonDataTable) ──────────────────────────────┐
│ Green banner: hours split at midnight      [ Columns ] [ Print/PDF/Excel ]│
│ Staff │ Dept │ Unit │ Start (+ leave/holiday) │ End │ Day1 │ Day2 │ …     │
│ OT │ Allowance │ Payroll Ready │ Status │ Updated │ Created │ Actions     │
└───────────────────────────────────────────────────────────────────────────┘
```

Key files under `app/(dashboard)/(roster-shifts)/overnight-shifts/`:

| File | Role |
|------|------|
| `page.tsx` | Access check + server actions (list, filters, form options, export) |
| `overnight-shifts-workspace.tsx` | Provider, header, instructions, filters, register, sheets |
| `overnight-shifts-ui-context.tsx` | Open Add / Edit / History |
| `header-actions.tsx` | **Add Overnight Shift**, **Recalculate Splits** (live) |
| `section-overnight-summary.tsx` | Four count cards |
| `section-overnight-instructions.tsx` | Procedure accordion |
| `section-overnight-filters.tsx` | From / To default empty; Dept/Unit/Designation/Grade masters |
| `section-overnight-register.tsx` | `CommonDataTable` + split banner + export |
| `columns.tsx` / `record-actions.tsx` | Columns + leave/holiday badges + Edit / Delete / History |
| `sheet-overnight-form.tsx` | Add / Edit form + auto-split |
| `sheet-overnight-history.tsx` | Timeline history; **Cancel only** |

Backend: `services/roster-services/overnight-shift.service.ts`, `app/actions/roster-actions/overnight-shift.actions.ts`, `types/roster.ts` (`OvernightShiftRecord`, etc.).

### 2G.1 Header

- Print / PDF / Excel on the **table toolbar only**.
- **Recalculate Splits** live (rewrites day-split hours; no selected-row requirement).
- Green banner: hours split at midnight; attendance posted to allocation date. This split is an hours display for the overnight register. Payroll holiday pay does not split at midnight (Option A in `RUHUNU_HOSPITAL_TIMEFRAME.md`).

### 2G.2 Form sheets

| Sheet | Opens from | Notes |
|-------|------------|--------|
| Add Overnight Shift | Header | No selected-row requirement |
| Edit Overnight Shift | Row pencil | Prefill from live record; published/amended → form locked (use Roster Amendments) |
| Change History | Row clock | Timeline like Night Shifts; Cancel only |

Field behaviour (locked):

- Start/End **dates** required and editable on draft. Start/End **times** auto from Overnight Shift Type (**disabled** in UI; **server always uses ShiftType times**). Shift type also prefills allowance.
- **Auto Split Hours at Midnight** on: Day 1 / Day 2 / Total auto and disabled. Off: those three editable. OT and Allowance stay editable on draft.
- **Published / Amended lock (Duty-parity):** banner + fields / Save disabled; delete warns to use Roster Amendments (server rejects).
- Attendance allocation: **Shift Start Date** / **Shift End Date** / **Split Across Both Days** (default start).
- **Send to Payroll** maps to Payroll Ready.
- Status: **Draft / Pending Approval / Published / Amended** (from allocation; read-only in edit).
- **Edit only:** note card links to the same cell on Duty Roster (`?dutyDate&staffId&allocationId`) to change **duty place / department** — Overnight does not own a department picker.
- **Conflict strip (like Night):** live preview on staff + start date + shift type — hard-block same shift type / INT-R4 day limit; info when other duties exist that day (notes overnight spans Day 2). Save disabled while blocked. Leave / weekly-off soft warn + Continue via `acknowledgedWarnings` (same draft path as Night).

Sticky sheet header. Save calls create/update actions.

### 2G.3 Register

Columns include **Updated** and **Created**. Default From / To empty. Amber **Approved leave** and rose **Holiday** badges under Shift Start (Night / Duty parity). Filters: Department / Unit (masters + legacy dual-read), Designation / Staff Grade, Shift Type, Allocation, status.

---

## 2H. UI map — Public Holiday Shifts (Phase 0)

Gazetted holiday duties with holiday pay, lieu leave, and payroll posting. Same permission (`shift-roster`). Register page — **do not** auto-collapse the sidebar. Holiday dates come from the **HR Administration Holiday Calendar** master (`/holiday-calendar`).

```
┌─ Header ──────────────────────────────────────────────────────────────────┐
│ Public Holiday Shifts    [ Add Holiday Shift ] [ Bulk Assign Holiday Duty ]│
└───────────────────────────────────────────────────────────────────────────┘

┌─ Holiday Duties ─┐ ┌─ Staff on Holiday Duty ─┐ ┌─ Holiday Pay ─┐ ┌─ Lieu Days ─┐
│       164        │ │          118            │ │  LKR 0.92 M   │ │      72     │
└──────────────────┘ └─────────────────────────┘ └───────────────┘ └─────────────┘

┌─ Procedure accordion ─────────────────────────────────────────────────────┐
│ Add/Bulk conflict strip; browse filters; Lieu / Payroll flags             │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Search & Filters ────────────────────────────────────────────────────────┐
│ Holiday │ Type │ From │ To │ Dept │ Unit │ Designation │ Grade │ Pay │ …  │
│ [ Search ] [ Clear ]                                                      │
└───────────────────────────────────────────────────────────────────────────┘

┌─ Public Holiday Shift Register (CommonDataTable) ─────────────────────────┐
│ Green banner: Holiday Date master          [ Columns ] [ Print/PDF/Excel ]│
│ Staff │ Dept │ Unit │ Holiday │ Type │ Date (+ leave) │ Shift │ Hours │ … │
│ Allowance │ Location │ Lieu │ Status │ Updated │ Created │ Actions        │
└───────────────────────────────────────────────────────────────────────────┘
```

Key files under `app/(dashboard)/(roster-shifts)/public-holiday-shifts/`:

| File | Role |
|------|------|
| `page.tsx` | Access check + server actions (list, filters, form options, export) |
| `public-holiday-shifts-workspace.tsx` | Provider, header, instructions, filters, register, sheets |
| `public-holiday-shifts-ui-context.tsx` | Open Add / Edit / Bulk / History |
| `header-actions.tsx` | **Add Holiday Shift**, **Bulk Assign Holiday Duty** |
| `section-holiday-summary.tsx` | Four count cards |
| `section-holiday-instructions.tsx` | Procedure accordion |
| `section-holiday-filters.tsx` | From / To default empty; Dept/Unit/Designation/Grade masters |
| `section-holiday-register.tsx` | `CommonDataTable` + master banner + export |
| `columns.tsx` / `record-actions.tsx` | Columns + leave badge + Edit / Delete / History |
| `sheet-holiday-form.tsx` | Add / Edit / Bulk form + auto-fill |
| `sheet-holiday-history.tsx` | Timeline history; **Cancel only** |

### 2H.1 Header

- Print / PDF / Excel on the **table toolbar only**.
- **Bulk Assign Holiday Duty** requires **≥1** selected row (else toast), same as Shift Assignment.
- **Bulk Delete** (toolbar, delete permission): dedicated `bulkDeletePublicHolidayShiftsAction`; draft/pending/approved removable; published/amended counted as locked with Amendments message (partial deletes still revalidate).
- Green banner: holidays sourced from the Holiday Date master under HR Administration (`/holiday-calendar`).
- Filters: Department / Unit / Designation / Staff Grade from masters (+ legacy orphan dual-read), alongside Holiday / Type / Pay Rate / Status.

### 2H.2 Form sheets

| Sheet | Opens from | Notes |
|-------|------------|--------|
| Add Holiday Shift | Header | No selected-row requirement |
| Bulk Assign Holiday Duty | Header | Hides Staff; banner with selected count |
| Edit Holiday Shift | Row pencil | Prefill from live record; published/amended → form locked (use Roster Amendments) |
| Change History | Row clock | Timeline like Overnight; Cancel only |

Field behaviour (locked):

- Public Holiday, Staff (not Bulk), Shift, Pay Rate required.
- Layout: Holiday (full) → Holiday Type | Duty Date → Staff | Shift → remaining fields.
- Holiday selection auto-fills **Holiday Type** and **Duty Date** (both read-only cards from Holiday Calendar). Server derives allocation date from the holiday; client `dutyDate` is ignored.
- Shift auto-fills **Worked Hours** (editable). Staff is a **Combobox**. Working Location (institution) is read-only.
- **Duty place (Duty-parity):** switch **Use staff working department** (default on). Off → **Duty Department** Combobox scoped to staff institution. Optional **Location** → **Zone** / **Unit–Room** cascade (Location UI-only). Persist `dutyLocationDepartmentId` (+ name in `dutyLocation`), `dutyZoneId`, `dutyRoomId`.
- **Conflict strip:** live preview on staff + holiday date + shift — hard-block same shift type / INT-R4 day limit; info when other duties exist that day. Leave soft warn + Continue via `acknowledgedWarnings`.
- **Bulk Assign:** requires ≥1 selected register rows; unique `staffIds` from selection; one create per staff via `bulkCreatePublicHolidayShifts`. Soft leave/weekly-off preflight + Continue; hard skip same shift type / day limit; working-dept switch applies per staff (or one shared place when off). Toast created + skipped counts.
- Filter **Approval Status** uses **Selector** (constant list).
- Pay Rate: **1.50x / 2.00x / 2.50x**. Grant Lieu Leave maps to Lieu Leave Yes/No. Send to Payroll is **form only**.
- Status: **Pending Approval** (default) / **Approved** / **Rejected**. **Published** / **Amended** are system-only (set by Publish Roster / Roster Amendments) and **lock the whole form** (Duty-parity banner + Save disabled; delete → Amendments). Soft warn + Continue when other duties already exist that day.

Sticky sheet header. Save calls create/update/bulk actions.

### 2H.3 Register

Columns include **Updated** and **Created**. Default From / To empty. No Payroll Ready column. Amber **Approved leave** badge under Duty Date when leave covers that holiday duty (holiday name already has its own column).

---

## 3. Suggested folders

```
app/(dashboard)/(roster-shifts)/shift-roster/
  page.tsx
  header-actions.tsx
  shift-roster-workspace.tsx
  shift-roster-ui-context.tsx
  section-roster-summary.tsx
  section-roster-filters.tsx
  section-roster-grid.tsx
  roster-column-header.tsx
  shift-chip.tsx
  shift-legend.tsx
  record-actions.tsx
  sheet-roster-allocation-form.tsx
  sheet-roster-allocation-history.tsx
  sheet-roster-staff-view.tsx
  dialog-export-scope.tsx
  sample-data.ts

app/(dashboard)/(roster-shifts)/shift-types/
  page.tsx
  shift-types-workspace.tsx
  shift-types-ui-context.tsx
  header-actions.tsx
  section-shift-type-summary.tsx
  section-shift-type-filters.tsx
  section-shift-type-register.tsx
  columns.tsx
  record-actions.tsx
  sheet-shift-type-form.tsx
  sheet-shift-type-history.tsx
  sample-data.ts

app/(dashboard)/(roster-shifts)/shift-assignment/
  page.tsx
  shift-assignment-workspace.tsx
  shift-assignment-ui-context.tsx
  header-actions.tsx
  section-assignment-summary.tsx
  section-assignment-filters.tsx
  section-assignment-register.tsx
  columns.tsx
  record-actions.tsx
  sheet-assignment-form.tsx
  sheet-assignment-history.tsx
  sample-data.ts

app/(dashboard)/(roster-shifts)/duty-roster/
  page.tsx
  duty-roster-workspace.tsx
  duty-roster-ui-context.tsx
  header-actions.tsx
  section-duty-summary.tsx
  section-duty-filters.tsx
  section-duty-instructions.tsx
  section-duty-register.tsx
  columns.tsx
  record-actions.tsx
  sheet-duty-form.tsx
  sheet-duty-history.tsx

app/(dashboard)/(roster-shifts)/roster-amendments/
  page.tsx
  roster-amendments-workspace.tsx
  roster-amendments-ui-context.tsx
  header-actions.tsx
  section-amendment-summary.tsx
  section-amendment-filters.tsx
  section-amendment-register.tsx
  columns.tsx
  record-actions.tsx
  sheet-amendment-form.tsx
  sheet-amendment-history.tsx
  sample-data.ts

app/(dashboard)/(roster-shifts)/night-shifts/
  page.tsx
  night-shifts-workspace.tsx
  night-shifts-ui-context.tsx
  header-actions.tsx
  section-night-summary.tsx
  section-night-instructions.tsx
  section-night-filters.tsx
  section-night-register.tsx
  columns.tsx
  record-actions.tsx
  sheet-night-shift-form.tsx
  sheet-night-shift-history.tsx
  sample-data.ts

app/(dashboard)/(roster-shifts)/overnight-shifts/
  page.tsx
  overnight-shifts-workspace.tsx
  overnight-shifts-ui-context.tsx
  header-actions.tsx
  section-overnight-summary.tsx
  section-overnight-instructions.tsx
  section-overnight-filters.tsx
  section-overnight-register.tsx
  columns.tsx
  record-actions.tsx
  sheet-overnight-form.tsx
  sheet-overnight-history.tsx
  sample-data.ts

app/(dashboard)/(roster-shifts)/public-holiday-shifts/
  page.tsx
  public-holiday-shifts-workspace.tsx
  public-holiday-shifts-ui-context.tsx
  header-actions.tsx
  section-holiday-summary.tsx
  section-holiday-instructions.tsx
  section-holiday-filters.tsx
  section-holiday-register.tsx
  columns.tsx
  record-actions.tsx
  sheet-holiday-form.tsx
  sheet-holiday-history.tsx

# Dynamic layers (Phase 1+)
types/roster.ts
lib/mappers/
  shift-type-form.mapper.ts
  shift-assignment-form.mapper.ts
  shift-roster-form.mapper.ts
  duty-roster-form.mapper.ts
  roster-amendment-form.mapper.ts
  holiday-calendar.mapper.ts
services/roster-services/
  roster-shared.ts
  shift-type.service.ts
  shift-assignment.service.ts
  shift-roster.service.ts          # period header + allocations (week)
  duty-roster.service.ts           # same allocations, filtered by date
  roster-amendment.service.ts
  holiday-calendar.service.ts
  night-shift.service.ts           # query + extra fields; not a 2nd table
  overnight-shift.service.ts
  public-holiday-shift.service.ts
app/actions/roster-actions/
  shift-type.actions.ts
  shift-assignment.actions.ts
  shift-roster.actions.ts
  duty-roster.actions.ts
  roster-amendment.actions.ts
  holiday-calendar.actions.ts
  night-shift.actions.ts
  overnight-shift.actions.ts
  public-holiday-shift.actions.ts
```

Activity log examples: `shift-roster.visited`, `shift-types.visited`, `shift-types.created`, `shift-roster.published`, `roster-amendments.approved`. Entity types match the collection (`ShiftType`, `StaffShiftAssignment`, `ShiftRoster`, `RosterAllocation`, `RosterAmendment`, `HolidayCalendar`). Night / Overnight / Holiday actions still log against `RosterAllocation`.

---

## 4. Permissions (register in Phase 0)

Unmapped routes stay open. Register before shipping the page.

**One resource for the whole Roster & Shifts group.**

Checklist:

1. `types/user-group.ts` → `{ id: 'shift-roster', name: 'Roster & Shifts' }`
2. `lib/permissions.ts` → map `/roster-shifts`, `/shift-roster`, `/shift-types`, `/shift-assignment`, `/duty-roster`, `/roster-amendments`, `/night-shifts`, `/overnight-shifts`, `/public-holiday-shifts` → `shift-roster`
3. Sidebar `hasAccess` for `/roster-shifts` (Guide first), `/shift-roster`, `/shift-types`, `/shift-assignment`, `/duty-roster`, `/roster-amendments`, `/night-shifts`, `/overnight-shifts`, `/public-holiday-shifts` under **Roster & Shifts**
4. Pages `checkRouteAccess` → `/unauthorized-access`
5. Mutations: `requirePermission('shift-roster', action)` — no extra resources for Night vs Roster
6. Client buttons: `usePermissions().has('shift-roster', …)`
   - **view** — load lists / grid / Guide
   - **edit** — allocate, save draft, Duty swap/replace, assignment update
   - **add** or **edit** — publish, amendment approve/reject
   - View-only cannot publish
7. `breadcrumbs.tsx` → `roster-shifts` (Guide), `shift-roster`, `shift-types`, `shift-assignment`, `duty-roster`, `roster-amendments`, `night-shifts`, `overnight-shifts`, `public-holiday-shifts`
8. Grant on Auth User Group; user re-logins

---

## 5. Development phases

**UI first is done.** Do not start Prisma until this doc’s Phase 1 collection map is accepted (locked 17 Aug 2026). Then `schema.prisma` + `db push`.

**Group sequence (v1 persist):**

```
D0  Phase 0 UI (done; minor polish allowed)
D1  Shared collections + types  (no UI wiring)
D2  Shift Types CRUD
D3  Shift Assignment CRUD
D4  Shift Roster read (Load Roster)
D5  Shift Roster draft write (sheet allocate; drag persist later)
D6  Publish / copy / fill
D7  Duty Roster → same RosterAllocation store
D8  Roster Amendments (apply on Approve)
D9  Night Shifts register (derived)
D10 Overnight Shifts register (derived + stored splits)
D11 Public Holiday Shifts + HolidayCalendar stub
    → later: live cards / export / hardening / OT Process Staff Shift
```

Inside each slice:

```
Types/Zod → Service → Actions (permissions + activity log) → wire UI → smoke test
```

Pages must not call Prisma. No business rules in components. Finish a slice’s “Done when” before starting the next. Do not persist Night, Duty, or Holiday as a second copy of the week.

---

### Shift Roster — Phase 0 — UI interfaces

**Goal:** Pixel-close shell of the mock. No Mongo collection required.

| Work |
|------|
| Route group `(roster-shifts)/shift-roster` |
| `page.tsx` — `checkRouteAccess`, `CommonManagerHeader`, compose sections |
| Sample summary + filters + grid from `sample-data.ts` |
| **Module-specific table** (not `CommonDataTable`) with `ShiftChip` + legend |
| Allocate / Edit / History **sheets** (toast save; History Cancel-only) |
| Header / filter / export actions toast only |
| Permission resource + route map + sidebar + breadcrumb |
| Desktop sidebar auto-collapsed on `/shift-roster` (Channeling pattern + toggle) |
| `logActivityNonBlocking` on visit (`shift-roster.visited`) |

| Done when |
|-----------|
| [x] `/shift-roster` matches the mock (header, 4 cards, filters, weekly grid) |
| [x] Table is **not** `CommonDataTable`; visual structure matches other HRM cards/tables |
| [x] Non-admin without grant is redirected |
| [x] Fill / Save / Publish / Copy / Print / Export / Allocate do not write to the DB |
| [x] Allocate / Edit / History open as sheets |
| [x] Layout accepted for dynamic work (minor style / component polish allowed) |

**Out of scope for Phase 0:** Prisma models, Zod, real drag-and-drop persist, print/export files.

---

## 5B. Development phases — Shift Types

```
Phase 0: Static UI (done)
  → D1 schema includes ShiftType
    → D2: CRUD
      → Duplicate persist / bulk activate with CRUD
        → Live summary + export after register is live
          → Block delete if allocations exist
            → Roster chips / OT consume live ShiftType (after D4+)
```

### Shift Types — Phase 0 — UI interfaces

> Historical layout checklist. Current behaviour is the locked decisions at the top and §2B / §11.2 (persisted CRUD, in-use field lock, Bulk Activate rule, holiday badges).

| Work |
|------|
| Route `(roster-shifts)/shift-types` — sheets only (no add/edit routes) |
| List: header, 4 cards, filters, `CommonDataTable` + Created/Updated |
| Form / History sheets: Formik + Yup; Save/Update/Duplicate toast; History Cancel-only |
| Map `/shift-types` → `shift-roster`; sidebar + breadcrumb |
| `shift-types.visited` activity on list |

| Done when |
|-----------|
| [x] `/shift-types` matches the mock (sheets + register) |
| [x] Register uses **CommonDataTable** (not roster custom grid) |
| [x] Add/Edit/Duplicate/History are sheets; no Prisma writes |
| [x] Layout accepted for dynamic work (minor style / component polish allowed) |

### Shift Types — D2 — CRUD (after D1)

| Layer | Work |
|-------|------|
| Service | list (paged + filters), get, create, update, delete; allocate `SHF-n` |
| Actions | `requirePermission('shift-roster', …)` |
| UI | Wire list Search + form Save/Update/Delete |

| Done when |
|-----------|
| [x] Create appears in register as Active/Inactive |
| [x] Edit loads form; delete removes row (or soft-status if locked) |

### Shift Types — D2 follow-ons (summary)

| Phase | Outcome |
|-------|---------|
| **3** | Duplicate Shift; Bulk Activate |
| **4** | Live summary cards; export against real rows |
| **5** | Permissions matrix; smoke; refuse delete when allocations reference the type |
| **later** | Roster / OT consume live `ShiftType` |

Auto Assign that **writes calendar cells** waits until D5 (allocations exist). Duplicate / Bulk Activate stay in D2 if they only touch `ShiftType`.

---

## 5C. Development phases — Shift Assignment

```
Phase 0: Static UI (done)
  → D1 schema includes StaffShiftAssignment
    → D3: CRUD
      → Bulk assign persist
        → Auto Assign that creates allocations waits for D5
          → Live summary + export
```

### Shift Assignment — Phase 0 — UI interfaces

| Work |
|------|
| Route `(roster-shifts)/shift-assignment` — sheets only |
| List: header, 4 cards, filters, `CommonDataTable` + Created/Updated |
| Assign / Bulk / Edit / History sheets; History Cancel-only (historical: Phase 0 used a toast-only save; the sheets now save to the database) |
| Map `/shift-assignment` → `shift-roster`; sidebar + breadcrumb |
| `shift-assignment.visited` activity on list |

| Done when |
|-----------|
| [x] `/shift-assignment` matches the mock (sheets + register) |
| [x] No header Save / Remove Assignment |
| [x] Bulk Assign requires ≥1 selected row |
| [x] Layout accepted for dynamic work (minor style / component polish allowed) |

---

## 5D. Development phases — Duty Roster

```
Phase 0: Static UI (done)
  → D1 schema (Duty is a view, not a collection)
    → D7: point UI at RosterAllocation by date
      → Swap / replace persist (draft only; published → amendment)
        → Attendance enum + live summary + export
```

Weekly / Monthly views are date-range lists on `/duty-roster` (not a second grid).

### Duty Roster — Phase 0 — UI interfaces

| Work |
|------|
| Route `(roster-shifts)/duty-roster` — sheets + swap confirm |
| List: header, 4 cards, filters, `CommonDataTable` + Created/Updated |
| Daily list plus Weekly (Sun–Sat) / Monthly date-range lists; table-only Print/PDF/Excel |
| Assign / Swap / Replace / Edit / History sheets; History Cancel-only |
| Map `/duty-roster` → `shift-roster`; sidebar + breadcrumb (sidebar stays expanded) |
| `duty-roster.visited` activity on list |

| Done when |
|-----------|
| [x] `/duty-roster` matches the mock (sheets + register + swap confirm) |
| [x] Weekly / Monthly toast; Print/PDF/Excel on table only |
| [x] Swap Save opens confirm dialog |
| [x] Layout accepted for dynamic work (minor style / component polish allowed) |

---

## 5E. Development phases — Roster Amendments

```
Phase 0: Static UI (done)
  → D1 schema includes RosterAmendment
    → D8: CRUD of amendment requests
      → Approve applies to RosterAllocation (mark Amended); Reject does not
        → Live summary + export
```

### Roster Amendments — Phase 0 — UI interfaces

| Work |
|------|
| Route `(roster-shifts)/roster-amendments` — sheets + approve/reject confirm |
| List: header, 4 cards, filters, `CommonDataTable` + Created/Updated |
| Table-only Print/PDF/Excel; Approve/Reject need ≥1 selected pending/draft row |
| New / Edit / History sheets; History Cancel-only; locked rows hide edit/delete |
| Map `/roster-amendments` → `shift-roster`; sidebar + breadcrumb (sidebar stays expanded) |
| `roster-amendments.visited` activity on list |

| Done when |
|-----------|
| [x] `/roster-amendments` matches the mock (sheets + register + confirms) |
| [x] Approve / Reject require selection; Print/PDF/Excel on table only |
| [x] Approved / Rejected rows hide Edit and Delete |
| [x] Layout accepted for dynamic work (minor style / component polish allowed) |

---

## 5F. Development phases — Night Shifts

```
Phase 0: Static UI (done)
  → D1 extra fields on RosterAllocation (not a NightShift collection)
    → D9: list allocations where ShiftType.isNightShift
      → Add only if staff + date has no cell; consecutive-night count in service
        → Live summary + export
```

### Night Shifts — Phase 0 — UI interfaces

| Work |
|------|
| Route `(roster-shifts)/night-shifts` — sheets only |
| List: header, 4 cards, filters, `CommonDataTable` + Created/Updated |
| Table-only Print/PDF/Excel; consecutive nights > 3 red badge + banner |
| Add / Edit / History sheets; History Cancel-only; published/amended form lock (Duty-parity) |
| Map `/night-shifts` → `shift-roster`; sidebar + breadcrumb (sidebar stays expanded) |
| `night-shifts.visited` activity on list |

| Done when |
|-----------|
| [x] `/night-shifts` matches the mock (sheets + register + policy badge) |
| [x] Print/PDF/Excel on table only; Start/End auto from shift type |
| [x] Status shows Draft / Published / Amended from allocation |
| [x] Layout accepted for dynamic work (minor style / component polish allowed) |
| [x] **D9:** Live register from `RosterAllocation` where `ShiftType.isNightShift` |

---

## 5G. Development phases — Overnight Shifts

```
Phase 0: Static UI (done)
  → D1 overnight split fields on RosterAllocation
    → D10: list allocations where ShiftType.isOvernight
      → Persist stored Day 1 / Day 2 / Total + allocation date
        → Recalculate Splits writes those fields; live summary + export
```

### Overnight Shifts — Phase 0 — UI interfaces

| Work |
|------|
| Route `(roster-shifts)/overnight-shifts` — sheets only |
| List: header, 4 cards, filters, `CommonDataTable` + Created/Updated |
| Table-only Print/PDF/Excel; Recalculate Splits toast; midnight-split banner |
| Add / Edit / History sheets; Auto Split local calc; History Cancel-only |
| Map `/overnight-shifts` → `shift-roster`; sidebar + breadcrumb (sidebar stays expanded) |
| `overnight-shifts.visited` activity on list |

| Done when |
|-----------|
| [x] `/overnight-shifts` matches the mock (sheets + register + split banner) |
| [x] Auto Split fills Day 1 / Day 2 / Total from start/end; Recalculate toast |
| [x] Status shows Draft / Pending Approval / Published / Amended from allocation |
| [x] Layout accepted for dynamic work (minor style / component polish allowed) |
| [x] **D10:** Live register from `RosterAllocation` where `ShiftType.isOvernight` |

---

## 5H. Development phases — Public Holiday Shifts

```
Phase 0: Static UI (done)
  → D1 HolidayCalendar stub + holiday fields on RosterAllocation
    → D11: list allocations on holiday dates
      → Add / Bulk create allocations only when staff + date is empty
        → Lieu / payroll flags only; live summary + export
```

### Public Holiday Shifts — Phase 0 — UI interfaces

| Work |
|------|
| Route `(roster-shifts)/public-holiday-shifts` — sheets only |
| List: header, 4 cards, filters, `CommonDataTable` + Created/Updated |
| Table-only Print/PDF/Excel; Bulk Assign needs ≥1 selected; Holiday Date banner |
| Add / Edit / Bulk / History sheets; auto-fill holiday/shift/staff; History Cancel-only |
| Map `/public-holiday-shifts` → `shift-roster`; sidebar + breadcrumb (sidebar stays expanded) |
| `public-holiday-shifts.visited` activity on list |

| Done when |
|-----------|
| [x] `/public-holiday-shifts` matches the mock (sheets + register + master banner) |
| [x] Holiday fills Type + Date; Shift fills Hours; Staff fills Location; Bulk hides Staff |
| [x] Status includes Draft / Pending Approval / Approved / Rejected / Amended |
| [x] Layout accepted for dynamic work (minor style / component polish allowed) |

---

### D1 — Foundation (shared — locked 17 Aug 2026)

**Goal:** Six collections + shared types. Do **not** add `NightShift`, `DutyRoster`, or `PublicHolidayShift` tables. Staff employment `roster` string stays a snapshot label until a Roster master exists.

**Do not invent extra collections.** Schema is in `prisma/schema.prisma`; types in `types/roster.ts`.

```
Staff 1──* StaffShiftAssignment
Staff 1──* RosterAllocation
Staff 1──* RosterAmendment
ShiftType 1──* StaffShiftAssignment
ShiftType 1──* RosterAllocation
ShiftRoster 1──* RosterAllocation
HolidayCalendar 1──* RosterAllocation   (optional holidayId on the cell)
```

| Topic | Locked decision |
|-------|-----------------|
| Collections | **Six** — `ShiftType`, `StaffShiftAssignment`, `ShiftRoster` (period header), `RosterAllocation` (the store), `RosterAmendment`, `HolidayCalendar` (v1 stub) |
| Shift type codes | **`SHF-n`** via `generateRecordCode('SHF')` — not fixed `D`/`E`/`N` PKs |
| Shift types seed | Optional starter Day/Evening/Night/Off/Leave rows still use `SHF-n` |
| Assignment codes | `generateRecordCode`: `SA-1` |
| Roster period codes | `generateRecordCode`: `SR-1` |
| Amendment codes | `generateRecordCode`: `RA-1` |
| Holiday calendar codes | `generateRecordCode`: `HOL-1` |
| Roster period | One `ShiftRoster` per department + unit + roster name + from/to |
| Status (period) | `draft` → `published` only (no multi-step approval in v1) |
| Status (cell) | Follows the period; `amended` after an approved amendment |
| Status (assignment) | `active` / `pending` / `inactive` |
| Status (amendment) | `draft` / `pending_approval` / `approved` / `rejected` |
| Status (shift type) | Active / Inactive (or `status` 0\|1 like leave types) |
| Allocation uniqueness | **`@@unique([staffId, date, shiftTypeId])`** — multiple different shift types/day OK up to INT-R4; same shift type on the same day blocked; overlapping time windows also rejected |
| Fill / copy | Empty days only (copy shifts the source duties onto the loaded range); never insert a second row for the same staff+date+**shiftType**; time-overlap still blocked |
| Leave on a cell | `isLeave` is a cache of approved leave covering that duty. The Shift Roster does not create or cancel a Leave Application. Cancel the leave in Leave Applications to roster the day again |
| Duty extras on the cell | `dutyLocation`, supervisor id/name snapshots, `attendance` (`present` \| `late` \| `absent` \| null), comments |
| Overnight on the cell | Start/end date-time; stored `day1Hours` / `day2Hours` / `totalHours`; attendance allocation date (`shift_start` \| `shift_end`) |
| Holiday on the cell | Optional `holidayId`; `payRate` (`1.50` \| `2.00` \| `2.50`); `holidayAllowance`; `grantLieuLeave`; `sendToPayroll`; `dutyLocationDepartmentId` FK + `dutyLocation` name snapshot |
| Night extras on the cell | Night hours / OT / allowances as stored floats when the shift type is night; consecutive nights **computed** in the service (not a stored counter as source of truth) |
| Hours / OT | Stored floats on the allocation; derive from shift type duration when creating the cell |
| Snapshots | Department / unit / roster **strings** on `ShiftRoster` and on each allocation (same pattern as Overtime). Roster string = `ManageRoster.code` (**INT-R3** / dual-read legacy orphans) |
| Staff roster field | Employment `roster` string = Manage Roster **code** (**INT-S3**). No Prisma FK required in v1 |
| Publish lock | After `published`, allocate / swap / edit **rejected** in service except via approved `RosterAmendment` |
| Permissions | One resource `shift-roster`. View-only cannot publish |
| Derived screens | Night / Overnight / Holiday query `RosterAllocation`; **Add** creates an allocation when staff+date+**shiftType** is free (same uniqueness + overlap rules as Allocate) |
| Phase 0 status badges | Duty/Night/Holiday labels stay in the UI. Wiring: Draft = period `draft`, Published = period `published`, Amended = cell after D8. Independent `pending_approval` on derived screens is **not** a second workflow |

| Done when |
|-----------|
| [x] Domain table above is **locked** (edit this doc if product disagrees) |
| [x] Models in `schema.prisma` + Staff relations both sides |
| [x] `types/roster.ts` — statuses, payloads, list params, DTOs |
| [x] `prisma db push` applied locally (`rh-hrm`) |

---

### D2 — Shift Types CRUD

**Goal:** First live register. Leave Types pattern.

| Layer | Work |
|-------|------|
| Service | list (paged + filters), get, create, update, delete; allocate `SHF-n` |
| Actions | `requirePermission('shift-roster', …)` |
| UI | Wire `/shift-types` Search + form Save/Update/Delete/Duplicate |

| Done when |
|-----------|
| [x] Create appears in register as Active/Inactive |
| [x] Edit loads form; delete refuses when allocations or assignments reference the type |

---

### D3 — Shift Assignment CRUD

**Goal:** Standing rules. Does **not** write calendar cells yet.

| Layer | Work |
|-------|------|
| Service | list, get, create, update, delete, bulk assign (same payload × N staff); `SA-n` |
| Actions | strip client audit / status |
| UI | Wire `/shift-assignment`; Bulk still requires ≥1 selected |

| Done when |
|-----------|
| [x] Assign / Edit persist; Bulk writes one row per selected staff |
| [x] Overlapping effective dates for the same staff + same shift type rejected in the service |
| [x] Roster-first UI + `manageRosterId` on create |
| [x] **INT-H2** — service rejects staff whose employment roster ≠ selected Manage Roster code |
| [x] **INT-H5** — service rejects inactive shift types on create/update |

Auto Assign that **creates week cells** waits for D5.

---

### D4 — Load roster (read)

**Goal:** Filters + **Load Roster** replace sample rows. No writes yet.

| Layer | Work |
|-------|------|
| Service | List staff in scope; load `ShiftRoster` + `RosterAllocation` for from/to |
| Actions | `requirePermission('shift-roster', 'view')` |
| UI | Load Roster / Clear; empty state; chips from live `ShiftType` (not hardcoded `D`/`E`/`N` PKs) |

| Done when |
|-----------|
| [x] Load Roster shows real staff for the selected filters |
| [x] Existing allocations appear as chips; empty cells stay blank |
| [x] Pagination is server-side (`page` / `limit`) |
| [x] No save / publish yet |

---

### D5 — Allocate + save draft

**Goal:** Persist cells as part of a `draft` period. **Sheet allocate first.** Drag-and-drop persist is **done** (draft-only — Phase D).

| Layer | Work |
|-------|------|
| Service | Create/update `ShiftRoster` as `draft`; upsert/delete allocations; derive hours; reject `staffId+date+shiftType` collisions + time overlap |
| Actions | `add` / `edit`; strip client audit / status |
| UI | Allocate Shift sheet (no leave switch, no OT input), Extra Duty sheet; sheet buttons save drafts directly (`Save Duty`, `Save Extra Duty`); no period-level save |

| Done when |
|-----------|
| [x] Every allocation persists as a draft immediately; header shows Draft / Published |
| [x] Reload after Save shows the same chips on Shift Roster |
| [x] Leave is not typed. Approved leave sets `isLeave`; a new or moved manual duty on that day is refused |
| [x] Duplicate staff+date+shiftType (and time overlap) is rejected safely |

---

### D6 — Publish / copy / fill

**Goal:** Workflow and copy helpers.

| Action | Behaviour |
|--------|-----------|
| Publish Roster | Period `draft` → `published`; set `publishedAt` / `publishedBy`; cells inherit published |
| Fill from Assignments | Draft duties from saved shift assignments for the current filters (empty cells) |
| Copy from previous period | Copy a previous week, previous month, the period before this one, or custom dates into the loaded range, into empty cells only — never a second row for the same staff+date+shiftType |
| Copy preview | Dialog preview and save use the same rules (`lib/helpers/roster/copy-period.ts`); skip reasons: weekly off, already has a duty, outside range, failed a roster rule |
| Clear drafts for this range | Shift Roster drafts only; published, amended and other-module duties are never deleted |

| Done when |
|-----------|
| [x] Publish is idempotent; further allocate/swap on those dates fails without an amendment |
| [x] Copy from previous period (previous week) creates drafts with the pattern shifted by 7 days |
| [x] Activity log on publish / copy |
| [x] Create Fixed Roster wizard removed — Fill from Assignments is the bulk fill |

---

### D7 — Duty Roster on the same store

**Goal:** `/duty-roster` daily list is `RosterAllocation` filtered by duty date. No second table.

| Layer | Work |
|-------|------|
| Service | Same upsert as D5; Swap / Replace = two (or one) allocation updates in a transaction |
| UI | Load by date; Assign / Swap / Replace / Edit; weekly/monthly still toast |
| Publish lock | Swap on a published date → service error pointing at Amendments |

| Done when |
|-----------|
| [x] Duty list for a given date matches Shift Roster chips for that date |
| [x] Swap in draft persists; both screens show the new shifts |
| [x] Attendance Present / Late / Absent stores on the cell |
| [x] Published date rejects direct swap |

---

### D8 — Roster Amendments

**Goal:** Only path to change a **published** cell.

| Layer | Work |
|-------|------|
| Service | CRUD amendment; Approve updates the allocation + marks `amended`; Reject leaves the cell |
| UI | New / Edit / History; header Approve / Reject need ≥1 selected pending/draft row |

| Done when |
|-----------|
| [x] Approve changes the live cell; Shift Roster and Duty Roster both show it |
| [x] Reject does not change the cell |
| [x] Approved / Rejected rows hide Edit and Delete |
| [x] New / Edit / History sheets on live data |
| [x] Header Approve / Reject require ≥1 selected draft/pending row |

---

### D9 — Night Shifts (derived)

**Goal:** List + extra fields for allocations whose `ShiftType.isNightShift`.

| Work |
|------|
| Query `RosterAllocation` join `ShiftType` |
| Consecutive nights: count prior adjacent night allocations in the service; **> 3** red badge |
| Add: create allocation when staff+date+**shiftType** is free (multi-shift day OK up to INT-R4) |
| Status display follows the cell/period — no parallel approve workflow |
| `sendToPayroll` flag only |

| Done when |
|-----------|
| [x] Night register shows live night-flagged cells |
| [x] Exception Add refuses same staff+date+shiftType |
| [x] Consecutive nights > 3 show red badge + summary alert count |
| [x] Create / update / delete / history wired via actions |
| [x] Table Print/PDF/Excel export from server |
| [x] `sendToPayroll` flag persisted on allocation |

---

### D10 — Overnight Shifts (derived)

**Goal:** Same as Night, for `ShiftType.isOvernight`.

| Work |
|------|
| Persist stored Day 1 / Day 2 / Total + allocation date |
| Recalculate Splits writes those fields from start/end |
| Add refuses same staff + date + **shiftType** (multi-shift day OK up to INT-R4; time overlap blocked on draft) |

| Done when |
|-----------|
| [x] Overnight register shows live overnight-flagged cells |
| [x] Recalculate updates stored split hours |
| [x] Create / update / delete / history wired via actions |
| [x] Table Print/PDF/Excel export from server |
| [x] Auto Split computes Day 1 / Day 2 / Total from start/end times |
| [x] `sendToPayroll` flag persisted on allocation |
| [x] Add refuses same staff+date+shiftType; conflict strip + leave/weekly-off soft warn |
| [x] Edit note links to Duty Roster for duty place / department |

---

### D11 — Public Holiday Shifts + calendar stub

**Goal:** `HolidayCalendar` rows (v1 stub). Register = allocations whose date matches a holiday (or `holidayId` set).

| Work |
|------|
| CRUD holiday calendar (seed Nikini Poya, May Day, Independence Day as a start) |
| List/join allocations on those dates |
| Pay rate / allowance / `grantLieuLeave` / `sendToPayroll` on the cell (`sendToPayroll` flag only; **`grantLieuLeave` now syncs Leave** — see §11.8 / §11.11) |
| Add / Bulk: create allocations only for selected staff with empty date cells |

| Done when |
|-----------|
| [x] Holiday register lists live cells on holiday dates (`holidayId` / calendar join) |
| [x] Bulk Assign creates per selected staff; skips same shift type / day limit; leave/weekly-off soft warn + Continue |
| [x] v1 shipped flags only; **superseded:** `grantLieuLeave` now calls Leave grant sync (Leave Manager Phase B). `sendToPayroll` still flag-only |

---

### Later / external (do not reopen completed D-slices)

| Item | Notes |
|------|--------|
| Live summary cards + conflicts | **Done** on Shift Roster (service counts + overlap detail list) |
| Print / PDF / Excel | **Done** on Shift Roster + flat registers |
| Duty Weekly / Monthly views | **Done** as date-range lists on `/duty-roster`; calendar grid stays on Shift Roster |
| Drag-and-drop persist | **Removed** — Duty details (Replace / Remove on Shift Roster drafts) replaces it |
| Create Fixed Roster (header wizard and named templates) | Removed. Fill from Assignments is the bulk fill from saved Fixed assignments |
| Overtime Process Staff Shift | Still open — replace OT sample fill with published roster **read** (Phase F / Overtime) |
| Leave overlap (**INT-L2**) | **Shift Roster (current):** approved leave hard-blocks a new or moved manual duty and extra duty. Fill / Copy write the chip and set `isLeave`. Pending leave is a hint. `isLeave` is synced when a leave is approved or cancelled. **Still soft warn + Continue:** Duty Roster, Swap, Replace, Night, Overnight, Public Holiday, and Amendments. Not on standing Shift Assignment create. Whole-day leave, Colombo civil-day bounds. **Continue ≠ cancel leave** — entitlement undo is Leave **Cancel** only (see `LEAVE_MANAGER_GUIDE.md` §3.6 / Phase 5b). |
| Weekly off | **Shift Roster Fill / Auto Assign / Copy:** skip the day and report the count. **Manual allocate and extra duty:** soft warn + Continue. Duty Swap / Replace and the other duty screens still soft warn. |
| RFID / attendance engine | See `STAFF_ATTENDANCE_ARCHITECTURE.md`; enum on the cell is enough for D7; confirm sync is HR-gated |
| Real Holiday Date master | **Done** — HR Administration `/holiday-calendar`; keep Roster as read consumer |
| Department / Unit / Designation / Grade masters | Still open — `HR_ADMINISTRATION_GUIDE.md` §31–32 → roster filter options (Phase F) |
| **Manage Rosters integration (INT-R3 / R7)** | **Done** — see **§1.1** |
| Enforce `shiftsPerPersonPerDay` (INT-R4 / R8) | **Done** — allocate / fill-copy / publish |
| Staff employment roster value | **Done (INT-S3)** — string = Manage Roster **code** (not ObjectId / Prisma FK) |
| HR Admin Manage Shifts | **Not required**; deferred — `HR_ADMINISTRATION_GUIDE.md` §34. Keep `/shift-types` |
| If Manage Shifts (A/B) ships later | Shared roster-scoped option loaders; Assignment / Duty / grids / Night / Overnight / PH follow §34 |
| Multi-step approval | **Not** in v1 |

---

## 6. Domain notes (locked)

- Audit: `createdBy` / `updatedBy` / `publishedBy` are Auth User ObjectIds — **no** cross-DB Prisma relation.
- Do not put Prisma in pages.
- Do not trust client `status` or audit fields on save.
- Cell Leave is **not** a Leave Application. `grantLieuLeave` **does** credit the Lieu leave type entitlement via `LieuLeaveGrant` (Leave Manager Phase B) — it still does **not** create a Leave Application.
- Shift type codes are **`SHF-n`**. Chips may still **display** D/E/N labels from the type; those labels are not primary keys.
- Staff employment `roster` stores `ManageRoster.code` (**INT-S3**). No Prisma FK required.
- Overtime must not call a fake roster API — Process Staff Shift waits on an Overtime-side published-roster **read** (Phase F).
- Mongo: enforce `@@unique([staffId, date, shiftTypeId])` plus time-overlap checks; fill/copy upsert empty cells or shift dates — never insert-on-top of an existing same-type cell.

---

## 7. Shared utilities

| Utility | Use |
|---------|-----|
| `CommonManagerHeader` | Page title + header actions |
| `@archmage/ui` `Card`, `Badge`, `Button` | Cards, status, actions |
| `CommonDataTable` | Flat registers (Shift Types, Assignment, Duty, Amendments, Night, Overnight, Holiday) |
| `@/components/ui/table` | Shift Roster grid primitives (not `CommonDataTable`) |
| `@/lib/utils/date` | Week / month labels |
| `usePermissions` | Hide write actions without grant |

---

## 8. Pitfalls

1. **Do not** put Prisma in pages — services only.
2. **Do not** use `CommonDataTable` for the roster grid — chips, sticky days, and drag-and-drop do not fit it. Keep the **same card/table styling**.
3. Register `/shift-roster`, `/shift-types`, `/shift-assignment`, `/duty-roster`, `/roster-amendments`, `/night-shifts`, `/overnight-shifts`, and `/public-holiday-shifts` in `ROUTE_TO_RESOURCE` (same `shift-roster` resource) or the routes stay open.
4. Permission changes need re-login (JWT snapshot).
5. Do not reintroduce toast no-ops for Save / Publish / Copy / Swap / Allocate / Fill from Assignments — those paths are live. Do not restore the removed Create Fixed Roster wizard.
6. Do not merge allocations into Staff or Leave Application documents. **Do** sync Leave via `lieu-leave-grant.service` when `grantLieuLeave` + eligible status (soft id + ledger — no Prisma FK to Leave).
7. Do not create `NightShift`, `DutyRosterRow`, or `PublicHolidayShift` collections — query / extra fields on `RosterAllocation`.
8. Do not block remaining polish on OT Process Staff Shift — that is deferred/external (Phase F / product).
9. Process Staff Shift in Overtime must not invent a fake roster API — consume published `RosterAllocation` via a real read.
10. Fill/copy must respect `staffId+date+shiftType` uniqueness and time-overlap (empty cells only / shift dates).

---

## 9. Related docs

- `apps/hrm/docs/HRM_DEVELOPMENT_GUIDELINES.md` — architecture, Staff reference
- `apps/hrm/docs/LEAVE_MANAGER_GUIDE.md` — leave phases and UI map (copy this process)
- `apps/hrm/docs/OVERTIME_MANAGER_GUIDE.md` — Process Staff Shift waits on published-roster read (Phase F)
- `apps/hrm/docs/PERMISSION_FLOW.md` — route/resource gating
- `apps/hrm/docs/STAFF_MANAGER_GUIDE.md` — Employment membership + standing-assignments panel (§7); **INT-H1**
- `apps/hrm/docs/HR_ADMINISTRATION_GUIDE.md` — Manage Rosters / Change Staff; §32 **INT-H*** hardening backlog
- `apps/hrm/prisma/schema.prisma` — six roster collections (D1)

---

## 10. Post-review hardening TODO (this module)

Canonical table: `HR_ADMINISTRATION_GUIDE.md` §32 (**INT-H***). Roster & Shifts owners:

- [x] **INT-H2** (Must) — `createAssignmentRecord` / bulk / update: staff `employment.roster` must equal resolved Manage Roster **code**
- [x] **INT-H5** (Should) — reject inactive shift types on create/update
- [x] **INT-H6** (Should) — case-insensitive roster-code membership in getShiftAssignmentRosterScope (and peer lookups)
- [x] **INT-H7** (Should) — overlap ignores inactive; ctive/pending still block
- [x] **INT-R4 / R8** — enforce shiftsPerPersonPerDay on allocate / fill / publish for the roster day (07:00 → 07:00)
- [x] **INT-L2** — Shift Roster: approved leave hard-blocks a new or moved manual duty and extra duty; Fill / Copy flag the chip. Other duty screens: soft warn + Continue. Not on standing Shift Assignment. Whole-day leave only (half-day removed)
- [x] **INT-L2 doc note** — Continue ≠ cancel leave; if staff worked and leave should not count, Cancel from Leave Application / Management (`LEAVE_MANAGER_GUIDE.md` Phase 5b) — documented in §2C Leave Application row + leave-overlap table above
- [x] **Weekly off** — Shift Roster Fill / Auto Assign / Copy skip the day. Manual allocate, extra duty, Duty Swap and Replace still soft warn + Continue when covering standing `weeklyOffDay` matches the Colombo weekday
- [x] **INT-H8** — overlap re-check immediately before create/update write (narrow TOCTOU; Mongo standalone has no reliable interactive txn for range-unique)
- [x] **INT-H9** — `deleteStaff` / `deleteStaffs` refuse while standing assignments or roster allocations exist; schema `onDelete: Restrict` on those Staff FKs (Prisma Client emulation on Mongo)

---

## 11. Remaining completion — module-wise (Roster & Shifts group)

Snapshot of what is still open vs largely done across the eight screens. **Shift Types**, **Shift Assignment**, **Duty Roster**, **Night**, **Overnight**, **Amendments**, and **Public Holiday (D11)** are complete in Roster & Shifts. **Shift Roster** A–E1 + View + master filters done; bulk fill is Fill from Assignments (Create Fixed Roster wizard removed). Dept/Zone/Room/Location delete Restrict done; optional Location → Zone → Room cascade on duty-place forms done. Remaining Phase F: OT read (parked). **INT-H8 / INT-H9** are done.

### Already done (do not re-open as “remaining”)

- **D1–D11** operational paths (schema/types, Shift Types, Assignment, Shift Roster publish/fill/copy, Duty, Amendments, Night, Overnight, Public Holiday)
- **Duty Roster complete** — List / Days / Weeks / Months + assign / swap / replace / attendance / soft warns / export
- **Shift Types** + **Shift Assignment** complete (incl. delete guards + schema `onDelete: Restrict` where paired)
- **Public Holiday Shifts complete** — register, filters, Add/Edit/Bulk, duty place, conflict strip, leave/weekly-off soft warn, published lock, export
- **Shift Roster A–E1** — Duty-parity Allocate, Extra Duty sheet, row delete/history/view, print/export + monthly view, draft drag, conflicts, Fixed Auto Assign / Fill from Assignments, approved-leave cells
- **INT-R3 / R7** Manage Rosters filter/codes; **INT-R4 / R8** shifts-per-person-per-day (extra duty counts on the staff member’s home roster)
- **INT-L2** — Shift Roster hard-blocks approved leave on manual and extra duty; Fill / Copy flag the chip. Soft warn remains on Duty Swap / Replace / Night / Overnight / PH / Amendments
- Multi-shift same day: unique `staffId + date + shiftTypeId` + time-overlap hard block
- Holiday Calendar master (HR Admin); PH Shifts consumes it
- **INT-H8 / INT-H9** — assignment overlap re-check before write; staff delete guards for assignments + allocations

> **Uniqueness (canonical):** allocations = **staff × date × shiftType** + time-overlap hard block (+ INT-R4 day cap). Older “one shift per staff × date” lines are obsolete — prefer this section + schema `@@unique`.

> **Legend:** ✅ = module fully completed for Roster & Shifts v1 scope. Under each module, **Related features to add** lists follow-ons that belong with that surface (may be owned by another module — still tracked here so they are not lost).

### 11.1 Shift Roster — `/shift-roster`

Operational Load / allocate draft / publish / fill / copy / View / Auto Assign (E1) are live. Remaining: Phase F leftovers + Auto Assign E2. Execute in phases below (do not reorder without product reason).

**Locked decisions (Nov 2026)**

| # | Decision |
|---|----------|
| 1 | Allocate Shift does **not** include Attendance (Duty owns daily attendance) |
| 2 | Rotation expansion — **E1 Fixed-like locked for v1**; E2 catalog cycle / E3 multi-row later |
| 3 | Bulk generate entry point — Shift Roster **Fill from Assignments** (grid toolbar) and Assignment **Auto Assign All** (shared generator). The header **Create Fixed Roster** wizard was removed |
| 4 | Drag-and-drop **removed**; draft Replace / Remove from Duty details |
| 5 | No separate Fixed Roster template collection. Fill from Assignments writes drafts from saved Fixed assignments |
| 6 | Start implementation with **Phase A** (Duty-parity Allocate) |

**Implementation order**

| Phase | Work | Notes |
|-------|------|--------|
| **A** | Allocate Shift ↔ Duty parity | **Done** — standing/ad-hoc; duty place FKs; Leave + OT; published lock; reuse Duty form options; no Swap/Replace/Attendance |
| **A+** | Live INT-L2 leave hint | **Done** — shared `getRosterLeavePreview` + amber strip on Allocate (under Leave + highlight / Set Yes), Duty (assign/edit/swap/replace), Night, Overnight, PH, Amendments. Skip Shift Types / Assignment. Save Continue dialog unchanged |
| **B** | Grid row completeness | **Done** — row Delete removes **draft** cells for staff in loaded range (published/amended skipped → Amendments); Change History loads activity timeline for row allocation IDs |
| **C** | Output & views | **Done** — Print blank/filled via `getShiftRosterExportAction` + `buildShiftRosterExport` + `printPdfUtil`; grid Print / Excel / PDF; export scope dialog (first 100 / 500 / all matching filters); Monthly View sets URL `fromDate`/`toDate` to calendar month then reloads grid |
| **D** | Advanced planning | **Done** — drag persist (draft-only); conflict detail card. Create Fixed Roster wizard later removed (Fill from Assignments covers it) |
| **E** | Auto Assign / rotation | **Done (E1)** — shared `generateAutoAssignDraftCells` (`auto-assign-roster.service`); Fixed + `autoAssign=true` + status **active** by default; empty days only; leave/weekly-off soft warn + Continue; Fill from Assignments + Auto Assign All both call it; the dialog tick can include Auto Assign off; Assignment UI disables Auto Assign when pattern ≠ Fixed |
| **F** | Shared / external | Guide cleanup (**done**); Shift Roster Dept / Unit (Room) / Designation / Grade master filters (**done**); Dept/Zone/Room/Location delete Restrict + asserts (**done**); optional Location → Zone → Room cascade on Duty / Allocate / PH / Amendment location_change (**done**); OT Process Staff Shift read (parked until Overtime ready) |

**Still deferred**

| Remaining | Notes |
|-----------|--------|
| Auto Assign E2 / E3 | Catalog cycle / multi-row — when product asks (E1 Fixed is v1) |
| OT Process Staff Shift roster read | After Overtime module |

**Related features**

| Feature | Owner / notes |
|---------|----------------|
| Duty-parity Allocate Shift (Phase A) | **Done** |
| Row View sheet | **Done** — staff + duties for loaded week/month |
| Fill from Assignments | **Done** — bulk drafts from saved Fixed assignments. The Create Fixed Roster wizard was removed |
| Drag-and-drop allocate persist (draft-only) | **Done** (Phase D) |
| Full monthly planning grid | **Done** (Phase C) |
| Real Print blank / filled + Export Excel / PDF | **Done** (Phase C) |
| Richer conflict summary (overlap detail list) | **Done** (Phase D) |
| Auto Assign / Fill from standing rotation (`autoAssign`) | **Done (E1 Fixed)** — E2/E3 later |
| Overtime **Process Staff Shift** reads published roster cells | Overtime Manager (Phase F — parked) |
| Dept / Unit (Room) / Designation / Grade filter options from masters | **Done** on Shift Roster |
| Dept / Zone / Room / Location delete Restrict + asserts | **Done** — schema `onDelete: Restrict` + `assertDepartmentDeletable` / Zone / Room / Location (also blocks Manage Roster, vacancy, job post, rooms-under-zone, zones/rooms-under-location) |
| Location → Zone → Room cascade | **Done** — optional Location Combobox on Duty / Shift Allocate / PH / Amendment location_change; Location not stored on RosterAllocation |

### 11.2 Shift Types — `/shift-types` ✅

| Status | Notes |
|--------|--------|
| **Complete** | CRUD, duplicate, export, Bulk Activate (enabled only when the selection includes an inactive row), Holiday Handling badges, in-use delete guard. While in use, start/end, break, overnight, night shift and holiday handling are locked; name, status and the attendance thresholds stay editable (thresholds warn that a recompute may re-classify days; late threshold must be 0 or ≥ grace). Schema `onDelete: Restrict` on assignment / allocation / amendment → ShiftType FKs (paired with `assertShiftTypeDeletable`) |

**Related features to add**

| Feature | Owner / notes |
|---------|----------------|
| HR Admin **Manage Shifts** (roster-scoped catalogs + leave/prev-next rules) | **Not required** for current system — keep `/shift-types` (`HR_ADMINISTRATION_GUIDE.md` §34) |
| Shared option loaders if Manage Shifts Option A/B ever ships | This module + Assignment / Duty / Night / Overnight / PH |

### 11.3 Shift Assignment — `/shift-assignment` ✅

| Status | Notes |
|--------|--------|
| **Complete** | Roster-first, `manageRosterId`, INT-H2/H5–H8, bulk assign. Staff delete guards (**INT-H9**) live in Staff service. Assignment delete blocked when roster duties reference it (`assertShiftAssignmentDeletable` + schema `onDelete: Restrict`). In-use edit locks identity fields (staff / shift type / roster group / Effective From) and guards Effective To against published / amended duties. Rotation is Fixed only |

**Related features to add**

| Feature | Owner / notes |
|---------|----------------|
| Auto-fill / copy from standing rules into calendar cells (richer Fill from Assignment) | Shift Roster fill path (already partially used) |
| Staff Employment panel deep-link polish | Staff Manager (standing-assignments panel already live) |
| Staff `employment.roster` always = Manage Roster **code** (INT-S3) | Staff module; Assignment already asserts membership |

### 11.4 Duty Roster — `/duty-roster` ✅

| Status | Notes |
|--------|--------|
| **Complete** | Standing/ad-hoc, place FKs, swap/replace, attendance enum, List/Days/Weeks/Months, leave + weekly-off soft warn, list export, summary cards. **Master filters:** Dept / Unit / Designation / Staff Grade (masters + legacy dual-read) alongside Shift / Roster / Staff. **Conflict strip** on Assign/Edit: same shift type / day-limit hard-block; other duties info; leave + weekly-off soft browse signals. **Leave + gazetted holiday browse** on List / Days / Weeks / Months and the range dialog (parity with Shift Roster chips). Write lock matches server: cell **or** its published Shift Roster period (`writeLocked` on the row). Swap / Delete disabled when locked; Edit opens read-only. Staff delete vs allocations covered by **INT-H9**. **Daily Attendance → Confirm to Duty Roster** lives in Attendance (done — never auto from punches; `late` / `late_major` → duty `late`) |

**Related features to add**

| Feature | Owner / notes |
|---------|----------------|
| RFID / finger-scan engine | Attendance (Duty only stores the attendance enum) |

### 11.5 Roster Amendments — `/roster-amendments` ✅

| Status | Notes |
|--------|--------|
| **Complete** | CRUD + Approve applies to published cell / Reject leaves cell; type-driven form; multi-duty published-cell picker; swap partner duty via `amendedShiftTypeId`; Duty place FKs; dual cards; leave+weekly-off soft warn on create/update **and batch Approve**; Extra Duty **always creates** a new amended cell (same-type / day-limit / overlap guards); conflict strip on Shift Change / Extra Duty / Replacement / Swap (dual) / Cancellation (info-only); export. **Polish:** reject remarks required; Unit / Designation / Staff Grade master filters; leave + gazetted holiday browse badges on the register; procedure accordion |

**Related features to add**

| Feature | Owner / notes |
|---------|----------------|
| Multi-step approval workflow | **Not** in v1 |
| Notify affected staff / supervisors on Approve | Optional (product) — UI no longer claims notify in v1 |
| Multi-site place constraints beyond institution-scoped dept list | Optional polish |

### 11.6 Night Shifts — `/night-shifts` ✅

| Status | Notes |
|--------|--------|
| **Complete** | Live register from night-flagged allocations; consecutive-nights badge; conflict strip + leave/weekly-off soft warn; published lock; export. **Polish:** Dept / Unit / Designation / Staff Grade master filters (legacy dual-read); leave + gazetted holiday browse badges; procedure accordion; Salary Cycle filter removed (not wired) |

**Related features to add**

| Feature | Owner / notes |
|---------|----------------|
| `sendToPayroll` → real payroll post | Payroll (flag only in v1) |
| Policy threshold configurable (today consecutive nights **> 3**) | HR Admin / product config if required |

### 11.7 Overnight Shifts — `/overnight-shifts` ✅

| Status | Notes |
|--------|--------|
| **Complete** | Live register; day-split store; Recalculate Splits; export; ShiftType times enforced; dept/unit name resolve; Edit → Duty place deep-link; conflict strip (same type / INT-R4) + leave/weekly-off soft warn; Add refuses same staff+date+**shiftType**. **Polish:** Dept / Unit / Designation / Staff Grade master filters (legacy dual-read); leave + gazetted holiday browse badges; procedure accordion |

**Nothing left inside Roster & Shifts for this screen.** Remaining items are owned elsewhere:

| Feature | Owner / notes |
|---------|----------------|
| `sendToPayroll` → real payroll post | Payroll (flag only in v1) |
| Attendance allocation date sync from Daily Attendance confirm | Attendance (same confirm wave as Duty) |
| Richer Conflicts summary card | Optional polish (current count is thin) — not required to close D10 |

### 11.8 Public Holiday Shifts — `/public-holiday-shifts` ✅

| Status | Notes |
|--------|--------|
| **Complete** | Live register on holiday dates; Status Selector; Staff Combobox; Duty-parity place (working-dept switch + Location → Zone / Unit–Room cascade); conflict strip (same type / INT-R4); leave/weekly-off soft warn; Bulk Assign per selected staff (skip same type / day limit); published lock; export; shift options = **`holidayEligible`**; **Grant Lieu Leave** syncs Leave bank; **Send to Payroll** flag only. **Polish:** Dept / Unit / Designation / Staff Grade master filters (legacy dual-read); approved-leave browse badge; procedure accordion |

**Nothing left inside Roster & Shifts for this screen.** Remaining items are owned elsewhere:

| Feature | Owner / notes |
|---------|----------------|
| `grantLieuLeave` → Leave Entitlement write | **Done (Leave Phase B):** PH create/update/delete → `LieuLeaveGrant` → Lieu type entitlement (+1 / reverse). Spend via Leave Application Process Lieu Shift |
| `sendToPayroll` → payroll engine | Payroll (**not** v1 — flag only) |
| Holiday Calendar H7/H8 (leave day counting / year import) | HR Admin `/holiday-calendar` (PH Shifts is read consumer) |

### 11.9 Shared across the group

| Item | Touches |
|------|---------|
| **INT-H8 / INT-H9** | **Done** — see §10 |
| Dept / Unit (Room) / Designation / Grade master filters | Shift Roster / Duty / Amendments / Night / Overnight / PH **done** |
| Staff `employment.roster` = Manage Roster **code** (INT-S3) | Staff module; Roster already consumes codes |
| Guide cleanup | **Done** (Nov 2026) — uniqueness = staff×date×shiftType + overlap; Shift Roster §2 live callouts; stale toast / one-shift-per-day lines fixed |

### 11.10 Outside this group (index — details live under the module above)

| Item | Tracked under |
|------|----------------|
| Overtime **Process Staff Shift** → roster **read** | §11.1 Shift Roster |
| Attendance **Confirm to Duty Roster** (+ Overnight allocation date sync) | §11.4 Duty Roster / §11.7 Overnight — **done** in Attendance (`late` / `late_major` → duty `late`) |
| HR Admin **Manage Shifts** | §11.2 Shift Types (**not required**) |
| Multi-step approval | §11.5 Roster Amendments (**not** in v1) |

### 11.11 Status close-out — Roster & Shifts v1

**Inside this group:** all eight screens are **complete for v1** (Shift Types, Shift Assignment, Shift Roster A–E1 + View + master filters + Fill from Assignments, Duty, Amendments, Night, Overnight, Public Holiday). No further roster screens are required to close the module.

**What remains is owned by other managers** (consumers of `RosterAllocation` / flags) — not more Roster & Shifts UI:

| # | Integration | Owner | Notes |
|---|-------------|--------|--------|
| 1 | **OT — Process Staff Shift** reads published roster cells | Overtime Manager | Parked until Overtime is ready; do not invent a fake roster API |
| 2 | **Payroll — `sendToPayroll`** real post | Payroll | Night / Overnight / PH flags only in v1 |
| 3 | **Attendance — Confirm to Duty Roster** | Attendance | **Done** — writes Present/Late/Absent after HR confirm; never auto from punches. `late` / `late_major` map to duty `late`. Overnight allocation-date sync tracked with Overnight |
| 4 | **Leave — `grantLieuLeave`** | Leave Manager | **Phase A+B done:** Process Lieu Shift reads grant-flagged duties; PH create/update/delete syncs `LieuLeaveGrant` → Lieu leave type entitlement (+1 / reverse). Leave apps with lieu shift must use `isLieuLeave` type |
| 5 | **HR Admin follow-ons** | HR Admin | Optional Units master polish; Holiday Calendar H7/H8; Duty filter master options if product wants parity with Shift Roster |
| 6 | **Optional product later** | Product | Auto Assign E2/E3; multi-step amendment approval; staff/supervisor notify on Approve |

**Summary:** Roster & Shifts core ✅ · remain = **OT + Payroll + HR Admin follow-ons** (and optional product later). Attendance Confirm to Duty and Leave lieu grant/spend are done. Prefer this section + §11.1–§11.10 over older “toast / Phase 0” lines when they disagree.

*Last updated: Dec 2026 — Roster & Shifts v1 closed (§11.11); Roster Amendments conflict strip on Swap / Replacement / Cancellation. In-app Guide at `/roster-shifts`. Remaining cross-module: OT Process Staff Shift, Payroll `sendToPayroll`, HR Admin follow-ons.*
