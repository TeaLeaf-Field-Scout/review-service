# Actual producer writer conformance results

See the [writer inventory](producer-writer-lock-inventory.md) and [Task 12.3 synthetic results](review-postgres-conformance-results.md). Task 12.4 exercises actual Review commands and PostgreSQL persistence with fixed test authorization and Capture responses.

| #   | Scenario                                  | Actual writer coverage                                                                                                                           |
| --- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Identity revocation against Verify        | Blocked. Identity writer unavailable.                                                                                                            |
| 2   | Identity revocation against Flag          | Blocked. Identity writer unavailable.                                                                                                            |
| 3   | Scope modification against Verify         | Blocked. Identity scope writer unavailable.                                                                                                      |
| 4   | Scope modification against Flag           | Blocked. Identity scope writer unavailable.                                                                                                      |
| 5   | Capture supersession against Verify       | Blocked. Capture writer unavailable.                                                                                                             |
| 6   | Capture supersession against Flag         | Blocked. Capture writer unavailable.                                                                                                             |
| 7   | Membership creation against authorization | Blocked. Actual membership writer and stable-row authorization reader unavailable.                                                               |
| 8   | Membership deletion against authorization | Blocked. Actual membership writer and stable-row authorization reader unavailable.                                                               |
| 9   | Concurrent decisions                      | Verify and Flag both run as the first committer. The assertion requires one committed decision and a contender version conflict.                 |
| 10  | Duplicate request replay                  | The assertion requires the original receipt for the same request and replay conflict for a changed note, with one durable decision in each case. |

Use the Task 12.3 runner command against local disposable PostgreSQL 17. The actual cases initialize a generated schema from the checked-in DDL. A test-only node-postgres adapter redirects the fixed schema qualifier and pauses the first decision immediately before COMMIT. The existing migration and runtime integration scripts cover fixed-schema grants. Two independent command sessions contend while a third checks the exact blocker through `pg_blocking_pids()`, verifies committed state before and after release, and drops the schema after the command connections close.

Competing commands omit a replay key so the contender waits on the write transaction’s Review lock. The keyed duplicate waits on the separate `FOR SHARE` receipt read. The write transaction also rechecks receipts under `FOR UPDATE`. The new duplicate race targets the earlier read.

## Verification run

On December 2, 2026, PostgreSQL 17.12 passed all four actual Review cases and all nine executable synthetic scenario groups. Verify-first and Flag-first each committed one decision and returned a version conflict to the contender. The exact replay returned the original transition, and the changed replay returned a replay conflict. All four observer checks saw the baseline while the contender was blocked and exactly one decision transition after commit. The PostgreSQL migration and existing Review application integration scripts also passed.

Build, lint, 94 unit tests, nine HTTP end-to-end tests and `git diff --check` passed.

## Current behavior and owner decisions

Existing HTTP mappings send `forbidden` as 403 and `not_found` as 404. The controller maps the existing authorization, Capture and persistence unavailable outcomes to 503. The current HTTP authentication provider fails closed before these command paths can run in live wiring.

| Area                       | Current behavior                                                                                                                                                              | Pending owner decision                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Authorization failure      | Coarse permission and explicit authorization denial yield `forbidden`. Authorization exceptions yield `authorization_unavailable`. Missing snapshot yields `not_found`.       | RI-01/02/04. Credential freshness, authority policy and response precedence and disclosure.                       |
| Producer unavailable       | Default producer adapters fail closed. When reached, Capture unavailability yields `capture_unavailable`, and stale or inconsistent revision data yields `revision_conflict`. | RI-03/04/06/07. Proof freshness, outage behavior, revision and transfer semantics.                                |
| Lock timeout               | Database pool sets a five-second statement timeout. Repository exceptions map to command `persistence_failure`.                                                               | RI-03/04. Lock/deadline budgets, diagnostics and approved public behavior.                                        |
| Deadlock retry             | No automatic retry or SQLSTATE-specific command result.                                                                                                                       | RI-03. Retry budget, backoff and fresh proof validation.                                                          |
| Receipt compatibility      | Audit ledger doubles as receipt. Keyed replay checks authorization then compares a stored digest. Command input does not bind a displayed revision ID.                        | RI-08. Required key and displayed revision, fingerprint versioning, legacy receipt handling and retention.        |
| Audit retention and access | Append shares the state transaction. Runtime has audit SELECT/INSERT and no UPDATE/DELETE grants. No retention job found.                                                     | RI-05. Proof fields, reader entitlement, retention and restricted diagnostics.                                    |
| Downstream publication     | Event contracts and proposed outbox architecture exist. No outbox table, writer, dispatcher or consumer implementation found.                                                 | RI-09. Approve durable decision identity, lineage/freshness proof, contract versions, delivery and deduplication. |

Outbox commit visibility, recovery, redelivery and deduplication remain unverified. Live integration is technically unready. Actual producer writers and a common transaction holding their stable locks through Review commit are missing. Owner decisions remain pending in the [approval register](review-integration-owner-decision-register.md).
