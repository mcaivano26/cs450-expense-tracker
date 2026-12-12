# Sprint 4: Regression / Acceptance Summary, Security Improvement, Bug Bash and Retrospective

Team J, Expense Tracker. Code freeze: Thursday, Dec 10, 2026.
Repository: https://github.com/mcaivano26/cs450-expense-tracker

Jira board: [F26B, Fall 2026 - Team J](https://stac-cs-450-fall26.atlassian.net/jira/software/projects/F26B). Each `F26B-n` key below links to its Jira item.

Contents

1. [MVP story acceptance matrix](#1-mvp-story-acceptance-matrix)
2. [Automated test and CI evidence](#2-automated-test-and-ci-evidence)
3. [JWT authentication and authorization boundaries](#3-jwt-authentication-and-authorization-boundaries)
4. [Security improvement (Sprint 4)](#4-security-improvement-sprint-4)
5. [Docker reproducibility](#5-docker-reproducibility)
6. [Bug Bash triage](#6-bug-bash-triage)
7. [Sprint 4 retrospective](#7-sprint-4-retrospective)

---

## 1. MVP story acceptance matrix

Layers: **UI** = React frontend, **API** = Express routes and Zod validation, **DB** = Prisma and PostgreSQL, **Auth** = JWT middleware.
Tests marked _(DB)_ run against PostgreSQL in CI. The rest also run without a database.

| MVP feature (README) | Jira | Acceptance criteria | Layers | Automated tests | Demo evidence | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Transaction creation | [F26B-9](https://stac-cs-450-fall26.atlassian.net/browse/F26B-9), [F26B-13](https://stac-cs-450-fall26.atlassian.net/browse/F26B-13), [F26B-40](https://stac-cs-450-fall26.atlassian.net/browse/F26B-40) | Add an expense or income with title, amount (> 0, ≤ 1,000,000), category, type, date; bad input gets `400` with per-field errors shown under each field | UI, API, DB, Auth | `backend/src/api.test.ts` (POST validation), `backend/src/schemas/transaction.test.ts`, `backend/src/transactionOwnership.test.ts` _(DB: create)_, `frontend/src/components/AddTransactionForm.test.tsx`, `frontend/src/api.test.ts` | Add an expense and an income; submit an empty form to show field errors | Done |
| Transaction editing | [F26B-32](https://stac-cs-450-fall26.atlassian.net/browse/F26B-32), [F26B-53](https://stac-cs-450-fall26.atlassian.net/browse/F26B-53) | Edit any field of your own transaction; fields not sent stay the same; invalid edit returns `400` and changes nothing; unknown id returns `404`; summary updates | UI, API, DB, Auth | `backend/src/editTransaction.test.ts` _(DB)_, `backend/src/api.test.ts` (PUT), `backend/src/schemas/transaction.test.ts` (edit keeps `type`), `frontend/src/api.test.ts` (sends token) | Edit an expense into an income and watch the totals change | Done |
| Delete a transaction | [F26B-43](https://stac-cs-450-fall26.atlassian.net/browse/F26B-43) | Owner deletes (`204`), list and totals reload; unknown or other user's id returns `404`; confirmation before delete | UI, API, DB, Auth | `backend/src/deleteTransaction.test.ts` _(DB)_, `frontend/src/App.test.tsx` (delete) | Delete with Cancel, then confirm | Done |
| Category-based tracking and list filtering | [F26B-10](https://stac-cs-450-fall26.atlassian.net/browse/F26B-10) | Every transaction has a category; the list can be filtered by category; "All" shows everything; empty result shows a message; bad filter returns `400` | UI, API, DB, Auth | `backend/src/transactionFilter.test.ts` _(DB)_, `frontend/src/components/CategoryFilter.test.tsx`, `frontend/src/App.test.tsx` (category filter) | Pick a category, then "Show all" | Done |
| Filter by date and type | [F26B-42](https://stac-cs-450-fall26.atlassian.net/browse/F26B-42) | Filter the list by a date range (`from`/`to`, both days included) and by type (expense or income); combines with the category filter; a range that ends before it starts gets `400` from the API and a message in the UI; empty result shows "No transactions match these filters" with "Show all" | UI, API, DB, Auth | `backend/src/schemas/transactionQuery.test.ts`, `backend/src/transactionDateTypeFilter.test.ts` _(DB + 400/401 checks)_, `frontend/src/components/DateTypeFilter.test.tsx`, `frontend/src/App.test.tsx` (type and date filters), `frontend/src/api.test.ts` | Pick Income, then set From/To to one month; set To before From to show the message | Done (finished Dec 12, after the Dec 10 freeze: Jira showed Done but the code was missing; see BB-10) |
| Monthly summary cards | [F26B-7](https://stac-cs-450-fall26.atlassian.net/browse/F26B-7), [F26B-41](https://stac-cs-450-fall26.atlassian.net/browse/F26B-41) | Income, expenses and net for one month; previous/next month; empty month shows zeros; bad month returns `400` | UI, API, DB, Auth | `backend/src/monthlySummary.test.ts` _(DB + helpers)_, `frontend/src/components/MonthlySummaryCards.test.tsx`, `frontend/src/utils/month.test.ts`, `frontend/src/App.test.tsx` (monthly cards) | Step back and forward a month | Done |
| Budget overview and remaining balance | [F26B-24](https://stac-cs-450-fall26.atlassian.net/browse/F26B-24), [F26B-8](https://stac-cs-450-fall26.atlassian.net/browse/F26B-8) | AC1 save a budget for a month; AC2 remaining = budget − spending; AC3 over budget shows negative remaining and a warning; AC4 no budget shows "not set" | UI, API, DB, Auth | `backend/src/budget.test.ts` _(DB + unit)_, `frontend/src/components/BudgetPanel.test.tsx` | Set a budget, add an expense, show remaining and over-budget | Done |
| Seeded sample data for demonstration | [F26B-30](https://stac-cs-450-fall26.atlassian.net/browse/F26B-30), [F26B-73](https://stac-cs-450-fall26.atlassian.net/browse/F26B-73), [F26B-49](https://stac-cs-450-fall26.atlassian.net/browse/F26B-49) | Seed is repeatable (no duplicates); generator is repeatable by seed; generated file imports into the logged-in user only, all-or-nothing | API, DB, Auth | `backend/src/seed.test.ts` _(DB)_, `backend/src/data/generateTransactions.test.ts`, `backend/src/importTransactions.test.ts` _(DB + validation)_ | README "Load the generated file into your account": import 1,000 rows, sign in, show them | Done |
| Register and sign in (JWT) | [F26B-59](https://stac-cs-450-fall26.atlassian.net/browse/F26B-59), [F26B-55](https://stac-cs-450-fall26.atlassian.net/browse/F26B-55) | Register with validated name/email/password (8–72 bytes), bcrypt hash only; login returns 1-hour HS256 token; same `401` for unknown email and wrong password | UI, API, DB, Auth | `backend/src/routes/auth.test.ts` _(DB)_, `backend/src/schemas/auth.test.ts`, `backend/src/auth/password.test.ts`, `backend/src/middleware/rateLimit.test.ts`, `frontend/src/components/AuthForm.test.tsx`, `frontend/src/AuthGate.test.tsx` | Create an account, sign out, sign back in, wait out or clear the token | Done |
| Keep my data private | [F26B-56](https://stac-cs-450-fall26.atlassian.net/browse/F26B-56), [F26B-64](https://stac-cs-450-fall26.atlassian.net/browse/F26B-64) | Every data route needs a token; queries use the token's user id only; client-sent `userId` is rejected; other users' rows return `404` | API, DB, Auth | `backend/src/transactionOwnership.test.ts` _(DB + 401 checks)_; see section 3 | Two accounts in two browsers: neither sees the other's data | Done |
| Possible-duplicate warning (extra story) | [F26B-57](https://stac-cs-450-fall26.atlassian.net/browse/F26B-57) | Same title/amount/category/type on the same day returns `409`; user can "Keep it" or "Don't add" | UI, API, DB | `backend/src/duplicates.test.ts` _(DB)_, `frontend/src/duplicateCheck.test.ts`, `frontend/src/components/AddTransactionForm.test.tsx` | Add the same coffee twice | Done. Extra story beyond the README's MVP list; it does not replace any MVP story |
| Containerized full stack | [F26B-70](https://stac-cs-450-fall26.atlassian.net/browse/F26B-70) | One command starts db, api and web; api waits for db health | Infra | CI `docker` job (`scripts/smoke-test.sh`) | `docker compose up --build`, then the smoke test | Done (hardened in Sprint 4, see section 5) |

---

## 2. Automated test and CI evidence

**How to run** (details in the README "Testing" section):

```bash
docker compose up -d db                       # PostgreSQL for the database tests
cd backend && npx prisma migrate deploy && npm test && npm run lint
cd ../frontend && npm test && npm run lint && npm run build
```

**Results recorded on Dec 12, 2026** (macOS, PostgreSQL 16 in Docker):

| Suite | Result |
| --- | --- |
| Backend: `npm test` with PostgreSQL | **222 / 222 passed** (18 files), including 22 new date/type filter tests |
| Backend: `npm run lint`, `tsc --noEmit` | clean |
| Frontend: `npm test` | **88 / 88 passed** (11 files), including 12 new date/type filter tests |
| Frontend: `npm run lint`, `npm run build` | clean, build OK |
| Docker: `docker compose up --build --wait` + `sh scripts/smoke-test.sh` | all 3 containers healthy; all smoke checks passed |
| CI (GitHub Actions) on the Sprint 4 PR | backend, frontend and docker jobs on [PR #41](https://github.com/mcaivano26/cs450-expense-tracker/pull/41) ([checks](https://github.com/mcaivano26/cs450-expense-tracker/pull/41/checks)). The first run caught a TypeScript build error in the Docker job; fixed in `90aabff`, which also added a `tsc --noEmit` step to the backend job |
| `npm audit` (backend and frontend) | **0 vulnerabilities** (was 9 and 2, see section 4) |

**CI** (`.github/workflows/ci.yml`) runs on every pull request into `main` and every push to `main`:

| Job | Steps |
| --- | --- |
| `backend` | `npm ci` → `npm audit --omit=dev --audit-level=high` → lint → `prisma migrate deploy` on a throwaway PostgreSQL 16 → `npm test` |
| `frontend` | `npm ci` → `npm audit --audit-level=high` → lint → `npm test` → `npm run build` |
| `docker` | builds the multi-stage images, `docker compose up --wait`, runs `scripts/smoke-test.sh`, then `docker compose down -v` |

---

## 3. JWT authentication and authorization boundaries

| Boundary | Expected | Test |
| --- | --- | --- |
| No token, malformed token, wrong scheme | `401 Authentication required` on every data route | `transactionOwnership.test.ts` (401 block), `importTransactions.test.ts`, `deleteTransaction.test.ts`, `budget.test.ts`, `monthlySummary.test.ts`, `transactionFilter.test.ts` |
| Token signed with a different secret | rejected | `routes/auth.test.ts` (JWT issuance and expiry) |
| Expired token | rejected at expiry, accepted one second before | `routes/auth.test.ts` |
| Valid token for a deleted account | `401` | `transactionOwnership.test.ts` |
| Token checked before body validation | `401`, not `400` | `transactionOwnership.test.ts` |
| Client sends `userId` / `user` in a body | `400`, nothing saved | `transactionOwnership.test.ts`, `budget.test.ts`, `importTransactions.test.ts`, `schemas/transaction.test.ts` |
| Edit or delete another user's transaction | `404` (same as not found), owner unchanged | `transactionOwnership.test.ts`, `deleteTransaction.test.ts` |
| Lists and summaries | only the token's user's rows | `transactionOwnership.test.ts`, `importTransactions.test.ts` |
| Login failure | identical `401` for unknown email and wrong password | `routes/auth.test.ts` |
| Repeated login/register attempts | `429` with `Retry-After` after the limit | `middleware/rateLimit.test.ts`, `scripts/smoke-test.sh` |
| Frontend | token sent as `Bearer`; a `401` signs the user out with a message | `frontend/src/api.test.ts`, `frontend/src/AuthGate.test.tsx` |
| Public routes | only `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`; health returns no user data | `transactionOwnership.test.ts` |

---

## 4. Security improvement (Sprint 4)

Jira: [F26B-74](https://stac-cs-450-fall26.atlassian.net/browse/F26B-74) (Sprint 4 security hardening).

### 4a. Dependency audit fix, including a high-severity runtime advisory

**Risk found.** `npm audit` on Dec 8, 2026:

| Package | Before | After |
| --- | --- | --- |
| backend | 9 vulnerabilities: 1 critical (`cross-spawn`), **1 high (`zod`, a runtime dependency)**, 7 moderate (`minimatch`, `typescript-eslint` chain) | **0** |
| frontend | 2 vulnerabilities: 1 critical (`cross-spawn`), 1 low (`minimatch`) | **0** |

The `zod` advisory (GHSA-mrhx-c7xc-m3w5: memory exhaustion while validating oversized constrained collections)
matters here because Zod validates **every request body**. That includes `POST /api/transactions/import`, which
accepts a list of up to 2,000 rows and a 1 MB body.

**What changed**

- `zod` 3.25 → 4.6.7. Zod 4 renamed the message options, so `backend/src/schemas/messages.ts` adds a
  `typeMessages()` helper and keeps the old `"Required"` wording, so the API's `400` responses don't change.
- Zod 4 applies defaults inside `.partial()`, which would have turned an edited **income** back into an
  **expense** when the edit didn't send `type`. `updateTransactionSchema` now uses a `type` with no default.
- `npm audit fix` in both packages (dev tooling: `cross-spawn`, `minimatch`, `typescript-eslint`).
- CI now fails a PR on any new high or critical advisory (`npm audit --audit-level=high`).

**How it was verified**

- `npm audit` reports 0 vulnerabilities in both packages.
- New `backend/src/schemas/transaction.test.ts` (9 tests) pins the old messages and the edit-keeps-type behavior.
- The full existing suites still pass (backend 125 non-database tests, frontend 76). The 400-message assertions in
  `api.test.ts`, `importTransactions.test.ts`, `budget.test.ts` and others are unchanged.

### 4b. Brute-force protection on login and register

**Risk found.** `POST /api/auth/login` allowed unlimited password guesses.

**What changed.** `backend/src/middleware/rateLimit.ts`, used on `/api/auth/login` and `/api/auth/register`:

- at most `AUTH_RATE_LIMIT_MAX` attempts (default 10) per `AUTH_RATE_LIMIT_WINDOW_MS` (default 15 minutes),
  counted per client IP + normalized email, before validation or any database work;
- over the limit: `429 Too many attempts` with a `Retry-After` header;
- no new dependency; settings documented in `.env.example` and `docker-compose.yml`.
- Limitation: the counter is in memory, so it resets when the API restarts, and several API containers would need a
  shared store (for example Redis).

**How it was verified.** `backend/src/middleware/rateLimit.test.ts` (10 tests: limit, `Retry-After`, email
normalization, per-email isolation, register too, window reset, settings). `scripts/smoke-test.sh` makes 15 wrong
logins against the running containers and expects `429`.

### 4c. Other hardening in the same change

- The auth router was mounted twice in `app.ts`, which also exposed `/api/auth/api/auth/login`. It's now mounted
  once (regression test in `rateLimit.test.ts`).
- The API container runs as the non-root `node` user with production dependencies only. nginx hides its version
  and sends `X-Content-Type-Options`, `X-Frame-Options` and `Referrer-Policy` headers.

---

## 5. Docker reproducibility

| Item | Before Sprint 4 | After |
| --- | --- | --- |
| `backend/Dockerfile` | one stage, dev dependencies in the image, root user, Node 20 | **multi-stage** (build → runtime), production dependencies only, non-root, Node 22 (matches CI), `HEALTHCHECK` |
| `frontend/Dockerfile` | Vite **dev server** in the container | **multi-stage**: build with Node 22, serve static files with nginx; `/api` proxied to `API_UPSTREAM` |
| `docker-compose.yml` | workshop `TODO` comments; `web` started before the API was ready | TODOs resolved; `JWT_SECRET` required; `web` waits for a healthy `api`; `restart: unless-stopped` |
| Verification | manual | CI `docker` job + `scripts/smoke-test.sh` (health, web proxy, 401, register/login/authorized call, 429) |

Run path (also in the README): `cp .env.example .env` → set `JWT_SECRET` → `docker compose up --build` →
http://localhost:5175 → `sh scripts/smoke-test.sh`.

---

## 6. Bug Bash triage

Status: **Fixed**, **In progress**, or **Deferred** (with rationale). Bug Bash task: [F26B-66](https://stac-cs-450-fall26.atlassian.net/browse/F26B-66).

| # | Issue | How to reproduce | Severity | Status | Fix / rationale |
| --- | --- | --- | --- | --- | --- |
| BB-1 | Editing a transaction failed after login was added (no token sent) | Sign in, edit a transaction: `401` | High | **Fixed** ([F26B-70](https://stac-cs-450-fall26.atlassian.net/browse/F26B-70), PR #34) | Frontend sends the Bearer token on edit; `frontend/src/api.test.ts` "updateTransaction sends the token too" |
| BB-2 | `npm audit`: 1 critical, 1 high (runtime `zod`), 7 moderate | `cd backend && npm audit` | High | **Fixed** ([F26B-74](https://stac-cs-450-fall26.atlassian.net/browse/F26B-74)) | Section 4a; CI audit gate |
| BB-3 | Unlimited login attempts | Loop wrong passwords against `/api/auth/login` | Medium | **Fixed** ([F26B-74](https://stac-cs-450-fall26.atlassian.net/browse/F26B-74)) | Section 4b |
| BB-4 | Auth routes mounted twice (`/api/auth/api/auth/login` existed) | `curl -X POST localhost:4002/api/auth/api/auth/login` answered like the real login route instead of `404` | Low | **Fixed** | Section 4c |
| BB-5 | Zod 4 upgrade would reset `type` to `expense` on edits | Edit an income without sending `type` | High (caught before release) | **Fixed** | `updateTransactionSchema`; regression test |
| BB-6 | Frontend container ran the Vite dev server | `docker compose up`, inspect `web` | Medium | **Fixed** | Multi-stage nginx image |
| BB-7 | Seeded demo data is owned by a passwordless demo user, so it doesn't appear for real accounts | `npx prisma db seed`, sign in as any user: no seeded rows | Medium | **Deferred (workaround in place)** | By design after [F26B-56](https://stac-cs-450-fall26.atlassian.net/browse/F26B-56) (data is private per user). Demo uses the import route ([F26B-49](https://stac-cs-450-fall26.atlassian.net/browse/F26B-49)) to load sample data into the signed-in account |
| BB-8 | Stale docs: README/CI said the frontend had no tests; README still had starter "fork" steps | Read README "CI/CD Setup" | Low | **Fixed** | README and `ci.yml` updated |
| BB-9 | Three backend tests fail instead of skipping when no database is running | `npm test` with PostgreSQL stopped | Low | **Deferred** | They pass in CI and with `docker compose up -d db`. Low value to change before the freeze |
| BB-10 | Date/type filter ([F26B-42](https://stac-cs-450-fall26.atlassian.net/browse/F26B-42)) marked Done in Jira but missing from the code | Try to filter the list by date | High (MVP story) | **Fixed** ([F26B-42](https://stac-cs-450-fall26.atlassian.net/browse/F26B-42)) | Built with API validation and tests on both sides; see section 1 |
| BB-11 | Rate limit is in memory (resets on restart, not shared across containers) | Restart the API | Low | **Deferred** | One API container in this project. Use a shared store if it scales out |

---

## 7. Sprint 4 retrospective

_Draft from the repository history. Team to edit in the retro meeting and record it in Jira._

**What went well**

- Every Sprint 4 change came through a pull request with its Jira key in the branch name and commit messages
  (PRs #34–#39).
- Each story shipped with tests on both sides: backend route tests, database tests and frontend component tests.
- JWT ownership was documented once ([F26B-64](https://stac-cs-450-fall26.atlassian.net/browse/F26B-64)) and linked from the README, so the boundaries are easy to check.

**What didn't go well**

- Most Sprint 4 stories merged on Dec 7, three days before the freeze, which left little time for integration
  testing and Bug Bash fixes.
- CI only ran on pull requests, and its docs went stale (it still said the frontend had no tests).
- Containerization stopped at "it runs" (dev server, single-stage images) until the hardening pass.

**Action items**

| Action | Owner | When |
| --- | --- | --- |
| Merge stories as they finish instead of in a batch; aim for mid-sprint merges | Team | Next sprint |
| Keep the CI `docker` job and audit gate required before merging | Jovhems ([F26B-74](https://stac-cs-450-fall26.atlassian.net/browse/F26B-74)) | Now |
| Check Jira against the code before marking a story Done ([F26B-42](https://stac-cs-450-fall26.atlassian.net/browse/F26B-42) was marked Done without code) | Team | Every story |
| Move the rate-limit store to Redis if the API is scaled to several containers | Team | Production deployment |
