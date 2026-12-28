# Supervisor Review integration contracts

These Review-owned TypeScript interfaces prepare the Identity and Capture boundaries. Producer contracts and Gate 0 approval are pending. The local evidence is recorded in the [Review architecture](review-architecture.md), [implementation plan](review-implementation-plan.md), [supervisor checklist](review-supervisor-approval.md), [contract drafts](../packages/contracts/review/design.md), and [synthetic seed](../packages/fixtures/seed/review.json). The sibling Web repository's pending contract register and synthetic organisation and Capture seeds informed the review of proposed scope and revision shapes.

## Identity

[`ReviewIdentityPort.authorize`](../src/review/application/review-identity-port.ts) takes a trusted authenticated actor, operation, required permission and the exact resource (Review ID, observation ID, estate and division). An `allowed` decision supplies the stable actor ID, current grants and current estate/division pairs. The decision applies to that request only. Other outcomes distinguish invalid actor, expired authentication, revocation, permission denial, scope denial, resource denial and dependency unavailability.

The caller establishes authenticated context at an approved boundary. Identity retains ownership of authentication, permission grants, scope assignments and revocation. A later integration must stop when authentication is invalid, expired or revoked, and evaluate current permissions and scope before a protected operation. Old actor grants cannot override a current denial. When current authorization cannot be established, fail closed. The trusted actor shape carries no token material. The mechanism that associates an authenticated context with freshness or revocation checks needs Identity approval.

## Capture

[`ReviewCapturePort.readForReview`](../src/review/application/review-capture-port.ts) takes the trusted actor, observation ID and estate/division pair. The successful result contains the scoped observation ID, current submitted revision reference, effective revision reference and any Capture-reported correction reference and status. Each revision reference contains its observation ID, revision ID, revision number and reported status. The effective reference is an input to later reconciliation with Review's effective pointer. The port does not select or advance that pointer.

Results represent unknown observations, missing or stale revision data, invalid correction references, scope denial, inconsistent references and dependency unavailability. Revision and correction statuses are open strings until the owners agree on a vocabulary. Capture owns observations, images and immutable revision records. Review owns its workflow, correction state, effective revision pointer and audit history. The contract exchanges references and metadata only. Service delegation, data retrieval and response mapping remain pending.

Both ports sit in the Review application layer. Task 08 wires the existing command authorization port and the Capture read port into PostgreSQL-backed Review commands. The production providers fail closed pending producer agreements. See the [database foundation](review-database-foundation.md#task-08-application-wiring).

## Synthetic adapters

- `SyntheticReviewIdentity` takes a per-request resolver for the current test scenario. It verifies actor identity against the fixture, requires the named permission and exact estate/division pair, and can return explicit resource denial, expired or revoked authentication, or unavailability. Scenario ordering is local test behavior. The resolver stands in for the approved resource policy and performs no token validation.
- `SyntheticReviewCapture` takes fixture results keyed by observation ID. It detects duplicate fixture keys, validates that successful observation and revision references correspond, and checks scope equality. Missing, stale or superseded revisions, invalid correction references and service outages are scripted results. The double performs no producer lifecycle or access-policy evaluation. Two different submitted and effective revision references can coexist in a successful fixture.

## Confirmed baseline behavior

The repository assessments record the following baseline requirements. They remain subject to the supervisor and integration-owner approval process.

- Evaluate estate and division as a pair and require current resource access. Verify and flag use `review.decision.write_scoped`. Denied or unavailable authorization blocks Review writes.
- Record decisions against the effective Capture revision. A submitted correction revision can differ from the effective revision. In the baseline correction lifecycle, only a matching `RevisionApplied` following approval advances Review's effective pointer. Rejection or cancellation retains the earlier revision.
- Treat cross-service IDs as opaque and keep source writes with the owning service.

## Decisions requiring approval

| Owner                    | Decision                                                                                                                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Identity and Review      | Trusted context and service delegation, token validation, lifetime and clock skew, revocation lookup, scope or grant versioning and invalidation, cache and in-flight freshness guarantees, and failure precedence.                                                |
| Identity, Review and Web | Resource-scope mapping, claim permission and role grants, claimant-only decisions, claimant continuity, recovery and reopen, and whether public responses distinguish missing resources from denials.                                                              |
| Capture and Review       | Observation and revision read contract, status vocabularies, meaning of current submission, lookup of the effective reference, stale or superseded detection, missing or duplicate data handling, and atomic binding of the effective revision to verify and flag. |
| Capture, Review and Web  | Correction correlation across observation, base and submitted or applied revisions, producer authority and timing, and reconciliation of the baseline workflow with the Web proposal.                                                                              |
| Integration owners       | Contract publication and versions, producer-approved fixtures, authentication and transport, timeout and retry behavior and public error mappings.                                                                                                                 |

## Verification

The synthetic contract suite passed 22 tests. It covers valid and invalid actors, current grants and removed grants, missing and mismatched scope pairs, resource denial, expiry, revocation, unavailable dependencies, unknown observations, missing and stale revision outcomes, invalid correction reference outcomes, and duplicate or inconsistent resource references. It verifies the distinct submitted and effective references without deriving either from status or revision number. Producer conformance remains pending.

Full Jest passed 92 tests across four suites. The starter end-to-end test passed. TypeScript build, lint, formatting and `git diff --check` passed.
