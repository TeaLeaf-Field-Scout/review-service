import {
  reviewDecisionPermission,
  type ReviewAuthorization,
} from './review-authorization';
import type { ReviewIdentityPort } from './review-identity-port';

export class IdentityReviewAuthorization implements ReviewAuthorization {
  constructor(
    private readonly identity: ReviewIdentityPort,
    private readonly claimPermission?: string,
  ) {}

  async allows(
    ...[actor, operation, review]: Parameters<ReviewAuthorization['allows']>
  ): Promise<boolean> {
    const requiredPermission =
      operation === 'claim' ? this.claimPermission : reviewDecisionPermission;
    if (!review.resource || !requiredPermission) {
      throw new Error('Review authorization policy is unavailable.');
    }
    const decision = await this.identity.authorize({
      actor,
      operation,
      requiredPermission,
      resource: review.resource,
    });
    if (decision.kind === 'unavailable') {
      throw new Error('Review Identity authorization is unavailable.');
    }
    const { estateId, divisionId } = review.resource.scope;
    return (
      decision.kind === 'allowed' &&
      decision.actor.id === actor.id &&
      decision.actor.permissions.includes(requiredPermission) &&
      decision.scopes.some(
        (scope) =>
          scope.estateId === estateId && scope.divisionId === divisionId,
      )
    );
  }
}
