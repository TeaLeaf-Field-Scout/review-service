# Supervisor Review schema proposal

## Task 07 implementation

The approved core tables are represented in `src/review/infrastructure/database/schema` and the initial migration under `drizzle/review`. The two quarantine tables remain pending slice and Capture approval.

Both rejection and cancellation preserve the locked base revision and leave the Review in `correction_requested`. The separate correction row records the terminal outcome. Independent local version counters track Review and correction changes. The transaction store preserves the candidate after resubmission and advances the effective pointer only on a validated application of the matching candidate. Capture must enforce the original revision lock within its own service and confirm correlation and event semantics before live integration. Operations routing remains pending.

PostgreSQL row checks cover local vocabularies, correction field presence, positive versions, revision distinctions and exact evaluated revision binding. An internal transaction store enforces cross-row version progression, state and scope comparison, correction ownership, and permanent lock lookup. It serializes writes on the Review row, records state and history atomically, and uses immutable history to resolve replay. Its callers must establish authorization, canonical request hashes and external revision facts and reauthorize receipt disclosure. Runtime grants protect history and immutable columns. Cross-row guarantees require workflow writes through the store. The existing prototype application and its synthetic repository remain independent of this persistence foundation.

Decision requested for PostgreSQL 17 and Drizzle ORM on `feat/review-domain-foundation`. The proposal uses the implementation baseline v3.8 (§§2–4, 6, 11 and 14), Web UI module design v1.0 (Review screens and acceptance criteria), and the repository's [domain](review-domain-foundation.md), [application](review-application-layer.md), [integration contracts](review-integration-contracts.md), [readiness assessment](review-integration-readiness.md), [database foundation](review-database-foundation.md) and [approval register](review-contract-approval-register.md). Baseline v3.8 is labeled proposed. No formal sign-off is inferred from either PDF.

## Scope and ownership

The first Review schema covers the review queue, transition history and corrections. Baseline §4.1 explicitly places quarantine decisions in P0, so this proposal includes their schema for the quarantine slice, with implementation contingent on slice and contract approval. Expert referral and case linkage are also P0 overall and need their own later schema decision. P1 features are excluded. Capture owns observations, revisions, evidence and quarantine intake. Identity owns actors, grants and estates/divisions. All their identifiers below are opaque references, with no cross-service foreign keys or writes. Review owns its local scope and revision references, workflow and audit records.

```mermaid
erDiagram
    REVIEWS ||--o{ REVIEW_TRANSITIONS : records
    REVIEWS ||--o{ CORRECTION_REQUESTS : receives
    CORRECTION_REQUESTS o|--|{ REVIEW_TRANSITIONS : affects
    QUARANTINE_DECISIONS ||--|{ QUARANTINE_DECISION_TRANSITIONS : records
```

The diagram shows local relationships. A Capture quarantine decision can precede observation creation, so it has no required Review relationship. An acknowledgement may carry the created observation's external reference.

## Common storage conventions

Use schema `review`, snake_case identifiers, locally generated UUID keys, `text` for opaque external references and named checks for Review state values. All columns are required unless marked nullable. Required and present optional references must be nonblank, without rewriting producer IDs. Versions and supplied revision numbers are positive `integer` values. Timestamps are `timestamptz`, with database-recorded creation and transition time. Mutable rows set `updated_at` on each successful write, with `updated_at >= created_at`. Audit rows have only `created_at`. Local foreign keys restrict deletion and key updates. Runtime privileges prohibit audit mutation and workflow deletion. Indexed queue reads use exact authorized estate/division pairs with stable keyset pagination.

### `reviews`

Review's current workflow and effective Capture reference.

| Columns                    | PostgreSQL type | Meaning and mutability                                                                        |
| -------------------------- | --------------- | --------------------------------------------------------------------------------------------- |
| `id`                       | uuid            | Immutable primary key                                                                         |
| `observation_id`           | text            | Immutable Capture reference, unique under the proposed one-review-per-observation rule        |
| `estate_id`, `division_id` | text            | Scope references, changed only through an approved versioned and audited scope reconciliation |
| `status`                   | text            | Mutable. Check submitted, in_review, verified, flagged or correction_requested                |
| `version`                  | integer         | Mutable, starts at 1 and advances by one per committed workflow or correction change          |
| `claimant_actor_id`        | text, nullable  | Mutable per approved claimant policy. Null means unclaimed                                    |
| `effective_revision_id`    | text            | Mutable only on an approved workflow transition. Exact Capture revision for this observation  |
| `created_at`, `updated_at` | timestamptz     | Creation immutable, update time mutable                                                       |

Queue index on `(estate_id, division_id, status, created_at DESC, id DESC)`. Primary and unique indexes serve detail and observation lookup. Initial insertion requires validated scope and revision, sets submitted and unclaimed, and uses an initial audit entry at version 1 as a proposed persistence convention. Subsequent transitions enforce the domain's state rules in the repository transaction.

### `review_transitions`

Immutable Review ledger for creation, claims, decisions, reopen and correction changes, including changes that leave the Review status unchanged.

| Columns                                          | PostgreSQL type         | Meaning                                                                                                                                          |
| ------------------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `review_id`, `review_version`                    | uuid, integer           | Composite primary key and Review FK on `review_id`. Version is the committed version                                                             |
| `action`, `to_status`                            | text                    | Named checks for the approved actions and Review statuses                                                                                        |
| `from_status`, `reason`                          | text, nullable          | Null previous status only on creation. Require nonblank reason for flag, reopen, correction request and rejection, subject to final policy       |
| `actor_id`, `producer_event_id`                  | text, nullable          | Exactly one author source. Actor commands or a trusted producer event. Producer event ID equals replay key for events                            |
| `source_namespace`, `replay_key`                 | text                    | Trusted actor or producer namespace and command or event key                                                                                     |
| `request_hash`                                   | bytea                   | Check 32 bytes for proposed SHA-256 canonical input digest                                                                                       |
| `estate_id`, `division_id`                       | text                    | Exact resource scope used by the transition                                                                                                      |
| `evaluated_revision_id`                          | text, nullable          | Required for verify and flag and when an action evaluates a Capture revision                                                                     |
| `previous_effective_revision_id`                 | text, nullable          | Null only on creation                                                                                                                            |
| `resulting_effective_revision_id`                | text                    | Effective pointer after commit                                                                                                                   |
| `resulting_claimant_actor_id`                    | text, nullable          | Claimant after commit                                                                                                                            |
| `correction_id`, `correction_version`            | uuid, integer, nullable | Both present on correction actions and absent otherwise. Composite FK `(review_id, correction_id)` ensures the correction belongs to this Review |
| `from_correction_status`, `to_correction_status` | text, nullable          | Checked against correction vocabulary. Prior value null on request. Result required for correction actions                                       |
| `submitted_revision_id`                          | text, nullable          | Capture candidate associated with the action, if any                                                                                             |
| `created_at`                                     | timestamptz             | Recorded transition time                                                                                                                         |

Unique `(review_id, source_namespace, replay_key)`. Partial unique `(correction_id, correction_version)` for correction history. Use the primary key for reverse version history. Verify and flag checks require evaluated, previous and resulting revision IDs to match. Proposed action set is creation, claim, verify, flag, reopen, correction request, resubmit, approve, apply, reject, cancel and scope reconciliation. Final action/status checks follow the approved transition matrix.

### `correction_requests`

Review's correction workflow, with the observation inherited through its required Review FK.

| Columns                                                       | PostgreSQL type | Meaning and mutability                                                          |
| ------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------- |
| `id`, `review_id`                                             | uuid            | Immutable PK and Review FK                                                      |
| `base_revision_id`, `requested_by_actor_id`, `request_reason` | text            | Immutable locked Capture revision, requesting actor and nonblank reason         |
| `status`                                                      | text            | Mutable. Check requested, resubmitted, approved, applied, rejected or cancelled |
| `version`                                                     | integer         | Mutable, starts at 1, advances once per correction transition                   |
| `submitted_revision_id`                                       | text, nullable  | Capture candidate, populated on accepted resubmission and retained thereafter   |
| `applied_revision_id`                                         | text, nullable  | Capture-confirmed applied revision, populated once                              |
| `created_at`, `updated_at`                                    | timestamptz     | Creation immutable, update time mutable                                         |

Unique `(review_id, id)` supports the composite audit FK. Partial unique index on `review_id` for requested, resubmitted and approved permits one active correction. History index on `(review_id, created_at DESC, id DESC)`. Partial queue index on `(status, updated_at, id)` for active corrections, joined to Review for authorized scope. Require submitted revision for resubmitted, approved, applied and rejected. Require it absent for requested and cancelled. Require applied revision only for applied. Submitted and applied must differ from the base. The baseline application path requires the applied ID to equal the submitted ID. Capture must confirm the revision identity and correlation before this rule is frozen. Request and candidate references are write-once through the repository. Decision actors and reasons live in history.

### `quarantine_decisions`

Review's decision and local acknowledgement state for a Capture quarantine item.

| Columns                                                 | PostgreSQL type | Meaning and mutability                                                                                                                   |
| ------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                                    | uuid            | Immutable PK                                                                                                                             |
| `quarantine_id`, `estate_id`, `division_id`, `actor_id` | text            | Immutable item, evaluated scope and deciding actor references                                                                            |
| `evaluated_capture_version`                             | integer         | Immutable positive expected Capture version                                                                                              |
| `decision`, `reason`, `evidence_hash`                   | text            | Immutable. Check release, reclassify or reject, with nonblank reason and evidence hash. Capture must approve hash encoding and algorithm |
| `target_division_id`                                    | text, nullable  | Immutable and required exactly for reclassify                                                                                            |
| `status`                                                | text            | Mutable local tracking. Proposed pending_capture, ingested, retryable_failure and rejected                                               |
| `ingested_observation_id`                               | text, nullable  | External Capture reference, set once and required exactly for ingested                                                                   |
| `version`                                               | integer         | Mutable positive Review decision version, starts at 1                                                                                    |
| `created_at`, `updated_at`                              | timestamptz     | Creation immutable, update time mutable                                                                                                  |

Propose unique `(quarantine_id, evaluated_capture_version)` for one logical decision per evaluated source version and partial unique `(quarantine_id)` for pending_capture. This depends on Capture advancing its version before any replacement decision. Index `(quarantine_id, created_at DESC, id DESC)` for decision history and `(estate_id, division_id, status, updated_at, id)` for scoped reconciliation. Capture remains authoritative for queue reads, ingestion and reject outcomes. Release and reclassify stay pending through Capture confirmation. Whether reject requires an explicit acknowledgement and which outcomes can trigger retry await Capture approval.

### `quarantine_decision_transitions`

Separate immutable ledger because a quarantine item may have no corresponding Review. Columns are `decision_id uuid` (local FK), `decision_version integer` (positive), `action text` (checked recorded, retry_requested, ingested, ingest_failed or rejection_confirmed, subject to the approved acknowledgement flow), `from_status text` (nullable only on recorded), `to_status text` (checked against the decision vocabulary), `actor_id text` and `producer_event_id text` (nullable, exactly one present), `reason text` (nullable, required for failed or manual retry), `ingested_observation_id text` (nullable, required for ingested), `source_namespace text`, `replay_key text`, `request_hash bytea` (32 bytes), and `created_at timestamptz`. Use `PRIMARY KEY (decision_id, decision_version)` for chronological history and unique `(decision_id, source_namespace, replay_key)` for acknowledgement and retry deduplication. Initial decision replay resolves the decision from the quarantine ID and evaluated Capture version before looking up the receipt. Producer event ID equals replay key for events. Stable decision details and scope come from the immutable parent fields.

## Correction versions and approval boundary

- **Version 1** is the Capture revision in Review's effective pointer when the correction is requested. The same transaction records it as the immutable correction base, changes the Review state and appends history. Review checks for a matching `(review_id, base_revision_id)` across all correction statuses before processing a revision, supported by a B-tree index on those columns. Every correction change advances the parent version, so a correction racing with a decision invalidates the decision's compare-and-swap. Capture must enforce the lock at its own write and processing entry points. The immutable base remains available for authorized history. Capture revision IDs and local Review/correction versions are independent.
- **Version 2** is a distinct Capture revision correlated to the same observation via `reviews.observation_id`, the Review correction ID and the base revision ID. The correction stores the validated candidate ID separately from its base and from the applied ID. Review records the candidate in history. Capture must confirm the same-observation relationship and source authority. The schema uses exact IDs and makes no arithmetic assumption about producer revision numbers. Version 2 is routed to Operations through an owner-approved handoff.
- Both PDFs preserve earlier revisions. Baseline §3.1 and the Web acceptance flow gate verification on matching `RevisionApplied` after approval. The earlier baseline returns rejection and cancellation to `in_review` with Version 1 still effective. Task 07 uses the revised requirement and keeps the Review in `correction_requested` after either outcome. The terminal correction status records the outcome and the base pointer remains available for history.
- Approve who routes Version 2, when the handoff occurs relative to resubmission, approval and application, what Operations does on rejection or cancellation, and whether `RevisionApplied` still controls pointer advancement and eligibility for Review. The proposal defines storage and correlation, with routing, acknowledgement and event contracts pending. The existing domain behavior is untouched.

## Commit and replay guarantees

1. Establish trusted actor or producer identity and validate the input, including expected Review version and correction or decision version where applicable. Resolve authoritative resource mapping and authorize the exact estate/division pair and operation with current grants and claimant policy. For verify and flag, require `review.decision.write_scoped`. For a replay, recheck permission to disclose the stored result.
2. Validate the requested action, reason, state and lock. Verify Capture observation, scope, evaluated/effective revision and freshness against the actor's evaluated revision. Validate base and candidate correlation, source authority and permitted event order on correction outcomes. For quarantine validate expected Capture version, evidence hash and scope, target scope where applicable, and acknowledgement identity and allowed order. Unavailable, stale, ambiguous or denied inputs prevent a new commit.
3. In one Drizzle transaction, guard the parent update by its expected version and the authorized scope and effective pointer or decision state. Guard child updates by their expected version and apply only the approved transition. Persist parent, child and corresponding history together. For verify/flag persist the exact validated Capture revision in `evaluated_revision_id`. A zero-row compare-and-swap, invalid event order, constraint violation or failed audit insert rolls back the whole transaction. Create parent and initial history together. Use a consistent lock order of Review before correction. All workflow writes must use this path. Row checks alone cannot enforce cross-row completeness.
4. For a committed command or event, the immutable audit row doubles as a receipt. Use a stable namespace plus a retained caller key or producer event ID, scoped to the persisted aggregate. Hash canonical operation, target, expected versions, evaluated reference and meaningful arguments. A match returns the stored transition outcome at its original version. A different digest under the same key is a conflict. Resolve creation by observation ID or quarantine ID plus evaluated version. Following a concurrent conflict or unknown commit result, reread the receipt under current disclosure policy. If absent, preserve the original expected version and revalidate before any retry. The ledger proposal assumes aggregate-scoped keys and retention for the supported replay window. Global keys, out-of-order event buffering and durable delivery require separate contract and storage decisions. A state/audit commit alone does not deliver outbound events.
5. The SQL guards cover Review-owned state only. Identity must approve current authorization and revocation semantics through commit. Capture must approve revision and quarantine version validation, including changes between read and commit. Define and test those guarantees before enabling mutations that depend on them. The current synthetic ports do not supply these guarantees.

## Database roles and implementation prerequisites

| Role            | Intended privileges                                                                                                                                                                                                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bootstrap/admin | Provision database, roles and the Review schema, grant connectivity, manage ownership and recovery. Keep admin credentials outside runtime and migration jobs.                                                                                                                                  |
| Migration       | Dedicated login with ownership or controlled owner-role membership for Review schema objects and migration metadata. Apply reviewed migrations under a serialized job. No superuser, database/role creation or access to other service databases.                                               |
| Runtime         | Separate login with database CONNECT and Review schema USAGE, table-specific SELECT/INSERT and UPDATE of permitted workflow columns only. Audit tables allow SELECT/INSERT. Deny DELETE, TRUNCATE, schema or temporary object creation, migration journal access and membership in owner roles. |

The local bootstrap provisions separate runtime and migration logins. Drizzle Kit generates SQL from the typed schema without database credentials. Migration SQL grants runtime access explicitly, and the database foundation documents deployment to disposable PostgreSQL, privilege verification, and the administrator provisioning needed for existing development storage. Capture correlation still depends on a producer contract. [Database foundation](review-database-foundation.md)
