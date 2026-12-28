# Review local database foundation

Task 05 establishes local PostgreSQL 17 and Drizzle infrastructure in the Review checkout. Review owns its authoritative workflow state and audit history. Identity owns principals and authorization data. Capture owns observations, source revisions and evidence. Review uses approved interfaces to exchange opaque references and scoped data. Cross-service database access and foreign keys are outside this boundary.

## Local setup

Install Docker with Compose v2 and the repository's npm dependencies. Copy `.env.review.example` to `.env.review` and fill in six distinct local passwords. Keep this file out of Git. Use the same settings for Compose and the host NestJS process. Shell variables override file values. The application selects the test settings only when `NODE_ENV=test` and fails if that target's password is missing when its database client is requested.

| Target          | Database      | Host endpoint     | Runtime login     | Storage                        |
| --------------- | ------------- | ----------------- | ----------------- | ------------------------------ |
| Development     | `review_dev`  | `127.0.0.1:55432` | `review_dev_app`  | Named volume                   |
| Automated tests | `review_test` | `127.0.0.1:55433` | `review_test_app` | Temporary in-memory filesystem |

Both containers use the official `postgres:17` image and have separate Docker networks and a TCP readiness check. Only loopback ports are published for host-side tools. The image uses the `postgres` bootstrap login with a separate password for each instance. On first initialization, it provisions the matching non-superuser runtime role and restricts public database access. Development initialization runs again only on fresh storage. Changing its file passwords requires rotating the existing roles or explicitly resetting the volume.

```powershell
Copy-Item .env.review.example .env.review
# Fill in .env.review before running Docker Compose.
docker compose --env-file .env.review --profile test config --quiet
docker compose --env-file .env.review up -d --wait review-db
docker compose --env-file .env.review --profile test up -d --wait review-test-db
npm exec -- ts-node test/review-database-smoke.ts development
npm exec -- ts-node test/review-database-smoke.ts test
```

The database smoke checks use the NestJS-configured Drizzle client and query only PostgreSQL metadata. They check the PostgreSQL major version, database and runtime login, peer database absence on the same server, and that runtime roles cannot create schemas, objects in `public`, or temporary tables and lack superuser privileges. Existing Jest suites can run without either database. Future database integration suites must use the disposable instance.

Stop and remove the test container independently. Starting it again gives a fresh database.

```powershell
docker compose --env-file .env.review --profile test rm -fs review-test-db
```

Shut down the local project while keeping development data.

```powershell
docker compose --env-file .env.review --profile test down
```

To reset development, explicitly delete its entire local volume with the command below. This also tears down the disposable test instance. The next startup reinitializes the development database.

```powershell
docker compose --env-file .env.review --profile test down --volumes
```

## Drizzle schema and migration

The Review database module loads `.env.review` through NestJS Config and its dotenv loader. The first client request validates the target's port and password, creates a bounded `pg` pool and wraps it with Drizzle. Nest application-context close drains the pool. The host configuration targets local loopback PostgreSQL. Deployment connectivity, verified TLS, and deployment roles require separate provisioning decisions.

Drizzle Kit reads the typed schema at `src/review/infrastructure/database/schema/index.ts`. The initial migration, `drizzle/review/0000_review_core.sql`, creates the core Review workflow, correction and audit tables with local foreign keys, queue and history indexes, a unique observation reference, a partial unique active-correction index, and unique replay receipts. Runtime receives schema usage, table SELECT and INSERT, and column-level UPDATE on mutable workflow fields. Audit history permits SELECT and INSERT. The journal lives in the separate `drizzle` schema. The runtime identity has no ownership or migrator membership.

The bootstrap administrator provisions the runtime and migrator logins. The migrator owns `review` and `drizzle` and needs local database CREATE because Drizzle issues `CREATE SCHEMA IF NOT EXISTS` for its journal. Keep migration jobs serialized and use the migration password only for migrations. The development volume predates this setup if it was initialized under Task 05. PostgreSQL executes bootstrap files only when initializing fresh storage. For that existing volume, an administrator connected to `review_dev` must provision the role and schema ownership explicitly before any future development migration. Supply the password through the administrator's process environment and execute the reviewed provisioning SQL in `docker/review-postgres/20-migration-role.sql` with `POSTGRES_DB=review_dev` and `REVIEW_MIGRATION_USER=review_dev_migrator`. Inspect any pre-existing schemas and owners before running the provisioning script.

Generate and review migrations with `npm exec -- drizzle-kit generate --name=<migration-name>` and check snapshots with `npm exec -- drizzle-kit check`. To verify the initial migration, start only `review-test-db` and run the script below with the disposable test settings in the shell or in `.env.review`. It requires an empty `review_test`, applies the migration using Drizzle's node-postgres migrator, and checks privileges and transaction behavior.

```powershell
node --env-file=.env.review -r ts-node/register test/review-database-migration.ts
```

The transaction store compares expected versions under a Review row lock and writes history within the same transaction. A failed audit append rolls back the update. Both the Review update and any existing correction update must affect exactly one row before the audit receipt is appended. The ledger stores the canonical request digest supplied by the caller and detects replay key reuse with changed input. Locked base revisions remain historical references. The candidate and applied IDs occupy separate fields. Live Identity authorization, Capture authority and correlation, and Operations routing still require producer contracts. Quarantine remains pending. See the [schema proposal](review-schema-proposal.md) and [approval register](review-contract-approval-register.md).

## Task 08 application wiring

`AppModule` imports `ReviewModule`, which provides `ClaimReview`, `VerifyReview` and `FlagReview` with `PostgresReviewRepository`. The adapter uses the lazy pool owned by `ReviewDatabase`. NestJS shutdown closes that pool. The Review controller exposes seven routes under /v1/reviews. Default authentication fails closed before any database access. Task 13.1 adds the scoped queue and standalone history reads. The local read contract and remaining owner decisions are documented in the [REST API](review-rest-api.md#task-131-local-read-contract). The in-memory repository is used in isolated application tests.

The adapter reads the Review and its ordered history in a single statement and returns a detached aggregate. Version 1 creation stays in the database audit ledger and serves as the aggregate's starting point. The adapter supplies the authorized scope, expected workflow version and effective revision to the existing transaction store. A claim records the claimant. Verify and flag bind the evaluated Capture revision to the stored effective revision. The store locks the current row, checks the supplied state and references, updates the workflow and appends the audit row within one transaction. Its correction lock check uses the existing correction table.

An optional internal idempotency key is scoped to the Review and authenticated actor. The SHA-256 digest covers the command, actor, Review, expected version and decision text. Authorized replays return the stored audit receipt, including its original timestamp. A changed request conflicts. Requests without a key keep their expected-version behavior. Receipt lookup requires current authorization and matching scope. This internal convention does not establish the pending external idempotency contract.

Production providers report unavailable Identity and Capture dependencies. Claim also requires an approved permission and resource policy. Verify and flag require current scoped authorization and an exact, unambiguous effective revision. The test Capture adapter can supply that revision separately from the latest submitted revision. A live Capture contract must define freshness and correlation through commit before decisions can be enabled. Identity must define trusted context, current scope and grants, claimant policy and revocation behavior. The Review module registers no synthetic provider. Rejected and cancelled corrections retain the locked Version 1. A separate Capture revision and its Operations handoff require producer contracts.

### PostgreSQL integration verification

Run the following commands in order against a fresh disposable PostgreSQL 17 `review_test` instance. The migration verification creates the rejected and cancelled correction fixtures read by the application integration test. Remove the disposable test container after the run to discard all fixtures.

```powershell
$env:NODE_ENV = 'test'
node --env-file=.env.review -r ts-node/register test/review-database-migration.ts
node --env-file=.env.review -r ts-node/register test/review-postgres-integration.ts
```

The application integration script exercises the NestJS-provided adapter against PostgreSQL. It checks detached reads, all three commands with explicitly synthetic authorization and Capture fixtures, production authorization denial, rollback after a rejected audit insert, stale versions, competing commands, replay and changed-request conflicts, exact revision binding, correction locks, and database enforcement of append-only audit permissions.
