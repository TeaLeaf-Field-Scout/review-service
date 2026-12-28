# Review API test evidence

Task 12.7 verification on December 3, 2026 used the existing Nest HTTP E2E suite and a separate disposable PostgreSQL 17.12 test service.

| Boundary case                  | HTTP assertion                                                                                                                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication unavailable     | Default wiring rejects all six routes. A throwing test authenticator returns a fixed 503 message. Missing and malformed principals return 401.                                                      |
| Identity unavailable or denied | The command adapter maps unavailable authorization to 503 and authenticated denial to 403. Detail denial is masked as 404.                                                                          |
| Scope mismatch                 | The existing synthetic Identity provider denies a same-estate, different-division authorization. Claim returns 403 without attempting replay lookup or a write.                                     |
| Capture unavailable            | Verify and Flag return 503 `capture_unavailable` for an unavailable response or thrown error. The public body omits the exception and the Review retains its claim.                                 |
| Stale or superseded revision   | Verify and Flag return 409 `revision_conflict` for a scripted stale response or a Capture effective reference that replaced the stored revision. State and history retain only the claim.           |
| Expected-version conflict      | Claim with a stale version returns 409 `version_conflict`.                                                                                                                                          |
| Exact replay                   | Verify returns the original HTTP receipt for the same key and payload. The fixture makes Capture unavailable after the original decision and checks replay avoids a further Capture call and write. |
| Changed-payload replay         | A change to the reason under the same key returns 409 `replay_conflict`. The test checks the changed payload reaches receipt lookup.                                                                |
| Correction unavailable         | The correction request returns 503 `correction_unavailable`. Verify and Flag also reject the seeded correction-locked Review.                                                                       |
| Persistence failure            | An injected failure during the in-memory audit step returns a fixed 503 `persistence_failure` body and preserves the claim state and audit.                                                         |

The failure and success responses exercise real HTTP routing, request validation and Review command behavior with injected test providers. HTTP replay uses scripted repository outcomes. The PostgreSQL tests separately exercise request fingerprinting, durable receipt lookup and replay conflicts using the actual repository and workflow store. Identity and Capture responses are simulated producer fixtures. Detail uses a test read policy because the production policy is pending.

## Verification commands

| Check                          | Command                                                                                                                                  |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Build                          | `npm.cmd run build`                                                                                                                      |
| Lint                           | `npm.cmd run lint`                                                                                                                       |
| Type check                     | `npm.cmd exec -- tsc --noEmit --incremental false`                                                                                       |
| Unit                           | `npm.cmd test -- --runInBand`                                                                                                            |
| HTTP E2E                       | `npm.cmd run test:e2e -- --runInBand`                                                                                                    |
| PostgreSQL migration           | `node --env-file=.env.review -r ts-node/register test/review-database-migration.ts`                                                      |
| PostgreSQL Review integration  | `node --env-file=.env.review -r ts-node/register test/review-postgres-integration.ts`                                                    |
| PostgreSQL conformance harness | `node --env-file=.env.review -r ts-node/register test/integration/conformance/run.ts`                                                    |
| Formatting                     | `npm.cmd exec -- prettier --check src/review/presentation/review-http-auth.ts test/review-api.e2e-spec.ts "docs/review/review-api-*.md"` |

The migration and Review integration scripts passed against a fresh disposable test service with `NODE_ENV=test`. They cover the runtime role, atomic state and audit writes, rollback, contenders, replay, stale Capture references and correction locks. The separate conformance harness includes a commit barrier and an independent observer for actual Review writes. See the [conformance results and limits](../contracts/review-postgres-conformance-results.md).

Build, lint and type-check passed. All 94 unit tests and all 14 HTTP E2E tests passed with zero skips. The PostgreSQL harness passed scenarios 1 through 9 and all four actual Review cases (Verify first, Flag first, exact replay and changed replay).

## Coverage limits

Scenario 10, outbox publication and recovery, is explicitly unverified in the harness while RI-09 remains pending. Live Identity and Capture writer conformance, end-to-end producer freshness, and integrated correction and Operations workflows were outside this run. The boundary evidence supports keeping live decisions disabled.

## Task 13.9 detail and history regression evidence

The migration harness and Review integration harness passed on PostgreSQL 17.12 (Debian package 17.12-1.pgdg13+1). The run used a fresh loopback-only `review_test` Docker container with tmpfs storage, dedicated runtime and migrator roles, and the repository's bootstrap SQL. The container and fixture data were removed after the run. Run the migration harness first with `NODE_ENV=test` and disposable database settings, then run `node -r ts-node/register test/review-postgres-integration.ts`.

| Group | Checks                                                                                                                                                        | Result |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| A     | Separate 100- and 101-transition fixtures, bounded detail preview, ascending history, exclusive continuation and empty final page                             | Passed |
| B     | Exact estate/division pairs, same-estate and same-division mismatches, multiple grants, masked responses and caller-supplied scope                            | Passed |
| C     | Fresh authorization for a continuation after synthetic grant removal or scope change                                                                          | Passed |
| D     | Default wiring, missing and malformed principals, sanitized policy errors and sanitized failures through a closed PostgreSQL pool                             | Passed |
| E     | Repeated HTTP responses, complete fixed-fixture pagination, masked missing and out-of-scope IDs, and unchanged Review, transition, replay and correction rows | Passed |

The five groups exercise Nest HTTP routes and the PostgreSQL repository. The mutable authorization provider models decisions between requests. Live Identity revocation and producer serialization remain unverified. The READ, RI and QD owner decisions, actual Identity and Capture evidence, and production release approvals remain pending. Production read and decision gates continue to apply.
