# Review quarantine acceptance plan

Version 0.1.0 · Proposed · Task 13.7

## Execution setup

All 27 planned scenarios are blocked for integrated acceptance pending the [owner decisions](review-quarantine-owner-decisions.md) and producer evidence. No quarantine runtime exists here. Review fixture steps describe future executable cases and carry no test result. Reuse synthetic isolation conventions from the [integration fixtures](../contracts/review-integration-acceptance-fixtures.md).

Seed actor A1 with source E1/D1, allowed target E1/D2, an unauthorized D3, and Capture quarantine Q1 pending at v7. Reset each scenario to fresh IDs unless replay or restart is under test. Submit each mutation through the public Review HTTP entry point and deliver events through the authenticated consumer entry point. Use independent PostgreSQL sessions and deterministic barriers at authorization, version validation, audit write, commit and transport acknowledgement. Capture before/after database and storage snapshots, HTTP responses, event IDs and correlation, delivery counts, affected rows and restart logs. Exercise the real Review runtime role; prove it has no Capture write privileges. For Capture and Identity use their actual service and configured stores in isolated environments, including real writers. Record revision, migration version, transport, signer and test artifacts. Reconcile the baseline SQLite proposal with the Review PostgreSQL evidence requirement under QD-12.

R denotes the Review decision, audit, receipt and publication intent committed together. A denotes the Review acknowledgement receipt, audit/projection or durable deferred record. C denotes Capture-owned records, receipts and outcome intents. A proposed 202 confirms R only. Observe R and A through persisted rows plus authorized APIs and verify C through sanctioned producer evidence.

## Request and event examples

Illustrative command via `POST /v1/quarantine/Q1/decision`, with `Idempotency-Key: q1-a1-001` and a validated principal.

```json
{
  "decision": "reclassify",
  "reason": "Capture lineage confirms target division",
  "expected_quarantine_version": "v7",
  "evidence_hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "target_division_id": "D2"
}
```

```json
{
  "decision_id": "QD1",
  "quarantine_id": "Q1",
  "decision": "reclassify",
  "decision_version": 1,
  "expected_quarantine_version": "v7",
  "acknowledgement_status": "awaiting_capture",
  "correlation_id": "COR1"
}
```

Illustrative event fragments, with envelope and payload extensions as described in the [contract](review-quarantine-decision-contract.md#event-contracts). These fragments require approved schema fixtures before execution.

```json
[
  {
    "event_type": "QuarantineDecisionRecorded",
    "event_id": "EV1",
    "correlation_id": "COR1",
    "payload": {
      "decision_id": "QD1",
      "quarantine_id": "Q1",
      "decision": "reclassify",
      "target_division_id": "D2",
      "evidence_hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "scope": {
        "estate_id": "E1",
        "division_id": "D1"
      },
      "expected_quarantine_version": "v7",
      "decision_version": 1
    }
  },
  {
    "event_type": "QuarantineIngestFailed",
    "event_id": "EV2",
    "correlation_id": "COR1",
    "payload": {
      "quarantine_id": "Q1",
      "decision_id": "QD1",
      "failure_code": "TEMPORARY",
      "attempt_id": "ATT1",
      "attempt_sequence": 1,
      "resulting_quarantine_version": "v9",
      "retry_disposition": "retryable"
    }
  },
  {
    "event_type": "QuarantineIngested",
    "event_id": "EV3",
    "correlation_id": "COR1",
    "payload": {
      "quarantine_id": "Q1",
      "decision_id": "QD1",
      "observation_id": "OBS1",
      "attempt_id": "ATT2",
      "attempt_sequence": 2,
      "resulting_quarantine_version": "v11"
    }
  }
]
```

## Acceptance matrix

The last column lists pending QD approvals. Every outcome is proposed. Apply fixture and producer checks cumulatively.

| ID and case                                 | Review action and assertion                                                                                                                     | Capture action and assertion                                                                                                     | HTTP or event outcome                                                                  | Persistence guarantee                                                                     | Review-only fixture evidence                                          | Required producer evidence                                                                        | QD approvals |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------ |
| QA-01 Release success                       | Submit release at v7; persist ledger, audit, receipt and intent; show awaiting confirmation then applied pending ingest.                        | Apply once to released pending ingest and return authoritative status.                                                           | 202 then signed apply status                                                           | R+A+D; C apply and outcome together                                                       | Assert receipt, audit and pending UI using applied fixture.           | Capture release/apply writer.                                                                     | 01,04,05     |
| QA-02 Reclassify success                    | Submit reclassify to D2 with both scopes allowed; persist source and target; reflect confirmed status.                                          | Check target policy and apply effective D2 while retaining original D1.                                                          | 202 then signed apply status                                                           | R+A+D; C source and target lineage                                                        | Test D2 policy stub and projected lineage.                            | Capture target/lineage writer and Identity target hierarchy.                                      | 01,05,09     |
| QA-03 Reject success                        | Submit reject with reason; show awaiting confirmation until genuine terminal acknowledgement.                                                   | Mark terminal rejected, retain evidence, create zero Observations.                                                               | 202 then signed rejection acknowledgement/read                                         | R+A+D; C terminal state and durable proof                                                 | Test mandatory reason, pending and terminal UI.                       | Capture terminal rejection and retention.                                                         | 01,05,08     |
| QA-04 Missing decision reason               | Remove reason or supply whitespace; reject validation and create zero decision effects.                                                         | Receive no decision.                                                                                                             | 422                                                                                    | No R; C unchanged                                                                         | Exercise omitted and whitespace fields.                               | Integrated proof of no dispatch; Capture reason acceptance rule.                                  | 01,02        |
| QA-05 Unauthorized actor                    | Try invalid authentication and valid actor without grant; assert no receipt or disclosure.                                                      | Receive no decision.                                                                                                             | 401 or 403 respectively                                                                | No R; C unchanged                                                                         | Use synthetic invalid principal and missing grant.                    | Identity principal/grant producer.                                                                | 02,09        |
| QA-06 Out-of-scope actor                    | Query D1 with a grant for D2; test queue, detail, command and replay after revocation.                                                          | Enforce scoped producer access and omit D1.                                                                                      | 200 empty list, masked 404 on detail/command                                           | No R; replay reveals no receipt                                                           | Exercise stub scope and revoke before replay.                         | Identity scope and revocation writer; Capture scoped read.                                        | 02,09,10     |
| QA-07 Invalid target division               | Test unknown, inactive and unauthorized target; also invalidate a valid target after commit.                                                    | Reject invalid target at apply time if policy changes in flight.                                                                 | 422 or masked denial per signed precedence; correlated application rejection after 202 | No R precommit; retain R and record A postcommit                                          | Test separate target validation and late rejection fixture.           | Identity target authority and Capture apply validation.                                           | 02,05,09     |
| QA-08 Stale expected quarantine version     | Submit v6 against v7; then race a change to v8 after local acceptance of v7.                                                                    | Report current mismatch through approved channel without applying old intent.                                                    | 409 precommit; correlated application conflict after 202                               | No R precommit; postcommit retain R and record A; no C apply                              | Exercise both timing orders with snapshot stub.                       | Capture competing version writer.                                                                 | 02,05,10     |
| QA-09 Exact duplicate decision              | Resend identical authenticated command after Capture advances version; compare original receipt and row counts.                                 | Deduplicate any repeated delivery of its intent.                                                                                 | Same 202 receipt                                                                       | Exactly one R and logical C apply                                                         | Compare response equality and local row counts.                       | Capture persisted dedup receipt.                                                                  | 03,05        |
| QA-10 Changed-content replay                | Reuse key with changed reason, target, hash or version.                                                                                         | Receive no additional decision.                                                                                                  | 409                                                                                    | Original R and C preserved                                                                | Vary one fingerprint field at a time.                                 | Integrated producer delivery count.                                                               | 02,03        |
| QA-11 Concurrent decisions                  | Race different keys and types for v7 in two sessions; repeat with reversed winner.                                                              | Apply the single eligible intent; reject any competing same-base apply atomically.                                               | One 202 and one 409 locally; signed losing apply outcome if exercised                  | Unique R per accepted base version; C compare/apply serialized                            | Use Review PostgreSQL concurrent clients and stub reads.              | Capture real writer race; Identity as applicable.                                                 | 03,05,10     |
| QA-12 Capture unavailable                   | Drop Capture before required read, then separately stop it after R commits; leave committed receipt pending and drain after recovery.           | Apply durable redelivery when recovered.                                                                                         | 503 before acceptance; 202 receipt remains recoverable after commit                    | No R before acceptance; R and pending intent survive outage                               | Stub Capture read outage and hold delivery.                           | Capture outage/recovery and transport.                                                            | 02,04,05     |
| QA-13 Event publication failure             | Fail publisher before send and after broker acceptance but before local dispatch mark; retry same logical event.                                | Deduplicate retries.                                                                                                             | 202 after local commit; eventual apply, alert if retry exhausted                       | R includes durable intent; stable event identity and C receipt                            | Use a faulting publisher and a retained intent.                       | Deployed transport and Capture consumer.                                                          | 03,04,11     |
| QA-14 Duplicate event delivery              | Deliver same decision event twice before/after commit, and inject changed content with the same ID.                                             | Apply once and isolate contradictory same-ID payload.                                                                            | Replay result; contract incident on changed body                                       | C event receipt and apply in one transaction                                              | Replay to a Capture test double; assert Review sends stable identity. | Capture real inbox transaction and incident trace.                                                | 04,05,11     |
| QA-15 Duplicate acknowledgement             | Deliver identical ack twice and changed payload with same event ID; count updates.                                                              | Preserve authoritative result; legitimate redelivery uses stable identity.                                                       | No-op for identical duplicate; contract incident on contradiction                      | One A transaction; preserve prior projection                                              | Replay as a signed fixture and compare local projection.              | Capture real event identity and redelivery.                                                       | 04,05,11     |
| QA-16 Successful ingestion                  | Deliver a matching success; then wrong producer or correlation and ensure it cannot create success.                                             | Create observation and publish matching success only after its commit.                                                           | QuarantineIngested                                                                     | A reflects one observation reference; C observation, receipt, state and intent atomic     | Inject matching, foreign and mismatched outcomes.                     | Capture Observation writer and producer authentication.                                           | 04,05,06     |
| QA-17 Retryable ingestion failure           | Inject retryable failure then later successful attempt; retain attempt history and show Capture return to pending plus retry status.            | Emit failure, return to pending and run approved retry with stable decision lineage.                                             | QuarantineIngestFailed then QuarantineIngested                                         | A keeps ordered outcomes; C persists attempt and retry state                              | Inject failure then later success fixture.                            | Capture retry scheduler and writer.                                                               | 05,06        |
| QA-18 Permanent ingestion failure           | Inject permanent failure; show approved failure status without a success or automatic Review resubmission.                                      | Record classified permanent failure and follow signed operator recovery policy.                                                  | QuarantineIngestFailed with proposed disposition                                       | Retain R, A and C failure history; no Observation                                         | Inject terminal disposition fixture.                                  | Capture terminal classification and operator recovery.                                            | 05,06        |
| QA-19 Original evidence preservation        | Compare hash and lineage before/after all actions; record decision reference only.                                                              | Preserve original bytes and metadata through retry and terminal rejection under retention policy.                                | Confirm signed outcome; retention result through controlled producer inspection        | R keeps hash; prove Capture storage retention and audited authorized disposal             | Assert Review stores only authorized references.                      | Capture secured evidence store and retention policy.                                              | 07,08        |
| QA-20 Original division preservation        | Reclassify D1 to D2, then inspect original and effective division under authorized reads.                                                       | Preserve D1 while applying D2 and keep hierarchy lineage.                                                                        | Signed outcome and scoped detail                                                       | R stores evaluated pair and target; C retains D1 and effective D2                         | Assert Review's evaluated/target fields.                              | Capture writer and Identity Division history.                                                     | 05,07,09     |
| QA-21 Duplicate Observation prevention      | Replay apply, ingestion retry and successful acknowledgement; verify one reference.                                                             | Race workers and crash after Observation commit before ack delivery; prove uniqueness across retries and permitted supersession. | One logical QuarantineIngested outcome                                                 | C enforce uniqueness and atomic ingestion; A idempotent                                   | Assert projection has one observation reference.                      | Capture uniqueness constraint and competing writer proof.                                         | 04,06        |
| QA-22 Review audit rollback                 | Fail audit insert before transaction commit; inspect using a second connection, then retry same key.                                            | Receive nothing from failed commit.                                                                                              | Sanitized 5xx; subsequent valid request can return 202                                 | Zero partial R rows and no publication until successful commit                            | Inject an audit write error on local PostgreSQL.                      | Transport/consumer trace shows zero durable side effects.                                         | 02,03,04     |
| QA-23 Out-of-order acknowledgement          | Deliver success before earlier failure and valid premature outcome before correlation is available; defer, reconcile and never regress success. | Replay authoritative attempt order and scope from producer records.                                                              | Dedup, defer or isolate per signed ordering policy                                     | A retains deferred receipts and monotonic projection; no guess from wall-clock timestamps | Shuffle outcome fixtures and restart projection.                      | Capture real attempt ordering and retained events.                                                | 04,05,11     |
| QA-24 Review restart after Capture apply    | Stop Review after Capture commits and before Review records ack; also stop publisher after Review commits but before send.                      | Keep durable apply/ack state and redeliver after recovery.                                                                       | Original 202 and eventual reconciled status                                            | R, A and C recover independently across restart                                           | Restart Review process against retained local database.               | Real Capture writer restart, durable transport and Review until convergence.                      | 03,04,05,11  |
| QA-25 Identity outage and revocation race   | Pause before commit; revoke membership and repeat with Identity offline; reject or serialize according to signed policy.                        | Recheck current allowed authority on apply, including target changes.                                                            | Masked denial or 503; late Capture denial through signed outcome                       | Zero R when denied before commit; persisted policy evidence for allowed ordering          | Inject stale, unavailable and revoked authority responses.            | Actual Identity grant/membership writers, including missing membership, and Capture revalidation. | 02,09,10     |
| QA-26 Offline recovery and evidence lineage | Use Capture snapshots for held revoked uploads, uncertain timestamps and valid historical capture; show only actual scoped records.             | With Identity, exercise encrypted draft lock/reinstatement, revocation and Capture historical disposition.                       | Producer-approved hold/quarantine/ingest outcomes                                      | No Review-side evidence writes; prove original data and Capture history                   | Use snapshot fixtures for presence, absence and masking.              | Identity device authority and Capture offline/mobile producers.                                   | 07,08,09     |
| QA-27 Event schema compatibility and replay | Rebuild projection using approved old and current fixtures; inject an unsupported event version.                                                | Replay retained events preserving identity and original payload.                                                                 | Equivalent projection; unsupported message isolated and alerted                        | A rebuild from retained history; durable incident evidence                                | Validate fixtures and compare rebuilt projections.                    | Capture retained events and deployed broker/adapters.                                             | 04,11        |

## Evidence intake and exit criteria

Require Capture’s signed scoped list/detail and evidence delegation, authoritative version/hash and history, original/effective scope, apply writer and acknowledgement/reconciliation path (including rejects and application conflicts), retry/permanent handling, retained evidence and Observation uniqueness, and durable event delivery. Require Identity’s signed principal, grants, scope/target hierarchy, revocation and membership serialization, outage, device recovery and disclosure evidence. Capture and Identity must supply actual writer race and recovery traces in addition to schema fixtures. Integration must supply authenticated transport, outbox/inbox/replay and compatibility evidence. Web must show scoped navigation, inaccessible/stale/empty/error states, pending confirmation, sanitized failures and accessible outcome/history rendering under the signed contract. Verify expiry and permission drift invalidate cached displays.

Record approved schemas, routes, grants and test evidence against the [go-live gate](review-go-live-readiness.md#task-137-quarantine-implementation-gate). Review-local PostgreSQL proof establishes its transaction boundary. Capture proof establishes its transaction boundary. Cross-service ordering and convergence require the approved protocol and integrated failure traces. Obtain project lead authorization separately for implementation and release.
