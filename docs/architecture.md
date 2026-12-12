# Expense Tracker: Architecture and Schema

Team J (Max, Jovhems, Sharon) · CS 450 · Sprints 1 to 4

This page shows how the app is put together, how one request travels through it, and how the data is stored.
Boxes with a **dashed border** are planned for later sprints; solid boxes exist in the code today.
Our original hand-drawn sketch is in [architecture-sketch.pdf](architecture-sketch.pdf) (if present).

## 1. System architecture

```mermaid
%%{init: {'theme':'base','themeVariables':{'background':'#ffffff','primaryColor':'#ffffff','primaryTextColor':'#000000','primaryBorderColor':'#000000','secondaryColor':'#ffffff','tertiaryColor':'#ffffff','lineColor':'#000000','textColor':'#000000','mainBkg':'#ffffff','nodeBorder':'#000000','clusterBkg':'#ffffff','clusterBorder':'#000000','titleColor':'#000000','edgeLabelBackground':'#ffffff','actorBkg':'#ffffff','actorBorder':'#000000','actorTextColor':'#000000','actorLineColor':'#000000','signalColor':'#000000','signalTextColor':'#000000','labelBoxBkgColor':'#ffffff','labelBoxBorderColor':'#000000','labelTextColor':'#000000','loopTextColor':'#000000','noteBkgColor':'#ffffff','noteBorderColor':'#000000','noteTextColor':'#000000','activationBkgColor':'#ffffff','activationBorderColor':'#000000','sequenceNumberColor':'#ffffff','attributeBackgroundColorOdd':'#ffffff','attributeBackgroundColorEven':'#ffffff'}}}%%
flowchart TD
  user(["① User"])
  browser["Web browser<br/>http://localhost:5175"]

  subgraph FE["② Frontend · React 18 + Vite + TypeScript · port 5175"]
    direction TB
    app["App.tsx · Dashboard<br/>summary cards + transaction list"]
    form["AddTransactionForm<br/>Expense / Income switch"]
    client["api/client.ts<br/>adds Authorization: Bearer token to every request"]
    login["AuthForm + AuthGate<br/>sign in / create account, keeps the token"]
    budgetUi["BudgetPanel"]
    app --> client
    form --> client
    login --> client
    budgetUi --> client
  end

  subgraph BE["④ Backend · Express 4 + TypeScript · port 4002"]
    direction TB
    mw["cors + express.json"]
    routes["Routes<br/>/api/transactions: GET, POST, PUT, DELETE<br/>/api/summary · /api/summary/monthly · /api/categories<br/>/api/budget · /api/budget/summary"]
    authRoutes["Public routes<br/>/api/auth/register · /api/auth/login · /api/health"]
    zod{"validateBody<br/>Zod schema"}
    prisma["Prisma Client"]
    auth{"requireAuth<br/>checks the JWT"}
    mw --> auth
    mw --> authRoutes
    auth -- "valid token: userId" --> routes
    authRoutes --> prisma
    routes -- "POST body" --> zod
    zod -- "valid" --> prisma
    routes -- "GET" --> prisma
  end

  subgraph DB["⑤ PostgreSQL 16 · Docker Compose · port 5434"]
    direction LR
    tUser["User"]
    tTx["Transaction"]
    tCat["Category"]:::planned
    tBud["Budget"]
  end

  user --> browser
  browser -- "loads app" --> app
  client -- "③ REST / JSON over HTTP<br/>(Vite proxies /api → :4002)" --> mw
  zod -. "400 + field errors" .-> form
  prisma -- "SQL" --> tTx
  prisma -- "SQL" --> tUser
  prisma -- "SQL" --> tBud
  auth -. "401 Authentication required" .-> client

  classDef planned stroke-dasharray: 5 5,fill:#ffffff,color:#000000
```

| # | Layer | What it does | Key files |
| --- | --- | --- | --- |
| ① | User | Opens the app in a web browser | |
| ② | Frontend | React dashboard: summary cards, transaction list, and the Add a transaction form (expense or income) | `frontend/src/App.tsx`, `components/AddTransactionForm.tsx` |
| ③ | REST API / JSON | The frontend only talks to the backend through JSON over HTTP. In development, Vite forwards `/api` to port 4002 | `frontend/src/api/client.ts`, `frontend/vite.config.ts` |
| ④ | Backend | Express routes. `POST` bodies are checked by the Zod `validateBody` middleware first; bad input gets a `400` with a list of field errors and never reaches the database. Valid requests go through Prisma | `backend/src/index.ts`, `middleware/validateBody.ts`, `schemas/transaction.ts` |
| ⑤ | Database | PostgreSQL 16 running in Docker Compose, so every teammate has the same database on the same port | `docker-compose.yml`, `backend/prisma/schema.prisma` |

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