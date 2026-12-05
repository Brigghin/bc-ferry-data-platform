# Plan: sailing history calendar

Branch: `feat/sailing-history` (from origin/main).

Goal: a "History" view in the frontend for the selected route: a month calendar of past days, each day showing how many sailings filled up and how many were cancelled, plus a by-weekday summary showing which days fill up / get cancelled most.

Data notes: `sailings` keeps one row per sailing with its last observed `fill` and `status` (upserted every 10 min), so past rows are the history. "Full" = `fill >= 100` with `capacityKnown` true, and not cancelled (matches the frontend's existing `full` rule). "Cancelled" = `status == "cancelled"`.

## API contract (both steps use this exactly)

`GET /ferries/history?route_code=TSASWB` (`route_code` required; hyphens/case normalized via `normalize_route_code`). Returns days strictly before today in BC time (`BC_TIMEZONE`), oldest first:

```json
[
  {"serviceDate": "2026-11-10", "sailings": 8, "full": 3, "cancelled": 1, "averageFill": 72}
]
```

- `sailings`: count of sailings that day.
- `full`: count with `capacityKnown` and `fill >= 100` and status not `cancelled`.
- `cancelled`: count with status `cancelled`.
- `averageFill`: rounded int mean of `fill` over non-cancelled sailings with `capacityKnown`; `null` if none.
- Unknown route → `[]`.

## Step 1: backend endpoint (implementer)

Files:
- `backend/src/bc_ferry_data_platform/schemas/ferries.py`: add pydantic `DaySummary` model with the fields above.
- `backend/src/bc_ferry_data_platform/services/ferries.py`: add `fetch_history(session, route_code) -> list[DaySummary]`. Select `Sailing` rows for the normalized route with `serviceDate < today (BC)`, order by `serviceDate`, aggregate per day in Python (keep it simple, works on SQLite and Postgres).
- `backend/src/bc_ferry_data_platform/routers/ferries.py`: add `@router.get("/history", response_model=list[DaySummary])` calling it. Must be declared so it doesn't clash with `"/"`.
- `backend/tests/services/test_ferries.py` (or routers test, following the existing style there): tests for the aggregation: full/cancelled counting (cancelled with fill 100 is not full), averageFill null case, today's sailings excluded, route code normalization.
- `backend/README.md`: document the endpoint under "Endpoint" in the existing style.

Acceptance: `uv --directory backend run pytest` and `uv --directory backend run pylint src tests` (match how CI runs pylint, see `.github/workflows`) pass.

## Step 2: frontend History view (implementer), parallel with step 1

Files:
- `frontend/src/History.tsx` (new): component `History({ routeCode })`. Fetches `${apiBaseUrl}/ferries/history?route_code=...` (reuse/export `apiBaseUrl` from App.tsx or move it to a tiny shared module, whichever is smaller). Shows:
  - a month calendar (Mon–Sun grid) with ‹ › month buttons (reuse `text-button day-button` classes), defaulting to the latest month with data. Each day cell: day number; shaded by `full / sailings` (none / some / most, using existing `--channel`, `--buoy-amber`, `--buoy-red` colours); small "N full" and red "N cancelled" text when > 0; days with no data are blank/muted. Each cell has an accessible label/title with the full numbers.
  - a "By weekday" table over all returned days: weekday, % of sailings full, cancelled count, average fill. Highlight the weekday with the highest % full.
  - loading / error / empty ("No history yet for this route") states, using existing `.message` / `.hint` styles.
- `frontend/src/App.tsx`: add a two-option toggle ("Sailings" / "History") shown once a route is selected; "History" renders `<History routeCode={selectedRoute.routeCode} />` in place of the sailings list. No router library.
- `frontend/src/App.css`: styles for the toggle, calendar grid and weekday table, following the existing variables and the 560px mobile breakpoint.
- `frontend/README.md`: one bullet describing the History view.

Acceptance: `npm --prefix frontend run lint` and `npm --prefix frontend run build` pass. Works against a mocked or real `/ferries/history` response; until step 1 is deployed the hosted API returns 404, which must show the error state, not crash.

## Step 4: click a day to see its stats (implementer)

Backend:
- `GET /ferries/history/day?route_code=TSASWB&service_date=2026-11-10` (both required; route code normalized) → `list[Sailing]` using the existing `Sailing` response schema in `schemas/ferries.py`, that route's sailings on that date ordered by `scheduledTime`. Unknown route or no rows → `[]`. Add `fetch_history_day(session, route_code, service_date)` in `services/ferries.py`, the route in `routers/ferries.py` (declare it so it doesn't clash with `/history`).
- Tests next to the existing `fetch_history` tests (ordering, normalization, other dates/routes excluded) and one router test. Document in `backend/README.md` under the history endpoint.

Frontend (`frontend/src/History.tsx`, `App.css`):
- Calendar cells with data become `<button>`s (keep the existing look, keep `aria-label`; add `aria-pressed` for the selected day). Empty days stay non-interactive.
- Clicking selects that day (clicking it again deselects). Below the calendar (above "By weekday"), a panel shows: the date formatted like the rest of the app, the day's summary (sailings, full, cancelled, average fill), and a compact table of that day's sailings fetched from the new endpoint: scheduled time (America/Vancouver, same formatter style as App), vessel, fill % (or "—" if capacity unknown), and status ("Cancelled" in red, "Full" when fill >= 100). Loading / error states like the rest of History. Abort stale fetches when the selection changes. Clear the selection when the route changes or the month changes.
- Don't add dependencies.

Acceptance: backend pytest + pylint (as CI runs them), frontend lint + build pass.

## Step 5: use car fill, and stop relying on capacityKnown for past sailings (implementer)

Problem: once a sailing departs, upstream sends `capacityKnown`/`carCapacityKnown` = false, and refresh overwrites the stored flag, while the last real fill value is kept. So for every past sailing in production the flags are false, and the history logic (`capacityKnown and fill >= 100`, average over `capacityKnown`) would report 0 full and null averages. The Sailings view already uses the rule "fill is known if the flag is true OR the value > 0" (see `hasFill` in `SailingRow`, App.tsx).

The user also wants the app to show **car fill** (`carFill`, `carCapacityKnown`) instead of overall `fill`, labelled "Car fill".

Changes:
- Backend `fetch_history` (services/ferries.py): switch to car deck. A sailing's car fill is known if `carCapacityKnown or carFill > 0`. `full` = not cancelled, known, and `carFill >= 100`. `averageFill` = rounded mean of `carFill` over non-cancelled known sailings (null if none). Keep the response field names. Update the tests to match, and add a case where `carCapacityKnown` is false but `carFill` is 100 (counts as full). Update backend/README.md wording so it says these are car-deck numbers.
- Frontend App.tsx `SailingRow`: use `sailing.carFill` and `sailing.carCapacityKnown` in place of `fill` and `capacityKnown`, keeping the same `hasFill` rule and the cancelled handling. Change the column header from "Full" to "Car fill".
- Frontend History.tsx day panel: show `carFill` with the same known rule ("—" if unknown). The column header is "Car fill". The "Full" status applies when car fill >= 100. Weekday table headers: "Car decks full" and "Average car fill". Any other user-facing "fill" text in History becomes "car fill".
- frontend/README.md: replace "fill percentage" with "car fill percentage".

Acceptance: pytest, pylint, frontend lint and build all pass.

## Step 6: fall back to overall fill when a route has no car fill (implementer)

Problem: some routes (for example HSBBOW, SWBFUL, HSBNAN) never report car fill. `carFill` is 0 and `carCapacityKnown` is false, but overall `fill` has real values (5, 41, 100…). Since step 5 they show "Unavailable".

Rule, applied everywhere step 5 used car fill: the shown value is `carFill` if car fill is known (`carCapacityKnown or carFill > 0`). Otherwise it is `fill` if overall fill is known (`capacityKnown or fill > 0`). Otherwise it is unknown. Cancelled handling stays as it is.
- Backend `fetch_history`: add a small helper, for example `_shown_fill(sailing) -> int | None`. `full` and `averageFill` use it. Add a test with `carFill=0, carCapacityKnown=False, fill=100`, which counts as full. Update the README sentence.
- Frontend App.tsx `SailingRow` and the History.tsx day panel: the same rule, as one small exported helper (for example in `api.ts` or a new `fill.ts`) so App and History share it.
- Labels stay "Car fill" and so on.

Acceptance: pytest, pylint, frontend lint and build pass. Through http://localhost:5173/api/ferries/, the HSBBOW sailings would now show their `fill` values.

## Step 7: replace the month calendar with a weekday × departure-time heatmap

The user approved this design from the research. The aggregation moves to the frontend so the filters can run client-side. The per-day backend endpoints become unused, so delete them.

### New API contract (replaces both `/ferries/history` and `/ferries/history/day`)

`GET /ferries/history?route_code=TSASWB` (`route_code` required and normalized) returns `list[Sailing]`, using the existing `Sailing` response schema. These are all of that route's sailings with `serviceDate` strictly before today in BC time, ordered by `serviceDate` then `scheduledTime`. An unknown route returns `[]`. Datetimes must serialize with a UTC offset even when the DB returns naive values (SQLite does). Add a pydantic validator on the `Sailing` schema's datetime fields that treats naive values as UTC.

### Step 7a: backend (implementer), in parallel with 7b

- `services/ferries.py`: `fetch_history(session, route_code) -> list[SailingSchema]` per the contract. Delete `fetch_history_day`, `_shown_fill` and the old aggregation.
- `schemas/ferries.py`: delete `DaySummary`. Add the naive-to-UTC validator to `Sailing` (`scheduledTime`, `actualDepartureTime`, `actualArrivalTime`, `observedAt`, `APICapturedAt`).
- `routers/ferries.py`: `/history` returns `list[Sailing]`. Delete `/history/day`.
- Add a comment: `# shortcut: returns all past sailings for the route (~4k rows/year); add start/end params if payloads grow.`
- Tests: replace the old history and day tests. Cover:
  - only past days are included, in order
  - route normalization
  - an unknown route returns `[]`
  - a naive datetime serializes with `+00:00` or `Z`
  - the router returns 422 without `route_code`
- `backend/README.md`: replace both endpoint sections with the new one.
- Acceptance: pytest and pylint (as CI runs them).

### Step 7b: frontend (implementer), in parallel with 7a

Rewrite `frontend/src/History.tsx`, keeping `History({ routeCode })`. It does one fetch of `${apiBaseUrl}/ferries/history?route_code=…`, with abort on route change and the existing loading, error and empty states. Use `shownFill` from `api.ts`. A sailing counts as full when it is not cancelled and its shown fill is 100 or more.

- **Departure slot:** a sailing's slot is its `scheduledTime` formatted as `HH:MM` in America/Vancouver, using the same `Intl` style as App.tsx. Its weekday is computed from `serviceDate` in UTC, Mon–Sun.
- **Filter bar** (above the heatmap, wraps on mobile; segmented controls reuse the `.view-toggle` look):
  - **Range:** segmented "30 days / 3 months / 12 months / All", default "3 months", relative to the latest history date.
  - **Show:** segmented "Average fill / Sells out / Cancelled". These are the metrics: mean shown fill of non-cancelled sailings with known fill; % of sailings that were full; % of sailings that were cancelled.
  - **Days:** 7 toggle chips, Mon–Sun, all on by default. Use `aria-pressed`, and keep at least one on.
  - **Reset:** shown only when something differs from the defaults.
- **Heatmap:**
  - CSS grid. Rows are the selected weekdays, Mon–Sun. Columns are the departure slots present in the filtered data, sorted by time. The container scrolls horizontally when it doesn't fit.
  - Each cell is a `<button>` showing the metric value, for example "86%" or "—". Its background is a 4-step scale from `--water` to `--buoy-amber`/`--buoy-red` based on the value (for "Cancelled", the scale tops out at about 20%).
  - Each cell has an `aria-label`/`title` of the form "Fri 15:10 — average car fill 86% over 12 sailings".
  - Cells with no sailings are empty and not interactive.
  - Add a small legend for the colour scale.
- **Selected cell:** clicking a cell selects it, and clicking it again deselects it. Below the grid, a panel lists that weekday and slot's sailings, newest first: date, vessel, car fill (or "—"), and status ("Cancelled" in red, "Full"). This reuses the old day-panel table markup and styles.
- **Ranked list** ("Busiest sailings" for the fill metrics, "Most cancelled" for Cancelled):
  - the top 8 weekday and slot combinations by the current metric
  - only combinations with at least 3 sailings
  - each row shows the weekday and time, the value with a small inline bar, and "n sailings"
- **Hint:** one line, "Based on N sailings, <start> – <end>".
- **Clean-up:** delete the month calendar, the "By weekday" table and their CSS from `App.css`. Add CSS for the filter bar, chips, heatmap, legend and ranked list using the existing variables and the 560px breakpoint.
- **README:** update the History bullet in `frontend/README.md`.
- **Acceptance:** frontend lint and build pass.

## Step 8: back to the month calendar, with filters (implementer)

The user rejected the heatmap and chose to bring back the month calendar with the new filters. The backend stays as it is after step 7, so `/ferries/history` keeps returning individual past sailings, and everything is computed client-side in `frontend/src/History.tsx`.

- **Remove:** the heatmap and its legend, along with their CSS. Remove the Range filter as well, since month navigation takes its place.
- **Month calendar:** bring back the step 2/4 behaviour, computed from the sailings:
  - A Mon–Sun grid with ‹ › month buttons. The buttons are disabled at the first and last months that have data. The calendar opens on the latest month.
  - Days with data are `<button>`s with `aria-pressed` and an `aria-label`. Days without data are muted spans, labelled "<date>: no data".
  - Each day's text and shading follow the **Show** metric:
    - "Sells out": "N full", with the shading based on the share of that day's sailings that were full (none / some / most, as in step 2).
    - "Cancelled": "N cancelled" in red, with the shading based on the cancelled count.
    - "Average fill": "NN%", with the shading in 4 steps of the average shown fill.
  - Use the same colours as before: water → channel tint → amber. Red is only ever used for cancelled text.
  - Clicking a day toggles a panel under the calendar. It shows the day's sailings in time order: time, vessel, car fill, and status ("Cancelled" in red, or "Full"). It reuses the existing day-panel table.
- **Filters** (above the calendar):
  - **Show:** segmented "Sells out / Cancelled / Average fill", default "Sells out".
  - **Reset:** shown only when Show differs from its default.
- **Ranked list** below the panel: "Busiest sailings in <Month YYYY>" (or "Most cancelled in…" when Show is "Cancelled"), scoped to the shown month. It lists the top 8 weekday-and-time combinations that have at least 2 sailings that month, keeping the bar and "n sailings" columns.
- **Hint** under the filters: "Based on N sailings in <Month YYYY>".
- **Fixes from the step 7 review:**
  - Clear the selected day whenever the month, filters, Reset or route change.
  - Use a React key on panel rows that can't collide, such as `scheduledTime ?? index`.
- **README:** update the History bullet in `frontend/README.md`.
- **Acceptance:** frontend lint and build pass.

## Step 9: add a "Summary" view next to the calendar (implementer)

The user wants to switch between the calendar and a period summary. This is frontend only, in `History.tsx`, `App.css` and `frontend/README.md`, and everything is computed from the existing `/ferries/history` sailings.

- **View switch:** a segmented "Calendar / Summary" control at the top of History, using the `.view-toggle` style and defaulting to Calendar. The Calendar view stays exactly as in step 8.
- **Summary view:**
  - **Period:** a segmented control with "1 week / 1 month / 3 months / 1 year". It defaults to 1 month, and periods end at the latest history date: the last 7, 30, 91 or 365 days, inclusive.
  - The Show control is only shown in the Calendar view, because the summary displays every metric.
  - **Hint:** "<start> – <end> · N sailings".
  - **Totals row:** four stat tiles: Sailings; Sold out (count and %); Cancelled (count and %); Average car fill. Use the shown-fill rule with `shownFill`. "Full" means not cancelled and fill of 100 or more. The average covers non-cancelled sailings with known fill. Show "—" when there are no values.
  - **By weekday:** one row per weekday, Mon–Sun. Each row shows the label, a horizontal bar of average car fill with the value, "N sold out" and "N cancelled" (red, only when the count is above 0), and muted "n sailings".
  - **By departure time:** the same row layout keyed by `HH:MM` in America/Vancouver, sorted by time.
  - **Ordering and highlight:** keep the rows in their natural order, not sorted by value. The row with the highest average gets a bold label and " · busiest", so the cue isn't colour alone.
  - **Bars:** use the existing channel → amber colours. Reuse the ranked-list bar styles if they fit.
  - **Empty state:** "No sailings in this period".
- **Accessibility:** each bar row should read sensibly to a screen reader, for example with the value in text rather than only in the bar width.
- **README:** add a bullet to `frontend/README.md`.
- **Acceptance:** frontend lint and build pass.

Step 10: weekday filter chips removed at the user's request; everything covers all days.

## Step 11: fewer toggles, less per page (implementer)

The user's feedback was that the page had too many toggles and too much on it. Frontend only, in `App.tsx`, `History.tsx`, `App.css` and `frontend/README.md`.

- **Top-level toggle:** the toggle in App.tsx goes from "Sailings / History" to three options: **Sailings / Calendar / Summary**. Remove the Calendar/Summary toggle inside History. Instead, History takes a prop such as `view: 'calendar' | 'summary'`, or export two components; pick whichever is smaller. History data should still be fetched once per route, so switching between Calendar and Summary doesn't refetch. If that requires lifting the fetch into a small hook used by App, do that.
- **Calendar view:** remove the Show toggle, the Reset button, the "Based on N sailings" hint and the ranked list. Each day with data shows "N full" (when above 0) and "N cancelled" in red (when above 0), with shading by the share of sailings that were full (none / some / most), as in step 2. The month nav and the click-a-day panel stay. Clear the selection on month or route change.
- **Summary view:** keep only the period toggle (1 week / 1 month / 3 months / 1 year), the hint line, the four tiles and "By departure time". Remove "By weekday" to cut length.
- **Clean-up:** delete the now-unused code and CSS (the metric logic, ranked list, Reset, any styles used only by them).
- **README:** update `frontend/README.md`.
- **Acceptance:** frontend lint and build pass.

## Step 3: review (reviewer)

Send reviewer this PLAN.md and the changed files list. Fix any real findings.

## Step 12: Summary uses a From/To date range instead of period toggles.

## Step 13: match the Sailings tab look and text; a range-picker pop-up for Summary (implementer)

Frontend only. The user wants Calendar and Summary to copy the Sailings tab's styling and wording, and wants the Summary From/To inputs replaced by one calendar pop-up where you pick a start date and an end date.

**Shared row component**
- Move `SailingRow` and the helpers it needs out of `App.tsx` into `frontend/src/SailingRow.tsx`. That includes `formatTime`, `addDuration`, `formatServiceDate` if it's needed, and the `Sailing` type if that helps.
- Export them. Both `App.tsx` and `History.tsx` import from there. Don't import from `App.tsx` inside `History.tsx`, to avoid a circular import.
- Add an optional prop `past?: boolean` to `SailingRow`. When it's true, the row is never given `is-arrived`, because every history row would otherwise be grey. Cancelled rows still get their strike-through and red label.

**Calendar view (History.tsx)**
- **Header:** replace the month nav/title with the Sailings tab header pattern, `<p className="sailings-header">` with `text-button day-button` ‹ › buttons around "<Month YYYY>, Pacific time". Use the same aria-labels pattern: "Previous month" and "Next month".
- **Grid:** put the calendar grid inside `<div className="sailing-list">`, the same white card as the sailings table. Drop the grid's own border and background if that would double up.
- **Day panel:** when a day is selected, show a `<p className="sailings-header">` reading "<Weekday, Month D>, Pacific time", formatted the same way `formatServiceDate` does. Below it, show the exact Sailings table markup:
  - `.sailing-list` > `table.sailing-table` with the headers Departure / Arrival / Ferry / Car fill (`col-space`)
  - one row per sailing: `<SailingRow sailing sailingDuration past />`
  - pass the route's `sailingDuration` down to History as a prop from App
- **Clean-up:** delete the old day-panel table and its CSS.

**Summary view**
- **Header:** remove the two date inputs. The header becomes `<p className="sailings-header">` containing one button styled as `text-button`. The button shows the range as "Nov 4 – Dec 3, 2026" plus a small calendar icon (inline SVG, `aria-hidden`), then ", Pacific time". It has `aria-haspopup="dialog"` and `aria-expanded`.
- **Pop-up:** clicking the button opens a range picker in a small card, `.range-picker`, absolutely positioned under the button in a relative wrapper. It has a paper background, the shoal border, a 16px radius, the same shadow as `.selectors`, `z-index` above the content, and fits within a 320px width.
  - It contains a `sailings-header`-style ‹ Month YYYY › nav and a Mon–Sun grid of day buttons.
  - Days outside [earliest, latest] history dates are disabled. Days in the current selection are tinted with a light channel tint, and the start and end days are filled with `--channel` and paper text.
  - The first click sets the start and clears the end, and the hint inside the pop-up reads "Pick an end date". The second click sets the end and closes the pop-up. If the second date is before the start, swap them. Clicking the same day twice gives a one-day range.
  - It closes on Escape, on a click outside, or on a "Cancel" text-button, and cancelling restores the previous range.
  - It opens on the month of the current end date.
  - Each day button gets an `aria-label` with the full date.
- **Below the header:** the existing tiles and the "By departure time" table, unchanged. The "N sailings" count goes into the first tile only. Remove the separate hint line.
- **Defaults:** the default range (the last 30 days of history) and the reset on route change stay as they are.
- **Clean-up:** remove the `.date-range` / `.date-field` CSS and the date `input` focus rule.

**Everywhere:** reuse the existing CSS variables. Keep mobile at 560px working: at that width the pop-up becomes `left: 0; right: 0; width: auto`. Remove dead code and CSS. Update the History bullets in `frontend/README.md`.

**Acceptance:** frontend lint and build pass.
