# Review read API decision package

Version **1.0.0** · Proposed for signature · Task 13.5

The terms below govern the proposed external v1 baseline. [Current local wire reference](../review-read-api-contract.md) supplies the action vocabulary and error table incorporated by READ-03 and READ-09. Attach a snapshot of those tables at the exact repository revision or immutable document hash to every approval that incorporates them. The proposal includes one deliberate public projection change under READ-03.

## READ-01 — Queue response contract

- **Document version** — 1.0.0
- **Decision statement** — Adopt the v1 queue envelope and exact scoped projection.
- **Proposed value** — Return HTTP 200 with required items and next_offset (integer or null). Each item has review_id (UUID), observation_id, estate_id, division_id, status (strings), version (positive integer) and created_at (UTC ISO 8601 with milliseconds). No counts or enrichments.
- **Alternatives considered** — Include a total or per-tab counts.
- **Security and data integrity** — Apply exact-pair authorization before pagination and expose stored references only within scope. Capture must confirm observation reference disclosure under READ-02.
- **Compatibility** — Current shape. Web must label created_at as Review creation time and treat page length as page length.
- **Required approver** — Review owner
- **Required concurrence** — Web
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-02 — Canonical UUID and bookmark migration

- **Document version** — 1.0.0
- **Decision statement** — Use Review UUID as the sole resource identifier and retire Observation ID bookmarks.
- **Proposed value** — Use queue review_id for detail and history and generate all new links from it. Retire known legacy Observation ID bookmarks by directing users to the scoped queue to select the item again. Unknown valid UUIDs follow masked lookup. No server resolver, dual-ID fallback or redirect based on an untrusted ID.
- **Alternatives considered** — Add separately authorized Observation ID lookup or accept both identifiers on one route.
- **Security and data integrity** — Keep resource identity unambiguous. Require Capture evidence on namespace, normalization, imports, transfer, reuse and reference disclosure.
- **Compatibility** — Existing UUID bookmarks keep working. Legacy Observation ID links require reselection. Web supplies migration and saved-link tests.
- **Required approver** — Review owner
- **Required concurrence** — Web and Capture
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-03 — History and audit disclosure

- **Document version** — 1.0.0
- **Decision statement** — Adopt version-based pagination and a minimized public audit projection.
- **Proposed value** — Return history and next_after_version in detail and history. History envelope includes review_id. Entries contain review_id, action, from_status (nullable), to_status, version and occurred_at, using the linked local action vocabulary. Ascending versions, exclusive after_version, default 0, up to 100 entries with lookahead. Omit actor_id, reason and event_id on both routes. Keep claimed_by nullable in detail subject to signed Identity attribution policy. Permit the same authorized audience for detail and its nested history and the history route.
- **Alternatives considered** — Publish the existing optional audit fields, or create a separately privileged audit view.
- **Security and data integrity** — Omission reduces actor, free-text and producer-reference disclosure. Require RI-05 signed readers, redaction, underlying retention and restricted audit access. Keep proof references internal.
- **Compatibility** — Changes the local optional projection. Web must verify absence on both routes before external v1 publication.
- **Required approver** — Review owner
- **Required concurrence** — Web, Identity and Capture
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-04 — Supported queue filters

- **Document version** — 1.0.0
- **Decision statement** — Restrict v1 queue filtering to one exact stored status.
- **Proposed value** — Allow omitted status or one of submitted, in_review, verified, flagged and correction_requested. Reject unknown keys including client scope, severity, date and cursor. Accept only status, limit and offset as queue keys.
- **Alternatives considered** — Support multi-status, severity, date or client-specified scope filters.
- **Security and data integrity** — Server authorization always intersects results before pagination. Fixture-only states do not represent stored transitions.
- **Compatibility** — Current allowlist. Web omits fixture-only states from request filters.
- **Required approver** — Review owner
- **Required concurrence** — Web
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-05 — Queue ordering

- **Document version** — 1.0.0
- **Decision statement** — Fix the v1 queue order as a total order.
- **Proposed value** — Sort by stored created_at DESC, then Review UUID DESC using PostgreSQL ordering and database timestamp precision. Web preserves server order.
- **Alternatives considered** — Sort by recent activity or offer client-selected sorts.
- **Security and data integrity** — UUID tie-break ensures deterministic ordering within each query. Timestamp truncation in the response cannot reconstruct database ordering.
- **Compatibility** — Current order. No ordering parameter or snapshot promise.
- **Required approver** — Review owner
- **Required concurrence** — Web
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-06 — Page limits

- **Document version** — 1.0.0
- **Decision statement** — Adopt bounded v1 queue and history pagination.
- **Proposed value** — Queue limit 1–100 default 25 and offset 0–10,000 default 0. Parse 1–5 ASCII digits. History after_version 0–2,147,483,647 default 0 with 1–10 ASCII digits and fixed page size 100. Permit leading zeroes within widths. Reject repeated, empty, signed, fractional and out-of-range inputs. Queue next_offset is offset plus returned count if lookahead exists and the resulting offset is at most 10,000, otherwise null.
- **Alternatives considered** — Lift the cap, choose a larger page or expose a truncation indicator.
- **Security and data integrity** — Bounds constrain work. A cap can stop navigation with matches remaining.
- **Compatibility** — Current bounds. Web follows server continuation and accepts that null can represent the offset cap.
- **Required approver** — Review owner
- **Required concurrence** — Web
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-07 — Offset versus cursor pagination

- **Document version** — 1.0.0
- **Decision statement** — Accept offset-only v1 queue semantics and defer any public cursor.
- **Proposed value** — Each request uses current committed membership and a fresh authorization decision. Changes between pages can skip or repeat items. Reject cursor parameters. A future opt-in cursor requires a distinct signed token, binding, expiry, rotation and rollout decision.
- **Alternatives considered** — Launch the seek prototype as opt-in, or retain a snapshot across pages.
- **Security and data integrity** — No token grants or snapshot promise. Authorization applies independently to every request.
- **Compatibility** — Current offset clients keep the same contract. Seek tests remain local evidence.
- **Required approver** — Review owner
- **Required concurrence** — Web and Identity
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-08 — Empty responses

- **Document version** — 1.0.0
- **Decision statement** — Consume empty successful pages and terminal continuation consistently.
- **Proposed value** — Render queue HTTP 200 with items empty and next_offset null when no matching visible rows remain, including an allowed empty scope. Render history HTTP 200 with review_id, history empty and next_after_version null when an authorized resource has no entries after the boundary. Stop on null. Handle denial and outage as errors.
- **Alternatives considered** — Return HTTP 204 or separate empty-state codes.
- **Security and data integrity** — An empty queue does not disclose counts outside the caller's scope. Resource denials remain masked.
- **Compatibility** — Keeps the current envelope. Web may distinguish initial empty and exhausted navigation using local context.
- **Required approver** — Web owner
- **Required concurrence** — Review
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-09 — Error envelope and precedence

- **Document version** — 1.0.0
- **Decision statement** — Adopt the current documented read HTTP errors and freeze their precedence for v1.
- **Proposed value** — Use the local error table and its exact statusCode/message/error-or-code shapes. Authentication runs first (401 invalid; 503 unavailable), then route/query validation (400), then current policy (503 unavailable; 403 denied queue; masked 404 denied detail/history), then scoped persistence (503 on failure; masked 404 on missing detail/history). Use the same masked body for missing and inaccessible detail/history. No Capture access in these three routes.
- **Alternatives considered** — Unify the envelope before publication or expose 403 for denied resources.
- **Security and data integrity** — Sanitize exception content and scope facts. Require real producer precedence evidence under RI-04. Mutation errors remain a separate RI-04 sign-off.
- **Compatibility** — Preserves observed HTTP forms. Web tests competing failure conditions and supported error codes.
- **Required approver** — Review owner
- **Required concurrence** — Web, Identity and Capture
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-10 — Authorization and scope

- **Document version** — 1.0.0
- **Decision statement** — Use a trusted current principal and exact authorized estate/division pairs for v1 reads.
- **Proposed value** — Require Identity-resolved current principal and explicit scoped read grant for queue and for detail/history, with detail and history sharing one grant and policy. Deny by default, recompute exact pairs for every request, filter before pagination and disclosure, and apply READ-09 masking. Identity supplies exact permission keys and signed role/grant matrix before final signature.
- **Alternatives considered** — Separate history grant, broad estate wildcard or cached grants.
- **Security and data integrity** — Enforce paired scope, fresh grants and matching actor. Fail closed on malformed or unavailable authority.
- **Compatibility** — The local shape and masking are compatible. Production policy depends on signed grant keys, read consistency and actual Identity evidence.
- **Required approver** — Identity owner
- **Required concurrence** — Review, Web and Supervisor
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-11 — Stale response behavior

- **Document version** — 1.0.0
- **Decision statement** — Make the active authenticated request context the only source for rendered Review results.
- **Proposed value** — Ignore late responses after session, scope, filter or request-generation changes. Reset continuation and reload on query/scope change. Clear Review data on sign-out or 401/403, drop the affected resource on masked 404, and clear affected data on 503 while presenting retry. On known grant or revocation signal, discard data and require a fresh request. Do not persist Review responses across sessions.
- **Alternatives considered** — Retain last good data on 503 or request a server snapshot.
- **Security and data integrity** — Prevents old visible state from reappearing after a known authority change. Require Identity to document available invalidation signals and detection limits.
- **Compatibility** — No new API metadata. Before retry, start from current context and use continuation only for that context.
- **Required approver** — Web owner
- **Required concurrence** — Review and Identity
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ-12 — API version compatibility

- **Document version** — 1.0.0
- **Decision statement** — Freeze the signed v1 baseline from first external release through explicit v1 retirement.
- **Proposed value** — Preserve response shapes, required/null semantics, errors, route identity, accepted inputs and behavior through v1 retirement. Select a new major path for breaking changes. Any opt-in behavior needs explicit approval and regression evidence for existing clients. Continue v1 through signed Web migration acceptance and project lead approval of the published retirement date.
- **Alternatives considered** — Allow in-place breaking changes or set a fixed support period now.
- **Security and data integrity** — Prevent accidental widening of accepted inputs or disclosure through opt-in flags.
- **Compatibility** — Current detail query string is ignored. Queue/history keep strict allowlists. Archive signed baseline and compatibility fixtures before rollout.
- **Required approver** — Review owner
- **Required concurrence** — Web
- **Approval status** — Pending owner decision
- **Approval evidence reference** — None recorded
- **Effective date** — Unset
- **Conditions and limitations** — Contract acceptance only. Apply the dependency and implementation gates below, plus the evidence specified in the relevant owner request.

## READ and RI alignment

All RI decisions retain their pending status and assigned roles in the [RI closure matrix](review-ri-decision-closure-matrix.md). Links below express dependency or compatibility, with each decision signed separately.

| RI decision | READ relationship         | Shared approval and release dependency                                                                                                                                                         |
| ----------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RI-01       | READ-09/10/11             | Identity and Review share principal, authenticity and session invalidation terms. Actual Identity evidence gates production. Capture concurrence applies to delegation.                        |
| RI-02       | READ-01/03/09/10/11       | Identity, Review and Supervisor sign scoped grants and disclosure policy. Web concurs on consumer behavior. Actual Identity evidence gates authorization.                                      |
| RI-03       | READ-10/11                | Review, Identity, Capture and project lead agree producer ordering for decisions. Read re-evaluation can be signed separately from mutation fencing. Actual writers gate commit acceptance.    |
| RI-04       | READ-03/08/09/10/11       | Review, Identity, Capture and Web agree precedence, masking and recovery. READ-08 success shape can be signed separately. Real producer precedence evidence gates final integrated acceptance. |
| RI-05       | READ-03                   | Review, Identity and Capture sign authorized readers, attribution, redaction and retention. Web concurs on projection. Producer disclosure evidence gates final acceptance.                    |
| RI-06       | READ-01/02                | Capture and Review confirm reference identity and revision ownership. Queue shape and UUID routing can be agreed separately from live data disclosure.                                         |
| RI-07       | READ-02/03/10             | Capture, Identity and Review sign scoped reference and evidence disclosure. Actual producer evidence gates exposure.                                                                           |
| RI-08       | READ-02/09/12             | Review, Web and Capture keep UUID navigation distinct from displayed revision binding, replay and write compatibility. Actual Capture evidence gates live Verify/Flag.                         |
| RI-09       | READ-03/12                | Review and required downstream concurrence agree decision proof and delivery separately. Public read compatibility can be signed independently.                                                |
| RI-10       | READ-03/04/12             | Review, Supervisor, Capture and Web agree correction exits separately. Status filters and history vocabulary grant no lifecycle authority.                                                     |
| RI-11       | READ-03/04/05             | Review, Capture and Web agree promotion, claimant and requeue separately. Existing ordering can be signed independently.                                                                       |
| RI-12       | No direct READ dependency | Capture owns correction routing with Operations and Review concurrence. Correction activation requires actual routing proof.                                                                   |
| RI-13       | READ-03/09/12             | Review, Capture, Identity and Operations agree correction sequencing/replay separately. The read contract grants no handoff authority.                                                         |

READ-01, READ-04 through READ-08 and READ-12 can be accepted as contract terms independently of external producer runs. READ-02 needs Capture namespace and disclosure evidence, READ-03 needs signed Identity and Capture disclosure terms, READ-09 needs producer failure and masking evidence, READ-10 needs exact signed Identity policy and producer behavior, and READ-11 needs verified Identity invalidation semantics. Owners may review proposals while those prerequisites are pending. No signed read term alone opens a production path.

## Implementation gate

| Proposed work                                                                                       | Classification at intake               | Gate                                                               |
| --------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------ |
| Publish current queue shape, status filter, sort, bounds, offset and empty behavior and freeze v1   | Pending owner decision                 | READ-01/04–08/12 and release authorization                         |
| Adopt UUID navigation and retire legacy bookmarks                                                   | Pending owner decision                 | READ-02; Web owns any client changes                               |
| Minimize public history fields and constrain claimant disclosure                                    | Pending owner decision                 | READ-03 and RI-05                                                  |
| Freeze read error precedence and connect production Identity reads                                  | Pending owner decision                 | READ-09/10 and RI-01/02/04; actual producer evidence               |
| Refresh and clear stale Web results                                                                 | Pending owner decision                 | READ-11; Web owns client implementation                            |
| Public cursor, Observation ID resolver, counts, Capture enrichment and downstream publication       | Not applicable to proposed v1 baseline | Separate decisions and authorization before any implementation     |
| Live Claim/Verify/Flag, displayed revision binding, commit fences, proof storage and revised replay | Pending owner decision                 | Applicable RI-01–09 and actual producer acceptance                 |
| Activate corrections or change local terminal lock                                                  | Pending owner decision                 | RI-10–13, upstream dependencies and separate release authorization |
| Existing local transaction protections                                                              | Not applicable                         | Existing local behavior; preserve                                  |

No proposed changes qualify as Approved and ready, Approved but externally blocked, or Rejected. Keep production authorization fail-closed, public cursor and live Claim/Verify/Flag disabled, correction activation disabled, and local Review transaction protections intact.
