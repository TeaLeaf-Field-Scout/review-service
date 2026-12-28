# Supervisor Review | Phase 1 approval draft

## Repository and architecture

The checkout is a reusable single-package backend starter. The requested Review target is independent deployment in the designated repository. There is no established services layout, npm workspace, container deployment, ORM, database driver, or migration convention. The working-tree manifest and lockfile already contain user edits. Baseline v3.8 §§1, 2, 6 and 9 describe a modular monolith with SQLite and an Identity-owned dispatcher. The proposed microservice, PostgreSQL database and Review-owned outbox are explicit departures requiring approval.

Use the root of the designated Review repository once its URL and maintainers are approved. Review has its own manifest, lockfile and independently built image. This checkout holds draft contracts and fixtures.

Proposed service structure after approval

```text
review repository root
  src/
    main.ts
    domain/
    application/
    adapters/
      identity/
      capture/
      cases/
      events/
      postgres/
    transport/
      http/
      consumer/
  migrations/
  test/
  package.json
  package-lock.json
  Dockerfile
packages/contracts/review/
packages/fixtures/seed/review.json
```

Use the NestJS default Express adapter, REST controllers under `/v1`, guarded application commands, and transport-level request validation. The starter bootstraps `NestFactory.create(AppModule)`, uses port 3000 by default, and exposes the Hello World endpoint. The current manifest declares NestJS 12, TypeScript 6, Jest 30, ts-jest 29, Supertest 7 and type-aware Oxlint. TypeScript uses NodeNext resolution with an implicit CommonJS package, ES2023, strict mode with property initialization disabled, and Nest decorators and metadata. Jest runs colocated unit specs through ts-jest and uses a separate e2e configuration for Supertest. Confirm peer compatibility with the selected NestJS and ORM versions before adopting new dependencies. The foundation assessment records the guide and roadmap evidence. Repository placement and dependency pins await approval.

## Database and deployment decisions

The requested PostgreSQL 17, Drizzle ORM, Drizzle Kit and `pg` stack awaits formal ratification and provisioning approval. See the [foundation plan](../../../docs/review-implementation-plan.md#postgresql-and-drizzle-foundation).

- Use a fresh PostgreSQL 17 database dedicated to Review and a `review` schema. Store timestamps as `timestamptz`, use UTC at the API boundary, and configure statement, connection, pool and idle timeouts. Budget connections across API replicas, workers and the migration job. Require verified TLS in deployed environments and SCRAM authentication where password authentication is used. [PostgreSQL client authentication](https://www.postgresql.org/docs/17/auth-pg-hba-conf.html)
- Separate provisioning, migration and runtime identities. A Review schema owner with no login owns schema objects. The migration identity may assume that role only in its migration job. The API and worker login roles receive only the necessary database connect, schema usage, table and sequence privileges, with explicit grants for future objects and no schema creation or migration-history writes. Control default public access and use a fixed search path or qualified names. Supply database configuration and credential rotation through deployment secrets. [PostgreSQL GRANT](https://www.postgresql.org/docs/17/sql-grant.html)
- Use reviewed Drizzle Kit migrations. Disable schema push and startup migrations. Apply reviewed migrations through a serialized one-shot job before incompatible app instances start, using the Review-owned migration history. Keep ordinary DDL transactional and plan any nontransactional operations separately. Use expand/backfill/verify/contract for changes across releases. On failure, stop rollout, verify migration history and transaction outcome, then retry only after resolving the cause. For rollback after traffic, prefer reverting the application against a compatible expanded schema or issuing a forward fix. Use a tested restore or reviewed corrective migration when reverting the application is insufficient. Rehearse backup and restore before destructive changes and define recovery targets with the deployment owner.
- Build one immutable Review image and run the API and event worker as separate processes with independent readiness and graceful shutdown. Use a pinned official PostgreSQL 17 image in development and integration and mount its named volume at `/var/lib/postgresql/data`. Back up persistent production storage independently and rehearse restore. Approve the production choice between managed PostgreSQL and a container backed by durable storage. [Official PostgreSQL image](https://hub.docker.com/_/postgres)

## HTTP and state rules

The [OpenAPI draft](openapi.yaml), [permissions](permissions.yaml), [settings](settings.yaml) and [synthetic examples](../../fixtures/seed/review.json) use baseline snake_case wire fields. The pending Web Review client uses camelCase internally and will require adapter mapping. Queue and detail use `review.queue.read_scoped`. Claim uses a proposed dedicated permission. Verify and flag use `review.decision.write_scoped`. Request correction uses `review.correction.request_scoped`. Identity grants each permission explicitly. Evaluate estate and division as a pair, with no implicit administrator, manager, expert or worker authority.

- Valid authentication without permission yields 403 `PERMISSION_DENIED`. Explicit out-of-scope filters and an existing out-of-scope record yield 403 `SCOPE_DENIED` per baseline. Unknown review IDs yield 404. Confirm the 403 versus 404 resource-existence disclosure with Identity. Recheck current scope on every command, read, replay and cursor continuation. A queue without explicit scope filters returns only authorized rows.
- Cursors are opaque, integrity protected, expiring, and bound to the principal, scope version, filters and sort order. Detail cursors independently page the two collections and are bound to review ID and version. Return 422 for invalid, expired or mismatched cursors. Queue pagination uses a stable tie-breaker over a live projection. Refresh the queue to see changes while paging.
- Capture submission creates one version-1 review in `submitted`. Reading has no effect on ownership. Claim atomically changes `submitted` to `in_review` and records the actor. Only the assigned supervisor can verify, flag or request correction. Claim expiry, reassignment and reopening require separate approval. Verify accepts an optional note. Flag and request correction require a nonblank reason. Every decision records the effective revision checked in the transaction.
- A correction requests effective revision number plus one. One active correction is permitted per review. The initial slice creates it and publishes `CorrectionRequested`. The remaining lifecycle requires approval and coordinated producer support. Baseline behavior retains `correction_requested` through resubmission and approval. Only a matching `RevisionApplied` after approval makes that revision effective and returns the review to `in_review`; rejection or cancellation returns to `in_review` with the original revision. Existing claimant remains assigned. The pending web notes instead propose a separate review-level `resubmitted` status and another explicit claim. Resolve this conflict before implementing correction completion. With the initial slice alone, a requested correction stays blocked.
- Authorize the principal, permission and resource scope before replay. Validate request shape, then reserve a unique key by stable Identity principal, operation and case-sensitive key. Fingerprint method, review ID and canonical validated body including expected version. Same key and fingerprint replay original status and body, even after the review has advanced. Same key with a different fingerprint returns 409 `IDEMPOTENCY_KEY_REUSED`. Store committed successes only. A failed transaction leaves no replay row. Concurrent identical requests wait for the first transaction and replay its committed result or proceed after a rollback. Current claimant and version checks apply to new writes after replay lookup. The proposed retention is seven days from commit and clients must generate a fresh key for new intent.
- For new commands compare `expected_version` to the scoped aggregate first. A stale value yields 409 `VERSION_CONFLICT` with current version. Requesting a second active correction yields 409 `ACTIVE_CORRECTION`. Other disallowed states or missing claim ownership yield 409 `INVALID_TRANSITION` or `CLAIM_REQUIRED`. Guard the write by version, scope, state and claim in one transaction and increment the version once. If the guarded write loses a race, re-read within scope and report the current applicable error. Persist aggregate, correction, transition, outbox and replay result together.
- Envelope fields are `code`, `message`, `correlation_id` and `details`. Use HTTP 400 for malformed input, 401 for missing or invalid authentication, 422 for request validation, and 503 for a required dependency outage. Keep internal failures and dependency diagnostics out of the response.

## External integration ports

All calls below are proposed logical interfaces. External producers own routes and DTOs. Use authenticated service identities and narrowly authorized delegated context for on-behalf-of reads. A trusted user identity includes the stable principal, expiry, permissions, current scope pairs and scope version. External IDs are opaque. Review has no direct access to any other service's database.

| Port | Operation and contract |
| --- | --- |
| Identity | `authenticate(bearer) → Principal`; `authorize(principal, permission, optionalScope) → allow/deny + current scope pairs and scope version`. Verify token issuer, audience, signature and expiry or use the approved session validation interface. Map revocation and permission checks to Identity's authorization contract, proposed baseline `/internal/v1/authorize`. Fail closed when current authorization cannot be determined. |
| Capture observation and revision | `getObservation(observationId, delegatedScope) → scoped metadata`; `listRevisions(observationId, cursor, delegatedScope) → paged immutable revisions and image references`; `getRevision(observationId, revisionId, delegatedScope) → immutable revision with revision number and observation identity`. Detail resolves evidence with Capture and uses the persisted effective revision as the anchor. Treat mismatch or required missing upstream data as dependency failure and correlate for investigation. |
| Capture image access | `getImageAccess(observationId, revisionId, imageId, delegatedScope) → short-lived read URL and expiry`. Capture verifies image-to-revision membership and scope. The detail API returns opaque image IDs. The client obtains access through Capture's approved interface. |
| Cases | `publish(ExpertReviewRequested) → asynchronous acceptance via transport`; `getCaseLink(caseId, delegatedServiceScope) → caseId, referralId, observationId, sourceRevision, scope, caseVersion`. Verify correlation and all link fields before confirming. Keep early diagnosis pending by case and diagnosis IDs with bounded reconciliation and alerting. Confirm once per logical referral using a database uniqueness guard. Deferred from the first migration. |
| Event publishing | `publish(envelope, routingKey) → broker acknowledgement`. Only committed outbox rows may publish. Lease work with bounded expiry, retry with backoff, and retain the same event ID across retries and crashes. Treat acknowledgement loss as possible duplicate delivery. |
| Event consumption | `handle(authenticatedProducer, envelope, deliveryContext) → ack/retry/defer/dead-letter`. Verify authenticated producer, schema, scope and correlation. Commit inbox and state changes before acknowledging. Broker routing, authentication, retry limits, dead-letter retention and operator replay require producer approval. |

## Event rules

The [schema bundle](events/review-events.schema.json) and [catalog](events/catalog.json) identify initial, dependent and deferred drafts. Capture and Cases definitions are proposed integration contracts for those producers to approve. Initial routing is Capture to Review for `ObservationSubmitted`, Review to Capture and Analytics for `ReviewVerified` and `ReviewFlagged`, and Review to Capture for `CorrectionRequested`. Claim is audited locally. Dependent events cover correction resubmission and revision application, with approval, rejection and cancellation drafts for the later lifecycle. Deferred events cover referrals, case linking, diagnosis, and quarantine decisions and outcomes.

Deduplicate by authenticated producer and event ID. The same ID with a different payload is a producer contract error. Different event IDs for the same logical submission still produce one review through the observation uniqueness constraint. Record producer aggregate sequence independently of local version. Review's sequence derives from local version and can skip values when local transitions emit no event. Filtered subscriptions may also show gaps. Do not require contiguous sequences across filtered streams. Resolve ordering through business prerequisites and the relevant producer's version. Store valid premature events durably as deferred and retry when prerequisites arrive. Ignore confirmed stale state transitions, quarantine contradictory payloads for operator review, and avoid assuming order across aggregates. Every externally caused transition and outgoing event is committed in the same transaction as the inbox result. Keep published schemas immutable and approve compatible extensions or version bumps with consumers before publishing.

## Persistence design

The initial migration scope below assumes approval for queue, detail, claim, verify, flag, and request correction. No migration is supplied in Phase 1.

| Entity | Scope | Relationships and invariants |
| --- | --- | --- |
| Reviews | Initial | Unique Capture observation ID. Store authorized scope pair, effective Capture revision ID and number, status, claimant, projected queue metadata, submitted time, final decision time and positive version. Index scope, status and queue sort keys. |
| ReviewTransitions | Initial | Many per Review. Unique review ID and version. Append-only actor or source event, action, prior/result status, effective revision, reason and timestamp. |
| CorrectionRequests | Initial | Many per Review. Store base revision and requested number, reason, status, and proposed/applied revision references when follow-on lifecycle is approved. Enforce one active request per review using a partial unique index. Capture remains the source of revision bodies. |
| Idempotency records | Initial | Unique principal, operation and key. Store fingerprint, response status/body and expiry. Index expiry for cleanup. |
| Outbox events | Initial | Unique event ID, schema version, payload, aggregate and sequence, retry schedule, lease and acknowledgement time. Index due unpublished work. |
| Processed-event inbox | Initial | Unique producer and event ID with payload fingerprint, status and processing time. Keep deferred event payload and retry schedule only as needed for reconciliation. Protect retention and replay windows from deduplication expiry. |
| ExpertReferrals | Deferred | Many per Review, anchored to a reviewed Capture revision. Store scope through Review, expert reference, reason, lifecycle and verified external case reference. Guard one logical confirmation per referral. |
| QuarantineDecisions | Deferred | Store decision attempts against opaque Capture quarantine IDs, evaluated capture version and evidence hash, scope, reason, optional target division and correlated acknowledgement. Capture owns ingestion state. Review owns its decision version. |
| PendingReferralConfirmations | Deferred | Unique external case ID and diagnosis ID, with diagnosis version, observation, revision and scope, retry schedule and reconciliation status. Link to the Review-owned referral only after verification. |

All foreign keys stay inside Review. Index child-parent lookups and use restrictive deletion for audit history. Enforce positive revision and aggregate versions, legal statuses and same-transaction changes to active correction relationships. Use relational columns for authoritative status and scope. Bound and protect stored JSONB envelopes and replay responses.

## Verification plan

| Level | Cases |
| --- | --- |
| Contract | Validate OpenAPI 3.1 and JSON Schema 2020-12, check permission keys cross-file, and validate golden fixtures against request, response and event schemas. Validate external contracts with producers before freezing. |
| Domain unit | Cover every allowed and rejected transition, claim owner, decision note and reason rules, current revision, one active correction, audit and event intent. Exercise matching and stale correction events when their lifecycle is approved. |
| HTTP integration | Use Nest Express and Supertest to exercise all routes, queue filters and cursors, structured validation errors, detail pagination, error mapping and Capture port failures. Keep the root starter tests. |
| PostgreSQL integration | Apply migrations on disposable PostgreSQL 17 using the migration role. Check runtime privileges, relational constraints, rollback of all side effects on failure, durable outbox leases, retry and restart with persistent storage. |
| Idempotency and races | Concurrent identical keys yield one write and matching replay. Different body or resource with same key yields conflict. Retry after commit and after actual rollback. Two different keys and the same version yield one winner and one conflict. Repeat for claim and competing decisions. |
| Authorization | Missing, expired and revoked authentication; denied permission; wrong estate/division pair; scope lost before a replay; no cross-scope cursor reuse; claim ownership and Capture image authorization. |
| Events | Redelivery before and after commit, duplicate logical submissions, conflicting event ID payload, stale events, premature events and missing prerequisites, no inferred cross-aggregate order, broker acknowledgement loss and auditable dead-letter replay. Include early diagnosis and late quarantine acknowledgements when those integrations are approved. |

## Supervisor approval required

1. Confirm repository ownership and proposed service path against the Team Setup Guide and Microservices Roadmap. Approve departures from the baseline monolith, SQLite persistence and Identity-managed outbox.
2. Ratify Drizzle and PostgreSQL 17, role separation and provisioning, migration and recovery process, deployment topology and storage ownership.
3. Freeze routes, DTOs and permission keys with Identity and Web, including the claim permission, claimant-only actions, reason fields, error disclosure, cursor details and replay retention.
4. Approve the initial slice and migration list. Resolve whether correction completion must ship with request correction, settle the post-resubmission state and claim behavior, and confirm timing for referral and quarantine.
5. Approve Capture and Cases port contracts, event schema ownership, transport, authentication, ordering rules, retry and replay policies, and shared fixture IDs with the integration lead.
6. Confirm Gate 0 sign-off and approve implementation separately.
