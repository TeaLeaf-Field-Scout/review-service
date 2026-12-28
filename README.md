# TeaLeaf Field Scout — Review Service

This Review Backend extends the historical NestJS Express starter with a local Supervisor Review module, domain and application logic, PostgreSQL persistence, HTTP routes, contracts and regression tests. The starter `GET /` endpoint returning `Hello World!` is preserved. The present implementation and its local/synthetic validation are distinct from the historical architecture proposal below. Production integration and publication remain blocked.

## Technology stack

- Node.js and TypeScript (CommonJS runtime)
- NestJS with the Express HTTP adapter
- REST API
- npm (with a committed lockfile)
- Jest for unit and end-to-end tests; Supertest for HTTP assertions

## Prerequisites

Install Git, a supported Node.js LTS release, and npm. Make sure all team members use a compatible Node.js version; check the engine requirements of dependencies when upgrading.

## Clone and install

Use these instructions only after the approved Review Service baseline is published and access is granted.

```powershell
git clone https://github.com/TeaLeaf-Field-Scout/review-service.git
cd review-service
npm ci
```

`npm ci` installs dependencies from the committed lockfile. Do not commit `node_modules/`.

## Configuration (optional)

For Review PostgreSQL setup and database smoke checks, see the [local database guide](docs/review-database-foundation.md). Its separate `.env.review` file is loaded by the Review database module.

**No `.env` file is required to run this starter.** The approved local Review application port is 3003. Configure it through the `PORT` environment variable. The existing runtime fallback remains 3000 when `PORT` is unset. Reconcile the fallback only during the authorized isolated baseline preparation after the prerequisite gate passes. The approved local base URL is http://localhost:3003. Local Review routes use `/v1/reviews`; the shared gateway `/api/v1` mapping is pending final confirmation.

A safe `.env.example` with placeholder development values is included to document supported settings. To create an optional local environment file:

```powershell
Copy-Item .env.example .env
```

The current start commands do **not** automatically load `.env`. To use an environment variable, set it in the terminal or load the local file using a separate approved mechanism. For example:

```powershell
$env:PORT = '3003'
npm.cmd run start:dev
```

Never commit a real `.env`, secrets, keys, tokens or screenshots containing credentials. Do not add secrets to `.env.example`.

## Run the application

```powershell
$env:PORT = '3003'
npm.cmd run start:dev
```

Visit http://localhost:3003 (or your configured port). Expected response: `Hello World!`.

Other commands:

```powershell
npm run start
npm run start:debug
npm run build
npm run start:prod
```

Run `npm run build` before `npm run start:prod`.

## Tests and code quality

```powershell
npm run build
npm run lint
npm run test
npm run test:e2e
npm run test:cov
```

Jest unit tests live beside the application code; HTTP end-to-end tests live in `test/`. For example, `test/app.e2e-spec.ts` checks `GET /` using Supertest.

The `format` script writes files; for a non-modifying formatting check use:

```powershell
npx prettier --check "src/**/*.ts" "test/**/*.ts"
```

## Git and pull requests

Work on task-specific branches, e.g. `feature/add-health-check` or `fix/backend-foundation-cleanup`. Keep `main` as the shared reviewed baseline. Commit only intentional source/configuration changes, push your feature branch, and create a pull request targeting `main`. Obtain the authorized central approver’s explicit approval before merging; do not force push shared history. Publication, PR creation and merging require separate authorization.

Before each commit, inspect `git status`, `git diff --cached` and tracked-file paths. Generated artifacts (`dist/`, `coverage/`, `*.tsbuildinfo`), local configuration and dependencies must stay out of Git.

## Current scope

The registered local Review routes under `/v1/reviews` are:

| Method | Route | Current implementation |
| --- | --- | --- |
| GET | `/v1/reviews` | Scoped queue |
| GET | `/v1/reviews/:id` | Scoped detail |
| GET | `/v1/reviews/:id/history` | Scoped history |
| POST | `/v1/reviews/:id/claim` | Claim command |
| POST | `/v1/reviews/:id/verify` | Verify command |
| POST | `/v1/reviews/:id/flag` | Flag command |
| POST | `/v1/reviews/:id/correction-requests` | Registered route; use case returns `correction_unavailable` |

The default HTTP authenticator and Identity/Capture/read-policy providers fail closed; local route and command behavior is validated using controlled dependencies. Referral, quarantine, correction activation, Complete Review and event consumers remain proposed or excluded. The gateway `/api/v1` mapping and external wire contracts remain pending. See [local REST documentation](docs/review/review-rest-api.md).

## Supervisor Review microservice architecture proposal

**Status** · Historical Review microservice proposal and unresolved design choices. The current local Review implementation is present. The proposed interfaces, tables, durable event components, deployment topology and future workflows below require the applicable owner approvals. No proposal grants production readiness or functional authorization.

### Service boundary and repository placement

The current root NestJS application contains the preserved starter controller and Review module, with existing unit, HTTP and standalone PostgreSQL tests. The historical service proposal describes separate deployment and composition decisions. The approved publication target is the organization Review repository at https://github.com/TeaLeaf-Field-Scout/review-service; access and maintainers require confirmation and publication remains blocked. The proposed service layout has its own npm manifest and lockfile, NestJS bootstrap, configuration, tests, Docker image and release pipeline. Its build and deployment run independently of the root starter. The starter endpoint, tests and existing npm manifest edits are preserved. This layout follows `AGENTS.md` conventions for TypeScript, NestJS with Express, npm, REST and Jest, and requires no common-template change. Implementation follows the feature branch and reviewed pull request workflow.

Review owns Review workflow state, claim and decision state, correction request persistence, effective revision reference, audit history and replay receipts. Referral and quarantine responsibilities remain proposed and require owner decisions. Central architecture direction conditionally places the Assignment domain with Supervisor, with Capture owning observation and evidence ingestion and Review owning Review decisions. A07-C01 stays separate; A08 and Assignment implementation remain excluded. Durable Task result, inspection closure and operational quarantine authority still require owner decisions. Assignment records and excluded ownership audits remain in their designated central evidence package; the Review baseline does not import these files.

### Deviations from Implementation Baseline v3.8

| Decision | Baseline v3.8 | Proposed Review architecture |
| --- | --- | --- |
| Backend topology and runtime (§§1, 13) | Single Node.js/Express modular-monolith process | Independently deployable Review service on Node.js LTS and TypeScript, using NestJS with the Express adapter. |
| **Database architecture deviation (§§1, 13, 13.1)** | One writable backend SQLite database with WAL and a single writer | Requested dedicated Review PostgreSQL 17 database with Drizzle ORM, `pg` and reviewed Drizzle Kit migrations. PostgreSQL 17 is the existing local development and disposable validation foundation; production database acceptance and deployment configuration remain pending. Mobile encrypted SQLite retains its separate baseline role. This decision calls for a fresh Review database. |
| Transactional event ownership (§§2, 6) | Producer modules append through Identity’s transactional outbox port. Identity owns the outbox and dispatcher. | Review owns its PostgreSQL outbox, inbox and publishing worker. Review commits its own domain changes and outbox entries together, then publishes through an approved transport. |

### REST APIs and external services

Publish Review-owned OpenAPI 3.1 and producer-owned event JSON schemas under the baseline contract conventions in `packages/contracts/review/`. Define typed `/v1` queue, details, claim, decision, correction, referral, quarantine and history operations with scoped authorization, pagination, expected versions, idempotency keys and typed errors. Reconcile the API with Baseline §§7–8 and the sibling web repository’s pending Review contracts before freezing DTOs or routes. Confirm wire naming for the expected version, correction lifecycle semantics (including `RevisionApplied` and the web’s `Resubmitted` state), and the distinction between a Capture quarantine version and a Review aggregate version.

| Dependency | Proposed interaction |
| --- | --- |
| Identity | Validate authenticated users and service identities through the approved Identity contract. Enforce permissions and current estate/division scope for each Review read and write. Resolve eligible expert references through an approved API if required. |
| Capture | Read scoped observations, revision metadata, authorized evidence access and quarantine records via APIs. Consume submission, correction/revision and quarantine result events. Capture applies Review’s quarantine decisions and owns ingestion and observations. |
| Cases | Publish referral events and consume case-link and diagnosis events. Use an approved Cases read API to reconcile an early diagnosis with its case link. Cases owns case creation and diagnosis. |
| Analytics | Publish Review events for Analytics projections. Supervisor commands have no synchronous Analytics dependency. |

Define typed ports for these interactions and use contract-validated test doubles. Implementation scope covers Review and its adapters only. External data is obtained exclusively through approved APIs and typed events. Review has no credentials, direct database access, or cross-database foreign keys for Identity, Capture, Cases or Analytics.

### Review-owned schema

The actual migration `drizzle/review/0000_review_core.sql` creates `review.reviews`, `review.correction_requests` and `review.review_transitions`, with local constraints, replay receipts and audit history. The following table is the historical proposed broader schema; referral, quarantine and outbox/inbox tables are not implemented by this migration.

Use a dedicated Review database and a `review` schema. Store external identifiers as opaque references obtained through approved contracts. Identity owns users and scope, Capture owns observations, evidence, revisions, and quarantine ingestion, and Cases owns expert cases and diagnoses. Review migrations create only Review-owned objects, with foreign keys confined to the Review schema.

| Proposed table | Ownership and relationships |
| --- | --- |
| `observation_reviews` | One aggregate per Capture observation reference. Store estate and division references, current reviewed revision, status, optional claimant, final decision time and monotonic version. |
| `review_revisions` | Many revision references per observation review. Unique by review and revision number and by review and Capture revision ID. Use a same-review composite foreign key for the aggregate's current revision. |
| `correction_requests` | Many per observation review. Link the source revision and any returned revision through same-review foreign keys. Store the requested revision number, reason and lifecycle status. |
| `expert_referrals` | Many per observation review. Link the reviewed revision and store the assignee reference, reason, status and nullable Cases reference. |
| `pending_referral_confirmations` | Store early diagnosis confirmations by external case and diagnosis identifiers until the Cases link is verified. |
| `quarantine_reviews` | One Review aggregate per Capture quarantine reference. Store scope, decision and ingestion status, and a monotonic version. |
| `review_history` | Append-only transition history linked to exactly one aggregate. Record action, actor or event identity, prior and resulting status, aggregate version, timestamp, reason, and reviewed revision where applicable. |
| `idempotency_records` | Unique by authenticated actor, command and key. Store request fingerprint, response status and replayable response. |
| `event_inbox`, `event_outbox` | Deduplicate incoming events by producer and event ID. Persist outgoing event type, schema version, identity, scheduling and delivery state. |

Require primary keys, mandatory columns, allowed-status checks, positive version and revision checks, and unique domain identifiers. Enforce one history transition per aggregate version. Index scoped queues by division, status and cursor sort keys, child relationships by parent, and history by aggregate and timestamp with a stable ID tie-breaker. Add a partial index for unpublished outbox work by next attempt time. Use JSONB for versioned event payloads, bounded replay responses, and optional structured audit metadata. Keep statuses, relationships, scope, version, and searchable fields relational.

### Transactions and concurrency

Process each Supervisor command in one Drizzle transaction using its transaction handle. Check authorization and scope, reserve the idempotency key under its unique constraint, and compare fingerprints for duplicates. Replay a committed match before checking the requested version and reject a key reused for a different request. Update the aggregate with a conditional SQL write that matches the ID, scope, permissible state and expected version, incrementing the version in the same statement. Return HTTP 409 for a stale version on an authorized record. Commit resulting child changes, audit entries, outbox entries, and the replay record together. Correction and referral writes share the observation aggregate's concurrency check. Quarantine commands use their own aggregate version.

Use the producer-owned contracts in Baseline §6 as the starting point. For example, Capture sends `ObservationSubmitted`, `RevisionApplied`, `QuarantineIngested`, and `QuarantineIngestFailed`. Cases sends `ExpertCaseLinked` and `DiagnosisConfirmed`. Review publishes `QuarantineDecisionRecorded` to Capture and `ExpertReferralConfirmed` to Analytics after link verification. Validate each event against its versioned schema and keep event identity, aggregate sequence, scope, correlation and causation metadata. Approve the transport, service authentication, routing and retry/replay policies with the integration owners before wiring live adapters.

Insert the inbox deduplication record, apply the validated event transition, and write history and any new outbox entries in one transaction. Acknowledge delivery after commit. Retry transient failures and durably defer sequence gaps until prerequisites are met. An early diagnosis is recorded as a pending confirmation in the inbox transaction. Reconcile it through the Cases read contract and use a uniqueness guard to create one logical confirmation event. Correlate other acknowledgments with the correct revision or quarantine attempt. Publish committed outbox rows with retryable leases and stable event IDs. Delivery is at least once, with deduplication at each consumer and monitored, auditable replay and dead-letter handling.

### Deployment, migrations and verification

The existing Compose configuration separates loopback development and disposable test PostgreSQL 17 databases with runtime and migrator roles. Fresh isolated install, build, tests and database validation are conditionally authorized after the mandatory baseline gate passes. Existing database contents and production database acceptance require separate approval. The following deployment details remain proposals.

Build and release a Review Docker image independently. Deploy the API and outbox worker from that image with separate process commands and health checks. Give Review its own validated configuration for HTTP, PostgreSQL, external APIs and event transport. Use per-service credentials from deployment secrets, readiness for database access, and graceful shutdown of HTTP and worker processes. A local Docker Compose setup should provide Review and PostgreSQL 17 with persistent storage and contract doubles for external dependencies as needed.

Run the official PostgreSQL 17 Docker image with a named volume mounted at `/var/lib/postgresql/data`. Supply host, port, database, username and password through environment configuration backed by deployment secrets. Use separate runtime and migration roles. Validate pool maximum, connection and idle timeouts at startup, and budget total connections across replicas, workers and migration jobs. Close the pool on shutdown. [PostgreSQL Docker image documentation](https://hub.docker.com/_/postgres)

Keep schema push and startup migrations disabled. Run an explicit, serialized Drizzle Kit migration job with its own history table in the Review schema. After ownership, provisioning and schema scope are approved, the initial migration should create the approved Review tables and constraints. Any existing database requires a separately approved plan covering the target, ownership, migration order, backup and restore rehearsal, validation, and rollback or forward recovery.

The current Review Jest unit and HTTP tests and standalone disposable PostgreSQL migration, integration, read and conformance scripts already provide local coverage. Fresh execution remains conditional on gate closure. Further proposed integration acceptance includes real producer contracts and event delivery. Cover migration application on a fresh database, relational constraints, scoped access, concurrent commands with one winning write, identical and mismatched idempotency retries, rollback of state, audit and outbox on failure, duplicate and out-of-order events (including early diagnosis), outbox retry, and persistence after container recreation with the same volume. Run Review and starter build, lint and tests before proposing a merge.

The Team Leader has conditionally authorized isolated baseline preparation, reproducible dependency installation and fresh disposable validation after mandatory prerequisites are satisfied. Live integration, production database acceptance, new functionality and publication remain separately gated.
