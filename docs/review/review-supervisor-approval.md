# TeaLeaf Field Scout Supervisor Review — architecture approval

1 December 2026 · Pending supervisor and integration-owner approval

## 1. Project and Supervisor Review overview

Supervisor Review gives supervisors an estate- and division-scoped workspace to assess field observations and their evidence, claim work, record decisions, request corrections, decide quarantine cases and refer observations for expert review. Review owns its workflow and audit history. Capture owns observations and evidence, Identity owns access, Cases owns case links and diagnoses, and Analytics owns downstream reporting.

**Confirmed** identifies evidence in the checkout or requirements described in a named source. Baseline v3.8 is itself pending Gate 0 approval. **Proposed** identifies a recommendation for approval. **Unresolved** identifies a decision or dependency that still needs an owner or sign-off.

This package consolidates the [foundation assessment](review-foundation-assessment.md), [architecture assessment](review-architecture.md) and [implementation plan](review-implementation-plan.md). References to Baseline v3.8 and the pending Web workflow use the evidence recorded in those assessments. The mobile UI specification remains unverified.

## 2. Current repository and foundation status

**Confirmed.** `Test--Backend` is the reusable NestJS Express starter. It has TypeScript, npm, Jest, Supertest, build and lint scripts, and the starter `GET /` returning `Hello World!`. The assessed checkout has no Review runtime, ORM, PostgreSQL driver, migrations, container setup or CI workflow. The working tree already contains starter manifest and README edits, the three assessments, draft Review contracts and synthetic seed data. The foundation assessment records successful starter build, lint, unit and end-to-end checks.

## 3. Proposed Review microservice architecture

**Proposed.** Run Review as an independently owned NestJS Express REST service with a dedicated logical PostgreSQL database and separate HTTP and event worker processes. Keep pure TypeScript workflow rules in `domain/`, use cases and ports in `application/`, PostgreSQL and integration adapters in `infrastructure/`, and controllers, guards and wire validation in `presentation/`. Nest wires the layers at startup. Controllers establish the principal and validate inputs. Use cases enforce current scope, permission, claimant and transition rules. External identifiers remain opaque. Database access and foreign keys stay inside Review.

**Approval required.** This adapts the Baseline v3.8 modular monolith, shared SQLite and Identity-owned dispatcher to the team's polyrepo service model. Approve those architectural departures while retaining the baseline's domain ownership and lifecycle rules.

## 4. Repository placement and ownership decision

**Proposed.** Use the designated Review repository once its production URL and maintainers are confirmed. Give the Review team ownership of its service, database migrations, producer contracts, fixtures and release workflow. A designated maintainer and backup should own reviews and releases. This follows the team's separate-repository model and supersedes the draft `services/review/` placement if approved. Keep `Test--Backend` as the shared starter. Use feature branches and pull requests with project-lead review before merge.

**Unresolved.** Confirm the GitHub organization, repository name, maintainers and responsibility for support. Agree with integration owners on the publication location, versioning and compatibility process for shared contracts. The present `packages/contracts/review/` path holds working drafts.

## 5. Requested technology baseline

The [Review architecture](review-architecture.md#technology-and-approval-status) records the requested stack. PostgreSQL 17, Drizzle ORM, Drizzle Kit and `pg` are the requested database direction. The setup guide records the team's polyrepo direction. Formal ratification of the Review stack and Gate 0 authorization are pending.

After authorization, verify dependency compatibility, transaction-scoped writes, guarded updates, the single-active-correction constraint and safe worker leasing if approved.

## 6. PostgreSQL database and migration/runtime roles

**Proposed.** Use a Review-owned logical PostgreSQL database with a `review` schema. A server may host other logical databases under separate access controls. Store Review workflow records, effective revision references, history, idempotency, outbox and inbox. Keep Capture evidence and Cases diagnosis content with their producers. Use unique observation IDs and history versions, positive versions, a single active correction per review and indexes for scoped queue queries.

| Role | Proposed access |
| --- | --- |
| Provisioner | Creates the database and roles and configures grants. |
| Schema owner | Holds object ownership with login disabled. |
| Migration job | Can assume the schema owner role for serialized, reviewed migrations and maintain Review migration history. |
| API and event worker | Separate runtime identities with database connect, schema usage and only required table and sequence privileges. Deny schema creation, DDL and migration-history writes. |

**Proposed.** Apply migrations through a separate job with explicit grants for new objects and controlled public access. Disable automatic schema synchronization and startup migration execution. Use expand, backfill, verify and contract for compatible rollouts. Verify the migration outcome on failure and use a forward fix or tested restore when needed.

**Unresolved.** Approve ownership, provisioning, tenancy, runtime and migration roles, migration permissions and recovery ownership for the requested PostgreSQL 17 and Drizzle baseline.

## 7. Review-owned transactional outbox and inbox proposal

**Proposed.** Check current authorization before replaying a command. Scope keys to principal and operation and fingerprint the target and validated input, including expected version. Replay only a committed match. A changed fingerprint or authorized stale new write results in a conflict. Guard new writes by current scope, state, version and claimant where applicable. Commit the aggregate change, append-only history, idempotency result and outbox intent together.

The dispatcher leases committed rows, publishes with a stable event ID, records acknowledgement and retries transient failures with bounded backoff. Design for at-least-once delivery. The inbox authenticates the producer, validates its envelope and deduplicates by producer and event ID with a payload hash. Business uniqueness also protects against different event IDs for the same logical action. Commit the inbox result, domain change, history and outgoing intents before acknowledging an applied event. Durably defer premature events, handle stale events using business state and producer version, and send contradictory or exhausted deliveries to audited recovery. Filtered streams and unpublished local transitions can produce sequence gaps.

**Unresolved.** Approve transport, service authentication, retry and retention windows, alerting and operator ownership for lag, deferred deliveries and dead letters. Align recovery and deduplication windows with producer and consumer replay guarantees.

## 8. Correction lifecycle comparison

| Stage | Baseline v3.8, as assessed | Pending Web proposal and fixture |
| --- | --- | --- |
| Request | Review enters `correction_requested`. One active correction references the current effective revision. | Web exposes a correction request flow. |
| Resubmit | Capture emits `CorrectionResubmitted`. The correction becomes `resubmitted` and the review stays `correction_requested`. | An observation-level `resubmitted` status puts the work back in the claim flow. |
| Approve and apply | Review approval leaves the review blocked. Only a matching Capture `RevisionApplied` marks the correction applied, atomically switches the effective revision and returns the review to `in_review`. | Another claim precedes the later decision. The fixture can mark the correction applied on that decision. |
| Reject or cancel | Reject a resubmitted correction with a reason or cancel a requested correction before resubmission. Both return the review to `in_review` on the original revision. | These exits and the related UI behavior need a contract decision. |

**Recommendation.** Use the baseline workflow. Retain the claimant by default, subject to approval of continuity and recovery rules. Block verify and flag during `correction_requested`. Require Capture's matching application event before a new effective revision can be reviewed. Web will need to present correction status separately, handle approved-but-unapplied work and align its adapter and fixtures with the agreed flow. Capture and Review must agree on correction, observation, revision and version correlation. Alert on overdue application. Approving the Web alternative would require an explicit baseline amendment covering authority to apply revisions, queue states, claim semantics and compatibility.

## 9. P0 implementation scope

**Proposed for approval.** Deliver in slices after Gate 0. The existing drafts cover the initial operations and label several later events dependent or deferred. Quarantine and referral are later P0 slices in this plan.

| Slice | P0 acceptance scope |
| --- | --- |
| Core Review | Capture submission creates one review per observation. Scoped queue and detail expose filters, paging, effective revision, Capture evidence references and append-only history. Claim, verify and flag enforce version and claimant rules, with decisions tied to the effective revision. Include audited reopen of verified and flagged reviews subject to agreement on authority and contract. |
| Corrections | Deliver scoped request, read, approve, reject and cancel plus Capture resubmission and application. Enable user-facing requests once the full correction round trip is available. |
| Quarantine | Read Capture-owned quarantine data and record scoped release, reclassify or reject decisions with reason, evidence hash, evaluated Capture version and reclassification target when required. Correlate ingest success or failure with the decision. Handle retriable failure with audited history. Capture applies outcomes and creates any resulting observation. |
| Expert referral | Record a scoped referral against the source revision and send it to Cases. Verify linkage and correlate diagnosis, including diagnosis that arrives before linkage. Confirm once and publish to Analytics. Settle the baseline cancel and decline paths and their ownership within contract approval. |

## 10. P1 functionality explicitly deferred

**Deferred.** Inspections, fieldwork assignments and their follow-up integration are P1. Baseline and Web describe fieldwork ownership differently. Resolve the boundary before P1. Review exports and deployment work are also outside this approval scope.

## 11. Integration boundaries

| Service | Review contract and boundary |
| --- | --- |
| Identity | Identity owns principals, permission grants, estate/division pairs, revocation and security audit. Review verifies current access on reads, writes, cursor continuation and replay, and denies access when authorization cannot be established. Agree on service credentials, delegated context and scope invalidation, including any estate/division event projection. |
| Capture | Capture owns source observations, immutable revisions, evidence and quarantine ingest. Review obtains scoped metadata and references using approved interfaces. Capture controls short-lived image access. Exchange submission, decision, correction and quarantine events using producer-approved versions and correlations. |
| Cases | Cases owns case links and diagnosis confirmation. Review sends `ExpertReviewRequested`, consumes `ExpertCaseLinked` and `DiagnosisConfirmed`, and reconciles early diagnosis through an approved Cases interface before confirming the referral. |
| Analytics | Review publishes `ReviewVerified`, `ReviewFlagged` and `ExpertReferralConfirmed` for Analytics projections. Supervisor commands have no synchronous Analytics dependency. |

## 12. API and event contract approval requirements

**Confirmed.** The OpenAPI draft has six operations for list, detail, claim, verify, flag and correction request. Draft mutations carry `expected_version` and `Idempotency-Key`. The permission registry contains four initial keys, including a proposed claim permission. The event catalog has sixteen definitions resolved by assessment spot checks. Synthetic fixtures illustrate initial paths.

**Required before contract freeze.**

- Have Web and Identity approve routes, snake_case wire mapping to the Web adapter, DTOs, cursor and scope semantics, 403 versus 404 behavior, stale-write conflicts, replay rules and resource-level authority. Approve role grants and missing permissions for correction reads and decisions, referrals, quarantine, history and reopen.
- Have Capture approve evidence and revision interfaces, correction apply authority and correlation, quarantine retry and acknowledgement rules, and the wire mapping for expected Capture version.
- Have Cases approve referral, case-link, cancellation or decline and diagnosis contracts. Have Analytics approve outgoing event payloads and duplicate handling.
- With all affected owners, approve producer ownership, subscribers, immutable schema versions, routing, authenticated producers, scope, event and logical identifiers, correlation, causation, sequencing and compatibility. Resolve missing Identity estate/division coverage and agree on shared base and sync contracts where applicable.
- Record versions and publication owners. Validate OpenAPI, JSON Schema and golden fixtures with producer and consumer contract tests. Add missing stale, duplicate, reordered, authorization and P0 round-trip cases.

Sources are the [contract review](review-implementation-plan.md), [Review design draft](../packages/contracts/review/design.md), [OpenAPI draft](../packages/contracts/review/openapi.yaml), [permissions](../packages/contracts/review/permissions.yaml), [settings](../packages/contracts/review/settings.yaml), [event catalog](../packages/contracts/review/events/catalog.json), [event schemas](../packages/contracts/review/events/review-events.schema.json) and [synthetic seed](../packages/fixtures/seed/review.json).

## 13. Testing and quality requirements

**Proposed P0 acceptance.** Preserve the starter unit and HTTP tests. Run build, lint, Jest unit and Supertest end-to-end tests before proposing a merge. Review CI should also check architectural dependencies and validate versioned HTTP and event contracts against producer and consumer fixtures.

- Cover allowed and denied lifecycle transitions, revision and claim invariants, revocation, scope changes, cursor reuse and authorization before replay.
- Exercise real disposable PostgreSQL for migration bootstrap and upgrade, runtime privileges, constraints, rollback, competing commands, idempotent retries and worker lease recovery.
- Test duplicate, delayed, conflicting and reordered deliveries, crash or lost acknowledgement, quarantine retry and early diagnosis. Verify atomic history and event persistence and one logical result.
- Use synthetic fixtures and approved service doubles. Exercise the complete correction, quarantine and referral paths through their normal entry points before P0 acceptance.

## 14. Risks and unresolved decisions

| Risk | Resolution required |
| --- | --- |
| Open repository and data standards can lead to incompatible scaffolding. | Confirm repository, ownership, contract publication, Node/npm/Nest tooling, ORM, PostgreSQL major and provisioning before scaffolding. |
| Correction can strand work or promote an unapplied revision. | Decide lifecycle and claimant continuity, verify Capture mobile behavior, align Web and Capture, and require the full round trip before exposure. |
| Read or replay can expose evidence after access changes. | Approve scope invalidation, error disclosure, cursor and replay retention, claimant recovery and evidence authorization with Identity and Capture. |
| Delayed, duplicate or missing acknowledgements can leave work pending. | Approve transport and operator recovery. Freeze quarantine correlation, rejection acknowledgement and retry rules, and Cases reconciliation and cancel/decline semantics. |
| Verified or flagged items have different reopen expectations in the baseline and Web. | Approve authority, claimant handling, reason, route and visibility with Identity and Web. |
| Draft settings may differ from consumers' operational needs. | Confirm the draft 168-hour replay window, 15-minute cursor lifetime, page limits, claim expiry policy and integration retention. |

## 15. Explicit supervisor approval checklist

All items are pending. Record an approver, date and decision for each item, including any required revisions or owner sign-offs. Gate 0 closes once the prerequisites for starting development are recorded and agreed. Freeze each slice's external contracts before implementing that integration.

- [ ] Approve the dedicated polyrepo Review service and confirm repository and maintainer ownership.
- [ ] Approve the departures from Baseline v3.8 for service topology, PostgreSQL and Review-owned messaging.
- [ ] Ratify the requested stack and confirm dependency pins, database ownership, provisioning, roles and migration permissions.
- [ ] Approve the correction lifecycle, claimant policy and Capture application authority, with Web and Capture alignment.
- [ ] Approve P0 delivery slices, baseline reopen handling and the P1 exclusions.
- [ ] Confirm Identity, Capture, Cases and Analytics boundary owners and contract sign-off responsibilities.
- [ ] Approve contract publication, versioning and freeze requirements, and assign owners to the remaining API and event decisions.
- [ ] Approve the testing and readiness criteria, transport and recovery ownership, and the resolution plan for remaining risks.
- [ ] Record the Gate 0 decision and authorization to start implementation.
