# Capture producer contract for Review

Status **proposed, pending Capture and Review owner approval**. Use typed in-process application interfaces. Capture owns observations, scope and ownership facts, immutable revision contents, submission lineage and evidence. Review owns workflow, its selected effective revision pointer, decisions and audit. Review reads producer references through the contract and writes only Review-owned state.

## Current implementation

The [Capture port](../../src/review/application/review-capture-port.ts) returns current submitted and effective references and optional correction correlation. It uses open status strings and carries no evidence references or freshness fence. The [commands](../../src/review/application/review-use-cases.ts) check observation and exact scope, the Review effective ID against the Capture effective ID, positive revision numbers and ID/number agreement between the two references. A newer submission may coexist with the same effective revision. The commands do not evaluate the status strings or detect an independent Capture update between read and commit. Production Capture returns unavailable. The synthetic provider tests scoped, stale and mismatched results.

## Proposed in-process interface

```ts
type Scope = { estateId: string; divisionId: string };
type EvidenceRef = { evidenceId: string; mediaType: string };
type RevisionRef = {
  observationId: string;
  revisionId: string;
  revisionNumber: number;
  status: 'submitted' | 'effective' | 'superseded' | 'withdrawn';
};
type CaptureReviewRequest = {
  authorizationDecisionId: string;
  reviewId: string;
  observationId: string;
  scope: Scope;
  displayedRevisionId: string;
  expectedReviewEffectiveRevisionId: string;
  correlationId: string;
};
type CaptureReviewResult =
  | {
      kind: 'eligible';
      observationId: string;
      scope: Scope;
      ownerRef: string;
      currentSubmitted: RevisionRef;
      effective: RevisionRef;
      evidence: readonly EvidenceRef[];
      observationVersion: string;
      checkedAt: string;
    }
  | {
      kind:
        | 'unknown_observation'
        | 'scope_denied'
        | 'missing_revision'
        | 'inconsistent_reference'
        | 'superseded'
        | 'stale'
        | 'ineligible'
        | 'unavailable';
    };
interface CaptureReviewProducer {
  readForDecision(request: CaptureReviewRequest): Promise<CaptureReviewResult>;
}
```

`authorizationDecisionId` resolves to a scoped Identity decision through the approved in-process delegation mechanism. Capture validates its binding before reading evidence metadata. `ownerRef` is an opaque Capture ownership reference. Evidence IDs are immutable references for the evaluated revision. Capture authorizes media access separately and issues short-lived access if permitted. The status vocabulary is provisional. Current submitted means the most recent accepted submission. Effective means the Capture reference eligible for reconciliation with Review's pointer. Superseded means Capture has replaced the target for decision purposes. Stale means the caller's expected revision or observation generation no longer matches. An independently submitted correction candidate does not alone supersede the base. A Review correction lock independently bars decisions regardless of Capture's eligibility response.

## Decision and commit protocol

1. Authenticate and validate input. Load the Review snapshot and authorize the exact operation, resource and scope with Identity before revealing receipts or conflicts. Validate actor and resource binding. A missing review currently returns 404 after authentication and the decision-permission precheck.
2. Check for an authorized matching receipt before evaluating old expected versions or consulting Capture. For a new write, require the expected Review version and a legal transition. Claim requires Identity claim authority and a `submitted` Review. It currently makes no Capture read. Verify and flag require `in_review`, current scoped action authority and the exact Capture revision the actor evaluated. Flag requires a reason and verify accepts an optional note. Correction request currently returns 503 and needs its own approved grant, base proof and lifecycle. List/detail need scoped Identity reads, and detail currently has no Capture lookup. Future evidence reads require separate Capture authorization.
3. For verify/flag, propose an explicit displayed revision ID alongside the expected Review version. Require displayed ID, Review effective ID and eligible Capture effective ID to match. Require the same observation and exact estate/division for the snapshot and both revision references, valid IDs and revision numbers, and evidence scoped to the evaluated revision. Never substitute a newer revision under the same decision. The HTTP contract currently accepts the expected Review version without a displayed revision ID.
4. At the commit boundary require both producer proofs to remain valid. A shared transaction may serialize against producer changes via producer-owned participation, acquiring locks in a documented order and holding them through commit. Alternatively, use producer-owned bounded reservations with a protocol that orders revocation, revision changes, expiry and ambiguous commit recovery against the Review transaction. A last read followed by a local transaction still leaves a race. If revocation or a relevant Capture change wins the ordering, abort. If Review commits first, preserve its historical decision against the exact revision and reconcile any later supersession under the approved policy. Keep live writes disabled until this ordering is implementable and tested.
5. Atomically update scoped Review state and append the transition/receipt with actor, action, reason, status and version, timestamp, scope, evaluated and effective revision IDs, and producer proof references. The [existing store](../../src/review/infrastructure/database/review-workflow-store.ts) row-locks Review, rechecks scope/version/status/effective revision, enforces correction locks, and appends history in the same transaction. The [migration](../../drizzle/review/0000_review_core.sql) requires evaluated, previous and resulting revision IDs to agree for verify/flag. Existing storage has no fields for the proposed producer proofs.

Capture inconsistent or missing references, mismatched scope, superseded or stale target, and ineligibility surface as generic 409 `revision_conflict` after authorization. A timeout, unavailable producer or unusable response returns 503 `capture_unavailable`. The same fail-closed rule applies when the producer fence cannot be established. No failure creates a successful transition or receipt. Discard the failed attempt's proofs. On conflict, reload and let the actor evaluate the current revision before a new decision. After a transient failure or lost response, retry with the same key and payload, with fresh Identity authority and fresh Capture data when no receipt exists.

Today receipts are append-only transition rows keyed by Review ID, actor command namespace and replay key. The SHA-256 fingerprint covers Review ID, actor ID, action, expected Review version and note/reason. A keyless command gets a generated key and lacks client retry deduplication. Propose requiring the same explicit key for transport retries and including displayed revision ID in the versioned fingerprint. Same key plus same fingerprint returns the original committed response after current authorization and receipt-scope validation, even after the Review version advances. Same key with changed input yields 409 `replay_conflict`. A concurrent duplicate resolves under the Review row lock. An audit append failure rolls back state and receipt. Producer notifications, if approved, need durable delivery and deduplication tied to the committed transition.

Assignment owns its own completion and linked result set. Its decision register (separate A07-C01 evidence package: Assignment decision register; consult current architecture decision register v1.3) calls for a verified or flagged decision on each linked observation's authoritative effective revision with proven lineage. A correction event alone supplies no qualifying decision. Review and Assignment must approve a stable decision reference and freshness proof before Assignment consumes this contract.

## Pending owner decisions

See RI-03 and RI-05 through RI-09 in the [owner decision register](review-integration-owner-decision-register.md). The [commit-ordering analysis](review-decision-commit-ordering-analysis.md) describes the producer participation required for a freshness guarantee.

| Required decision                                   | Responsible owner                                 | Proposed options                                                                                                                                                                                                  | Consequence while pending                                   |
| --------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Revision, status, eligibility and lineage semantics | Capture and Review                                | Producer eligibility result with a closed status vocabulary or a versioned eligibility projection. Confirm ID namespaces, monotonic revision numbers, exact effective pointer and when supersession takes effect. | No authoritative candidate acceptance.                      |
| Delegation, scope transfers and evidence            | Capture with Identity and Review                  | Scoped Identity decision lookup or opaque delegated handle. Approve owner ref, evidence metadata and access scheme and reconciliation on scope changes.                                                           | No live evidence or observation reads.                      |
| Cross-producer commit ordering and deadline         | Capture, Identity and Review                      | Participating transaction or producer reservations with explicit expiry, ordering, rollback and recovery. Specify timeout, bounded retry and ambiguous-commit handling.                                           | Live decisions remain disabled.                             |
| Client revision and replay protocol                 | Review with Web and Capture                       | Explicit displayed revision ID or approved versioned view token. Approve key requirement, fingerprint compatibility, receipt retention and replay response rules.                                                 | Client intent and retry interoperability remain unapproved. |
| Publication, audit and downstream completion        | Capture and Review with Assignment and Operations | Versioned package and conformance fixtures, transition version or durable decision ID, and agreed lineage/freshness proof and event delivery.                                                                     | No downstream completion or producer conformance claim.     |

Correction application and Operations routing require the [separate lifecycle decision](review-correction-lifecycle-decision.md).
