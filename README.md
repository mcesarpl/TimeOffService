# TimeOffService

A Time-Off microservice built with NestJS, plus two functional mocks (an HCM
system and an identity provider) that let you run and test the whole flow
end-to-end without any real third-party system.

See [TRD.md](TRD.md) for the full technical design (problem analysis,
alternatives considered, state machine, API contracts, test strategy).

## 1. What's in this repository

This is a `pnpm` monorepo with three independent NestJS services:

```
packages/
  time-off-service/   The microservice you are actually building/reviewing.
                       Manages the lifecycle of a time-off request and
                       talks to the HCM to validate/debit balances.

  hcm-mock/            Functional mock of the customer's HCM system.
                       Stores balances in memory; exposes endpoints to
                       look up balance, debit it, check a transaction by
                       idempotency key, and simulate external changes
                       (seed a balance, apply an "anniversary bonus").

  examplehr-mock/      Functional mock of ExampleHR's own identity/user
                       service. Issues the RS256 JWT (with `sub` + `role`)
                       that time-off-service trusts. Not part of the
                       business domain — it only exists so we have a real
                       way to log in and get tokens during local use/tests.
```

Default ports: `time-off-service` → `3000`, `hcm-mock` → `3001`,
`examplehr-mock` → `3002`.

## 2. Running everything with Docker (recommended)

This is the fastest way to see the whole system working.

**Prerequisites:** Docker and Docker Compose.

```bash
docker compose up -d --build
```

This builds and starts all three services. The SQLite database used by
`time-off-service` lives in a named Docker volume (`time-off-service-data`),
so your data survives `docker compose down` (without `-v`).

Check everything is up:

```bash
docker compose ps
```

Tear everything down:

```bash
docker compose down          # stop, keep the SQLite data volume
docker compose down -v       # stop and wipe the SQLite data volume too
```

Once it's up, jump to [section 4](#4-step-by-step-walkthrough) to actually
use the system.

## 3. Running without Docker (local development)

You need Node.js 20+ and `pnpm` (`corepack enable` will give you the right
version automatically, or `npm i -g pnpm`).

### 3.1. Install dependencies (once, from the repo root)

```bash
pnpm install
```

This installs dependencies for all three packages in one shot (pnpm
workspaces).

### 3.2. Start `hcm-mock`

```bash
cd packages/hcm-mock
pnpm start:dev
```

Runs on `http://localhost:3001` by default.

### 3.3. Start `examplehr-mock`

In a new terminal:

```bash
cd packages/examplehr-mock
pnpm start:dev
```

Runs on `http://localhost:3002` by default. It needs `JWT_PRIVATE_KEY` and
`JWT_PUBLIC_KEY` (base64-encoded RS256 keys) — these are already provided
in `packages/examplehr-mock/.env` for local development (demo keys, not
real secrets).

### 3.4. Start `time-off-service`

In a new terminal:

```bash
cd packages/time-off-service
pnpm prisma generate
pnpm prisma db push      # creates ./dev.db locally
pnpm start:dev
```

Runs on `http://localhost:3000` by default. Its `.env` already points
`HCM_MOCK_URL` at `http://localhost:3001` and provides the same JWT keys as
`examplehr-mock`, so the two trust each other's tokens out of the box.

Now you have all three services running locally, exactly like the Docker
setup. Continue to the next section.

## 4. Step-by-step walkthrough

This section assumes the three services are reachable at:
- `time-off-service` → `http://localhost:3000`
- `hcm-mock` → `http://localhost:3001`
- `examplehr-mock` → `http://localhost:3002`

All examples use `curl`. Swap in Postman/Insomnia if you prefer — the
requests are plain JSON over HTTP.

### 4.1. Create users (employee, manager, admin)

User accounts live in `examplehr-mock`, not in `time-off-service` — see
TRD.md section 3 for why (identity is a separate bounded context).

Create an **employee**:

```bash
curl -X POST http://localhost:3002/users \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Alice",
    "email": "alice@example.com",
    "password": "super-secret",
    "role": "EMPLOYEE"
  }'
```

Create a **manager**:

```bash
curl -X POST http://localhost:3002/users \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Bob",
    "email": "bob@example.com",
    "password": "super-secret",
    "role": "MANAGER"
  }'
```

Create an **admin** (used later to resolve `RECONCILING` tickets):

```bash
curl -X POST http://localhost:3002/users \
  -H 'Content-Type: application/json' \
  -d '{
    "name": "Carol",
    "email": "carol@example.com",
    "password": "super-secret",
    "role": "ADMIN"
  }'
```

Each response looks like:

```json
{"user":{"id":"<uuid>","name":"Alice","email":"alice@example.com","role":"EMPLOYEE"}}
```

**Save the `id` values** — that `id` is the `employeeId`/`managerId` you'll
use everywhere below, and it's also what gets embedded as `sub` in the JWT.

### 4.2. Log in to get a JWT for each user

```bash
curl -X POST http://localhost:3002/sessions \
  -H 'Content-Type: application/json' \
  -d '{"email": "alice@example.com", "password": "super-secret"}'
```

Response: `{"accessToken": "<jwt>"}`. Do the same for `bob@example.com` and
`carol@example.com`. From here on, every call to `time-off-service` must
carry `Authorization: Bearer <accessToken>` with the token matching the
role required by that endpoint (see the table in section 5).

For convenience, store them in shell variables:

```bash
EMPLOYEE_TOKEN="<alice's accessToken>"
MANAGER_TOKEN="<bob's accessToken>"
ADMIN_TOKEN="<carol's accessToken>"
EMPLOYEE_ID="<alice's id>"
```

### 4.3. Seed a balance in the HCM

Balances live in the HCM (`hcm-mock`), not in `time-off-service` — the
service always asks the HCM for the real balance instead of trusting a
local copy (TRD.md section 5). For a brand-new employee, the HCM has no
balance yet, so seed one (this simulates the HCM already having the
employee on file with N days available):

```bash
curl -X POST http://localhost:3001/admin/seed-balance \
  -H 'Content-Type: application/json' \
  -d "{\"employeeId\": \"$EMPLOYEE_ID\", \"locationId\": \"sao-paulo\", \"balance\": 10}"
```

`locationId` is just a string you choose — it's the second half of the
balance dimension (see TRD.md section 3, "Assume balances are per-employee
per-location").

### 4.4. Employee checks their live balance

```bash
curl "http://localhost:3000/time-off-balances/me?locationId=sao-paulo" \
  -H "Authorization: Bearer $EMPLOYEE_TOKEN"
```

This calls the HCM in real time (no caching) and returns
`{"balance":10,"asOf":"..."}`.

### 4.5. Employee creates a time-off request

```bash
curl -X POST http://localhost:3000/time-off-requests \
  -H "Authorization: Bearer $EMPLOYEE_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "locationId": "sao-paulo",
    "startDate": "2026-03-10",
    "endDate": "2026-03-12",
    "daysRequested": 3
  }'
```

`employeeId` is never sent in the body — it's always taken from the JWT,
so an employee can only ever create requests for themselves. The response
includes the new request's `id` with `status: "PENDING_APPROVAL"`. If the
balance were insufficient, this would fail with `409 Conflict` instead.

```bash
REQUEST_ID="<id from the response above>"
```

### 4.6. Employee lists their own requests

```bash
curl http://localhost:3000/time-off-requests/me \
  -H "Authorization: Bearer $EMPLOYEE_TOKEN"
```

### 4.7. Manager lists pending requests

```bash
curl http://localhost:3000/time-off-requests/pending \
  -H "Authorization: Bearer $MANAGER_TOKEN"
```

Returns everything in `PENDING_APPROVAL` or `RECONCILING` — any `MANAGER`
can see and act on any pending request (no org-chart hierarchy is modeled;
see TRD.md section 3).

### 4.8. Manager approves a request

```bash
curl -X POST "http://localhost:3000/time-off-requests/$REQUEST_ID/approve" \
  -H "Authorization: Bearer $MANAGER_TOKEN"
```

This revalidates the balance against the HCM (it may have changed since
creation) and, if it's still sufficient, actually debits it in `hcm-mock`.
The request becomes `APPROVED`. Confirm the debit really happened:

```bash
curl "http://localhost:3001/balances?employeeId=$EMPLOYEE_ID&locationId=sao-paulo"
```

Possible outcomes of calling `/approve` (see TRD.md section 6 for the full
defensive design):
- `APPROVED` — balance was sufficient, debit succeeded.
- `REJECTED` — balance dropped below what's needed since creation (either
  caught by our own revalidation, or reported by the HCM at debit time).
- `RECONCILING` — the HCM's response was ambiguous (timeout, unexpected
  payload). Needs manual resolution (section 4.10).

### 4.9. Manager rejects a request manually

```bash
curl -X POST "http://localhost:3000/time-off-requests/$REQUEST_ID/reject" \
  -H "Authorization: Bearer $MANAGER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"reason": "Team is short-staffed that week"}'
```

The request becomes `NOT_APPROVED`.

### 4.10. Employee edits a rejected request and resubmits it

Only requests in `REJECTED` or `NOT_APPROVED` can be edited, and only by
their owner. Editing reopens the request to `PENDING_APPROVAL`:

```bash
curl -X PUT "http://localhost:3000/time-off-requests/$REQUEST_ID" \
  -H "Authorization: Bearer $EMPLOYEE_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{
    "startDate": "2026-04-01",
    "endDate": "2026-04-02",
    "daysRequested": 1
  }'
```

### 4.11. Admin resolves a `RECONCILING` request

`RECONCILING` happens when the HCM's response to a debit attempt was
ambiguous (the real `hcm-mock` doesn't fault-inject on purpose — see
TRD.md section 8.2 — so you won't normally see this outside of the unit
test suite, which simulates it deterministically). If a request ever ends
up here, an admin resolves it after investigating out-of-band:

```bash
curl -X POST "http://localhost:3000/time-off-requests/$REQUEST_ID/resolve-reconciliation" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"outcome": "APPROVED"}'
```

`outcome` is either `"APPROVED"` or `"NOT_APPROVED"`.

### 4.12. Simulate an external balance change (e.g. a work anniversary)

This is the scenario the original prompt calls out explicitly: the HCM's
balance can change from outside ExampleHR entirely. Simulate it directly
against `hcm-mock`:

```bash
curl -X POST http://localhost:3001/admin/apply-bonus \
  -H 'Content-Type: application/json' \
  -d "{\"employeeId\": \"$EMPLOYEE_ID\", \"locationId\": \"sao-paulo\", \"days\": 5}"
```

Any subsequent balance check or approval revalidation will reflect this
immediately — time-off-service never caches balances (TRD.md section 5).

## 5. API reference

### `time-off-service` (port 3000)

| Method & route | Required role | Notes |
|---|---|---|
| `POST /time-off-requests` | `EMPLOYEE` | `employeeId` comes from the JWT |
| `PUT /time-off-requests/:id` | `EMPLOYEE` (owner) | only from `REJECTED`/`NOT_APPROVED` |
| `POST /time-off-requests/:id/approve` | `MANAGER` | revalidates balance, debits HCM |
| `POST /time-off-requests/:id/reject` | `MANAGER` | requires `{ "reason": string }` |
| `GET /time-off-requests/pending` | `MANAGER` | `PENDING_APPROVAL` + `RECONCILING` |
| `GET /time-off-requests/me` | `EMPLOYEE` | only the caller's own requests |
| `POST /time-off-requests/:id/resolve-reconciliation` | `ADMIN` | requires `{ "outcome": "APPROVED" \| "NOT_APPROVED" }` |
| `GET /time-off-balances/me?locationId=` | `EMPLOYEE` | live lookup, no caching |

### `hcm-mock` (port 3001) — no auth, it's a test double

| Method & route | Purpose |
|---|---|
| `GET /balances?employeeId=&locationId=` | look up balance |
| `POST /debits` | `{ employeeId, locationId, days, idempotencyKey }` |
| `GET /transactions/:idempotencyKey` | check whether a debit went through |
| `POST /admin/seed-balance` | `{ employeeId, locationId, balance }` |
| `POST /admin/apply-bonus` | `{ employeeId, locationId, days }` |

### `examplehr-mock` (port 3002)

| Method & route | Required role | Notes |
|---|---|---|
| `POST /users` | none | `{ name, email, password, role }` |
| `POST /sessions` | none | `{ email, password }` → `{ accessToken }` |
| `GET /users/:id` | authenticated | self, or `MANAGER`/`ADMIN` looking up anyone |

## 6. Running the test suite

Each package has its own unit and e2e tests; there's also one black-box
system test that exercises all three real services together. See TRD.md
section 9 for the full test strategy and what each layer is meant to
catch.

### 6.1. Unit tests (per package, no Docker needed)

Fast, no network, no database — use-cases run against in-memory
repositories/gateways:

```bash
cd packages/time-off-service && pnpm test
cd packages/hcm-mock && pnpm test
cd packages/examplehr-mock && pnpm test
```

Coverage report:

```bash
pnpm test:cov
```

### 6.2. End-to-end tests (per package, no Docker needed)

Real HTTP requests against an in-process Nest app. For `time-off-service`,
this also spins up a real instance of `hcm-mock` for the duration of the
test run (so `HttpHcmGateway` is exercised against a real server, not a
stub) and uses a throwaway SQLite file that's deleted afterwards:

```bash
cd packages/time-off-service && pnpm test:e2e
cd packages/hcm-mock && pnpm test:e2e
cd packages/examplehr-mock && pnpm test:e2e
```

### 6.3. Lint + typecheck + everything (per package)

```bash
cd packages/time-off-service && pnpm run check   # lint + tsc + unit + e2e
```

### 6.4. System test (all three real services via Docker)

This builds and starts the real containers, runs a black-box script
against them over plain HTTP (golden path, the "bonus lands mid-flow"
scenario, and a couple of auth checks), then tears
everything down:

```bash
pnpm run test:system
```

(Run from the repository root — it's defined in the root `package.json`.)

## 7. Project structure (inside `time-off-service`)

```
src/
  core/                  Generic building blocks (Either, Entity, errors) —
                         reusable across any domain.
  domain/time-off/
    enterprise/entities/ TimeOffRequest entity + its state machine.
    application/
      use-cases/         One class per action (create, approve, reject, ...).
      repositories/      TimeOffRequestsRepository interface.
      gateways/          HcmGateway interface.
  infra/
    http/                Controllers, DTOs (zod), presenters.
    auth/                JWT strategy, role guard/decorator.
    database/prisma/     Prisma repository implementation + mappers.
    hcm/                 HttpHcmGateway (real HTTP client to hcm-mock).
test/
  repositories/          InMemoryTimeOffRequestsRepository (unit tests).
  gateways/               InMemoryHcmGateway (unit tests, deterministic
                         fault injection — see TRD.md section 8.4).
```

`hcm-mock` and `examplehr-mock` follow a flatter structure (they're
intentionally simple test doubles, not the system under test).
