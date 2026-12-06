# Refactoring Plan (Branch: `refactor`)

**Baseline commit:** `3957737` on `main` (`refactor` branched from `3957737`)  
**Principle:** Small, isolated PRs targeting `refactor`. Exact functional invariance is the #1 priority — no refactoring begins until full test coverage & characterization baselines are in place.

---

## Non-Negotiable Ground Rules

1. **Keep all untracked debug `.js` files untouched:**
   - Leave `backend/check_b197.js`, `backend/check_b54.js`, `backend/debug_archive.js`, `backend/debug_booking.js`, and `backend/debug_missed_bookings.js` on disk. None will be deleted, and none will be staged/committed.
2. **Production DB (`rental_db`) is strictly read-only / off-limits:**
   - **No test, seed, script, dev server, or Playwright run may ever write to or mutate the prod DB.**
   - **Worktree Isolation:** Live `main` remains in `c:\Users\User\Documents\app` (`/mnt/c/Users/User/Documents/app`, ports `3000`/`3001`, `DB_NAME=rental_db`). All refactoring happens in an isolated Git worktree `c:\Users\User\Documents\app-refactor` (`/mnt/c/Users/User/Documents/app-refactor`) on `refactor` (ports `3100`/`3101`, `DB_NAME=rental_db_refactor`).
   - Because `app-refactor/backend/.env` sets `DB_NAME=rental_db_refactor`, backend Jest tests (`backend/jest.config.js` + `backend/jest.globalSetup.js`) automatically dump schema from `rental_db_refactor` into `rental_db_refactor_test` — **not even a read-only `pg_dump` touches live `rental_db` once the Step 0 backup is taken.**
   - Whenever running a backend server for Playwright E2E or Twin-DB Differential Replay, `refactor` runs against `rental_db_refactor` (or `rental_db_test`) and baseline runs against `rental_db_baseline`.
3. **Full Prod DB Backup First (Step 0 Gate):**
   - Before running any command, test, or code change, create a verified full backup copy of the production database stored outside the git repo (e.g., `pg_dump -Fc` / `.sql` with restore verification).
4. **High Coverage & Pre-Refactor Lock Gate (Hard Stop before any refactoring):**
   - Measure current coverage (`npm run test:coverage` in `backend/`).
   - Bring backend logic coverage up to ~100% (all services, routes, middleware, and utils — especially recently added features) **and** add tests / Playwright specs for all business logic currently living in the frontend **before** opening the first refactoring PR.
5. **Use WSL for all commands:**
   - All CLI commands (`git`, `node`, `npm`, `pg_dump`, `psql`, Playwright, etc.) run inside **WSL** (`/mnt/c/Users/User/Documents/app` and `/mnt/c/Users/User/Documents/app-refactor`), not Windows PowerShell.
6. **Strict 4-Layer Separation of Concerns:**
   - **Layer 1 — DB (`database/schema.sql`, `backend/src/database/migrations/*`):** Tables, constraints, indexes, SQL migrations. Kept in sync with `schema.sql`.
   - **Layer 2 — Service (`backend/src/services/*`, `backend/src/utils/*`):** **All** business logic, calculations, state transitions, validations, transactions, and parameterized SQL queries.
   - **Layer 3 — Router & Middleware (`backend/src/routes/*`, `backend/src/middleware/*`):** Auth/role enforcement (`routePermissions.js`, `requireRole`), request parsing, basic input validation, delegating to Layer 2, HTTP response formatting. **No `pool` / SQL queries and no business logic.**
   - **Layer 4 — Frontend & Shared Client (`shared/src/*`, `frontend/*`, `mobile/*`):** Typed API calls via `@rental/shared`, UI state, and presentation only. **No business rules, no domain aggregations/filtering over full tables, no raw `apiWrapper.client` calls.**
7. **Zero External Side Effects:**
   - `backend/.env` has `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` cleared (disabled). Never add real SMTP credentials; always mock `nodemailer` / `notificationService` in tests.
   - No payment/SMS/WhatsApp Cloud APIs exist. In Playwright tests, stub `window.open` so `https://wa.me/...` links never open externally.
   - `storage/uploads/products/` is intentionally empty in `app-refactor` (no real images needed; never symlink `app/storage/`).
8. **Strict Zero-Behavior-Change Invariance (Enforced Automatically):**
   - Refactors must **never** alter HTTP status codes, role/permission checks (`requireRole`), validation rules, API response shapes, or `database/schema.sql` unless explicitly approved in a dedicated non-refactor PR.
   - `backend/src/goldenCharacterization.test.js` is **frozen at PR #1 (`60ba0c8`)**. Never rewrite existing golden assertions to pass a refactor; put new PR-specific tests in separate test files.
   - `backend/scripts/checkInvarianceGuard.js` (`npm run verify:guard`) enforces the golden-file freeze and Layer 3 cleanups (`routes/products.js` & `routes/reports.js` free of `pool`).
   - `backend/scripts/twinDbReplay.js` enforces **multi-role parity** (`admin`, `salesman`, and unauthenticated) across shared/restricted endpoints plus `PATCH /api/products/:id/rent` so permission drift fails Twin-DB Replay immediately.

---

## Twin-DB Differential Replay Strategy (Deterministic Equivalence Guarantee)

Replaying `booking_activity_log` alone cannot reconstruct `prod` from an empty DB (missing inputs like sizes, exchange dates, measurements, non-booking mutations, and drifted historical prices/policies/dates). Instead, we achieve deterministic equivalence using **Twin-DB Differential Verification** on two scratch clones of the prod backup (never touching `prod`):

1. **Two identical scratch DBs restored from the Step 0 prod backup:**
   - `rental_db_baseline` — served by baseline `main` (`3957737`)
   - `rental_db_refactor` — served by the `refactor` PR under test
2. **Part A — 100% Real-Data Read Replay:**
   - Execute every `GET` endpoint (all reports, cash ledger, P&L, dashboard widgets, bookings list/details, `availability/urgent-bulk`, `customer-measurement-profiles`, invoice data) against **both** servers backed by the prod clone.
   - Assert **deep JSON equality** across all real historical prod records and edge cases.
3. **Part B — Deterministic Write Replay + Full Table Row Diff:**
   - Execute an ordered suite of real mutation API calls (create booking with discounts/transport/special notes → payments → measurements → exchange → partial cancel → pickup → return → late/damage fees → security refund → finalize → expenses/drawings/cash adjustments → bulk delete) sequentially against **both** `baseline` and `refactor` (normalizing volatile timestamps such as `created_at`/`updated_at` or fixing clock).
   - Diff every table row-by-row between `rental_db_baseline` and `rental_db_refactor` (`bookings`, `booking_products`, `product_charges`, `payment_transactions`, `booking_activity_log`, `booking_exchange_history`, `booking_cancellation_history`, `credit_notes`, `customer_measurement_profiles`, `owner_drawings`, etc.) and fail on any mismatch.

---

## Step 0: Prod DB Backup & Baseline Coverage Audit (Pre-Refactor Gate)

> **Nothing is refactored during Step 0.**

1. **Create Prod DB Backup & Isolated Worktree:**
   - Take a full dump of prod DB (`rental_db`) to `c:\Users\User\Documents\db_backups\` (`/mnt/c/Users/User/Documents/db_backups/`) outside both repos (and verify the dump file is non-empty/readable).
   - Keep `c:\Users\User\Documents\app` (`/mnt/c/Users/User/Documents/app`) on `main` (untouched, with the 5 debug `.js` files) and work inside `c:\Users\User\Documents\app-refactor` (`/mnt/c/Users/User/Documents/app-refactor`) (`refactor` worktree, ports `3100`/`3101`, `DB_NAME=rental_db_refactor`).
   - Restore the prod backup into two standalone deep-clone DBs: `rental_db_baseline` and `rental_db_refactor` (zero linking to `rental_db`).
   - Keep `rental_db_refactor_test` (auto-managed by Jest) isolated for all Jest runs.
2. **Audit Current Test Coverage:**
   - Run `cd backend; npm run test:coverage` (targets `rental_db_test` via `jest.config.js`).
   - Record baseline statement/branch/function/line coverage per file across `backend/src/services/`, `backend/src/routes/`, `backend/src/middleware/`, and `backend/src/utils/`.
   - Identify every uncovered branch, especially in recently modified/added files:
     - `services/reportService.js` (+1,308 lines)
     - `services/bookingService.js` (`previewBookingsByDateRange`, `deleteBookingsByDateRange`, `deleteBookingsByIds`, `specialNotes`)
     - `services/productCategoriesService.js` (`code_prefix`, `getNextCode`, reactivation paths)
     - `services/productLifecycleService.js` (post-exchange `measurement_data`)
     - `services/customerMeasurementProfilesService.js`
     - `services/ownerDrawingService.js`
     - `services/invoiceService.js` & `utils/invoiceGenerator.js`
     - `routes/products.js`, `routes/reports.js`, `routes/ownerDrawings.js`, `routes/bookings.js`

---

## Phase 1: Baseline Test & Characterization Lock (Before Any Code Refactor)

### PR 1: Backend Coverage → ~100% + Frontend Logic Characterization & Playwright E2E Baseline
**Goal:** Achieve deterministic behavioral lock across both backend and frontend-hosted logic on `refactor` before modifying production code.
- **Backend coverage completion (Jest + Supertest on `rental_db_test`):**
  - Cover all uncovered branches in `services/`, `routes/`, `utils/`, and `middleware/` until backend business logic coverage is as close to **100%** as achievable.
  - Add **golden/characterization API tests** recording exact JSON response shapes and values for every report, booking, product category, exchange, and measurement endpoint.
  - Add unit/integration tests explicitly documenting current behavior of `reportService` endpoints, `GET /api/products`, `PATCH /api/products/:id/rent`, and `PUT /api/reports/cash-ledger/opening-balance`.
- **Frontend-hosted logic characterization + Playwright E2E suite (running against `DB_NAME=rental_db_test`):**
  - Extract pure unit tests (or Playwright assertions) locking down the exact behavior of logic currently in the frontend:
    - `dashboard/page.tsx`: 7/30/90-day booking trends, current-month completion rate (`completionRate`, `completedCount`, `totalMonthBookings`), `3`/`5`/`7`-day urgent cases filtering, and `Today`/`3 Days`/`7 Days` operations windows.
    - `bookings/page.tsx`: `statusFilter`, `urgentFilter`, `filterDateFrom`/`filterDateTo` overlap logic, delayed-first sorting + `booking_date` descending tie-breaker, and 50-item pagination.
    - `reports/page.tsx`: FY boundary math (`fyOptions`, `getDeleteDateRange`), customer `repeatCount`, `bookingDetailsCategoryFilter` filtering + counts, `heatGrid` cross-year aggregation in Seasonal Demand, and `applyDiscount` validation (`0 < val < rent_per_day`).
    - `MeasurementModal.tsx` & `ProductExchange.tsx`: `getMatchingProfiles` fallback matching (`product.name` → `measurementTemplateId`), `findCopyableGroupsFromAbove`, `applySameToAll`, and `${booking_product_id}_${from}_${to}` measurement saving.
  - Record end-to-end Playwright flows for Dashboard, Bookings, Cart checkout + `MeasurementModal`, Product Exchange + Measurement step, Inventory (`?edit=`, code auto-suggest), Settings (`code_prefix`, commission rate), and every Reports tab.
- **Twin-DB Differential Replay harness (cloned from Step 0 prod backup into `rental_db_baseline` & `rental_db_refactor`):**
  - Build a repeatable replay script that:
    - Replays all `GET` endpoints against both scratch clones and diffs JSON responses deeply.
    - Replays the full write-mutation workflow suite against both scratch clones and diffs all PostgreSQL tables row-by-row (ignoring volatile `created_at`/`updated_at` timestamps).
  - Verify `main` vs. `refactor` at PR 1 yields **zero diff** (sanity check of the harness itself).
- **Exit Gate for Phase 1:** Backend coverage target met, all Jest tests green on `rental_db_test`, Twin-DB Differential Replay harness verified with zero diff, `shared` build + `frontend` `tsc --noEmit` + `next build` green, and all Playwright baseline flows green.
- **Exit Gate for Phase 1:** Backend coverage target met, all Jest tests green on `rental_db_refactor_test`, Twin-DB Differential Replay harness verified with zero diff, `next build` green, and all Playwright baseline flows green. *(Baseline TS note: `@rental/shared` is consumed directly via `shared/index.ts`; `cd shared && npm run build` and `frontend` `npx tsc --noEmit` have pre-existing baseline errors such as `TS2688` for `minimatch`/`react-native`, and `next.config.js` sets `ignoreBuildErrors: true`. Do not get sidetracked fixing unrelated baseline TS config in PR 1; verify frontend builds with `next build`.)*

---

## Phase 2: Backend Layer Cleanup, Security & DRY (No Frontend Changes Yet)

### PR 2: Enforce Layer 2/3 Separation, Fix SQL Injection & Fix Broken Report Exports
**Goal:** Restore strict Router → Service → DB separation and fix SQL injection / crashed exports without altering existing runtime permissions, status codes, or schema files.
- **Layer 3 → Layer 2 cleanup:**
  - `backend/src/routes/products.js`: Remove direct `pool` import; move `PATCH /:id/rent` DB update into `productService.updateRent(productId, rent)` (Layer 2) while preserving exact baseline role access (no permission behavior change).
  - `backend/src/routes/reports.js`: Move `PUT /cash-ledger/opening-balance` JSON construction and `settingsService` upsert out of the route handler into `reportService.setCashOpeningBalance({ amount, setBy })`.
- **SQL parameterization (Layer 2):**
  - Replace string-interpolated `'${start_date}'` / `'${end_date}'` with `$n` bound parameters in `reportService.js` (`getCustomerReport`, `getInventoryUtilization`, `getExchangeCancellationAnalytics`, `getProfitAndLossMonthly`).
- **Fix broken report exports:**
  - `backend/src/routes/reports.js` (`fetchModuleData`): Pass `dead_products` from `getDeadInventory()` and `items` from `getSalesmanPerformance()` to `reportExportService` (which expects arrays).
- **Duplicate migration cleanup (Layer 1):**
  - Resolve duplicate `068_` migration prefix (`068_create_owner_drawings.sql` → `069_create_owner_drawings.sql`). Leave `database/schema.sql` untouched.
- **Invariance guardrails:**
  - Freeze `backend/src/goldenCharacterization.test.js` via `backend/scripts/checkInvarianceGuard.js` (`npm run verify:guard`).
  - Extend `backend/scripts/twinDbReplay.js` with multi-role parity (`admin`, `salesman`, unauthenticated) and `PATCH /api/products/:id/rent` verification.
- **Verification Gate:** All Jest + frozen golden tests pass; `npm run verify:guard` passes; Twin-DB Differential Read, Role-Parity, and Write Replay pass with zero diff; Playwright E2E passes.

### PR 3: Modularize `reportService.js` & Deduplicate Backend Services (Facade Pattern)
**Goal:** Split monolithic `reportService.js` (2,165 lines) and eliminate duplicated service queries/logic while keeping every public service signature and HTTP response identical.
- **Modularize `reportService.js` behind a facade:**
  - Extract cohesive Layer 2 modules under `backend/src/services/reports/`:
    - `ledgerReportService.js` (Financial Ledger, Shop Cash Ledger, Opening Balance)
    - `financialReportService.js` (Rental Collection, Charges, Security Deposits, P&L, Sub-Category Revenue)
    - `inventoryAnalyticsService.js` (Dead Inventory, Utilization, Exchange/Cancellation Analytics, Seasonal Demand, Product Performance)
    - `operationsReportService.js` (Customer Report, Outstanding Payments, Salesman Performance, Booking Details, Upcoming Operations, Dashboard Widgets)
  - Keep `backend/src/services/reportService.js` exporting the exact same methods delegating to those modules so existing imports & tests remain 100% compatible.
- **DRY within Layer 2:**
  - Extract shared active-booking / active-product SQL filter constants and parameterized date-range builder helpers.
  - Deduplicate `getCashLedger` 4-way `UNION ALL` builder (carry-forward vs. range entries).
  - Combine duplicate data + count queries in `getUpcomingOperations` (from 6 queries to 3 using `COUNT(*) OVER()` or shared query builder).
  - `bookingService.js`: Extract shared `TERMINAL_BOOKING_STATUSES` validation and transaction helper used by `previewBookingsByDateRange`, `deleteBookingsByDateRange`, and `deleteBookingsByIds`.
  - `productCategoriesService.js`: Extract `upsertOrReactivateType()` shared by `addType` and `addNeutralType`, plus `normalizePrefix()` and `buildDefaultPrefix()` in `getNextCode`.
- **Verification Gate:** Full Jest suite + golden snapshot diff = zero diff; Twin-DB Differential Read + Write Replay against `main` (`rental_db_baseline` vs. `rental_db_refactor`) = zero diff; coverage remains at target.

---

## Phase 3: Migrate Business Logic from Frontend → Backend (1 Domain per PR)

> Each PR in Phase 3 uses a **dual-comparison parity check** on `rental_db_test` comparing `newBackendResult === oldFrontendCalculation` before removing the frontend calculation.

### PR 4: Dashboard Trends, Completion Rate & Urgent Cases → Backend
- **Layer 2 & 3:** Add `GET /api/reports/dashboard-summary` (and/or extend `operationsReportService` + `availabilityService`) to compute:
  - Daily booking count trend (`7` / `30` / `90` days),
  - Current-month completion rate (`completionRate`, `completedCount`, `totalMonthBookings`, `completionMonthLabel`),
  - Urgent bookings for `3` / `5` / `7`-day windows (reusing `availabilityService.checkTightScheduleBulk` server-side),
  - Operations range presets (`Today` / `3 Days` / `7 Days`) using consistent server/IST date boundaries.
- **Layer 4:** Add method in `shared/src/api/reports.ts`; update `frontend/app/(authenticated)/dashboard/page.tsx` to call the summary endpoint instead of fetching all bookings and all products.
- **Verification Gate:** Dual-comparison test proves parity with baseline frontend math; Twin-DB Differential Read + Write Replay confirms exact equivalence on real prod data; Jest + Playwright Dashboard E2E pass.

### PR 5: Bookings List Filtering, Delayed Sorting & Pagination → Backend
- **Layer 2 & 3:** Update `bookingService.getBookingsList` + `GET /api/bookings` to support server-side `status`, `urgent`, `date_from`/`date_to`, delayed-first sorting, and `limit`/`offset` + pagination metadata (while preserving backwards-compatible shape or opt-in paginated param for existing API consumers).
- **Layer 4:** Update `shared/src/api/bookings.ts` and `frontend/app/(authenticated)/bookings/page.tsx` to rely on backend filtering, sorting, and pagination instead of loading the entire `bookings` table.
- **Verification Gate:** Dual-comparison test across every filter/sort/page combination matches old `filteredBookings` output 100%; Twin-DB Differential Read Replay confirms identical booking lists on real prod data; Jest + Playwright Bookings E2E pass.

### PR 6: Report Derived Metrics, FY Math & Validation → Backend / Shared
- **Layer 2 & 3:**
  - Support `category` filter + summary counts (`uniqueBookings`, `transportCount`) in `getBookingDetails`.
  - Return pre-aggregated `heatGrid` & `maxVal` in `getSeasonalDemand` and `repeat_count` in `getCustomerReport`.
  - Enforce `newRent < currentRent` discount validation inside `productService.updateRent()`.
- **Layer 4:**
  - Add `productsApi.updateRent()` in `shared/src/api/products.ts` and remove raw `apiWrapper.client.patch` from `reports/page.tsx`.
  - Move Financial Year range helpers (`getFyDateRange`, `getFyOptions`) into a single utility in `@rental/shared` (or backend `fy_year` support).
- **Verification Gate:** Golden Jest tests + Twin-DB Differential Read + Write Replay + Playwright Reports E2E pass identically.

### PR 7: Measurement Profile Matching, Keying & Shared Types
- **Layer 2 & 3:**
  - Perform `product.name` → `measurementTemplateId` fallback matching server-side in `customerMeasurementProfilesService` so `MeasurementModal.tsx` receives ready-to-display matches.
  - Allow saving post-exchange measurements by `booking_product_id` cleanly (via `bookingsApi` or `productExchangesApi`) so `ProductExchange.tsx` does not construct internal `${booking_product_id}_${from}_${to}` keys.
- **Layer 4 / Shared types:**
  - Add `special_requirements?: string | null` to `Booking` in `shared/src/types/index.ts`, standardize `special_notes` / `special_requirements` in `POST /bookings`, and remove `(booking as any)` casts in `cart/page.tsx`, `bookings/page.tsx`, and `bookings/[id]/page.tsx`.
- **Verification Gate:** Jest tests for profile matching, booking creation, and exchange measurement saving + Twin-DB Differential Read + Write Replay + Playwright Cart & Exchange E2E pass.

---

## Phase 4: Frontend DRY & Component Modularization

### PR 8: Shared Frontend Components & Helper Consolidation
- Extract shared `<MeasurementTemplateForm />` component used by both `frontend/components/common/MeasurementModal.tsx` and `frontend/components/common/ProductExchange.tsx` (single source for template parsing, field grouping, `cleanLabel`, and 2-column rendering).
- Reuse `getTotalRentalDays` and `formatDateRanges` from `frontend/lib/bookingHelpers.ts` across `frontend/app/(authenticated)/bookings/page.tsx` (removing inline date-diff math).
- Extract `<DualLineChart />` / `<SvgTooltip />` in `frontend/app/(authenticated)/dashboard/page.tsx` to eliminate duplicated SVG tooltip & label formatting code.
- **Verification Gate:** `tsc --noEmit` + `next build` + Playwright E2E suite pass.

### PR 9: Modularize `frontend/app/(authenticated)/reports/page.tsx` (4,416 Lines)
- Extract shared UI primitives under `frontend/components/reports/`:
  - `ReportSummaryCard.tsx`, `ReportDateFilterBar.tsx`, `ReportModal.tsx`
  - Standardize confirmation dialogs on `useConfirm()` (replacing native browser `confirm()` in Owner Drawings delete).
- Split each report tab into its own component (`LedgerPanel`, `CashLedgerPanel`, `OwnerDrawingsModal`, `InventoryHealthPanel`, `ExchangeCancelPanel`, `SeasonalDemandPanel`, `OutstandingPaymentsPanel`, `UpcomingOpsPanel`, `DeleteBookingsPanel`, etc.).
- Reduce `frontend/app/(authenticated)/reports/page.tsx` to a thin tab router & layout shell (~200 lines).
- **Verification Gate:** `tsc --noEmit` + `next build` + full Playwright E2E walkthrough across every report tab + full backend Jest suite on `rental_db_test`.

---

## Summary Checklist Before Starting

- [ ] **Step 0:** Take & verify full backup of prod DB (`rental_db`).
- [ ] **Step 0:** Run `npm run test:coverage` in `backend/` (against `rental_db_test`) and review coverage gaps.
- [ ] **PR 1:** Reach ~100% backend coverage + add golden tests + add Playwright E2E baseline on `rental_db_test` + set up Twin-DB Differential Replay (`rental_db_baseline` vs. `rental_db_refactor`, keeping all 5 untracked debug `.js` files on disk, untracked).
- [ ] **PRs 2–9:** Execute one small PR at a time against `refactor`, proving invariance (Jest + Twin-DB Replay + Playwright) at every step before merging.

