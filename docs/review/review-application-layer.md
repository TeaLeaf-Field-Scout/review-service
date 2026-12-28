# Supervisor Review application layer

Task 02 adds claim, verify and flag commands under `src/review/application`. Each accepts a trusted authenticated principal and an expected review version. The command selects the domain action internally and returns the committed transition or a typed failure. A successful claim records the claimant's actor ID in the claim audit entry. Verify and flag require the baseline `review.decision.write_scoped` permission. The authorization port must establish current access to the review's estate/division pair for every operation and apply the approved policy for that operation. Denied or unavailable authorization prevents any write.

The repository returns a detached aggregate with its committed history. A single commit compares the persisted version and stores the next state with its audit record. The in-memory test adapter stages both in a detached aggregate and publishes it in one synchronous step. It supports failure injection at the state and audit write stages. This is a test adapter and has no runtime wiring.

## Pending decisions

- Approve claim authority and the proposed claim permission, Supervisor role grants, claimant-only decision rules, claimant recovery and continuity, and reopen authority, reason and contract.
- Approve Identity's resource-scope mapping, current estate/division checks, revocation and scope freshness, and the external missing-versus-denied response policy. The authorization port accommodates those decisions.
- Approve how Capture establishes the effective revision and how Review binds it atomically to verify and flag audit records. The Task 02 decision records contain the Task 01 audit fields.
- Approve replay keys, retention and response semantics, and the later database, API and messaging contracts under Gate 0.

## Pending correction boundary

An eventual correction handler must authenticate the source, correlate the review and observation to the active correction, validate the base and proposed/applied revision references, and establish the correction state and outcome before calling the domain. A matching application for an approved correction must commit the applied correction, new effective revision, review transition and audit together. Rejection requires a resubmitted correction and a reason. Cancellation requires a requested correction before resubmission. Both retain the existing revision. Validate version and guard duplicate, replayed and out-of-order outcomes. Task 02 exposes only claim, verify and flag, and the test repository accepts commits for those three actions.
