import type { AuthenticatedReviewActor } from './review-authorization';
import type { ReviewScope } from './review-identity-port';

export interface CaptureRevisionReference {
  readonly observationId: string;
  readonly revisionId: string;
  readonly revisionNumber: number;
  /** Status reported by Capture. Its vocabulary awaits producer approval. */
  readonly status: string;
}

export interface CaptureReviewSnapshot {
  readonly observationId: string;
  readonly scope: ReviewScope;
  readonly currentSubmittedRevision: CaptureRevisionReference;
  readonly effectiveRevision: CaptureRevisionReference;
  /** Capture's report of correction correlation, distinct from Review workflow state. */
  readonly correction: {
    readonly correctionId: string;
    readonly status: string;
  } | null;
}

export interface CaptureReviewRequest {
  readonly actor: AuthenticatedReviewActor;
  readonly observationId: string;
  readonly scope: ReviewScope;
}

export type CaptureReviewResult =
  | { readonly kind: 'found'; readonly snapshot: CaptureReviewSnapshot }
  | {
      readonly kind:
        | 'unknown-observation'
        | 'missing-revision'
        | 'stale-revision'
        | 'invalid-correction-reference'
        | 'scope-denied'
        | 'inconsistent-reference'
        | 'unavailable';
    };

export interface ReviewCapturePort {
  /** Read Capture-owned references scoped to the requested observation. */
  readForReview(request: CaptureReviewRequest): Promise<CaptureReviewResult>;
}
