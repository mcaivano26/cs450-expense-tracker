# Expense Tracker: Architecture and Schema

Team J (Max, Jovhems, Sharon) · CS 450 · Sprints 1 to 4

This page shows how the app is put together, how one request travels through it, and how the data is stored.
Boxes with a **dashed border** are planned for later sprints; solid boxes exist in the code today.
Our original hand-drawn sketch is in [architecture-sketch.pdf](architecture-sketch.pdf) (if present).

## 1. System architecture (Sprint 4, as it runs in Docker Compose)

Each numbered label in the diagram matches a row in the table under it and a group of questions in
[section 6](#6-component-questions-why-we-built-it-this-way).

```mermaid
%%{init: {'theme':'base','themeVariables':{'background':'#ffffff','primaryColor':'#ffffff','primaryTextColor':'#000000','primaryBorderColor':'#000000','secondaryColor':'#ffffff','tertiaryColor':'#ffffff','lineColor':'#000000','textColor':'#000000','mainBkg':'#ffffff','nodeBorder':'#000000','clusterBkg':'#ffffff','clusterBorder':'#000000','titleColor':'#000000','edgeLabelBackground':'#ffffff'}}}%%
flowchart TD
  user(["① User in a web browser<br/>http://localhost:5175"])

  subgraph WEB["② web container · nginx · port 5175 → 80"]
    direction TB
    nginx["nginx<br/>serves the built React files<br/>forwards /api/* to the api container"]
    subgraph FE["③ React app · TypeScript · built by Vite"]
      direction TB
      gate["③a AuthGate + AuthForm<br/>sign in / create account, keeps the token"]
      dash["③b App.tsx dashboard"]
      monthly["③c MonthlySummaryCards<br/>one month · ◀ ▶ buttons"]
      budget["③d BudgetPanel<br/>budget vs. spent for that month"]
      filters["③e CategoryFilter + DateTypeFilter<br/>category · type · from / to"]
      forms["③f Add / Edit transaction forms<br/>duplicate warning: Keep it / Don't add"]
      client["③g api/client.ts<br/>adds Authorization: Bearer token"]
      gate --> dash
      dash --> monthly
      dash --> budget
      dash --> filters
      dash --> forms
      monthly --> client
      budget --> client
      filters --> client
      forms --> client
      gate --> client
    end
    nginx --- FE
  end

  subgraph API["④ api container · Express 4 + TypeScript · port 4002"]
    direction TB
    limit{"④a rate limiter<br/>10 tries / 15 min<br/>per IP + email"}
    authR["④b /api/auth/register · /api/auth/login<br/>bcrypt + 1-hour JWT"]
    req{"④c requireAuth<br/>checks the JWT<br/>userId comes only from the token"}
    zod{"④d Zod validation<br/>body and query string"}
    routes["④e data routes<br/>/api/transactions (GET POST PUT DELETE, import)<br/>/api/summary · /api/summary/monthly<br/>/api/categories · /api/budget · /api/budget/summary"]
    prisma["④f Prisma Client"]
    health["/api/health<br/>used by the Docker health check"]
    limit --> authR
    authR --> prisma
    req -- "valid token" --> zod
    zod -- "valid input" --> routes
    routes --> prisma
  end

  subgraph DB["⑤ db container · PostgreSQL 16 · port 5434 → 5432"]
    direction LR
    tUser["User"]
    tTx["Transaction<br/>type: expense or income"]
    tBud["Budget<br/>one per user per month"]
    tCat["Category table"]:::planned
  end

  ci["⑥ GitHub Actions CI on every PR<br/>backend: audit · lint · type-check · tests on PostgreSQL<br/>frontend: audit · lint · tests · build<br/>docker: build · start · smoke test"]

  user -- "HTTP" --> nginx
  client -- "same-origin /api/... JSON" --> nginx
  nginx -- "proxy /api/* to api:4002" --> limit
  nginx -- "proxy /api/* to api:4002" --> req
  req -. "401 Authentication required" .-> client
  limit -. "429 Too many attempts" .-> client
  zod -. "400 + field errors" .-> client
  prisma -- "SQL" --> tUser
  prisma -- "SQL" --> tTx
  prisma -- "SQL" --> tBud
  ci -. "checks every change" .-> API

  classDef planned stroke-dasharray: 5 5,fill:#ffffff,color:#000000
```

| # | Part | What it does | Key files |
| --- | --- | --- | --- |
| ① | User / browser | Opens http://localhost:5175. Only ever talks to the web container | |
| ② | web container (nginx) | Serves the built React app and forwards `/api/*` to the API, so the browser stays on one origin | `frontend/Dockerfile`, `frontend/nginx.conf.template` |
| ③a | AuthGate + AuthForm | Shows sign in / create account until there is a token; keeps the token | `frontend/src/AuthGate.tsx`, `components/AuthForm.tsx`, `auth/session.ts` |
| ③b | Dashboard | Loads everything once, then reloads only the part that changed | `frontend/src/App.tsx` |
| ③c | Monthly summary cards (F26B-7) | Income, expenses and net for one month, with previous / next month | `components/MonthlySummaryCards.tsx`, `utils/month.ts` |
| ③d | Budget panel (F26B-24, F26B-8) | Budget for the same month, spent, remaining, over-budget warning | `components/BudgetPanel.tsx` |
| ③e | Category, type and date filters (F26B-10, F26B-42) | Narrow the transaction list | `components/CategoryFilter.tsx`, `components/DateTypeFilter.tsx` |
| ③f | Add / Edit forms (F26B-9, F26B-32, F26B-57) | Create and edit transactions; warn about a possible duplicate | `components/AddTransactionForm.tsx`, `EditTransactionForm.tsx` |
| ③g | API client | Every request goes through here and gets the Bearer token | `frontend/src/api/client.ts` |
| ④a | Rate limiter (F26B-74) | Stops password guessing on login / register | `backend/src/middleware/rateLimit.ts` |
| ④b | Auth routes (F26B-55, F26B-59) | Register (bcrypt hash) and login (signed 1-hour JWT) | `backend/src/routes/auth.ts`, `auth.ts`, `auth/password.ts` |
| ④c | requireAuth (F26B-56) | Rejects requests without a valid token; gives each route the user id | `backend/src/middleware/requireAuth.ts` |
| ④d | Zod validation | Checks bodies and query strings before the database is used | `backend/src/schemas/*.ts`, `middleware/validateBody.ts` |
| ④e | Data routes | Transactions, summaries, categories, budget, import | `backend/src/app.ts` |
| ④f | Prisma | Typed database access and versioned migrations | `backend/prisma/schema.prisma`, `prisma/migrations/` |
| ⑤ | db container | PostgreSQL 16; the API waits until it is healthy | `docker-compose.yml` |
| ⑥ | CI | Runs every check on every pull request and push to `main` | `.github/workflows/ci.yml`, `scripts/smoke-test.sh` |

## 2. One request, step by step: adding an expense

```mermaid
%%{init: {'theme':'base','themeVariables':{'background':'#ffffff','primaryColor':'#ffffff','primaryTextColor':'#000000','primaryBorderColor':'#000000','secondaryColor':'#ffffff','tertiaryColor':'#ffffff','lineColor':'#000000','textColor':'#000000','mainBkg':'#ffffff','nodeBorder':'#000000','clusterBkg':'#ffffff','clusterBorder':'#000000','titleColor':'#000000','edgeLabelBackground':'#ffffff','actorBkg':'#ffffff','actorBorder':'#000000','actorTextColor':'#000000','actorLineColor':'#000000','signalColor':'#000000','signalTextColor':'#000000','labelBoxBkgColor':'#ffffff','labelBoxBorderColor':'#000000','labelTextColor':'#000000','loopTextColor':'#000000','noteBkgColor':'#ffffff','noteBorderColor':'#000000','noteTextColor':'#000000','activationBkgColor':'#ffffff','activationBorderColor':'#000000','sequenceNumberColor':'#ffffff','attributeBackgroundColorOdd':'#ffffff','attributeBackgroundColorEven':'#ffffff'}}}%%
sequenceDiagram
  autonumber
  actor U as User
  participant F as AddTransactionForm (React)
  participant C as api/client.ts
  participant R as POST /api/transactions
  participant V as validateBody (Zod)
  participant P as Prisma Client
  participant D as PostgreSQL

  U->>F: Fill title, amount, category, date → Add expense
  F->>C: createTransaction({ type: "expense", ... })
  C->>R: POST JSON
  R->>V: check body
  alt invalid (empty title, amount ≤ 0, ...)
    V-->>C: 400 { error, issues: [{ field, message }] }
    C-->>F: field issues
    F-->>U: red message under each field
  else valid
    V->>P: cleaned data
    P->>D: INSERT INTO "Transaction"
    D-->>P: new row
    P-->>C: 201 + saved transaction
    C-->>F: success
    F->>C: refresh list + summary (GET)
    F-->>U: "Expense saved ✓", list and cards update
  end
```

Adding income is the same flow with `type: "income"`.

## 2b. Sprint 2 additions

### Editing a transaction (F26B-32)

```mermaid
%%{init: {'theme':'base','themeVariables':{'background':'#ffffff','primaryColor':'#ffffff','primaryTextColor':'#000000','primaryBorderColor':'#000000','secondaryColor':'#ffffff','tertiaryColor':'#ffffff','lineColor':'#000000','textColor':'#000000','mainBkg':'#ffffff','nodeBorder':'#000000','clusterBkg':'#ffffff','clusterBorder':'#000000','titleColor':'#000000','edgeLabelBackground':'#ffffff','actorBkg':'#ffffff','actorBorder':'#000000','actorTextColor':'#000000','actorLineColor':'#000000','signalColor':'#000000','signalTextColor':'#000000','labelBoxBkgColor':'#ffffff','labelBoxBorderColor':'#000000','labelTextColor':'#000000','loopTextColor':'#000000','noteBkgColor':'#ffffff','noteBorderColor':'#000000','noteTextColor':'#000000','activationBkgColor':'#ffffff','activationBorderColor':'#000000','sequenceNumberColor':'#ffffff','attributeBackgroundColorOdd':'#ffffff','attributeBackgroundColorEven':'#ffffff'}}}%%
sequenceDiagram
  autonumber
  participant C as Client (curl or app)
  participant R as PUT /api/transactions/:id
  participant V as validateBody (updateTransactionSchema)
  participant P as Prisma Client
  participant D as PostgreSQL

  C->>R: PUT JSON with only the fields to change
  R->>V: check body (same rules as create, every field optional)
  alt invalid value
    V-->>C: 400 { error, issues: [{ field, message }] }
  else empty body
    R-->>C: 400 "Provide at least one field to update"
  else valid
    R->>P: findFirst(id, demo user)
    alt not found
      P-->>C: 404 "Transaction not found"
    else found
      P->>D: UPDATE "Transaction" (only the sent fields)
      D-->>P: updated row
      P-->>C: 200 + updated transaction
    end
  end
```

### Sample data and tests (F26B-73, F26B-30, F26B-72, F26B-53)

```mermaid
%%{init: {'theme':'base','themeVariables':{'background':'#ffffff','primaryColor':'#ffffff','primaryTextColor':'#000000','primaryBorderColor':'#000000','secondaryColor':'#ffffff','tertiaryColor':'#ffffff','lineColor':'#000000','textColor':'#000000','mainBkg':'#ffffff','nodeBorder':'#000000','clusterBkg':'#ffffff','clusterBorder':'#000000','titleColor':'#000000','edgeLabelBackground':'#ffffff','actorBkg':'#ffffff','actorBorder':'#000000','actorTextColor':'#000000','actorLineColor':'#000000','signalColor':'#000000','signalTextColor':'#000000','labelBoxBkgColor':'#ffffff','labelBoxBorderColor':'#000000','labelTextColor':'#000000','loopTextColor':'#000000','noteBkgColor':'#ffffff','noteBorderColor':'#000000','noteTextColor':'#000000','activationBkgColor':'#ffffff','activationBorderColor':'#000000','sequenceNumberColor':'#ffffff','attributeBackgroundColorOdd':'#ffffff','attributeBackgroundColorEven':'#ffffff'}}}%%
flowchart LR
  gen["generateTransactions.ts<br/>repeatable random data (seed 42)<br/>F26B-73"] -->|npm run generate:data| files["data/transactions.json<br/>data/transactions.csv"]
  gen --> seed["prisma/seed.ts<br/>npx prisma db seed<br/>F26B-30"]
  seed -->|"delete old sample rows,<br/>create 50 new ones<br/>(one database transaction)"| db["PostgreSQL<br/>Transaction table"]
  tests["npm test (Vitest + Supertest)<br/>API, generator, seed repeatability,<br/>edit verification"] -->|HTTP requests to app| app["Express app (app.ts)"]
  app --> db
  tests -->|run seed twice, compare counts| seed
```

- **Seeding is repeatable:** running `npx prisma db seed` again replaces the sample rows instead of adding duplicates.
- **`app.ts` / `index.ts` split (F26B-72):** `app.ts` builds the Express app and `index.ts` only starts the server,
  so tests can send requests to the app without opening a port.
- **Test files run one at a time** (`backend/vitest.config.ts`) because the database tests share one database.

## 2c. Sprints 3 and 4: login with JWT and per-user data (F26B-55, F26B-56, F26B-64)

Every data route now needs a login token, and every query is limited to the user inside that token.
The server keeps no session list: the token itself proves who you are, because only the server can sign it.

### The JWT request flow

```mermaid
%%{init: {'theme':'base','themeVariables':{'background':'#ffffff','primaryColor':'#ffffff','primaryTextColor':'#000000','primaryBorderColor':'#000000','secondaryColor':'#ffffff','tertiaryColor':'#ffffff','lineColor':'#000000','textColor':'#000000','mainBkg':'#ffffff','nodeBorder':'#000000','clusterBkg':'#ffffff','clusterBorder':'#000000','titleColor':'#000000','edgeLabelBackground':'#ffffff','actorBkg':'#ffffff','actorBorder':'#000000','actorTextColor':'#000000','actorLineColor':'#000000','signalColor':'#000000','signalTextColor':'#000000','labelBoxBkgColor':'#ffffff','labelBoxBorderColor':'#000000','labelTextColor':'#000000','loopTextColor':'#000000','noteBkgColor':'#ffffff','noteBorderColor':'#000000','noteTextColor':'#000000','activationBkgColor':'#ffffff','activationBorderColor':'#000000','sequenceNumberColor':'#ffffff','attributeBackgroundColorOdd':'#ffffff','attributeBackgroundColorEven':'#ffffff'}}}%%
sequenceDiagram
  autonumber
  actor U as User
  participant F as React app (AuthForm, AuthGate, api/client.ts)
  participant A as POST /api/auth/login
  participant M as requireAuth middleware
  participant R as Protected route
  participant D as PostgreSQL

  U->>F: email + password, Sign in
  F->>A: POST { email, password }
  A->>D: find user by email (lowercased)
  A->>A: bcrypt compare password with passwordHash
  alt wrong email or password
    A-->>F: 401 "Invalid email or password"
  else correct
    A-->>F: 200 { token, tokenType: "Bearer", expiresIn: 3600 }
    F->>F: save token in localStorage (session.ts)
  end
  U->>F: open the dashboard, add, edit, delete, filter
  F->>M: request with header Authorization: Bearer <token>
  M->>M: verify HS256 signature with JWT_SECRET and check expiry
  alt missing, wrong, forged or expired token
    M-->>F: 401 "Authentication required"
    F->>F: clear token, show sign-in page with "Your session has expired"
  else valid
    M->>R: userId = token "sub" (stored in res.locals)
    R->>D: query with where userId = that id
    D-->>R: only this user's rows
    R-->>F: 200 / 201 / 204 with the data
  end
```

1. **Register** (`POST /api/auth/register`) saves the user with a bcrypt hash of the password, never the password.
2. **Login** checks the password and returns a signed token (a JWT). Its `sub` is the user's id; it expires after 1 hour.
3. **The frontend** keeps the token in `localStorage` (`frontend/src/auth/session.ts`) and `api/client.ts` adds
   `Authorization: Bearer <token>` to every request (`authHeaders()`).
4. **`requireAuth`** (`backend/src/middleware/requireAuth.ts`) runs before every protected route. It checks the
   signature and expiry; if anything is wrong it answers `401 Authentication required`, the same message for every
   case, so a response never says what was wrong with the token.
5. **On a 401** the frontend forgets the token and `AuthGate` shows the sign-in page with "Your session has expired".

### Token configuration (environment variables)

| Setting | Where | Value |
| --- | --- | --- |
| `JWT_SECRET` | `backend/.env` for `npm run dev` and `npm test` | A long random string, e.g. the output of `openssl rand -hex 32` |
| `JWT_SECRET` | root `.env` for `docker compose` (passed to the `api` container) | Same idea; never commit the real value |
| Algorithm | `backend/src/auth.ts` (`JWT_ALGORITHM`) | `HS256` only; tokens signed any other way (including `alg: none`) are rejected |
| Token lifetime | `backend/src/auth.ts` (`TOKEN_TTL_SECONDS`) | 1 hour |
| Password hashing | `backend/src/auth.ts` (`BCRYPT_ROUNDS`) | bcrypt, cost 10 |

If `JWT_SECRET` is missing, signing and checking tokens throws an error that says to add it to `backend/.env`,
so the app cannot run with a blank or default key. `.env` files are git-ignored; only `.env.example` is committed.

### Protected routes

| Route | Login needed | What ownership means here |
| --- | --- | --- |
| `GET /api/health` | No | Status only, no user data |
| `POST /api/auth/register`, `POST /api/auth/login` | No | Create an account, get a token |
| `GET /api/transactions` (`?category=`, `?type=`, `?from=`, `?to=`) | Yes | Only your transactions |
| `GET /api/categories` | Yes | Only categories you have used |
| `GET /api/summary` | Yes | Totals of your transactions only |
| `GET /api/summary/monthly?month=YYYY-MM` | Yes | Your totals for that month |
| `POST /api/transactions` | Yes | Always saved as yours; `userId` in the body is rejected with `400` |
| `PUT /api/transactions/:id` | Yes | Someone else's id gets `404 Transaction not found` |
| `DELETE /api/transactions/:id` | Yes | Someone else's id gets `404`, nothing is deleted |
| `PUT /api/budget` | Yes | Sets your budget for a month |
| `GET /api/budget/summary?month=YYYY-MM` | Yes | Compares your budget with your spending only |

### Ownership rules

- **The user id only comes from the signed token** (`getAuthUserId(res)`), never from the body, query or URL.
- **Every database query includes `userId`**, so one user can never read, change or delete another user's rows.
- **Another user's transaction looks like one that doesn't exist** (`404`), so ids can't be probed.
- **`userId` or `user` in a body is rejected** with `400` by `rejectOwnerFields`, instead of silently ignored.
- **Tradeoff:** logging out only deletes the token in the browser. A copied token keeps working until it expires
  (1 hour), because the server keeps no list of tokens. A real product would add short expiry and refresh tokens or
  a blocklist. `localStorage` can be read by scripts on the page, so the app must not run untrusted scripts (XSS).

### Run it and check it locally

```bash
cp backend/.env.example backend/.env     # then set JWT_SECRET to a long random value
docker compose up -d db                  # PostgreSQL on port 5434
cd backend && npx prisma migrate dev && npm run dev    # API on port 4002
cd frontend && npm run dev                              # app on http://localhost:5175 (second terminal)
```

Check the token rules with curl (from any folder, while the backend runs):

```bash
curl -s -X POST localhost:4002/api/auth/register -H 'Content-Type: application/json' -d '{"name":"Demo","email":"demo@example.com","password":"password123"}'
TOKEN=$(curl -s -X POST localhost:4002/api/auth/login -H 'Content-Type: application/json' -d '{"email":"demo@example.com","password":"password123"}' | sed -E 's/.*"token":"([^"]+)".*/\1/')
curl -s localhost:4002/api/transactions                                         # 401, no token
curl -s -H "Authorization: Bearer $TOKEN" localhost:4002/api/transactions       # 200, only your transactions
curl -s -H "Authorization: Bearer ${TOKEN}x" localhost:4002/api/transactions    # 401, changed token fails the signature check
```

**Tests:** `backend/src/routes/auth.test.ts` (register, login, token signing and expiry),
`backend/src/transactionOwnership.test.ts` (8 kinds of bad token on each protected route, and users can't see or
change each other's data), `backend/src/auth/password.test.ts` (hashing), plus `frontend/src/AuthGate.test.tsx`,
`frontend/src/components/AuthForm.test.tsx` and `frontend/src/api.test.ts` (the token is sent, a 401 signs you out).

## 3. Database schema

### Current schema (matches `backend/prisma/schema.prisma`)

```mermaid
%%{init: {'theme':'base','themeVariables':{'background':'#ffffff','primaryColor':'#ffffff','primaryTextColor':'#000000','primaryBorderColor':'#000000','secondaryColor':'#ffffff','tertiaryColor':'#ffffff','lineColor':'#000000','textColor':'#000000','mainBkg':'#ffffff','nodeBorder':'#000000','clusterBkg':'#ffffff','clusterBorder':'#000000','titleColor':'#000000','edgeLabelBackground':'#ffffff','actorBkg':'#ffffff','actorBorder':'#000000','actorTextColor':'#000000','actorLineColor':'#000000','signalColor':'#000000','signalTextColor':'#000000','labelBoxBkgColor':'#ffffff','labelBoxBorderColor':'#000000','labelTextColor':'#000000','loopTextColor':'#000000','noteBkgColor':'#ffffff','noteBorderColor':'#000000','noteTextColor':'#000000','activationBkgColor':'#ffffff','activationBorderColor':'#000000','sequenceNumberColor':'#ffffff','attributeBackgroundColorOdd':'#ffffff','attributeBackgroundColorEven':'#ffffff'}}}%%
erDiagram
  User ||--o{ Transaction : "has many"
  User ||--o{ Budget : "sets"
  User {
    String id PK "cuid()"
    String name
    String email UK
    String passwordHash "bcrypt hash, never returned"
  }
  Budget {
    String id PK "cuid()"
    String userId FK
    Float amount
    String period "YYYY-MM, one per user"
  }
  Transaction {
    String id PK "cuid()"
    String userId FK
    String title
    Float amount
    String category "plain text for now"
    DateTime date
    String type "expense or income"
    String description "optional"
  }
```

### Target schema (next sprints)

```mermaid
%%{init: {'theme':'base','themeVariables':{'background':'#ffffff','primaryColor':'#ffffff','primaryTextColor':'#000000','primaryBorderColor':'#000000','secondaryColor':'#ffffff','tertiaryColor':'#ffffff','lineColor':'#000000','textColor':'#000000','mainBkg':'#ffffff','nodeBorder':'#000000','clusterBkg':'#ffffff','clusterBorder':'#000000','titleColor':'#000000','edgeLabelBackground':'#ffffff','actorBkg':'#ffffff','actorBorder':'#000000','actorTextColor':'#000000','actorLineColor':'#000000','signalColor':'#000000','signalTextColor':'#000000','labelBoxBkgColor':'#ffffff','labelBoxBorderColor':'#000000','labelTextColor':'#000000','loopTextColor':'#000000','noteBkgColor':'#ffffff','noteBorderColor':'#000000','noteTextColor':'#000000','activationBkgColor':'#ffffff','activationBorderColor':'#000000','sequenceNumberColor':'#ffffff','attributeBackgroundColorOdd':'#ffffff','attributeBackgroundColorEven':'#ffffff'}}}%%
erDiagram
  User ||--o{ Transaction : "records"
  User ||--o{ Category : "owns"
  User ||--o{ Budget : "sets"
  Category ||--o{ Transaction : "groups"
  Category ||--o{ Budget : "limits"
  User {
    String id PK
    String name
    String email UK
    String passwordHash "added with Login"
  }
  Transaction {
    String id PK
    String userId FK
    String categoryId FK "replaces category text"
    String title
    Float amount
    DateTime date
    String type "expense or income"
    String description "optional"
  }
  Category {
    String id PK
    String userId FK
    String name "unique per user"
    String type "expense or income"
  }
  Budget {
    String id PK
    String userId FK
    String categoryId FK
    Float limitAmount "max to spend"
    String month "YYYY-MM"
  }
```

What changes from current to target:
- **Category** becomes its own table, and `Transaction.category` (text) becomes `categoryId`, so names stay consistent and filters work by id.
- **Budget** stores a monthly spending limit per category (`month` like `2026-10`).
- **User** gets a `passwordHash` when Login is added.

## 4. Design decisions

| Decision | Why |
| --- | --- |
| TypeScript on both frontend and backend | One language across the stack; `tsc` catches mismatched data shapes before runtime |
| REST + JSON between frontend and backend | Simple, easy to test with `curl`, and the browser never talks to the database directly |
| Vite proxy for `/api` in development | The frontend calls `/api/...` with no hardcoded port or CORS issues |
| One `Transaction` table with a `type` field | Income and expenses have the same fields, so totals and net balance are simple queries |
| Zod validation as reusable middleware | Bad input is stopped before the database with clear `400` field errors the form can show |
| Prisma ORM with migrations | The schema lives in code and every change is a versioned migration in Git |
| PostgreSQL in Docker Compose | Same database version and port for everyone, nothing to install by hand |
| Every record belongs to a `User`, and the user id comes only from the login token | Each user only sees and changes their own data; a body can't choose the owner (section 2c) |
| JWT tokens instead of server sessions | The server stays stateless: any request can be checked with the secret alone. Tradeoff: a token can't be cancelled before it expires (1 hour) |
| bcrypt for passwords | Slow on purpose and salted, so a leaked database doesn't reveal passwords |
| Separate `Category` table (planned) | Avoids "Food" vs "food" typos; budgets and filters point to the same category |
| Jira key in every branch and PR title | Each change traces back to a backlog story |

## 5. Backlog stories this supports

| Story | How the architecture supports it | Status |
| --- | --- | --- |
| F26B-9 Add an expense | `POST /api/transactions` with `type: "expense"` + Add a transaction form | Sprint 1 |
| F26B-40 Add income | Same route and form with `type: "income"` | Sprint 1 |
| F26B-31 View transaction history | `GET /api/transactions` from PostgreSQL, shown in the list | Sprint 1 |
| F26B-41 View income, expense, and net balance | `GET /api/summary`, shown in the three cards | Sprint 1 |
| F26B-32 Edit a transaction | `PUT /api/transactions/:id` with `updateTransactionSchema`, plus the edit form | Sprints 2 and 3 |
| F26B-30 Seed sample transactions | `npx prisma db seed` loads generated data, safely repeatable | Sprint 2 |
| F26B-73 Generate sample data | `npm run generate:data` writes repeatable JSON/CSV | Sprint 2 |
| F26B-72 API tests | Vitest + Supertest, `app.ts` / `index.ts` split | Sprint 2 |
| F26B-10 Filter by category | `GET /api/transactions?category=` and `GET /api/categories` (category is still a text field) | Sprint 3 |
| F26B-42 Filter by date and type | `GET /api/transactions?type=expense\|income&from=YYYY-MM-DD&to=YYYY-MM-DD` (both days included, UTC) + type/date controls above the list | Sprint 4 |
| F26B-7 View monthly summary | `GET /api/summary/monthly?month=YYYY-MM` + monthly cards | Sprint 3 |
| F26B-8 View budget | `Budget` table + `PUT /api/budget` + `GET /api/budget/summary` + BudgetPanel | Sprint 4 |
| F26B-55 / F26B-59 Register and sign in with JWT | `/api/auth/register`, `/api/auth/login`, bcrypt, login page | Sprint 3 |
| F26B-56 Keep my transaction data private | `requireAuth` on every data route, every query filtered by `userId` | Sprint 3 |
| F26B-43 Delete a transaction | `DELETE /api/transactions/:id`, only your own | Sprint 4 |
| F26B-64 Document JWT and ownership | Section 2c of this page and the README | Sprint 4 |
## 6. Component questions: why we built it this way

Questions a reviewer is likely to ask about each labeled part of the diagram in section 1, with the answer and
where to look in the code.

### ② web container (nginx)

**Q: Why does the frontend run in nginx instead of `npm run dev` inside Docker?**
The Vite dev server is meant for development: it rebuilds on every change and ships dev tooling. The Docker image
builds the app once (`npm run build`) and nginx serves the finished static files, which is smaller, faster and
closer to a real deployment. See the two stages in `frontend/Dockerfile`.

**Q: Why does the browser call `/api/...` on port 5175 instead of the API on port 4002 directly?**
nginx forwards `/api/*` to `api:4002` (`frontend/nginx.conf.template`). The browser only sees one origin, so there is
no CORS setup per environment and the API's address is not baked into the JavaScript.

**Q: Why do the containers have health checks?**
`depends_on: condition: service_healthy` in `docker-compose.yml` makes the API wait until PostgreSQL accepts
connections, and the web container wait until the API answers `/api/health`. Without it, the API can start before the
database is ready and crash on its first query.

### ③a / ④b / ④c Login, JWT and private data

**Q: Why JWT tokens instead of server sessions?**
The API stays stateless: any request can be checked with the secret alone, with no session table. The tradeoff is
that a token can't be cancelled early, so it expires after 1 hour (`backend/src/auth.ts`).

**Q: Why does the API ignore a `userId` sent by the client?**
The owner of every record comes only from the signed token (`requireAuth` stores it; routes read it with
`getAuthUserId`). If the body or query could choose the user, anyone could read or change someone else's data, so a
body containing `userId` is rejected with `400` (`rejectOwnerFields`).

**Q: Why does login give the same `401` for an unknown email and a wrong password?**
Different messages would tell an attacker which emails have accounts.

**Q: Why bcrypt, and why are passwords limited to 72 bytes?**
bcrypt is salted and slow on purpose, so a leaked database doesn't reveal passwords quickly. bcrypt only uses the first
72 bytes, so longer passwords are rejected instead of being silently cut (`backend/src/schemas/auth.ts`).

### ④a Rate limiter (F26B-74)

**Q: What risk does it fix, and how?**
Login allowed unlimited password guesses. Now each client IP + email gets 10 attempts per 15 minutes; then the API
answers `429` with a `Retry-After` header (`backend/src/middleware/rateLimit.ts`). It runs before validation and the
database, so blocked attempts cost almost nothing.

**Q: Why is the key IP + email and not just IP?**
Behind the nginx container many users can share one address. Adding the email means one person mistyping their
password doesn't lock everyone else out.

**Q: What is its limit?**
It is stored in memory, so it resets when the API restarts and isn't shared between several API containers. That is
fine for one container; scaling out would need a shared store such as Redis (Bug Bash BB-11).

### ④d Zod validation

**Q: Why validate on the server when the form already checks input?**
Anyone can call the API without our form (curl, scripts). Zod rejects bad input with `400` and a list of field errors
before the database is touched, and the form shows those errors under each field.

**Q: Why did we upgrade Zod from 3 to 4?**
`npm audit` reported a high-severity advisory in Zod, which validates every request body. Zod 4 changed how error
messages are set, so `backend/src/schemas/messages.ts` keeps the old wording and the API's `400` responses did not
change. It also exposed a subtle bug: Zod 4 fills defaults inside `.partial()`, which would have turned an edited
income back into an expense, so the edit schema has no default for `type` (tested in `schemas/transaction.test.ts`).

### ③c Monthly summary cards (F26B-7)

**Q: Why a separate `GET /api/summary/monthly` instead of adding up transactions in the browser?**
The database sums only that month's rows (`aggregate` with `_sum`), so the browser doesn't download every transaction
to show three numbers, and the totals are computed the same way every time.

**Q: Why is the month written `YYYY-MM` and checked with a regex?**
It is short, sorts correctly as text, and matches the budget's `period`. The regex
(`backend/src/schemas/monthQuery.ts`) rejects `2026-13` or `11/2026` with a clear `400` instead of a wrong total.

**Q: Why is a month `start <= date < end` instead of "first day to last day"?**
`monthRange()` returns the first moment of the month and the first moment of the next month. A transaction at
23:59:59 on the last day is counted, and one at exactly midnight on the 1st is counted only in the new month. Nothing
on the edges is missed or counted twice, and we never need to know how many days the month has.

**Q: Why UTC?**
Dates are stored in UTC, so the month boundaries are UTC too. Otherwise the same transaction could land in different
months for users in different time zones.

**Q: Why `?? 0` after the sums?**
SQL `SUM` returns `null` when there are no rows. `?? 0` turns an empty month into zeros, so the cards show $0.00
instead of breaking.

**Q: Why do the ◀ ▶ buttons reload only the cards?**
Changing the month doesn't change the list or the all-time totals, so `changeMonth()` in `App.tsx` fetches only
`/api/summary/monthly`. `shiftMonth()` in `frontend/src/utils/month.ts` uses `Date.UTC`, which handles going from
January back to December of the previous year.

### ③e Category filter (F26B-10)

**Q: Why is the category plain text instead of its own table?**
It was the simplest version that met the story. The planned `Category` table (dashed box) would stop "Food" vs.
"food" typos and let budgets point at a category id (section 3, target schema).

**Q: Where does the dropdown get its categories?**
`GET /api/categories` returns the categories this user has actually used, once each, sorted (`distinct` +
`orderBy`). Another user's categories never appear.

**Q: Why does an empty category mean "All"?**
The "All categories" option sends `?category=` (empty). The schema trims it and turns `""` into "no filter", so the
query is the same as with no filter at all. It also rejects `?category=A&category=B` and names over 50 characters with
`400` (`backend/src/schemas/transactionQuery.ts`).

**Q: Why don't the summary cards change when you pick a category?**
The cards answer "how am I doing overall / this month", the filter answers "show me these transactions". Picking a
category reloads only the list (`changeCategory()` in `App.tsx`), so the totals don't jump around while browsing.

**Q: Why the "No transactions in ..." message with a "Show all" button?**
An empty list with no explanation looks like data was lost. The message says why it is empty and offers a one-click
way back.

### ③e Date and type filter (F26B-42)

**Q: Why is the "To" date included in the results?**
People expect "Nov 1 to Nov 30" to include Nov 30. The API turns `to=2026-11-30` into `date < 2026-12-01T00:00Z`, the
same half-open idea as the monthly cards (`transactionListWhere()`).

**Q: Why check "From is on or before To" in both the browser and the API?**
The browser shows the message right away and doesn't send the request; the API still returns `400` for anyone
calling it directly.

**Q: Why are only the filters that are set sent to the API?**
`fetchTransactions()` builds the query string from the non-empty filters, so the URL stays short and "no filters" is
exactly the old request.

### ③d Budget panel (F26B-24, F26B-8)

**Q: Why can "remaining" go negative?**
Going over budget is information the user needs. `compareBudget()` returns a negative remaining and
`overBudget: true`, and the panel shows a warning (`backend/src/budget.ts`).

**Q: Why round to cents?**
Floating-point sums like 0.1 + 0.2 give 0.30000000000000004. `toCents()` keeps money values to 2 decimals.

**Q: Why only one budget per month?**
`@@unique([userId, period])` in the schema plus `upsert` means saving a budget again for the same month updates it
instead of creating a second one that would make "remaining" ambiguous.

**Q: How does the budget know a new expense was added?**
After a save, `App.tsx` increases `budgetRefresh`; `BudgetPanel` reloads when that number changes.

### ③f Duplicate warning (F26B-57)

**Q: Why warn instead of blocking duplicates?**
Two identical coffees on the same day can be real. The API answers `409` with the possible duplicate, and the user
chooses "Keep it" or "Don't add".

**Q: What counts as a duplicate?**
Same user, same UTC day, same amount, category and type, and the same title ignoring capital letters
(`backend/src/duplicates.ts`).

### ⑥ Tests and CI

**Q: Why do some backend tests skip when PostgreSQL isn't running?**
Tests that need the database use `describe.runIf(dbAvailable)`, so the rest of the suite can run anywhere. CI always
starts a PostgreSQL 16 service, so there every test runs.

**Q: Why is there a separate type-check step in CI?**
Vitest runs TypeScript without checking types. On PR #41 a type error passed the tests and only failed inside the
Docker build, so CI now runs `npx tsc --noEmit` in the backend job and catches it earlier.

**Q: What does the Docker smoke test prove?**
That the three containers start from a clean machine and work together: health check, the nginx `/api` proxy, `401`
without a token, register, login and an authorized request, and `429` after too many logins
(`scripts/smoke-test.sh`).
