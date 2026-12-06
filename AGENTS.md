---
description: Non-negotiable ground rules for all refactoring PRs in app-refactor
---

# Agent Rules (`app-refactor` / `refactor` branch)

Follow these rules unconditionally on every task and every PR targeting `refactor`.

## 1. Zero-Behavior-Change Invariance (All Refactor PRs)
- **Zero behavior changes allowed:** Refactor PRs must **never** alter HTTP status codes, authentication or role/permission checks (`requireRole`, `checkSalesmanReportAccess`, route middleware), validation rules, API response shapes/fields, business math, or state transitions.
- **No opportunistic feature/permission edits:** If a baseline route permits a role (e.g., `salesman` on `PATCH /api/products/:id/rent`) or behaves unusually, preserve that exact behavior during refactoring. Any permission/behavior change belongs only in a separate, explicitly approved non-refactor PR.
- **Keep `database/schema.sql` untouched in refactor PRs:** Do not sync or edit `database/schema.sql` alongside refactor PRs unless the user explicitly asks for it in a dedicated PR.
- **Frozen characterization contract:** `backend/src/goldenCharacterization.test.js` is frozen at PR #1 (`60ba0c8`) SHA-256 (`7dbe54c6f869c337f181d836eabc253000f601c8e515ae2a5d7a04f15dd29cd7`). Never weaken or modify existing golden assertions to pass a refactor; add new PR-specific tests in separate test files.

## 2. Production DB, Live Workspace & `main` Are Strictly Off-Limits
- **Never touch `rental_db`:** No test, seed, script, dev server, `pg_dump`, `pg_restore`, or Playwright run may connect to, read from, write to, or mutate live production DB `rental_db`.
- **Isolated worktree & scratch DBs only:**
  - Leave `/mnt/c/Users/User/Documents/app` (branch `main`, ports `3000`/`3001`, `DB_NAME=rental_db`) completely untouched.
  - Leave `main` untouched; branch every refactor PR from updated `refactor` and target `refactor`.
  - Keep all 5 untracked debug scripts untouched on disk (`backend/check_b197.js`, `backend/check_b54.js`, `backend/debug_archive.js`, `backend/debug_booking.js`, `backend/debug_missed_bookings.js`) — never delete or commit them.
  - Work only in `/mnt/c/Users/User/Documents/app-refactor` (`ports 3100/3101`, `DB_NAME=rental_db_refactor`), `rental_db_refactor_test` (auto-managed by Jest), and scratch clones `rental_db_baseline` + `rental_db_refactor` restored from `/mnt/c/Users/User/Documents/db_backups/rental_db_20261205_125235.dump`.
- **Sequential DB runs:** Never run `npm run test:coverage` and `node backend/scripts/twinDbReplay.js` simultaneously (both access `rental_db_refactor`).

## 3. Zero External Side Effects & Clean Artifacts
- Keep `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` blank in `backend/.env`; always mock `nodemailer` / `notificationService` in tests.
- Stub `window.open` in Playwright specs so `https://wa.me/...` links never open externally.
- Keep `storage/uploads/products/` empty in `app-refactor` (do not copy or symlink `app/storage/`).
- Run all CLI commands (`git`, `node`, `npm`, `psql`, Playwright, `gh`) in WSL inside `/mnt/c/Users/User/Documents/app-refactor`.

## 4. Layer Architecture & Migration Hygiene
- **Layer 1 (`database/`, `backend/src/database/migrations/`):** Every new migration must use a unique numeric prefix (legacy duplicates exist only for `011_`, `018_`, `030_`).
- **Layer 2 (`backend/src/services/`, `backend/src/utils/`):** All business logic, calculations, transactions, and parameterized SQL (`$n::date`, etc. — no string interpolation).
- **Layer 3 (`backend/src/routes/`, `backend/src/middleware/`):** Auth/role checks, request parsing, basic validation, delegating to Layer 2 — no `database/connection` (`pool`) imports in refactored routes.
- **Layer 4 (`shared/`, `frontend/`, `mobile/`):** UI & `@rental/shared` client calls only; no business rules or full-table aggregations in UI components.

## 5. Mandatory Verification Gate Before Any PR / Commit Report
Run all 4 checks after the final edit on every PR and verify 0 failures / 0 diffs before pushing or reporting complete:
1. `npm run verify:guard` (`backend/scripts/checkInvarianceGuard.js`)
2. `cd backend && npm run test:coverage` (including `src/invarianceGuard.test.js` and frozen `src/goldenCharacterization.test.js`)
3. `node backend/scripts/twinDbReplay.js` (Part A GET replay = 0 diff, Part A2 multi-role `unauth`/`salesman`/`admin` parity = 0 diff, Part B write replay + PostgreSQL row diff = 0 diff)
4. `cd frontend && npm run test:e2e` (clean up `frontend/test-results/` afterwards)

Wait for explicit user review and merge of each PR before starting the next PR.
