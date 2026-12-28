import type { ReviewAuditEntry } from '../domain/review';
import type { ReviewResource } from './review-identity-port';

export const reviewDecisionPermission = 'review.decision.write_scoped';

export interface AuthenticatedReviewActor {
  readonly id: string;
  readonly permissions: readonly string[];
}

export function isAuthenticatedReviewActor(
  value: unknown,
): value is AuthenticatedReviewActor {
  if (typeof value !== 'object' || value === null) return false;
  const actor = value as Partial<AuthenticatedReviewActor>;
  return (
    typeof actor.id === 'string' &&
    !!actor.id.trim() &&
    Array.isArray(actor.permissions) &&
    [...actor.permissions].every(
      (permission: unknown) =>
        typeof permission === 'string' && !!permission.trim(),
    )
  );
}

export type ReviewOperation = 'claim' | 'verify' | 'flag';

export interface ReviewAuthorization {
  /**
   * Establish current resource access for this actor and operation, including
   * the estate/division pair and any approved claim or claimant rules.
   * The caller must supply authenticated context from a trusted boundary.
   */
  allows(
    actor: AuthenticatedReviewActor,
    operation: ReviewOperation,
    review: Readonly<{
      id: string;
      history: readonly ReviewAuditEntry[];
      resource?: ReviewResource;
      claimantActorId?: string | null;
    }>,
  ): Promise<boolean>;
}
