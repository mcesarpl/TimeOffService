# Technical Specification

This document explains **how** the system is built: the technologies in play, why each
one was chosen over its alternatives, how the codebase is organized, and the reasoning
behind specific implementation decisions. For **what** the system does and **why** it's
designed the way it is at the product/business level, see [TRD.md](TRD.md). For
**how to run it**, see [README.md](README.md).

## 1. Stack at a glance

| Concern | Technology | Why |
|---|---|---|
| Runtime | Node.js 20/22 | LTS, native `fetch`, broad ecosystem support |
| Language | TypeScript (strict) | Catches integration mistakes at compile time — valuable here because the domain has many discriminated outcomes (`SUCCESS`/`INSUFFICIENT_BALANCE`/`AMBIGUOUS`/...) that benefit from exhaustive type checking |
| Framework | NestJS 11 | Structured DI, decorators for HTTP/guards/validation, first-class testing module — see section 3 |
| Database (time-off-service) | SQLite via Prisma | Required; Prisma gives us a typed client and a single schema file as the source of truth — see section 5 |
| Validation | Zod | Schema-first validation that also produces a TypeScript type via `z.infer` — one definition, no drift between runtime check and compile-time type |
| Auth | `@nestjs/jwt` + `passport-jwt`, RS256 | Asymmetric signing lets `examplehr-mock` sign and `time-off-service` verify without sharing a secret over the network — see section 8 |
| Testing | Vitest | Fast, Jest-compatible API, native ESM/TS support without a separate ts-jest step — see section 6 |
| Package management | pnpm workspaces | Single lockfile, strict (non-phantom) `node_modules`, native monorepo support — see section 9 |
| Containers | Docker + Docker Compose | The deliverable explicitly asks for runnable mock servers; Compose lets a reviewer run all three services with one command — see section 7 |

## 2. Architecture: Clean Architecture / DDD-flavored layering

`time-off-service` (the actual system under test) follows a layered architecture
popularized in the Node/NestJS community by Rocketseat — it's not "official" Clean
Architecture or DDD by the book, but borrows their core idea: **business rules don't
know about frameworks**.

```
src/
  core/                        Framework-agnostic building blocks shared by any domain
  domain/time-off/
    enterprise/entities/       Pure business objects + invariants. Zero imports from
                               @nestjs/*, Prisma, or HTTP. Just TypeScript classes.
    application/
      use-cases/               One class per action. Orchestrates entities + repositories
                               + gateways. Still framework-agnostic except for @Injectable()
                               (kept only so Nest's DI container can wire it — the class
                               has no other Nest dependency).
      repositories/            Abstract interfaces (e.g. TimeOffRequestsRepository).
                               The use-case depends on this interface, never on Prisma.
      gateways/                Abstract interface for the HCM integration (HcmGateway).
  infra/                       Everything that talks to the outside world.
    http/                      Controllers, Zod validation pipes, presenters.
    auth/                      JWT strategy, guards, decorators.
    database/prisma/           Prisma schema's concrete repository implementation + mappers.
    hcm/                       HttpHcmGateway — the real HTTP client to hcm-mock.
```

### 2.1. Why this layering, concretely

**Dependency direction always points inward.** `application/use-cases` import
`application/repositories` (an interface) — never `infra/database/prisma/...` directly.
This is what makes the *exact same* use-case testable two different ways:

- Unit tests run it against `InMemoryTimeOffRequestsRepository` / `InMemoryHcmGateway`
  (in `test/`) — no network, no database, sub-millisecond.
- E2E tests run the same use-case (via HTTP, through the full Nest module graph)
  against `PrismaTimeOffRequestsRepository` and the real `hcm-mock` service.

Neither test type required touching the use-case itself. That's the entire point of the
layering: the expensive, slow, "did I wire up the database correctly" concerns are
isolated to `infra/`, while the cheap, fast, "is the business rule correct" concerns
live in `application/` and run in milliseconds.

**Entities hold their own invariants.** `TimeOffRequest` (in `enterprise/entities/`)
refuses invalid state transitions itself (`approve()` throws if called outside
`PROCESSING`, `edit()` throws outside `REJECTED`/`NOT_APPROVED`, etc. — see
`time-off-request.ts`). A use-case can't accidentally produce an invalid entity state,
because the entity is the one place that enforces the state machine from TRD.md section
4. This is the classic DDD argument for "rich" entities over plain data bags: the
invariant is defined once, next to the data it protects, instead of being re-checked
(and potentially forgotten) in every use-case that touches the entity.

**`Either<L, R>` instead of throwing for expected business outcomes.** Use-cases return
`Either<SomeError, SomeSuccess>` (see `src/core/either.ts`) rather than throwing
exceptions for things like "insufficient balance" or "not found." The reasoning: an
exception is for *unexpected* failures (a bug, a crashed connection); "the employee
doesn't have enough balance" is an entirely expected, frequent outcome of calling
`CreateTimeOffRequestUseCase` — it deserves a typed return value the caller is forced to
handle, not a `try/catch` the caller might forget. The controller layer is the only
place that converts a `Left` into an HTTP status code (`mapTimeOffErrorToHttpException`)
— the use-case itself has zero knowledge of HTTP.

### 2.2. Alternatives considered

| Alternative | Why not |
|---|---|
| Plain NestJS "service" pattern (one fat `TimeOffService` class with all methods) | Works for small CRUD apps, but here each action (`approve`, `create`, ...) has materially different error modes and side effects (HCM calls, idempotency). Splitting into one use-case per action keeps each test file focused and each class small enough to read in one sitting. |
| Hexagonal/ports-and-adapters with a DI framework other than Nest's | Conceptually the same idea (interfaces at the boundary, concrete adapters injected) — Nest's built-in DI already gives us this for free, so a separate framework would add ceremony without new capability. |
| Throwing typed exceptions instead of `Either` | Valid alternative; NestJS exception filters can map custom exceptions to HTTP codes too. `Either` was preferred because it makes the failure modes visible in the use-case's *return type signature*, discoverable from the function signature alone, without reading the implementation or chasing `throw` statements. |

## 3. NestJS

### 3.1. Why NestJS over a thinner framework (Express/Fastify directly, Hono, etc.)

This project needed (a) dependency injection to swap `HcmGateway`
implementations between tests and production without touching use-case code, (b)
decorator-based route + guard composition (`@UseGuards`, `@Roles`, `@CurrentUser`) to
keep authorization declarative and consistent across 8 endpoints, and (c) a first-class
testing module (`@nestjs/testing`) that builds a real DI graph in tests. A thinner
framework would mean hand-rolling all three.

### 3.2. How it's configured here

- **`@Module()` composition**: each concern is its own Nest module —
  `DatabaseModule` (Prisma + repository binding), `HcmModule` (the `HcmGateway`
  binding), `AuthModule` (JWT strategy + Passport), `EnvModule` (typed config),
  `HttpModule` (controllers + use-cases). `AppModule` wires them together. This mirrors
  the folder layout from section 2 — modules are the Nest-specific "glue" around the
  framework-agnostic code.
- **Dependency injection via abstract classes, not string tokens.** Look at
  `HcmGateway` (`application/gateways/hcm-gateway.ts`): it's declared as an `abstract
  class`, not a TypeScript `interface`. NestJS's DI container identifies providers by
  runtime value (a class reference, a string, or a symbol) — a plain TS `interface` is
  erased at compile time and has no runtime representation to bind to. Using an
  `abstract class` gets the best of both: it behaves as a type-only contract for
  TypeScript (you can't instantiate it directly) while still existing as a real
  JavaScript class Nest can use as an injection token: `{ provide: HcmGateway, useClass:
  HttpHcmGateway }`.
- **Global vs. scoped modules**: `JwtModule.registerAsync({ ..., global: true })` makes
  `JwtService` available everywhere without re-importing `AuthModule` in every consumer
  — used because both the JWT-issuing side (`examplehr-mock`) and the
  JWT-verifying side (`time-off-service`) need it widely.
- **Guards composed in layers**: `@UseGuards(JwtAuthGuard, RolesGuard)` runs
  authentication first (decodes/verifies the JWT, populates `request.user`), then
  authorization (`RolesGuard` reads the `@Roles(...)` metadata via `Reflector` and
  compares it against `request.user.role`). Splitting these into two guards instead of
  one "do everything" guard means each one has a single, testable responsibility.
- **Pipes for validation, not DTorO classes + `class-validator`**: the default NestJS
  tutorial pattern uses `class-validator` decorators on DTO classes. This project uses
  Zod schemas + a custom `ZodValidationPipe` instead (see section 4) — functionally
  equivalent, but the schema is plain data, easy to unit test and to derive the
  TypeScript type from via `z.infer`, without needing `reflect-metadata` decorator
  magic on every field.

### 3.3. Build tooling: `nest build` and why it caused a real bug

`nest-cli.json` configures `sourceRoot: "src"` and a custom `entryFile` (e.g.
`infra/main` for `time-off-service`). By default `nest build` just runs the TypeScript
compiler (`tsc`) — no bundler — which is fine for a backend service that doesn't need
tree-shaking or a single-file bundle.

**A real issue we hit**: with no explicit `rootDir`/`include` in `tsconfig.json`, `tsc`
infers the project's root as the *common ancestor of every file it sees* — including
`vitest.config.mts` sitting at the package root. That made the compiler treat the whole
package root as the root, emitting `dist/src/main.js` instead of `dist/main.js`, which
silently broke `node dist/main.js` (and the Docker image's `CMD`). Compounding this: an
**`incremental: true` build cache (`tsconfig.tsbuildinfo`)** can make `tsc` believe
outputs are already up to date and skip emitting entirely if you ever delete `dist/`
without also deleting the matching `.tsbuildinfo` — the cache only compares recorded
timestamps, it never checks whether the files described in it still exist on disk.

**Fix applied**: explicit `"rootDir": "./src"` and `"include": ["src/**/*.ts"]` in every
package's `tsconfig.json`, with `"exclude"` patterns for `*.test.ts`/`*.e2e-spec.ts` so
test files never end up in the production build. `*.tsbuildinfo` is gitignored, so a
fresh clone never inherits a stale cache — the failure mode only bites during local
iteration if you manually delete `dist/` without `pnpm build`'s `deleteOutDir: true`
cleanup (which is exactly what happened once during development here).

## 4. Validation: Zod

Every HTTP input boundary (`@Body()`, `@Query()`, `@Param()` where relevant) is validated
through a Zod schema and a small reusable `ZodValidationPipe` (one per package, since
each service is independently deployable and shouldn't share code outside its own
container image):

```ts
const createTimeOffRequestBodySchema = z.object({
  locationId: z.string().min(1),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  daysRequested: z.number(),
})
type CreateTimeOffRequestBody = z.infer<typeof createTimeOffRequestBodySchema>
```

**Why Zod over `class-validator`/`class-transformer`** (the NestJS default): schema and
type are defined once and the type is *derived* (`z.infer`), so they cannot drift apart.
`class-validator` requires a class with decorators per field — more boilerplate, and the
validation rule and the TypeScript type are two separate sources of truth that a future
edit could desync. Zod schemas are also trivially unit-testable as plain functions,
without instantiating a class or touching Nest's reflection metadata.

`zod-validation-error` formats Zod's raw (fairly verbose) error objects into a single
readable message for the `400` response body.

## 5. Persistence: Prisma + SQLite

### 5.1. Why Prisma

Prisma was chosen as the ORM/query builder on top of it
because: (a) the schema file (`schema.prisma`) is a single, readable source of truth for
the data model — useful when the deliverable's reviewer needs to understand the storage
shape quickly; (b) the generated client is fully typed, so a typo in a field name is a
compile error, not a runtime surprise; (c) `prisma db push`/`migrate` gives a
repeatable, scriptable way to sync schema to a fresh SQLite file, which matters for both
the e2e test setup (a throwaway database per test run) and the Docker container's first
boot (the volume may be empty).

**Alternative considered**: `better-sqlite3` directly, or Knex/Drizzle. Drizzle is a
reasonable modern alternative with less runtime overhead, but Prisma's tooling maturity
(migration history, Prisma Studio, the generated client's ergonomics) and the fact that
the original base project already used Prisma (against Postgres) made it the lower-risk
choice — only the `datasource` provider needed to change, not the repository/mapper
pattern already in place.

### 5.2. A SQLite-specific limitation: no native enums

Prisma's SQLite connector doesn't support native `enum` types (Postgres does — the
original `schema.prisma` had `enum UserRole`). `TimeOffRequest.status` is therefore
modeled as a plain `String` column in `schema.prisma`, with the TypeScript-level
`TimeOffRequestStatus` enum (in the domain entity) acting as the actual source of truth
for valid values. The Prisma mapper (`prisma-time-off-request-mapper.ts`) does an `as
TimeOffRequestStatus` cast when reading from the database — safe here because the
column is *only* ever written through the mapper's `toPrisma()`, which always receives
a value already constrained by the TypeScript enum.

### 5.3. The repository pattern, concretely

`TimeOffRequestsRepository` (abstract class, same DI trick as `HcmGateway` — section
3.2) declares the operations use-cases need in domain language (`findById`,
`sumReservedDays`, `startProcessing`), never in SQL/Prisma language. Two implementations
exist side by side:

- `InMemoryTimeOffRequestsRepository` (`test/repositories/`) — a `TimeOffRequest[]`
  array with `Array.prototype` filtering. Used by every use-case unit test.
- `PrismaTimeOffRequestsRepository` (`infra/database/prisma/repositories/`) — the real
  thing, used in production and in e2e tests.

### 5.4. `update` vs. `updateMany`: the concurrency-guard decision

`startProcessing(id, managerId)` — the method backing the "only one approval attempt can
win" guard from TRD.md section 6.3 — uses `prisma.timeOffRequest.updateMany({ where: {
id, status: 'PENDING_APPROVAL' }, ... })` instead of `.update()`. Two reasons, not one:

1. **API capability, not just error-handling style.** Prisma's typed `.update()` only
   accepts a `where` that uniquely identifies one row (an `@id` or `@unique` field, or a
   unique compound index). `status` is not unique, so `where: { id, status: '...' }` is
   a combination `.update()`'s generated types don't allow at all — `.updateMany()` is
   the only Prisma client method whose `where` accepts an arbitrary filter.
2. **No extra cost.** Despite the name, `updateMany` doesn't imply "this is heavier
   because it processes many rows." It compiles to the exact same single SQL statement
   (`UPDATE ... WHERE id = ? AND status = ?`) that `.update()` would generate if it
   could accept this `where` shape — one round-trip, one statement. Since `id` is the
   primary key, at most one row can ever match regardless of the method name.

The alternative — `findUnique` then `update` with a status check in application code —
was rejected because it reopens exactly the race condition this code exists to close
(check-then-act with no atomicity between the two steps; see TRD.md section 6.3 for the
full reasoning and the e2e test that exercises two concurrent calls against this method).

## 6. Testing: Vitest

### 6.1. Why Vitest over Jest

The base project already used Vitest, and it was kept for this build for concrete
reasons beyond inertia: native ESM and TypeScript support without a `ts-jest`/Babel
transform step (this project's `tsconfig.json` uses `"module": "nodenext"`, which Jest's
CommonJS-first tooling historically fights with more than Vitest's Vite-based pipeline
does); a Jest-compatible API (`describe`/`it`/`expect`/`vi.fn`) so there's no learning
curve; and meaningfully faster cold start in a project with many small, focused test
files (one per use-case) — the dominant cost in a suite like this is process/transform
startup, not test runtime.

### 6.2. Two separate Vitest configs per package, and why

- **`vitest.config.mts`** — unit tests (`*.test.ts`). No setup file, no database, no
  network. `unplugin-swc` transforms TS to JS in memory (SWC is dramatically faster than
  `tsc` for this, and we don't need type-checking during test runs — that's `tsc
  --noEmit`'s job, run separately in `pnpm run check`).
- **`vitest.config.e2e.mts`** — e2e tests (`*.e2e-spec.ts`). Adds `setupFiles:
  ['./test/setup-e2e.ts']`, which (for `time-off-service`) provisions a throwaway SQLite
  file per test run and boots a real in-process `hcm-mock` Nest application on a random
  port before any test runs — see TRD.md section 9 for what this buys us (the e2e suite
  exercises the *real* `HttpHcmGateway` against a *real* HTTP server, not a stub).

Keeping these as two separate Vitest config files (rather than one config with multiple
"projects") was a deliberate choice for clarity: `pnpm test` vs. `pnpm test:e2e` map
directly to "fast, run constantly" vs. "slower, run before pushing," and a contributor
reading `package.json` immediately understands the split without opening either config.

### 6.3. The `InMemoryHcmGateway`'s deterministic fault injection

`test/gateways/in-memory-hcm-gateway.ts` exposes `forceNextBalanceOutcome(...)` and
`forceNextDebitOutcome(...)`, letting a unit test say "the *next* call to this method
returns this exact outcome" (e.g. `AMBIGUOUS`, `INSUFFICIENT_BALANCE`). This is how
`approve-time-off-request.test.ts` reliably tests the `RECONCILING` path — a scenario
that, by design (TRD.md section 8.2), the real `hcm-mock` never produces on its own,
because random/triggerable failure injection in the *real* mock would make the e2e suite
flaky. Unpredictability is deliberately confined to a test double, never to a running
service.

## 7. Docker & Docker Compose

### 7.1. Why containerize three independent services

Docker Compose is the standard way to hand a
reviewer a single command (`docker compose up`) that reproduces the exact multi-service
topology described in TRD.md section 8, without them installing Node, pnpm, or
configuring three `.env` files by hand.

### 7.2. Multi-stage Dockerfiles

Every package's `Dockerfile` follows the same two-stage shape:

```dockerfile
FROM node:22-alpine AS builder
# install full workspace deps (incl. devDependencies), build this package
FROM node:22-alpine AS runner
# copy only node_modules + the built package from the builder stage
CMD ["node", "dist/main.js"]
```

**Why multi-stage**: the `builder` stage needs the TypeScript compiler, `@nestjs/cli`,
and (for `time-off-service`) the Prisma CLI to generate the client and compile —
none of that belongs in the image that actually runs in "production." The `runner`
stage only copies the compiled `dist/` output and `node_modules` (which still includes
`devDependencies` here — see the trade-off note below), keeping the final image's
*purpose* minimal even though its size isn't aggressively optimized.

**Why the build context is the monorepo root, not each package's own folder**: pnpm
workspaces resolve dependencies using the root `pnpm-lock.yaml` and
`pnpm-workspace.yaml`. A Dockerfile that only had access to its own package's folder
couldn't run `pnpm install --frozen-lockfile` correctly. Each `docker-compose.yml`
service therefore sets `context: .` (repo root) and `dockerfile:
packages/<name>/Dockerfile`.

**Why `node:22-alpine` and not `20-alpine`**: pnpm's own CLI (downloaded via Corepack)
dropped support for Node 20 in recent releases used here; pinning to `corepack prepare
pnpm@11.1.2 --activate` keeps the exact same pnpm version locally and in the image, but
that pnpm version itself requires Node ≥ 22.

**Why `apk add openssl` only in `time-off-service`'s image**: Prisma's query engine
binary needs OpenSSL at runtime to compute which engine binary variant to use. Alpine's
`musl libc` + missing `openssl` package made Prisma fall back to guessing
(`openssl-1.1.x`) and then fail outright at runtime with a parse error from the schema
engine. `hcm-mock` and `examplehr-mock` don't use Prisma, so they don't need this.

**Trade-off accepted**: production dependencies are not pruned from the final image
(`pnpm install` runs once, without `--prod`, and that same `node_modules` is copied into
the runner stage) so that `time-off-service`'s `CMD` can invoke `node_modules/.bin/prisma
db push` on every container start (idempotent — see next point) without a separate
Prisma CLI installation step in the runner stage. This trades a larger image for a
simpler, single-stage dependency story; a production-grade version of this image would
prune dev dependencies and run migrations as a separate init step instead.

### 7.3. The SQLite volume and startup migration

```yaml
time-off-service:
  volumes:
    - time-off-service-data:/data
  environment:
    DATABASE_URL: "file:/data/time-off-service.db"
```

A named volume means the SQLite file survives `docker compose down` (without `-v`) —
useful for demoing the system without losing data between restarts, while still being
trivially wipeable (`docker compose down -v`) when a clean slate is wanted. Because the
volume can be empty on first boot, the container's `CMD` runs `prisma db push
--skip-generate` before starting the server every time — harmless and idempotent if the
schema is already in sync, and exactly what's needed if it isn't yet.

### 7.4. Shared JWT keys via Compose YAML anchors

`examplehr-mock` (signs tokens) and `time-off-service` (verifies them) need the same
RS256 key pair. `docker-compose.yml` defines them once under a YAML anchor
(`x-jwt-keys: &jwt-keys`) and merges them into both services' `environment` blocks with
`<<: *jwt-keys`, instead of duplicating the (long, base64-encoded) values twice. These
are demo-only keys committed to the repo on purpose — not a real secret, since the
keys' only function is letting these two services talk to each other.

## 8. Authentication & Authorization

### 8.1. RS256 (asymmetric), not a shared HS256 secret

`examplehr-mock` holds the **private** key and signs JWTs; `time-off-service` (and
`examplehr-mock` itself, for its own protected `GET /users/:id` route) holds the
**public** key and only verifies signatures. With a symmetric algorithm (HS256), the
single shared secret would need to be both "the thing that proves you can issue tokens"
and "the thing every verifier needs to have" — meaning every verifying service would
also be capable of forging tokens if compromised. RS256 cleanly separates "who can mint
identities" from "who can merely check them," which maps directly onto the
microservice boundary from TRD.md section 3 (identity is owned by one service; everyone
else only consumes it).

### 8.2. `passport-jwt` + `@nestjs/passport`

`JwtStrategy` extends `PassportStrategy(Strategy)` from `passport-jwt`, configured with
`ExtractJwt.fromAuthHeaderAsBearerToken()` (reads `Authorization: Bearer <token>`) and
the public key as `secretOrKey`. NestJS's Passport integration was chosen over hand-rolling
token verification because it plugs directly into Nest's guard system
(`JwtAuthGuard extends AuthGuard('jwt')`) — no custom middleware required, and the
decoded payload is automatically attached to `request.user`.

### 8.3. Role-based authorization as a second, separate guard

`RolesGuard` reads metadata set by a `@Roles('MANAGER')` decorator (via NestJS's
`Reflector`, which reads metadata attached with `SetMetadata`) and compares it to
`request.user.role` — populated by `JwtAuthGuard`, which always runs first in
`@UseGuards(JwtAuthGuard, RolesGuard)`. Splitting "are you who you say you are"
(authentication) from "are you allowed to do this" (authorization) into two guards
means each one is independently testable and the role requirement is declared right on
the route, readable without opening the guard's implementation.

## 9. Monorepo structure: pnpm workspaces

### 9.1. Why pnpm over npm/yarn workspaces

pnpm's `node_modules` layout is **strict by default** — a package can only `import`
what it explicitly lists as a dependency, even in a monorepo. npm/yarn classic
workspaces hoist everything into a single flat `node_modules`, which lets a package
silently depend on another package's transitive dependency without declaring it (a
"phantom dependency") — a bug that only surfaces later when versions shift. For three
independently deployable services that ship as separate Docker images, this strictness
is exactly the safety net needed: if `hcm-mock`'s `Dockerfile` only installs its own
`package.json`'s dependencies, the build should fail loudly if the code accidentally
relies on something only `time-off-service` declared — not silently work locally and
then break in the image.

### 9.2. Structure

```
/                          repo root
  package.json             minimal — just the workspace name + the test:system script
  pnpm-workspace.yaml       packages: ['packages/*']
  pnpm-lock.yaml            single lockfile for all three packages
  docker-compose.yml
  packages/
    time-off-service/
    hcm-mock/
    examplehr-mock/
```

Each package keeps its **own** `tsconfig.json`, `nest-cli.json`, `vitest.config*.mts`,
`.eslintrc.json`, and `Dockerfile` — they are independently buildable, testable, and
deployable units that happen to share a lockfile and a `node_modules` store for disk
efficiency (pnpm's content-addressable store deduplicates identical package versions
across all three).

### 9.3. `pnpm-workspace.yaml`'s `allowBuilds`

```yaml
allowBuilds:
  '@nestjs/core': true
  '@prisma/client': true
  '@prisma/engines': true
  '@swc/core': true
  esbuild: true
  prisma: true
```

Recent pnpm versions block packages' lifecycle scripts (`postinstall`, etc.) by default
as a supply-chain-attack mitigation, unless explicitly allow-listed. The packages listed
here are well-known ones that legitimately need a build step (native bindings for
`@swc/core`/`esbuild`, Prisma's engine download). This is an explicit allow-list rather
than a blanket "trust everything" setting.

## 10. Routing structure (HTTP layer)

`time-off-service` uses **one controller class per route** rather than one controller
per resource with many `@Get()`/`@Post()` methods:

```
CreateTimeOffRequestController        POST   /time-off-requests
EditTimeOffRequestController          PUT    /time-off-requests/:id
ApproveTimeOffRequestController       POST   /time-off-requests/:id/approve
RejectTimeOffRequestController        POST   /time-off-requests/:id/reject
FetchPendingTimeOffRequestsController GET    /time-off-requests/pending
FetchMyTimeOffRequestsController      GET    /time-off-requests/me
ResolveReconciliationController       POST   /time-off-requests/:id/resolve-reconciliation
FetchLiveBalanceController            GET    /time-off-balances/me
```

Each controller has exactly one `@Controller(route)` + one handler method, injecting
exactly one use-case. This mirrors the "one use-case per action" decision from section
2.1 at the HTTP layer: a single small file to read per endpoint, instead of one large
controller file mixing eight unrelated handlers, each with different role requirements
and validation schemas. Nest's router doesn't care how many controller *classes*
contribute to the route table — this is purely an organizational choice, with no runtime
cost.

`hcm-mock` and `examplehr-mock`, by contrast, use the conventional "one controller per
resource" Nest style (`HcmController`, `UsersController`, `SessionsController`) — they
are intentionally simple test doubles with 3-5 endpoints each, where splitting further
would be over-engineering.

## 11. Module boundaries & import direction (the "no shortcuts" rule)

A recurring rule enforced throughout `time-off-service`'s codebase, even though nothing
mechanically blocks violating it (no custom ESLint import-boundary rule is configured —
see "possible future work" below): **files under `domain/` never import from `infra/`**.
Concretely:

- `application/use-cases/*.ts` import `application/repositories/*` (interfaces) and
  `application/gateways/*` (interfaces) — never `infra/database/...` or `infra/hcm/...`
  directly.
- `infra/http/http.module.ts` is the wiring point: it imports both the use-cases
  (`domain/`) and the concrete implementations (via `DatabaseModule`/`HcmModule`,
  themselves in `infra/`) and lets NestJS's DI container connect interface to
  implementation at runtime.
- `enterprise/entities/*.ts` import only from `core/` (or nothing at all) — no
  `@nestjs/common`, no Prisma types, no HTTP concerns whatsoever.

This is what makes the unit-test/e2e-test split in section 6.2 possible at all: if a
use-case imported `PrismaTimeOffRequestsRepository` directly, there would be no way to
swap in the in-memory version for fast tests.

**Honest limitation**: this boundary is currently enforced by convention and code
review, not by tooling. A natural follow-up (out of scope for this delivery) would be an
ESLint rule (e.g. `eslint-plugin-boundaries` or a custom `no-restricted-imports` pattern
per folder) that fails the build if `domain/` ever imports from `infra/`.

## 12. Linting & formatting

`.eslintrc.json` (one per package) extends `@rocketseat/eslint-config/node` — a
legacy-format (`.eslintrc`, not flat config) preset bundling `eslint-config-standard`,
`@typescript-eslint`, and `eslint-plugin-prettier` (Prettier runs *as* an ESLint rule
here, so `pnpm lint --fix` both lints and formats in one pass, rather than requiring a
separate `prettier --write` step).

**One override was necessary everywhere**: the base `no-useless-constructor` rule (from
`eslint-config-standard`) doesn't understand TypeScript **parameter properties** —
NestJS's idiomatic DI pattern is `constructor(private readonly x: Y) {}`, where the
constructor body is empty by design (the parameter modifier alone declares and assigns
the field). The base rule sees an "empty" constructor and flags it as useless, with no
awareness that it's doing real work. Every package's `.eslintrc.json` disables the base
rule and enables `@typescript-eslint/no-useless-constructor` instead, which *is*
TypeScript-aware and only flags constructors that are genuinely redundant.

## 13. Git & `.gitignore`

A few decisions worth calling out explicitly:

- **`*.db` / `*.db-journal` are gitignored**, but the RS256 `.pem` key files
  (`private_key.pem`, `public_key.pem`) are **not** — they're demo/development keys with
  no real-world value outside this repo, committing them is what lets a fresh clone work
  immediately without a key-generation step. A production system would never commit key
  material; this repo's keys exist purely so the deliverable is self-contained.
- **`.env` is gitignored** (with `!.env.example` allowed through) in general, but each
  package currently ships a real, working `.env` for local development convenience
  (containing only the same non-sensitive demo keys/URLs) — a deliberate trade-off
  favoring "clone and run immediately" over strict secret hygiene, acceptable because
  there are no real secrets in play.
- **`*.tsbuildinfo` is gitignored** — see section 3.3 for why a stale one caused a real
  bug, and why that bug can only happen locally, never on a fresh clone.
- **`.dockerignore`** excludes `node_modules`, `dist`, `*.db`, and `.env` from the Docker
  build context — without it, a local `node_modules` (platform-specific native bindings,
  potentially stale) would get copied into the build context and could shadow what
  `pnpm install` produces inside the container.

## 14. Where to read more

- [TRD.md](TRD.md) — the product/business-level design: the problem, the state machine,
  the defensive integration strategy, alternatives considered at the *domain* level, and
  the test strategy.
- [README.md](README.md) — step-by-step instructions to run the system (with and without
  Docker) and exercise every use case by hand.
