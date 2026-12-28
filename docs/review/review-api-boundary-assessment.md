# Review API boundary assessment

Task 12.7 preserves the disabled live boundary. The Review authentication guard covers all six routes. The default authenticator reports unavailability, so routable requests return HTTP 503 before dispatch to a Review use case. An authenticator that returns no principal or an invalid actor ID yields 401. Client-supplied credentials and actor fields cannot populate the trusted actor context. Authenticated command pipes check UUIDs, idempotency keys, expected versions and reason fields. Malformed JSON can be rejected by the parser before the guard.

| Endpoint                                 | Behavior after authentication                                                                                                                                                                                        |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET /v1/reviews                          | The shipped read policy returns 503 `authorization_unavailable`. A trusted test policy can exercise the bounded, scoped queue.                                                                                       |
| GET /v1/reviews/:id                      | The default read policy is unavailable. With an injected read policy, a permitted request receives Review metadata and the first page of version-ordered audit history. Missing records and read denials return 404. |
| POST /v1/reviews/:id/claim               | Requires a configured claim permission and scoped Identity approval. A committed claim returns 200. The production claim permission is pending.                                                                      |
| POST /v1/reviews/:id/verify              | Requires the decision permission, scoped Identity approval and, for a new decision, an exact match for the effective Capture revision. A committed decision returns 200.                                             |
| POST /v1/reviews/:id/flag                | Uses the same decision checks as Verify and requires a reason. A committed decision returns 200.                                                                                                                     |
| POST /v1/reviews/:id/correction-requests | Validates input and returns 503 `correction_unavailable`. The disabled use case has no persistence path. Existing correction locks still block decisions.                                                            |

The command authorization adapter checks the returned actor, required permission and exact estate/division pair. Authorization precedes replay disclosure and the expected-version comparison. Authenticated mutation denials return 403 `forbidden`. A missing command target can return 404 after the coarse permission check. Identity authorization failures return 503 `authorization_unavailable`.

An authorized exact replay returns the stored receipt, including its original version and timestamp. The replay lookup precedes the version check and new Capture evaluation. Changed input under the same Review and actor key returns 409 `replay_conflict`. A stale expected version returns 409 `version_conflict`. Capture unavailability or exceptions return 503 `capture_unavailable`. A scripted stale revision or a replaced effective revision returns 409 `revision_conflict`. A newer submitted candidate can coexist with the same effective revision under the current port. Review does not infer eligibility from unapproved producer status strings. Persistence failures return 503 `persistence_failure`. The HTTP mappings use fixed public messages and omit database and producer exception details.

## Persistence path

The controller awaits each command and maps its result to HTTP. Claim, Verify and Flag use the Nest-provided PostgreSQL repository. It reads a detached snapshot, validates command context and delegates writes to the shared `ReviewWorkflowStore.commit`. The store takes the existing Review row lock, checks version, scope, workflow state, revision references and applicable correction locks, then updates the Review and appends the audit row carrying the replay receipt in the same transaction. The repository awaits the transaction result before returning a receipt. Exact replays return a previously committed receipt. The queue, detail, history and disabled correction use cases cannot write a decision. The controller and application use cases have no direct table writes.

Identity and Capture calls precede the local Review transaction. The Review row lock protects Review-owned state. End-to-end ordering against Identity revocation, scope changes or Capture supersession still requires producer participation and writer evidence.

## Enablement dependencies

- The [local read contract](../review-rest-api.md#task-131-local-read-contract) documents the history endpoint, pagination and Web gaps. Identity owns trusted transport authentication, scoped grants and revocation. Claim, queue, detail/history, claimant and override policies still need approval.
- Capture owns revision identity, eligibility, supersession, delegated evidence access and freshness through commit. The final producer contract and commit ordering need owner approval and live writer evidence.
- External error precedence and disclosure, displayed-revision binding, replay retention and producer proof storage remain pending. Downstream delivery and recovery are pending under RI-09.
- Correction remains disabled pending scoped correction authority, Capture correlation and the approved lifecycle and Operations handoff. The persisted base revision remains locked through rejection or cancellation under the existing rules.

See the [owner decision register](../contracts/review-integration-owner-decision-register.md), the [correction lifecycle decision](../contracts/review-correction-lifecycle-decision.md) and the [test evidence](review-api-test-evidence.md).
