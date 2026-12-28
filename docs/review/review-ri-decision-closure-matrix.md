# Review RI decision closure matrix

Task 12.9 expands the historical [owner decision register](../contracts/review-integration-owner-decision-register.md). Record signatures and concurrence in the existing [approval record](../contracts/review-integration-approval-record.md). Use the [scenario catalogue](review-executable-contract-acceptance.md) and [evidence index](review-integration-evidence-traceability.md) for verification. All 13 decisions remain pending. An owner response can be recorded as `APPROVED_WITH_EVIDENCE` with explicit signed terms or `REJECTED` with the recorded disposition. Track implementation separately as `BLOCKED_EXTERNAL_IMPLEMENTATION` where required writers are missing or `VERIFIED_IMPLEMENTATION` once the applicable implementation evidence passes.

## RI-01

**Original decision statement**

Which credential profile, issuer, audience, expiry and clock rules, session binding and Capture delegation should the contract accept?

**Owner and concurrence** — Identity owner with Capture and Review.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Resolve trusted principal and operation/resource-bound delegation with freshness and explicit issuer, audience and expiry.

**Documented alternatives** — **Recommend** an opaque Identity-resolved server handle plus an operation, resource and scope-bound delegation reference. Identity resolves freshness and Capture verifies binding. A validated server principal with a scoped delegated assertion reduces resolution calls but needs explicit proof validation, expiry and invalidation rules.

**Implementation evidence** — Guard and fail-closed HTTP tests See Authenticated guard and Identity adapter; HTTP evidence in the traceability evidence index.

**Missing evidence and closure** — Real credential, session and delegation validation. Live principals unavailable. Provide a signed versioned term with concurrence and an evidence bundle for ID:1,3,4,9,10 from the catalogue.

**Approval** — PENDING_OWNER_DECISION. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: Yes. Corrections: Yes. Gates 2,3,5,6,7.

## RI-02

**Original decision statement**

Which grants authorize claim, verify, flag, queue, detail/history, correction and reopen, who may act after claim, and which source owns the exact estate/division mapping and transfer policy?

**Owner and concurrence** — Identity owner with Review and Supervisor.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Authorize each action for the exact estate/division pair, worker and claimant under the signed override/transfer policy.

**Documented alternatives** — **Recommend** retain `review.decision.write_scoped` for verify/flag initially, use explicit claim/read/correction grants, require the claimant for ordinary decisions, and define any override separately with audit. Identity owns grants and the exact-pair policy. Capture and Review must reconcile resource transfers through agreed ownership and versioning. Separate verify/flag grants allow finer policy with more rollout work. Shared scoped decisions ease handoffs but need explicit claimant and override rules.

**Implementation evidence** — Fixture scope and denial cases See Identity adapter and synthetic port tests in the traceability evidence index.

**Missing evidence and closure** — Actual permission, worker, claimant, override and transfer policy. Production action authority unavailable. Provide a signed versioned term with concurrence and an evidence bundle for ID:1,2,5,6,7,8,11 from the catalogue.

**Approval** — PENDING_OWNER_DECISION. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: Yes. Corrections: Yes. Gates 2,3,5,6,7.

## RI-03

**Original decision statement**

How will authorization, actor scope, Capture eligibility and both effective pointers serialize against Review commit, with what deadline and retry policy?

**Owner and concurrence** — Review owner with Identity, Capture and project lead.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Hold producer facts through commit under Identity → Capture → Review, with approved bounded retries and fresh proofs per attempt.

**Documented alternatives** — **Recommend** one PostgreSQL transaction with producer-owned fences and a Review row lock. Requires proof of shared database placement and complete mutation coverage. Conditional operations or version checks are safe when participating in that same boundary with enforced conflict rules. Durable reservations require explicit blocking, expiry and recovery semantics. See the [ordering analysis](../contracts/review-decision-commit-ordering-analysis.md).

**Implementation evidence** — Actual Review contention and replay, synthetic producer fences See Workflow store, actual Review contention and synthetic protocol in the traceability evidence index.

**Missing evidence and closure** — Actual writer coverage, shared serialization and production failure budgets. Commit authority unproven. Provide a signed versioned term with concurrence and an evidence bundle for TXN:1-13 ID:4-8 CAP:4-7 from the catalogue.

**Approval** — PENDING_APPROVAL. Historical status is Pending / none. Feasibility evidence outstanding. Implementation verification is tracked separately.

**Activation impact** — Decisions: Yes. Corrections: Yes. Gates 3,4,5,7.

## RI-04

**Original decision statement**

What precedence and public response apply to absent resources, denied mutations or reads, stale authority and producer or persistence outages?

**Owner and concurrence** — Review owner with Identity, Capture and Web.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Fail closed with predictable precedence and sanitized stable public errors.

**Documented alternatives** — **Recommend** initial invalid authentication 401, authenticated mutation denial 403, masked detail denial 404, generic Capture conflict 409 after authorization, and dependency-specific 503 when proof is unavailable. An absent mutation target currently returns 404 after the coarse permission precheck. Approve that disclosure explicitly or use uniform masking for missing and denied targets. Uniform masking reduces existence disclosure and changes Web error handling.

**Implementation evidence** — Sanitized current HTTP mappings See HTTP controller and recorded HTTP boundary evidence in the traceability evidence index.

**Missing evidence and closure** — Approved precedence, disclosure and outage behavior with real providers. Public contract provisional. Provide a signed versioned term with concurrence and an evidence bundle for ID:2,3,9,10 CAP:7,10,11 TXN:7,8 from the catalogue.

**Approval** — PENDING_APPROVAL. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: Yes. Corrections: Yes. Gates 2,5,7.

## RI-05

**Original decision statement**

What proof fields, storage, visibility, retention and diagnostic rules apply to successful and denied attempts?

**Owner and concurrence** — Review owner with Identity and Capture.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Link authorized producer proof versions and local audit atomically and control readers, retention and diagnostics.

**Documented alternatives** — **Recommend** versioned proof references appended atomically with the transition and restricted, correlated diagnostics for denials and outages. Approve retention and readers before storage design. A durable linked record can isolate access and retention if created atomically, with added integrity and lookup requirements. Store actor, scope, action, correlation, producer IDs and policy/authority/observation versions and check times. Exclude credentials, context handles and grant lists.

**Implementation evidence** — Atomic local audit and restricted runtime grants See Workflow store and migration evidence in the traceability evidence index.

**Missing evidence and closure** — Producer proof schema, authorized access, retention and diagnostics. Audit acceptance open. Provide a signed versioned term with concurrence and an evidence bundle for AUD:1-3 TXN:13 from the catalogue.

**Approval** — PENDING_APPROVAL. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: Yes. Corrections: Yes. Gates 1,6,7.

## RI-06

**Original decision statement**

What are the revision ID namespace, numbering and lineage rules, status vocabulary and effective, superseded, withdrawn and eligible semantics?

**Owner and concurrence** — Capture owner with Review.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Bind the reviewed revision to the authoritative observation, lineage and eligibility at decision commit.

**Documented alternatives** — **Recommend** typed eligibility and closed revision statuses with immutable observation-bound IDs and monotonic per-observation revision numbers. A candidate may coexist with the base until the approved supersession trigger. A versioned projection permits more producer vocabulary but needs explicit compatibility, authoritative freshness and equivalent lineage checks.

**Implementation evidence** — Review pointer checks and synthetic supersession See Capture port, use cases and synthetic protocol in the traceability evidence index.

**Missing evidence and closure** — Authoritative lineage, eligibility and status policy plus real writer runs. Capture proofs unavailable. Provide a signed versioned term with concurrence and an evidence bundle for CAP:1-7,11 from the catalogue.

**Approval** — PENDING_OWNER_DECISION. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: Yes. Corrections: Yes. Gates 4,7.

## RI-07

**Original decision statement**

How will Capture validate delegated scope, handle ownership or scope transfers and expose evidence metadata and media access?

**Owner and concurrence** — Capture owner with Identity and Review.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Authorize revision-scoped evidence, prevent cross-observation disclosure and serialize scope or evidence changes.

**Documented alternatives** — **Recommend** a scoped delegation reference under RI-01, opaque owner/evidence references, separate short-lived authorized media access, and invalidation of affected proofs on transfer. Direct Identity decision lookup centralizes validation but needs a lookup and lifetime contract. Either requires the transfer fence and reconciliation policy from RI-02 and RI-03.

**Implementation evidence** — Fixture scope and current Capture port See Capture port and synthetic port tests in the traceability evidence index.

**Missing evidence and closure** — Real delegation, transfers and revision-bound evidence access. Scoped evidence integration unavailable. Provide a signed versioned term with concurrence and an evidence bundle for CAP:8,9 ID:5 from the catalogue.

**Approval** — PENDING_OWNER_DECISION. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: Yes. Corrections: Yes. Gates 4,7.

## RI-08

**Original decision statement**

How will clients bind the displayed revision and retry a decision, and how will fingerprints and receipts remain compatible and available?

**Owner and concurrence** — Review owner with Web and Capture.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Bind displayed revision and expected Review version to a versioned fingerprint and disclose the original receipt only after current authorization.

**Documented alternatives** — **Recommend** explicit displayed revision ID plus expected Review version and mandatory replay key for integrated decisions. Version the fingerprint, include displayed revision, and approve legacy receipt compatibility and retention before rollout. A bound view token can carry the same intent but adds issuance, expiry and compatibility rules. Keep current authorization before receipt disclosure and return the original receipt for an authorized exact retry.

**Implementation evidence** — Durable local receipt and HTTP replay outcomes See Repository, store and HTTP and actual Review replay evidence in the traceability evidence index.

**Missing evidence and closure** — Displayed revision binding, fingerprint compatibility and retention. Client retries remain provisional. Provide a signed versioned term with concurrence and an evidence bundle for CAP:2,12 ID:12 TXN:11,12 from the catalogue.

**Approval** — PENDING_APPROVAL. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: Yes. Corrections: Yes, where shared receipt policy applies. Gates 2,4,5,7.

## RI-09

**Original decision statement**

Which contract versions, conformance evidence, durable decision reference, lineage/freshness proof and delivery rules may downstream consumers rely on?

**Owner and concurrence** — Review owner with Capture, Identity, Supervisor/Assignment, Operations and project lead.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Expose a durable, versioned decision reference with lineage and approved consumer freshness and recovery semantics.

**Documented alternatives** — **Recommend** an owner-approved versioned contract and fixtures, stable Review transition ID with lineage/current-effective proof, and durable deduplicated delivery if notifications are required. A scoped read keyed by Review and transition version can avoid event delivery for pull consumers but still needs freshness semantics. Assignment owns completion and requires a qualifying verify/flag on each linked authoritative effective revision.

**Implementation evidence** — Persisted transition identity and proposed contracts See DTOs, schema, actual Review transitions and protocol scenario 10 in the traceability evidence index.

**Missing evidence and closure** — Approved consumer agreement, freshness and delivery/read recovery evidence. Scenario 10 remains UNVERIFIED. Provide a signed versioned term with concurrence and an evidence bundle for AUD:1,4,5 from the catalogue.

**Approval** — PENDING_APPROVAL. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: Yes. Corrections: Yes, where downstream contract is required. Gates 6,7.

## RI-10

**Original decision statement**

After correction rejection or cancellation, which Review state, base lock and production recovery path should apply?

**Owner and concurrence** — Review owner with Supervisor, Capture and Web.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Keep terminal base lock until explicitly superseded by an approved lifecycle; require authorized recovery and repeat rules.

**Documented alternatives** — **Recommend** retain the Task 07 terminal base lock and approve recovery through a distinct revision. A distinct blocked Review status makes the exit visible and requires state and client changes. Restoring `in_review` on the base restores processing and requires explicit reversal of Task 07. See the [lifecycle comparison](../contracts/review-correction-lifecycle-decision.md).

**Implementation evidence** — Local terminal lock and conflicting baseline See Review domain, workflow store, correction lifecycle comparison and HTTP lockout in the traceability evidence index.

**Missing evidence and closure** — Approved disposition, repeat request and recovery matrix. Terminal flow unavailable. Provide a signed versioned term with concurrence and an evidence bundle for COR:1-4 from the catalogue.

**Approval** — PENDING_APPROVAL. Historical status is Pending / none. Review signature requested. Implementation verification is tracked separately.

**Activation impact** — Decisions: No for approved decisions-only scope. Corrections: Yes. Gates 7.

## RI-11

**Original decision statement**

What promotes an approved candidate, and does the claimant remain or must the corrected item be reclaimed?

**Owner and concurrence** — Review owner with Capture and Web.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Promote only after the approved matching application trigger and apply explicit claimant and queue rules.

**Documented alternatives** — **Recommend** matching Capture application after approval and claimant continuity. Requeue/reclaim adds queue visibility, claim reset and a fresh claim, with explicit corrected-revision promotion before a decision.

**Implementation evidence** — Local application primitives and Web comparison See Workflow store and lifecycle comparison in the traceability evidence index.

**Missing evidence and closure** — Approved promotion and claimant/requeue behavior plus producer confirmation. Live resumption unavailable. Provide a signed versioned term with concurrence and an evidence bundle for COR:5 from the catalogue.

**Approval** — PENDING_APPROVAL. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: No for approved decisions-only scope. Corrections: Yes. Gates 7.

## RI-12

**Original decision statement**

When does Capture route Version 2 to Operations, who acknowledges it, and who recovers routing errors or approved-but-unapplied timeouts?

**Owner and concurrence** — Capture owner with Operations and Review.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Correlate Version 2 dispatch and durable acknowledgement with Operations validation and recovery ownership.

**Documented alternatives** — **Recommend** route the accepted correction candidate for Operations validation with durable acknowledgement. Capture owns dispatch recovery and Operations owns validation disposition. Routing only after approved application defers Operations visibility and requires another approved validation path if Operations must precede application. Agree timeout and escalation ownership.

**Implementation evidence** — Routing alternatives documented See Capture contract and lifecycle comparison in the traceability evidence index.

**Missing evidence and closure** — Owner-approved actual dispatch, acknowledgement, validation and recovery. Operations handoff unavailable. Provide a signed versioned term with concurrence and an evidence bundle for COR:6 from the catalogue.

**Approval** — PENDING_OWNER_DECISION. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: No for approved decisions-only scope. Corrections: Yes. Gates 7.

## RI-13

**Original decision statement**

What authority, correlation, version checks, event ordering and replay window govern correction submission, approval, application, rejection and cancellation?

**Owner and concurrence** — Review owner with Capture, Identity and Operations.

**Answer to record** — Select or amend the documented option and answer every element of the original question. Bind every lifecycle handoff to authority, scope, observation, correction, revisions and expected versions with durable replay rules.

**Documented alternatives** — **Recommend** versioned immutable event IDs and durable deduplication, with exact review, observation, scope, correction, base, candidate/applied revision and expected-version binding. Require applied ID to equal the approved candidate unless an explicit lineage rule is approved. Defer or reject early events without promotion and agree recovery and replay retention. A typed application handoff can reduce asynchronous ordering cases but needs equivalent authority, deduplication and failure recovery.

**Implementation evidence** — Local correction correlation and documented alternatives See Workflow store, schema and lifecycle comparison in the traceability evidence index.

**Missing evidence and closure** — Real correlated authority, ordering, audit/replay and recovery evidence. Producer handoffs unavailable. Provide a signed versioned term with concurrence and an evidence bundle for COR:2,3,5-7 AUD:3 from the catalogue.

**Approval** — PENDING_APPROVAL. Historical status is Pending / none. Implementation verification is tracked separately.

**Activation impact** — Decisions: No for approved decisions-only scope. Corrections: Yes. Gates 7.
