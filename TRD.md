# Time-Off Microservice — Technical Requirement Document

## 1. Context and problem

ExampleHR offers a module where employees request time off. The source of truth for
leave balances, however, is the customer's HCM system (e.g. Workday, SAP) — a third-party
system that ExampleHR does not control.

The core challenge is not "the balance is wrong" — it's that **two systems need to agree
on a number that can change outside of our control** (e.g. a work-anniversary bonus
entered directly into the HCM) and that we need to confirm through a third-party
integration whose reliability is not guaranteed (the HCM
*should* return an error for invalid dimension combinations or insufficient balance, but
"this may not be always guaranteed").

This document describes the design of the **Time-Off Microservice**, responsible for
managing the lifecycle of a time-off request and maintaining balance integrity, treating
the HCM as both the source of truth and an integration that cannot be fully trusted.

For detailed instructions on getting started, please see [README.md](README.md).

## 2. Personas

- **Employee**: creates requests, wants instant feedback and an accurate balance.
- **Manager**: approves/rejects requests, needs the decision to be based on valid data
  at approval time (not at creation time).
- **Admin** (operations/support): resolves ambiguous integration cases that the system
  cannot safely resolve on its own.

## 3. Scope

### In scope
- Full lifecycle of a `TimeOffRequest` (creation, approval, rejection, edit).
- Real-time balance validation against the HCM, at two points in the lifecycle
  (pessimistic defense — see section 5).
- Defensive handling of ambiguous responses/unavailability from the HCM.
- Live balance lookup for the employee.
- Functional mocks of two external systems: the HCM and ExampleHR's
  identity/user service (see section 8).

### Out of scope (explicit decision, with justification)
- **User registration/authentication**: we assume there is another microservice that
  owns identity data (`examplehr-mock`, in our case), issuing a JWT that already
  contains `sub` (employeeId) and `role`. The Time-Off Microservice only validates the
  token signature — it does not manage users. This respects microservice boundaries:
  each service owns its own data.
- **Manager → employee hierarchy**: any user with role `MANAGER` can approve any
  pending request. Modeling the org chart belongs to the HR/HCM system, not to our
  ticket domain.
- **Ingesting the HCM batch endpoint**: see section 7 (alternative considered and
  rejected for now).
- **Business-day/holiday calculation per location**: `daysRequested` arrives already
  computed from the client (ExampleHR), which knows the local calendar. We only
  validate that the value is plausible (positive integer, or exactly `N.5` for a
  half-day).
- **Local cache of valid employeeId+locationId combinations**: see section 7.

## 4. Domain model

### `TimeOffRequest` entity

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `employeeId` | string | balance dimension; comes from the JWT `sub` on creation |
| `locationId` | string | balance dimension |
| `startDate` / `endDate` | datetime | |
| `daysRequested` | float | positive integer, or exactly `N.5`; validated, never recalculated |
| `status` | enum | see state machine (section 5) |
| `createdAt` / `updatedAt` | datetime | |
| `decidedAt` | datetime? | when it left pending state |
| `decidedByManagerId` | string? | audit trail |
| `rejectionReason` | string? | reason for `REJECTED`/`NOT_APPROVED` |
| `idempotencyKey` | string? unique | generated on the 1st debit attempt, reused on retries |
| `reconciliationNote` | string? | context on when/why it fell into `RECONCILING` |

Balance is **always** queried from the HCM in real time — never persisted locally as
the basis for a decision. This removes an entire class of synchronization bugs at the
cost of extra network calls, an acceptable trade-off given that time-off request volume
is low compared to, say, a financial transaction system.

### State machine

```
PENDING_APPROVAL --(manager approves)--> PROCESSING --(debit OK)--> APPROVED
PENDING_APPROVAL --(manager rejects)--> NOT_APPROVED
PROCESSING --(insufficient balance on revalidation)--> REJECTED
PROCESSING --(ambiguous debit: timeout/undefined error)--> RECONCILING
REJECTED --(employee edits)--> PENDING_APPROVAL
NOT_APPROVED --(employee edits)--> PENDING_APPROVAL
RECONCILING --(admin resolves)--> APPROVED | NOT_APPROVED
```

`PROCESSING` is a transient state used as a concurrency guard (section 6.3) — it is
never held beyond the duration of the HCM call.

## 5. Balance validation strategy: pessimistic, at two points

**Decision**: revalidate balance against the HCM in real time both at request creation
and at approval, instead of relying on a cached balance.

**Why**: the balance in the HCM can change outside our system between creation and
approval of a request (e.g. anniversary bonus, another request approved in the
meantime). An optimistic strategy (validate only at creation, and let the HCM reject at
debit time if invalid) depends on the HCM validating correctly — which is not guaranteed. Pessimistic validation at two points is the simplest, most direct
defense against this risk, without requiring extra infrastructure (queues, distributed
locks, etc).

**Accepted trade-off**: more network calls to the HCM (one at creation, one at
approval) and higher perceived latency at approval time. Acceptable given that
correctness outweighs performance in this domain.

### Balance "reserved" by pending requests

When creating a new request, the available balance considered is:
`balance returned by the HCM` − `sum of daysRequested of other requests for the same
employeeId+locationId in PENDING_APPROVAL or PROCESSING`.

This prevents an employee from creating multiple requests that, combined, exceed the
real balance, even though each one individually "passes" because the HCM hasn't
debited anything yet (debit only happens at approval). Without this, two requests of 3
and 4 days with a balance of 5 would both pass at creation.

## 6. Defensive integration with the HCM

### 6.1. Ambiguous responses are never treated as success

Any HCM response that cannot be clearly interpreted (unexpected error, payload outside
the expected format, timeout) is treated as a failure, never as a silent success. This
applies both to balance queries (invalid dimension combination) and to debits.

### 6.2. Ambiguous debit: idempotency + manual reconciliation (with extensibility)

Risk scenario: the debit call to the HCM is sent, the HCM actually processes it, but
the response is lost (timeout/network error) before reaching us. We don't know whether
the debit happened.

**Solution adopted now (deliberately simple)**:
1. Each debit attempt carries a unique `idempotencyKey` per ticket, persisted before
   the call and reused on any retry — defense in depth, even if the HCM doesn't
   actually guarantee idempotency.
2. On ambiguous failure, the ticket moves to `RECONCILING`, with the `idempotencyKey`
   and a `reconciliationNote` recorded. There is no automatic retry.
3. Resolution is manual, by an `ADMIN`, via a dedicated endpoint.

**Why we don't automate reconciliation now**: the automated alternative (a job that
queries the HCM — balance or transaction status by idempotency key — and decides on its
own) adds complexity (async jobs, retries with backoff, locking between the job and the
admin) without a clear immediate benefit, since the case is rare. **Design decision to
avoid rework later**: the HCM call is isolated in its own component (`HcmGateway`), and
the ticket already stores the data (`idempotencyKey`, `reconciliationNote`) a future
automation would need — plugging in that automation later means extending the
`HcmGateway`/adding a job, without touching ticket business rules.

### 6.3. Concurrency: double approval (double click / network retry)

**Risk**: the same ticket receives two near-simultaneous approval requests (manager
double-click, or automatic frontend retry).

**Solution**: the transition to `PROCESSING` is an atomic conditional database update —
`UPDATE time_off_requests SET status = 'PROCESSING' WHERE id = ? AND status =
'PENDING_APPROVAL'`. The second request no longer finds the row in the expected state
and is discarded as a duplicate, without our side ever calling the HCM twice.

**Alternative considered and rejected**: a generic `version` field for optimistic
locking. Rejected because `status` itself already serves that purpose for every
relevant transition in our domain — they all change state. A separate `version` field
would only be necessary to protect concurrency on fields that don't change status, a
scenario that doesn't exist in our current domain.

### 6.4. Invalid dimensions

An `employeeId`+`locationId` combination may be invalid (the employee doesn't exist at
that location, or doesn't exist at all). The HCM should reject this combination, but
that is also not guaranteed.

**Alternative considered and rejected**: keeping a local cache of valid combinations
(fed by the HCM batch endpoint, for example), to validate before even calling the HCM.
Rejected because it would create a second source of truth requiring its own
synchronization — exactly the kind of problem the domain is already trying to avoid by
treating the HCM as the single source of truth.

**Solution adopted**: no local dimension validation. Any HCM response for an invalid
combination (or any response we cannot interpret with confidence) is handled through
the defensive path in section 6.1 — never accepted by default.

## 7. Alternatives considered and rejected

| Alternative | Why it was rejected |
|---|---|
| Ingesting the HCM batch endpoint as a decision-making cache | The pessimistic strategy already covers correctness; the batch endpoint would only add value as a display cache (UX, non-authoritative) — left as explicit future work, with no impact on the current system's robustness. |
| Optimistic validation (trust the HCM to reject at debit time) | HCM may not reliably validate everything. |
| Generic `version` field for optimistic locking | Redundant: the `status` field, with a conditional update, already serves the same purpose for our domain's transitions. |
| Local cache of valid employeeId+locationId combinations | Would create a second source of truth and a synchronization problem the design already aims to avoid. |
| Automatic reconciliation (job) for ambiguous debits | Disproportionate complexity for the current (rare) use case; resolved manually for now, with extensibility guaranteed by the `HcmGateway` isolation and the data already persisted on the ticket. |
| Modeling manager → employee hierarchy | Belongs to the HR/HCM domain, outside this microservice's boundary. |

## 8. Service architecture

Three independent Nest services, in a monorepo (`pnpm` workspaces), orchestrated via
Docker Compose:

```
packages/
  time-off-service/   — the microservice described in this document
  hcm-mock/             — simulates the HCM (balance, debit, transaction status)
  examplehr-mock/       — simulates ExampleHR's identity/user management
```

`time-off-service` and `examplehr-mock` share the RS256 key pair: `examplehr-mock`
signs the JWT, `time-off-service` only validates the signature locally — no network
call between the two for authentication.

### 8.1. `time-off-service` endpoints

| Method/Route | Action | Required role |
|---|---|---|
| `POST /time-off-requests` | Create request | `EMPLOYEE` |
| `PUT /time-off-requests/:id` | Edit request (from `REJECTED`/`NOT_APPROVED`) | `EMPLOYEE` owner |
| `POST /time-off-requests/:id/approve` | Approve | `MANAGER` |
| `POST /time-off-requests/:id/reject` | Reject | `MANAGER` |
| `GET /time-off-requests/pending` | List `PENDING_APPROVAL` + `RECONCILING` | `MANAGER` |
| `GET /time-off-requests/me` | List own requests | `EMPLOYEE` |
| `POST /time-off-requests/:id/resolve-reconciliation` | Resolve ambiguous case | `ADMIN` |
| `GET /time-off-balances/me?locationId=X` | Live balance (direct HCM lookup) | `EMPLOYEE` |

`employeeId` never comes from the request body on creation/edit routes — always from
the JWT `sub`, to prevent an employee from acting on behalf of another.

### 8.2. `hcm-mock` contract

```
GET  /balances?employeeId=X&locationId=Y
     → 200 { employeeId, locationId, balance, asOf }
     → 404 (invalid combination)

POST /debits   { employeeId, locationId, days, idempotencyKey }
     → 200 { transactionId, status: "SUCCESS", balanceAfter }
     → 409 { status: "INSUFFICIENT_BALANCE", currentBalance }
     → 404 { status: "INVALID_DIMENSIONS" }
     (idempotent: resending the same idempotencyKey returns the same response)

GET  /transactions/:idempotencyKey
     → 200 { idempotencyKey, status: "PROCESSED", transactionId, balanceAfter }
     → 404 { status: "NOT_FOUND" }

POST /admin/seed-balance   { employeeId, locationId, balance }
POST /admin/apply-bonus    { employeeId, locationId, days }   — simulates an external adjustment
```

Failure/ambiguity scenarios (timeout, corrupted response, etc.) are **not** simulated
via a control flag on the mock — see section 9 (test strategy) for the justification:
that responsibility lives in the test double (`InMemoryHcmGateway`) used in unit tests,
keeping the mock simple and the test suite deterministic.

### 8.3. `examplehr-mock` contract

```
POST /users      { name, email, password, role: EMPLOYEE | MANAGER | ADMIN }
POST /sessions   { email, password } → { accessToken }  (JWT RS256: { sub, role })
GET  /users/:id  → user data, without password
                   requires authentication; allowed for the user themselves or for
                   a MANAGER/ADMIN looking up anyone else
```

### 8.4. HCM integration pattern

```
HcmGateway (interface, in application/)
  ├── InMemoryHcmGateway   — use-case unit tests; deterministically controls
  │                          unpredictable scenarios (timeout, ambiguity, balance
  │                          changing mid-flow)
  └── HttpHcmGateway       — production and e2e tests; calls the real hcm-mock over HTTP
```

Same pattern already used in the base project for repositories (interface + in-memory
implementation + Prisma implementation), applied here to the external integration.

## 9. Test strategy

| Layer | What it covers | Tools |
|---|---|---|
| Unit (use-case) | All business rules and defensive paths (balance, invalid dimensions, ambiguity, role-based authorization, valid/invalid state transitions) | vitest, in-memory repository and gateway — fast, deterministic, no network |
| E2E (`time-off-service` isolated) | Real HTTP → Prisma/SQLite integration, auth/role guards, **real concurrency** (two simultaneous approvals on the same ticket via real database) | vitest e2e, real SQLite, `HttpHcmGateway` against the real `hcm-mock` |
| Contract (`HttpHcmGateway` ↔ `hcm-mock`) | Our gateway correctly interprets every real mock response (success, insufficient balance, invalid dimension, idempotency) | vitest e2e against the real service |
| System (cross-service) | Full flow across all 3 services via Docker Compose: creation → approval → debit reflected in the HCM → correct revalidation after a bonus applied mid-flow | docker-compose + e2e test script |

Code coverage (`vitest --coverage`) with a minimum threshold of 90% in `domain/` and
`application/` (where the business rules live), less strict in `infra/`. Coverage
report delivered as proof alongside the code.

The decision not to simulate failures via flags on the `hcm-mock` (section 8.2) is what
keeps the unit test suite deterministic even while covering "unpredictable" real-world
scenarios — the unpredictability is a test-time choice (`InMemoryHcmGateway`), not
actual randomness in production.

## 10. Infrastructure

`pnpm` workspaces monorepo, three independent Nest services, each with its own
`Dockerfile`, orchestrated by a root `docker-compose.yml`. `time-off-service` uses
SQLite with the database file in a named Docker volume, to survive container removal
between test/demo runs.

## 11. Future work (out of scope for this delivery)

- Ingesting the HCM batch endpoint as a non-authoritative display cache for the
  employee's balance screen, reducing synchronous HCM calls for UI purposes.
- Automatic reconciliation of ambiguous debits (job), reusing the data already
  persisted on the ticket (`idempotencyKey`, `reconciliationNote`) and the
  `HcmGateway` isolation.
- Modeling manager → employee hierarchy, should it become a business requirement.
