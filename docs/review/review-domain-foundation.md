# Supervisor Review domain foundation

The Review aggregate lives in `src/review/domain`. The application layer will coordinate authorized commands, the infrastructure layer will implement adapters, and the presentation layer will expose approved entry points. Task 01 delivers the domain layer.

A new review starts at version 1 in `submitted`, following the synthetic contract fixture. Each successful transition increments its version and records an immutable in-memory audit entry. Reopen records the actor ID, reason, timestamp, previous and resulting status, and new version. These are internal audit fields. The reopen permission, claimant handling, reason policy and wire contract still require approval.

The correction completion operations represent confirmed lifecycle outcomes. Rejection and cancellation keep the base Review in `correction_requested` and prevent further processing. The caller must establish that a rejection follows resubmission or that a cancellation occurs before resubmission. Correlation and separately submitted revisions require producer contracts. The aggregate checks the current review state, expected version, and source metadata. The event ID is an audit reference.

Stable actor IDs identify who made a decision. Claimant-only authorization, claimant retention on reopen or correction completion, identity scope and permission grants remain subject to approval. Persistence will need a conditional write on the expected version and atomic storage of the resulting review and audit record.

Claim, verify and flag use PostgreSQL in the NestJS application. Isolated unit tests use the in-memory adapter. See the [database foundation](review-database-foundation.md#task-08-application-wiring) for authorization, revision binding and transaction behavior.
