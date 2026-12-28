import type {
  ReviewIdentityDecision,
  ReviewIdentityPort,
  ReviewIdentityRequest,
} from '../../application/review-identity-port';

type SyntheticIdentityScenario =
  | Extract<ReviewIdentityDecision, { kind: 'allowed' }>
  | {
      readonly kind: 'expired' | 'revoked' | 'unavailable' | 'resource-denied';
    };

/** Test only. The resolver supplies the current fixture for the exact request. */
export class SyntheticReviewIdentity implements ReviewIdentityPort {
  constructor(
    private readonly resolve: (
      request: ReviewIdentityRequest,
    ) => SyntheticIdentityScenario | undefined,
  ) {}

  async authorize(
    request: ReviewIdentityRequest,
  ): Promise<ReviewIdentityDecision> {
    const scenario = this.resolve(request);
    if (!scenario || !request.actor.id.trim()) return { kind: 'invalid-actor' };
    if (scenario.kind !== 'allowed') return scenario;
    if (scenario.actor.id !== request.actor.id)
      return { kind: 'invalid-actor' };

    if (!scenario.actor.permissions.includes(request.requiredPermission)) {
      return { kind: 'permission-denied' };
    }

    const { estateId, divisionId } = request.resource.scope;
    const matchesScope = scenario.scopes.some(
      (scope) => scope.estateId === estateId && scope.divisionId === divisionId,
    );
    return estateId && divisionId && matchesScope
      ? scenario
      : { kind: 'scope-denied' };
  }
}
