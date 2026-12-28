import type { Review, ReviewAuditEntry } from '../domain/review';
import type { ReviewResource } from './review-identity-port';

export interface ReviewQueueRecord {
  readonly id: string;
  readonly observationId: string;
  readonly estateId: string;
  readonly divisionId: string;
  readonly status: Review['status'];
  readonly version: number;
  readonly createdAt: Date;
}

export type ReviewHistoryEntry = Omit<ReviewAuditEntry, 'action' | 'from'> & {
  readonly action: ReviewAuditEntry['action'] | 'create';
  readonly from: ReviewAuditEntry['from'] | null;
};

export interface ReviewReadPage {
  readonly resource: ReviewResource;
  readonly effectiveRevisionId: string;
  readonly claimantActorId: string | null;
  readonly status: Review['status'];
  readonly version: number;
  readonly history: readonly ReviewHistoryEntry[];
}

export interface ReviewSnapshot {
  readonly review: Review;
  readonly resource: ReviewResource;
  readonly effectiveRevisionId: string;
  readonly claimantActorId: string | null;
  readonly creationAudit: Readonly<
    Pick<ReviewAuditEntry, 'occurredAt' | 'actorId' | 'eventId'>
  >;
}

export interface ReviewRequest {
  readonly actorId: string;
  readonly action: 'claim' | 'verify' | 'flag';
  readonly expectedVersion: number;
  readonly reason?: string;
  readonly idempotencyKey?: string;
}

export type ReviewReceipt =
  | { outcome: 'committed' | 'replayed'; transition: ReviewAuditEntry }
  | { outcome: 'version_conflict' | 'replay_conflict' | 'invalid_transition' };

export interface ReviewCommitContext {
  readonly snapshot: ReviewSnapshot;
  readonly request: ReviewRequest;
  readonly evaluatedRevisionId?: string;
}

export interface ReviewRepository {
  findSnapshot?(reviewId: string): Promise<ReviewSnapshot | undefined>;
  findReplay?(
    snapshot: ReviewSnapshot,
    request: ReviewRequest,
  ): Promise<ReviewReceipt | undefined>;
  /** Returns a detached aggregate with its committed history. */
  findById(reviewId: string): Promise<Review | undefined>;

  /**
   * Compare the persisted version and commit the next state and audit together.
   * A conflict or rejected write leaves both unchanged.
   */
  commit(
    expectedVersion: number,
    transition: ReviewAuditEntry,
    context?: ReviewCommitContext,
  ): Promise<'committed' | 'version_conflict' | ReviewReceipt>;
}
