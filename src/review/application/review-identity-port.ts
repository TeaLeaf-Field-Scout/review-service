import type {
  AuthenticatedReviewActor,
  ReviewOperation,
} from './review-authorization';

export interface ReviewScope {
  readonly estateId: string;
  readonly divisionId: string;
}

export interface ReviewResource {
  readonly reviewId: string;
  readonly observationId: string;
  readonly scope: ReviewScope;
}

export interface ReviewIdentityRequest {
  readonly actor: AuthenticatedReviewActor;
  readonly operation: ReviewOperation;
  readonly resource: ReviewResource;
  readonly requiredPermission: string;
}

export type ReviewIdentityFailure =
  | 'invalid-actor'
  | 'expired'
  | 'revoked'
  | 'permission-denied'
  | 'scope-denied'
  | 'resource-denied'
  | 'unavailable';

export type ReviewIdentityDecision =
  | {
      readonly kind: 'allowed';
      readonly actor: AuthenticatedReviewActor;
      readonly scopes: readonly ReviewScope[];
    }
  | { readonly kind: ReviewIdentityFailure };

export interface ReviewIdentityPort {
  /** Resolve current authority for this exact request using trusted actor context. */
  authorize(request: ReviewIdentityRequest): Promise<ReviewIdentityDecision>;
}
