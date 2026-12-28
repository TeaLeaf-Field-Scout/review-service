import type { ReviewRepository } from '../../application/review-repository';
import { Review, type ReviewAuditEntry } from '../../domain/review';

function replay(review: Review, entry: ReviewAuditEntry): void {
  const { action, actorId, eventId, reason } = entry;
  if (
    action === 'correctionResubmitted' ||
    action === 'correctionApproved' ||
    action === 'scopeReconciled'
  ) {
    throw new Error('Unsupported in-memory Review transition.');
  }
  const context = {
    expectedVersion: entry.version - 1,
    occurredAt: new Date(entry.occurredAt),
  };
  if (action === 'RevisionApplied') {
    review.apply({ ...context, action, eventId: eventId ?? '' });
    return;
  }
  const actor = { id: actorId ?? '' };
  if (
    action === 'claim' ||
    action === 'verify' ||
    action === 'CorrectionCancelled'
  ) {
    review.apply({ ...context, action, actor, reason });
    return;
  }
  review.apply({ ...context, action, actor, reason: reason ?? '' });
}

function copy(source: Review): Review {
  return Review.restore(source.id, source.history);
}

interface FailureHooks {
  readonly beforeStateWrite?: () => void;
  readonly beforeAuditWrite?: () => void;
}

export class InMemoryReviewRepository implements ReviewRepository {
  private readonly reviews = new Map<string, Review>();

  constructor(
    seed: readonly Review[] = [],
    private readonly hooks: FailureHooks = {},
  ) {
    for (const review of seed) {
      this.reviews.set(review.id, copy(review));
    }
  }

  findById(reviewId: string): Promise<Review | undefined> {
    const stored = this.reviews.get(reviewId);
    return Promise.resolve(stored && copy(stored));
  }

  async commit(
    expectedVersion: number,
    transition: ReviewAuditEntry,
  ): Promise<'committed' | 'version_conflict'> {
    const { reviewId, action, version, from, to } = transition;
    const stored = this.reviews.get(reviewId);
    if (!stored || stored.version !== expectedVersion) {
      return 'version_conflict';
    }
    if (
      (action !== 'claim' && action !== 'verify' && action !== 'flag') ||
      version !== expectedVersion + 1 ||
      from !== stored.status
    ) {
      throw new Error('Invalid core review transition for persistence.');
    }

    // The compare and publish are synchronous. Only the staged aggregate
    // contains the new state and audit until both write steps have succeeded.
    this.hooks.beforeStateWrite?.();
    const staged = copy(stored);
    replay(staged, transition);
    if (staged.status !== to) {
      throw new Error('Review transition does not match the resulting state.');
    }
    this.hooks.beforeAuditWrite?.();
    if (this.reviews.get(reviewId) !== stored) {
      return 'version_conflict';
    }
    this.reviews.set(reviewId, staged);
    return 'committed';
  }
}
