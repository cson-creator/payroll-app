# CLAUDE.md — Payroll PPD Report App

> **Maintenance instruction:** Update this file whenever a major change in direction or substantial development milestone occurs. Specifically: any change to PPD calculation logic, facility config structure, staffing category definitions, cycle anchor date, database schema, or PDF report structure must be reflected here before the session ends. Do not let this file drift from the codebase.

---

## What This App Does

Replaces a manual daily Excel workflow used by skilled nursing facility administrators. Every morning, an operator uploads a CSV from Empeon (internal payroll system) and an XLS from ShiftKey (agency staffing portal), enters a census number, and generates a two-page PDF payroll report showing nursing hours, PPD (Points Per Day), agency hours, and OT for the current 14-day payroll cycle.

The app is not a general payroll tool. It is purpose-built for one specific daily workflow across three specific facilities.

---

## Facilities

| Facility | Config key | CMS ID | Notes |
|---|---|---|---|
| Chandler Nursing Center | `chandler` | 455910 | Fully configured |
| Briarcliff Nursing Center | `briarcliff` | TBD | Fully configured, CMS ID pending |
| Waco Healthcare and Rehabilitation | `waco` | TBD | Uses Chandler config as placeholder — **needs its own config** |

Facility passcodes are stored in Supabase → `facilities` table → `passcode` column. To change: edit directly in Supabase Table Editor. No code change needed. **Passcodes are verified server-side** (`/api/facility-auth`) and are **never sent to the browser** — client/report queries select explicit columns that exclude `passcode`.

Admin passcode is the **server-only** env var `ADMIN_PASSCODE` (not `NEXT_PUBLIC_`), verified via `/api/admin-auth`. Changing it requires a redeploy. (The old `NEXT_PUBLIC_ADMIN_PASSCODE` + hardcoded `'admin'` fallback was removed.)

---

## Payroll Cycle Logic

Fixed 14-day biweekly cycle. The report compiles the cycle that contains a **working date** (the focus day), which **defaults to yesterday** — the operator typically builds yesterday's report today. The authenticated workspace has a **cycle-navigation bar** — **◀ Prev cycle / Next cycle ▶** (shift the working date by ±14 days, forward steps clamp to today so the working day is never in the future), a **↻ Current** shortcut, plus a **Working day** date input bounded to the working cycle (`min=cycleStart`, `max=today` on the current cycle else `cycleEnd`). The Empeon upload, census, PDF/email, history panel, and cycle context all key off this one working date.

**Editability window (read-only historical cycles):** editing is allowed only on the **current cycle** and the **immediately previous cycle** (`cycleOffsetFromToday(uploadDate)` returns `0` or `-1`). Older cycles are **read-only** — the operator can navigate to them, view the cycle-history panel, and compile/view/export/email the report, but the upload card, census entry, inline census edit, and per-day clear actions are all hidden. A status badge shows **Current cycle** / **Previous cycle · editable** / **🔒 Historical · read-only**. `cycleOffsetFromToday(date)` lives in `cycle.ts`.

**This is enforced both client-side (UI) and server-side.** The four write routes — `/api/upload-empeon`, `/api/upload-shiftkey`, `/api/save-census`, `/api/clear-day` — call `isEditableDate(date)` (`cycle.ts`) and return **403** for any date in a closed cycle (ShiftKey checks every selected date and names the offending ones). `isEditableDate` tolerates ~1 day of client/server timezone skew (server runs UTC; operators are US-local) by accepting a date if it qualifies against **either today or yesterday** as the reference day, so a legitimate previous-cycle edit is never blocked around a rollover.

`buildReportData(facilityId, reportDate?)` computes the cycle from `reportDate` (defaults to today when omitted); `currentDay` highlights the focus day. The home page passes the working date as `reportDate`, and the Empeon upload, census, and PDF/email all key off the same working date. Note: the pre-auth home dashboard strip always shows **today's** cycle (`getCycleForDate()`), independent of the working date.

**Anchor date: May 17, 2026** (confirmed known cycle start).

```
cycleIndex = floor((today - anchor) / 14)
cycleStart = anchor + (cycleIndex × 14)
cycleEnd   = cycleStart + 13
dayNum     = (today - cycleStart) + 1   // 1–14
```

**Critical implementation note:** All dates must be handled as **noon local time** — never as date-only strings parsed to UTC midnight (`new Date('2026-05-17')`), which land on the previous day in US timezones (UTC-5 to UTC-7) and shift the whole cycle. In `cycle.ts`: the anchor is `new Date(2026, 4, 17, 12, 0, 0)`; `parseLocalNoon('yyyy-MM-dd')` splits and reconstructs strings at noon local; `getCycleForDate` normalizes any input to noon before differencing; and `dowLabel` / `shortDate` parse via `parseLocalNoon`. Pass `'yyyy-MM-dd'` strings through `parseLocalNoon`, not `new Date(...)`.

---

## PPD Calculation

```
PPD = total_hours_for_category / census
```

Census is the daily resident count entered manually by the operator. PPD is calculated per department and per subtotal row. The cycle average PPD is the arithmetic mean of completed days' PPD values — **not** total cycle hours divided by census. Averaging the per-day PPDs (not the raw hours) is correct because census varies day-to-day.

**PPD color thresholds:** The **red cutoff is per-facility**; amber and blue are uniform.

| Value | Color | Hex |
|---|---|---|
| ≥ facility red threshold | Red | `#A32D2D` |
| 3.00 – red threshold | Amber | `#854F0B` |
| < 3.00 | Blue | `#185FA5` |

The red threshold lives in `facilities.ppd_red_threshold` (numeric, default 3.5). Current values: **Chandler 3.5, Briarcliff 3.8, Waco 3.5**. To change one, edit that column in Supabase — no redeploy needed. In code, `ppdColor(value, red)` in `ReportPreview.tsx` reads the facility's threshold via `RedContext`; the default fallback is `3.5` (`DEFAULT_RED`).

---

## Nursing Hour Categories and Subtotals

Nursing hours are organized into a specific hierarchy. The subtotal rollup order matters — each level includes everything above it:

```
RN / LVN Combined       = RN + LVN + RN/LVN agency
RN / LVN / CMA Combined = RN/LVN Combined + CMA + CMA agency   (CMA = canonical tag CMT)
CNA + CNA agency        = CNA + CNA agency        (aides section subtotal, standalone)
Nursing Admin           = sum of itemized admin rows           (standalone)
All nursing             = RN/LVN/CMA Combined + CNA + CNA agency + Nursing Admin
```

The first two subtotals are cumulative; **CNA + CNA agency** and **Nursing Admin** are standalone section subtotals. There is no cumulative "RN/LVN/CMA/CNA" row.

**Nursing admin** is broken out into individual rows, one per active position, ordered **DON before ADON** (`orderAdminTags` in `departments.ts`). On **page 1** only positions with hours that day are shown (zero rows hidden); on the **page-2 grid** all of the facility's configured own-row admin tags are shown for cross-day comparison. A **Nursing Admin** subtotal sums them.

**DON auto-attribution:** Implemented in `computeDay` (`lib/ppd.ts`). If DON is an active line with no Empeon hours on a weekday (Mon–Fri), 8 hours are auto-attributed to DON — the DON works fixed weekday hours but doesn't clock in via Empeon.

**CMA / CMT / QMA:** The med-aide role's canonical tag is `CMT`; the report **labels it CMA** (`DISPLAY_LABEL`). The `CMA` and `QMA` source labels fold into `CMT` via `DEFAULT_ABSORB`, and ShiftKey specialty variants map to `CMT` via `SHIFTKEY_SPECIALTY_MAP`.

**OT hours:** OT values are stored separately from reg hours in `daily_empeon`. The upload route reads the `OT Hours` column from Empeon CSVs and stores it in `ot_hours`. Total hours = `reg_hours + ot_hours`. OT values are displayed in red in the nursing table.

**Agency hours:** Always straight time (no OT). Shown in red in the agency hrs column. Agency hours come exclusively from ShiftKey, never from Empeon.

---

## Facility Department Mapping (per-facility config)

Category membership is **data, not code.** Each facility's tag configuration lives in the `facility_departments` table, one row per tag, with three admin-editable properties:

| Column | Meaning |
|---|---|
| `cc1_group` | The category the tag sits under (`Nursing`, `Rehab`, `Dietary`, `Administration`, …). Editing this **moves** the tag to a different section. |
| `included` | If false, the tag is **excluded entirely** from the report and all PPD math. |
| `absorb_into` | If set, this tag's hours **fold into another tag's line** and it no longer shows as its own row (e.g. Chandler `Purchasing` → `CNA`). Null = own row. |

Admins edit these in `/admin` → "Active departments & mapping" (checkbox = include, Category dropdown = move, Absorb-into dropdown = fold). Saving upserts to `facility_departments` on `(facility_id, cc2_name)`. The Admin page **merges** the DB rows with the known tag set in `ALL_DEPARTMENTS`, so newly added canonical tags always appear (defaulting to included).

**How the report consumes it:** `buildReportData` returns the facility's `facility_departments` rows in `ReportData.departments`. `ReportPreview` builds a `DeptResolver` (`buildResolver` in `departments.ts`) that, per source tag, resolves `included` / `absorb target` / `category`. `computeDay` attributes each Empeon tag's hours to its resolved canonical target; excluded tags contribute nothing; absorbed-into-nursing tags leave the ancillary tables.

**Canonical nursing roles** (`RN`, `LVN`, `CMT`, `CNA`) are defined in code (`NURSING_LICENSED` / `NURSING_MEDAIDE` / `NURSING_AIDE` in `departments.ts`); any other Nursing-group tag is treated as nursing admin. Unknown tags not present in a facility's config are treated as included in their default category (never silently dropped).

**CMA / QMA / CMT:** These are the same medication-aide role under different source labels. `DEFAULT_ABSORB` folds `CMA` and `QMA` into `CMT` automatically (admin can override), and `SHIFTKEY_SPECIALTY_MAP` maps the ShiftKey `CMA/CMT/QMA` specialty variants to `CMT`. The **report displays this line as "CMA"** (`DISPLAY_LABEL`).

**Schema note:** `absorb_into` was added via `alter table facility_departments add column if not exists absorb_into text;` (run in Supabase SQL Editor — no migration files in this repo).

**[SUBJECT TO CHANGE]** Waco shares the default tag set. It needs its own confirmed staffing structure before Waco goes live.

---

## Empeon CSV Parsing

Position names in Empeon CSVs have a numeric prefix: `"630-LVN"`, `"115-Staffing Coordinator LVN"`. The upload route strips this prefix before storing:

```typescript
cc2_name = raw.trim().replace(/^\d+-/, '')
// "630-LVN" → "LVN"
// "115-Staffing Coordinator LVN" → "Staffing Coordinator LVN"
```

This stripping is critical. Without it, no Empeon rows match any department names and all nursing hours show as zero. This was the first major bug found after initial deployment.

After stripping, the route checks each `cc2_name` against the facility's `facility_departments` and returns any unrecognized ones in `unknownPositions[]`, which the UI shows as a warning. All rows are still upserted to `daily_empeon`. At report time the `DeptResolver` treats any tag missing from a facility's config as included in its default category, so newly-seen positions are counted rather than silently dropped. To hide or remap one, edit it in `/admin`.

---

## ShiftKey XLS Processing

ShiftKey files are uploaded using a **two-step flow**:

1. File is sent to `/api/shiftkey-dates` which parses it and returns available dates + row counts without storing anything.
2. The operator selects which dates to import via checkboxes (all dates are pre-selected by default).
3. On confirm, selected dates are sent to `/api/upload-shiftkey` as a JSON array in `selectedDates`.

**Why two-step:** ShiftKey files are often exported covering multiple days (the operator may download a week at a time and upload once). The two-step flow lets the operator choose which dates to apply without re-exporting.

**Wipe-before-insert:** The upload route deletes all existing `daily_shiftkey` rows for the selected dates before inserting new ones. This prevents stale data accumulation. Upsert alone is insufficient because a prior upload may have contained rows for different specialties that would otherwise persist alongside new data.

**Facility validation:** The first row's `Facility` column is checked against the selected facility name. If the first word of the facility name doesn't appear in the ShiftKey facility string, the upload is rejected. This prevents uploading Briarcliff data to Chandler accidentally.

---

## Database Tables

| Table | Purpose | Conflict key |
|---|---|---|
| `facilities` | One row per facility | `id` |
| `facility_departments` | Per-facility tag config: `cc1_group` (category), `included`, `absorb_into` | `(facility_id, cc2_name)` |
| `daily_empeon` | Empeon hours per dept per day | `(facility_id, date, cc2_name)` |
| `daily_shiftkey` | Agency hours per specialty per day | `(facility_id, date, specialty)` |
| `daily_census` | Census per day | `(facility_id, date)` |

The `facility_departments.included` flag controls whether a department appears in the report. Departments toggled off in the Admin UI are excluded from both the tables and the PPD calculations. This filtering happens in the `DeptResolver` at report-render time (`ReportPreview`): the config rows are sent to the client in `ReportData.departments`, and excluded/absorbed tags contribute zero to every total.

---

## Authentication & Home Dashboard

**Home page (`/`)** opens with a **public dashboard** — no login. `/api/dashboard` (server, service-role) returns each active facility's current-cycle summary: cycle-avg All-Nursing PPD, the per-day PPD series (rendered as a sparkline), and the latest completed day. PPD math is shared via `src/lib/ppd.ts` (`computeDay`, `summarizeCycle`) — the same `computeDay` the report uses, so the dashboard and report never diverge.

**Login is required only to edit a facility's data.** Clicking a dashboard card selects the facility and reveals the passcode gate; on success the upload/census/compile tools appear. Passcode check is server-side (`/api/facility-auth`).

**Server routes for auth/data:**
- `/api/facilities` — active facilities **without** the passcode column (`SAFE_COLS`). Used by the home selector and Admin.
- `/api/facility-auth` — POST `{facilityId, passcode}` → `{ok}`.
- `/api/admin-auth` — POST `{passcode}` → `{ok}`, checked against `ADMIN_PASSCODE`.
- `/api/dashboard` — public per-facility cycle summaries.
- `/api/export-ppd` — GET `?facilityId&start&end` → streams an `.xlsx` (Content-Disposition attachment). Range capped at 2 years; 404 if no data in range. See **Excel PPD Export** below.

**Optional DB hardening** (recommended, safe — no app code reads the passcode column via the anon key anymore):
```sql
revoke select (passcode) on facilities from anon;
```
This blocks a direct anon read of the column at the database level. Note: anon **writes** to `facilities`/`facility_departments` (Admin saves) still rely on permissive RLS — see Known Gaps.

## Excel PPD Export

Admin console (`/admin`) has an **"Export payroll PPD (Excel)"** card (under the selected facility): pick a **start/end date range** (inputs bounded to the last **2 years**, end capped at today) and download an `.xlsx`. Served by `GET /api/export-ppd` (SheetJS, `runtime = 'nodejs'`), which recomputes per-day values with the **same `computeDay` + `buildResolver`** the report uses — so exported numbers match the report and dashboard exactly.

Workbook has two sheets:
- **PPD by Day** — one row per day: Date, Day, Cycle Day (1–14), Census, then PPD for every metric (RN, LVN, RN/LVN agency, RN/LVN Combined, CMA, CMA agency, RN/LVN/CMA Combined, CNA, CNA agency, CNA+agency, Nursing Admin, All Nursing).
- **Hours by Day** — Date, Day, Census, then reg/OT hours per direct-care role, Nursing Admin hrs, agency hours per role, Total OT, Total Agency, All Nursing hrs.

**Days with no data are omitted** (the row set is the union of dates having any empeon/shiftkey/census rows in the range). PPD cells are blank when census is missing for that day. The export is **read-only** (GET, no cycle gating) and lives in Admin — no facility passcode needed once past the admin gate.

## Report Structure

Both pages are **landscape**, fixed size (1100×850px, `#page-1` / `#page-2` in `ReportPreview.tsx`).

**Page 1 — Daily snapshot**
- Header: facility name, report date, cycle day badge, cycle dates, CMS ID.
- KPI strip (4 cards): Census (+ cycle avg); All Nursing PPD (colored by facility threshold, + cycle avg); Total OT Hours (muted `0.0` when zero, red when > 0); Agency Hours (Today / Cycle lines).
- **Two columns:** left = Nursing daily detail, right = Administration & Ancillary daily detail.
- Nursing table order: **direct-care first** (RN/LVN → CMA → CNA), then nursing admin. Subtotals: **RN / LVN Combined**, **RN / LVN / CMA Combined**, **CNA + CNA agency**, **Nursing Admin**, then the blue **All nursing** total (shows Reg/OT totals). The med-aide line is labeled **CMA** (canonical tag `CMT`). Nursing-admin rows are itemized **DON before ADON** and **hidden when zero for the day**.
- Ancillary table ends with an **All Admin** total row (sum of all non-nursing rows).

**Page 2 — PPD trend**
- No chart (removed). A single 14-column **PPD grid**: one column per cycle day + an **Avg** column. One row per metric, in the same order as page 1 with admin itemized (DON-first) + Nursing Admin subtotal. Completed days show values; future days show `—`; today's column is highlighted blue; the total row and Avg color by the facility threshold.
- Footer: facility name, CMS ID, cycle dates.

**PDF generation:** Client-side `html2canvas` + `jsPDF`. `generatePDF` in `page.tsx` captures `#page-1` and `#page-2` **separately** at 2× scale and adds each as its own landscape page (format `[1100, 850]`). No `#page-break-marker` splitting, no CSS print media, no server rendering. Because pages are fixed-height with `overflow:hidden`, content must fit 850px — if a facility ever overflows, reduce font sizes rather than letting it clip.

---

## Data Flow Summary

```
Operator uploads Empeon CSV
  → /api/upload-empeon strips prefix, checks allowedDepts, stores to daily_empeon
  → returns unknownPositions[] warning if any cc2_name not in facility_departments

Operator uploads ShiftKey XLS
  → /api/shiftkey-dates parses file, returns available dates (no storage)
  → Operator selects dates
  → /api/upload-shiftkey deletes existing rows for those dates, inserts fresh rows

Operator saves census
  → /api/save-census upserts daily_census
  → If history panel is open, it refreshes automatically

Operator clicks Compile report
  → /api/report-data receives facilityId + reportDate
  → buildReportData: fetches facility, allowedDepts, empeon, shiftkey, census for cycle
  → Returns ReportData object (14 days, each with empeon map, shiftkey map, census)

ReportPreview renders the ReportData
  → computeLineItems() runs per day using facility-specific NursingLineItem config
  → DON auto-attribution applied for weekdays with no DON Empeon data
  → All line items always rendered (zero or not, except nursing admin rows at zero)

Operator clicks Generate PDF
  → html2canvas captures full report div at 2x
  → Canvas split at #page-break-marker position
  → jsPDF creates two-page PDF
  → Downloads to browser
```

---

## Known Gaps and Pending Items

**[SUBJECT TO CHANGE — update as resolved]**

- Waco facility staffing config is a copy of Chandler's. Needs its own confirmed structure.
- Briarcliff and Waco CMS IDs are blank in the database. Add when available via Supabase Table Editor.
- Cycle navigation (Prev/Next/Current + bounded Working-day input) lets the operator step to any past cycle. Editing is limited to the **current + immediately previous** cycle; older cycles are **read-only view/export** (see Payroll Cycle Logic). Navigation is cycle-by-cycle (Prev/Next) plus a within-cycle date input — there is no free-form calendar jump to an arbitrary far-back cycle in one click.
- Read-only gating is enforced on **both** the client UI and the write routes (403 via `isEditableDate`). The remaining permissive-RLS caveat below still applies (anon can technically write `facilities`/`facility_departments` via the Admin page).
- **Empeon email auto-import (planned, deferred):** Idea — Empeon emails daily hours for all facilities to one inbox; a scheduled job (~11am) pulls each attachment and pre-loads it so the operator can skip the manual upload. Deferred pending: (1) the email/attachment must reliably identify **facility** and **data date** (Empeon CSVs currently carry neither in the parser), and (2) design should be **auto-stage → operator one-click confirms**, not fully unattended, since this is a payroll/compliance document. Census stays manual (not in Empeon). Prefer inbound-email webhook (Postmark/Mailgun) + Vercel Cron over IMAP polling.
- The `facility_departments.included` flag can be toggled per facility in Admin, but there is no UI for editing CMS IDs, passcodes, or facility names — those require direct Supabase access.
- Supabase RLS is permissive for **writes**: the Admin page saves `facilities` (contacts) and `facility_departments` (mapping) via the anon key, so anon can technically write those tables. Reads of the `passcode` column are closed off in app code (and can be closed at the DB with the `revoke select (passcode)` statement above). Full write hardening (move Admin saves to service-role routes gated by `/api/admin-auth`, tighten RLS) is deferred — fine for current team size.

---

## Tech Stack

- **Framework:** Next.js 14 (App Router), TypeScript
- **Database:** Supabase (Postgres)
- **Hosting:** Vercel
- **PDF:** jsPDF + html2canvas (client-side only — no server rendering)
- **Excel parsing:** SheetJS (xlsx)
- **CSV parsing:** PapaParse
- **Date math:** date-fns
- **Styling:** Inline React styles (no CSS framework — deliberate, keeps the report preview and the PDF output pixel-consistent)

No chart is rendered. The page-2 trend is the PPD grid only. `chart.js` / `react-chartjs-2` remain in `package.json` but are unused — safe to remove. If a chart is reintroduced, disable its animation before capture, or `html2canvas` will grab a blank chart area (Chart.js renders asynchronously).
