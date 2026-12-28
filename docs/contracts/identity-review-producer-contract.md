# Identity producer contract for Review

Status **proposed, pending Identity and Review owner approval**. Task 07 approval in the [existing register](../review-contract-approval-register.md) covers local Review persistence and the base-revision lock. Record each contract decision with a named owner, date, approved version and evidence before wiring a producer.

## Current implementation

The [HTTP guard](../../src/review/presentation/review-http-auth.ts) stores the actor in server-side request context. Null or malformed actors receive 401 and authentication exceptions receive 503. The [module](../../src/review/review.module.ts) supplies an unavailable authenticator and unavailable Identity and Capture ports. The [Identity adapter](../../src/review/application/identity-review-authorization.ts) expects an exact resource, checks the returned actor, permission and estate/division pair, and throws when the claim permission is missing or Identity is unavailable. Verify and flag also locally precheck `review.decision.write_scoped`. That precheck can deny a newly granted action if the incoming context is stale. Production queue and detail authorization are unwired. Test doubles and HTTP provider overrides exercise the seams.

## Proposed in-process interface

An Identity authentication adapter establishes a principal from validated request credentials. It passes an opaque, server-only handle bound to that actor and authentication context. Identity resolves the current account, session, roles, effective permissions, and exact scope for each operation. Actor ID, claims in request bodies and headers other than the approved credentials, and historical permission lists carry no authority. Review supplies its current resource and claimant facts. Identity owns interpretation of permission, resource scope and claimant authorization policy. Review enforces workflow state and checks that the producer result binds to its request.

```ts
type Scope = { estateId: string; divisionId: string };
type Principal = { actorId: string; contextRef: string };
type Operation = 'claim' | 'verify' | 'flag' | 'detail' | 'list';
type AuthorizationRequest = {
  principal: Principal;
  operation: Operation;
  correlationId: string;
} & (
  | { operation: 'list'; requestedScope?: Scope }
  | {
      operation: Exclude<Operation, 'list'>;
      resource: {
        reviewId: string;
        observationId: string;
        scope: Scope;
        reviewVersion: number;
        claimantActorId: string | null;
      };
    }
);
type AuthorizationResult =
  | {
      kind: 'allowed';
      actorId: string;
      operation: Operation;
      resourceBinding: string;
      roles: readonly string[];
      permissions: readonly string[];
      scopes: readonly Scope[];
      decisionId: string;
      policyVersion: string;
      authorityVersion: string;
      checkedAt: string;
      validUntil: string;
    }
  | {
      kind:
        | 'invalid_actor'
        | 'expired'
        | 'revoked'
        | 'permission_denied'
        | 'scope_denied'
        | 'resource_denied'
        | 'stale'
        | 'unavailable';
      decisionId?: string;
    };
interface IdentityReviewProducer {
  authorize(request: AuthorizationRequest): Promise<AuthorizationResult>;
}
```

`resourceBinding` represents the canonical operation and resource snapshot or the authorized list filter. Treat timestamps as UTC instants and versions as opaque. Identity selects the required grant for the operation and resolves hierarchical access into exact permitted pairs or authorizes the requested pair directly. List applies the returned scope filter before pagination. Detail requires resource authorization before projecting history. Any cache of roles, scopes or grants is advisory. Use this producer result as the authority when live wiring replaces the current local precheck.

## Failure, freshness and audit

Proposed HTTP mapping preserves 401 for failed initial authentication, 403 for authenticated mutation denials including revoked access discovered after authentication, and masked 404 for detail denial. Consider the mutation masking decision below before publishing the API. Stale proofs require fresh evaluation. If fresh authority cannot be established within the request deadline, return 503 `authorization_unavailable`. Timeout, malformed responses and unavailable Identity also return 503. A known revoked account, session, grant or scope denies the command. The [commit protocol](capture-review-producer-contract.md#decision-and-commit-protocol) must order a revocation or policy change against commit. A timestamp or repeat check by itself leaves a race.

For an accepted command, record actor ID, action, resource/scope and versions, Identity decision ID, policy and authority versions, check time and correlation ID in the same durable audit operation as the Review transition. Link denied and unavailable attempts through restricted diagnostic records with the safe failure class, time and correlation ID. Keep credentials, context handles and complete grant listings out of audit and logs. Current Review history records actor and scoped transition facts. Producer proof storage remains pending.

## Pending owner decisions

See RI-01 through RI-05 and RI-09 in the [owner decision register](review-integration-owner-decision-register.md). The proposed freshness proof is evaluated in the [commit-ordering analysis](review-decision-commit-ordering-analysis.md).

| Required decision                                             | Responsible owner                   | Proposed options                                                                                                                                                                                                                   | Consequence while pending                          |
| ------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Authentication profile, handle binding and Capture delegation | Identity with Capture and Review    | Identity-resolved request handle or Identity-validated server principal with a scoped delegation binding. Specify issuer, audience, expiry, clock rules and session revocation.                                                    | No live authentication or delegation wiring.       |
| Operation grants, exact scope and claimant policy             | Identity and Review with supervisor | Retain the existing verify/flag grant or issue distinct grants. Approve a claim key, claimant-only or scoped shared decisions with explicit override, scope transfer policy, and read/history and future correction/reopen grants. | Commands and protected reads lack a signed policy. |
| Commit-time freshness and revocation ordering                 | Identity and Review with Capture    | Producer-participating transaction or versioned reservation whose semantics explicitly serialize revocation with commit.                                                                                                           | No live mutation authority.                        |
| Disclosure and failure precedence                             | Review and Identity with Web        | Existing mutation 403 and detail 404 or uniformly masked resource denials. Approve precedence for absent resources, stale authority and outages.                                                                                   | External failure contract remains provisional.     |
| Audit schema, visibility, retention and contract publication  | Identity and Review                 | Versioned structured proof fields or a durable linked record, with owner-approved retention and compatible publication rules.                                                                                                      | No producer proof or external conformance claim.   |
