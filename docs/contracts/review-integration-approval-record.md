# Review integration approval record

All 13 live integration decisions are pending explicit approval. The owner register, ordering analysis, Identity and Capture contracts, correction lifecycle decision and acceptance fixtures provide proposals and local implementation context. Task 07 covers local persistence and the terminal correction base lock and leaves the live producer contracts pending.

## Required signatories

| Role             | Individual identity | Responsibility                                                                              |
| ---------------- | ------------------- | ------------------------------------------------------------------------------------------- |
| Project lead     | Not supplied        | Identify individual signers and concurrence delegates and sign RI-03 and RI-09 concurrence. |
| Identity owner   | Not supplied        | Lead RI-01 and RI-02 and sign applicable concurrence.                                       |
| Capture owner    | Not supplied        | Lead RI-06, RI-07 and RI-12 and sign applicable concurrence.                                |
| Review owner     | Not supplied        | Lead RI-03 through RI-05, RI-08 through RI-11 and RI-13 and sign applicable concurrence.    |
| Operations owner | Not supplied        | Sign concurrence for RI-09, RI-12 and RI-13.                                                |

The project lead must supply the individual names for these roles and identify Web, Supervisor and Supervisor/Assignment concurrence signers where listed. Record each signer's name and role, explicit approval or rejection, date and durable evidence reference for the selected terms and exact contract version or commit. Use the same fields for concurrence.

RI-01, RI-02, RI-04, RI-06, RI-07, RI-08, RI-10 and RI-11 are ready for owner consideration. RI-03, RI-05, RI-09, RI-12 and RI-13 have prerequisites for final approval. Record the Review owner's explicit choices on all five lifecycle fields before closing RI-10 and RI-11.

[Owner decision register](review-integration-owner-decision-register.md) · [PostgreSQL conformance plan](review-postgres-conformance-plan.md) · [Correction lifecycle decision](review-correction-lifecycle-decision.md)

## RI-01

Which credential profile, issuer, audience, expiry and clock rules, session binding and Capture delegation should the contract accept?

- **Responsible owner and concurrence** — Identity owner with Capture and Review
- **Proposed resolution** — Accept an opaque Identity-resolved server handle and an operation, resource and scope-bound delegation reference. Identity resolves freshness and Capture verifies binding.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — Capture and Review concurrence on credential, freshness and delegation terms.

## RI-02

Which grants authorize claim, verify, flag, queue, detail/history, correction and reopen, who may act after claim, and which source owns the exact estate/division mapping and transfer policy?

- **Responsible owner and concurrence** — Identity owner with Review and Supervisor
- **Proposed resolution** — Use scoped verify and flag authority, explicit claim, read and correction grants and claimant-only ordinary decisions. Define audited overrides separately. Identity owns grants and the exact-pair scope policy.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — Review and Supervisor concurrence on grants, exact scope, transfers and claimant rules. Coordinate with RI-07.

## RI-03

How will authorization, actor scope, Capture eligibility and both effective pointers serialize against Review commit, with what deadline and retry policy?

- **Responsible owner and concurrence** — Review owner with Identity, Capture and project lead
- **Proposed resolution** — Use a shared PostgreSQL transaction with producer-owned fences, a Review row lock and bounded whole-transaction retries.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — Shared database and transaction feasibility, complete writer coverage, agreed retry and deadline parameters, and PostgreSQL conformance evidence. Uses RI-01, RI-02, RI-06 and RI-07.

## RI-04

What precedence and public response apply to absent resources, denied mutations or reads, stale authority and producer or persistence outages?

- **Responsible owner and concurrence** — Review owner with Identity, Capture and Web
- **Proposed resolution** — Use 401 for invalid authentication, 403 for authenticated mutation denial, 404 for masked detail denials and absent mutation targets after coarse authorization, 409 for Capture conflicts after authorization and 503 for unavailable dependency proofs. Obtain explicit agreement on existence disclosure.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — Identity, Capture and Web concurrence on error precedence and masking.

## RI-05

What proof fields, storage, visibility, retention and diagnostic rules apply to successful and denied attempts?

- **Responsible owner and concurrence** — Review owner with Identity and Capture
- **Proposed resolution** — Persist versioned proof references atomically with the transition and restrict correlated diagnostics for denials and outages. Record actor, scope, action, correlation, producer IDs, versions and check times. Exclude credentials, context handles and grant lists.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — Agreement on proof schema, reader access, retention and diagnostics. Atomic persistence depends on RI-03.

## RI-06

What are the revision ID namespace, numbering and lineage rules, status vocabulary and effective, superseded, withdrawn and eligible semantics?

- **Responsible owner and concurrence** — Capture owner with Review
- **Proposed resolution** — Use immutable observation-bound IDs, monotonic per-observation numbering, closed statuses and typed eligibility. Allow a candidate to coexist with the base until approved supersession.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — Review concurrence on lineage, status and eligibility semantics.

## RI-07

How will Capture validate delegated scope, handle ownership or scope transfers and expose evidence metadata and media access?

- **Responsible owner and concurrence** — Capture owner with Identity and Review
- **Proposed resolution** — Validate scope-bound delegation in Capture. Use opaque owner and evidence references, separate short-lived media access and proof invalidation on transfer.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — RI-01 delegation and RI-02 transfer policy. Live enforcement depends on RI-03.

## RI-08

How will clients bind the displayed revision and retry a decision, and how will fingerprints and receipts remain compatible and available?

- **Responsible owner and concurrence** — Review owner with Web and Capture
- **Proposed resolution** — Require displayed revision ID, expected Review version and a replay key. Version the fingerprint and agree legacy receipt compatibility and retention. Recheck current disclosure authority for exact replay.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — Web and Capture concurrence on request and receipt compatibility. Coordinate displayed revision semantics with RI-06.

## RI-09

Which contract versions, conformance evidence, durable decision reference, lineage/freshness proof and delivery rules may downstream consumers rely on?

- **Responsible owner and concurrence** — Review owner with Capture, Identity, Supervisor/Assignment, Operations and project lead
- **Proposed resolution** — Publish owner-approved versioned contracts and fixtures. Use a stable transition ID and lineage and effective revision proof. Use durable deduplicated delivery if notifications are required.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — RI-03 conformance, RI-05 audit terms, and agreement on downstream freshness, publication and delivery obligations.

## RI-10

After correction rejection or cancellation, which Review state, base lock and production recovery path should apply?

- **Responsible owner and concurrence** — Review owner with Supervisor, Capture and Web
- **Proposed resolution** — Preserve the terminal base lock, Review state and base pointer after rejection and after cancellation. Authorize recovery through a distinct revision.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — Explicit Review owner decision on rejection and cancellation separately, including resulting Review state, base lock, effective pointer, and distinct recovery revision and path.

## RI-11

What promotes an approved candidate, and does the claimant remain or must the corrected item be reclaimed?

- **Responsible owner and concurrence** — Review owner with Capture and Web
- **Proposed resolution** — Promote on matching Capture application following approval and retain the claimant.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — Explicit Review owner decision on promotion trigger and claimant retention or fresh claim. Align the transition matrix with RI-10.

## RI-12

When does Capture route Version 2 to Operations, who acknowledges it, and who recovers routing errors or approved-but-unapplied timeouts?

- **Responsible owner and concurrence** — Capture owner with Operations and Review
- **Proposed resolution** — Route the accepted correction candidate to Operations with durable acknowledgement. Capture owns dispatch recovery and Operations owns validation disposition. Agree timeout and escalation ownership.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — RI-10 and RI-11, plus Operations agreement on routing, acknowledgement, timeouts and recovery.

## RI-13

What authority, correlation, version checks, event ordering and replay window govern correction submission, approval, application, rejection and cancellation?

- **Responsible owner and concurrence** — Review owner with Capture, Identity and Operations
- **Proposed resolution** — Use versioned immutable event IDs and durable deduplication, binding review, observation, scope, correction, base, candidate/applied revision and expected versions. Require application of the approved candidate unless owners approve a lineage rule. Defer or reject early events without promotion.
- **Approval or rejection** — Pending
- **Signatory identity** — Not supplied
- **Approval date** — Not recorded
- **Evidence reference** — None recorded
- **Dependencies** — RI-10 through RI-12, plus agreement on authority, correlation, ordering, replay retention and recovery.
