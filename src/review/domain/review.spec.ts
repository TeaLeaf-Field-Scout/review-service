import {
  InvalidReviewInputError,
  InvalidReviewTransitionError,
  ReviewVersionConflictError,
} from './review-errors';
import { reviewStatuses, type ReviewStatus } from './review-status';
import { Review, type ReviewTransition } from './review';

const occurredAt = new Date('2026-12-01T08:00:00.000Z');
const actor = { id: 'supervisor-1' };
const reason = 'Review evidence requires a second look.';

const actions = [
  'claim',
  'verify',
  'flag',
  'requestCorrection',
  'reopen',
  'RevisionApplied',
  'CorrectionRejected',
  'CorrectionCancelled',
] as const;

type Action = (typeof actions)[number];

function command(action: Action, expectedVersion: number): ReviewTransition {
  const context = { expectedVersion, occurredAt };
  return action === 'RevisionApplied'
    ? { ...context, action, eventId: 'revision-applied-1' }
    : { ...context, action, actor, reason };
}

const setupActions: Record<ReviewStatus, readonly Action[]> = {
  submitted: [],
  in_review: ['claim'],
  verified: ['claim', 'verify'],
  flagged: ['claim', 'flag'],
  correction_requested: ['claim', 'requestCorrection'],
};

function reviewIn(status: ReviewStatus): Review {
  const review = new Review('review-1');
  for (const action of setupActions[status]) {
    review.apply(command(action, review.version));
  }
  return review;
}

const allowed: Partial<
  Record<ReviewStatus, Partial<Record<Action, ReviewStatus>>>
> = {
  submitted: { claim: 'in_review' },
  in_review: {
    verify: 'verified',
    flag: 'flagged',
    requestCorrection: 'correction_requested',
  },
  verified: { reopen: 'in_review' },
  flagged: { reopen: 'in_review' },
  correction_requested: {
    RevisionApplied: 'in_review',
    CorrectionRejected: 'correction_requested',
    CorrectionCancelled: 'correction_requested',
  },
};

describe('Review', () => {
  it('starts submitted at version one', () => {
    const review = new Review('review-1');
    expect(review.status).toBe('submitted');
    expect(review.version).toBe(1);
    expect(review.history).toEqual([]);
  });

  describe.each(reviewStatuses)('from %s', (status) => {
    it.each(actions)('validates %s', (action) => {
      const review = reviewIn(status);
      const { version, history } = review;
      const input = command(action, version);
      const target = allowed[status]?.[action];

      if (target === undefined) {
        expect(() => review.apply(input)).toThrow(InvalidReviewTransitionError);
        expect(review.status).toBe(status);
        expect(review.version).toBe(version);
        expect(review.history).toEqual(history);
        return;
      }

      const entry = review.apply(input);
      expect(review.status).toBe(target);
      expect(review.version).toBe(version + 1);
      expect(review.history).toEqual([...history, entry]);
      expect(entry).toMatchObject({
        reviewId: review.id,
        action,
        from: status,
        to: target,
        version: version + 1,
        occurredAt: occurredAt.toISOString(),
        ...(action === 'RevisionApplied'
          ? { eventId: 'revision-applied-1' }
          : { actorId: actor.id, reason }),
      });
    });
  });

  it.each(['verified', 'flagged'] as const)(
    'retains an immutable reopen audit entry for %s',
    (status) => {
      const review = reviewIn(status);
      const timestamp = new Date(occurredAt);
      const reopeningActor = { id: actor.id };
      const entry = review.apply({
        action: 'reopen',
        actor: reopeningActor,
        reason,
        occurredAt: timestamp,
        expectedVersion: 3,
      });

      timestamp.setUTCFullYear(2000);
      reopeningActor.id = 'another-actor';
      expect(Reflect.set(entry, 'reason', 'changed')).toBe(false);
      expect(Reflect.deleteProperty(review.history, '2')).toBe(true);
      expect(review.history[2]).toEqual({
        reviewId: review.id,
        action: 'reopen',
        from: status,
        to: 'in_review',
        version: 4,
        occurredAt: occurredAt.toISOString(),
        actorId: actor.id,
        reason,
      });
    },
  );

  it.each([1, 3])(
    'rejects conflicting version %i without changing state',
    (version) => {
      const review = reviewIn('in_review');
      const history = review.history;
      const attempt = () => review.apply(command('verify', version));

      expect(attempt).toThrow(ReviewVersionConflictError);
      expect(attempt).toThrow(
        expect.objectContaining({
          expectedVersion: version,
          currentVersion: 2,
        }),
      );
      expect(review.status).toBe('in_review');
      expect(review.version).toBe(2);
      expect(review.history).toEqual(history);
    },
  );

  it.each([
    ['in_review', 'verify', { actor: undefined }, 'actor.id'],
    ['in_review', 'flag', { actor: { id: ' ' } }, 'actor.id'],
    ['in_review', 'flag', { reason: undefined }, 'reason'],
    ['in_review', 'requestCorrection', { reason: ' ' }, 'reason'],
    ['verified', 'reopen', { actor: undefined }, 'actor.id'],
    ['flagged', 'reopen', { reason: ' ' }, 'reason'],
    ['verified', 'reopen', { occurredAt: new Date(NaN) }, 'occurredAt'],
    ['correction_requested', 'RevisionApplied', { eventId: '' }, 'eventId'],
    ['correction_requested', 'CorrectionRejected', { reason: '' }, 'reason'],
    [
      'correction_requested',
      'CorrectionCancelled',
      { actor: undefined },
      'actor.id',
    ],
    ['submitted', 'claim', { expectedVersion: 0 }, 'expectedVersion'],
  ] as const)(
    'rejects invalid input for %s / %s (%j)',
    (status, action, patch, field) => {
      const review = reviewIn(status);
      const { version, history } = review;
      const attempt = () =>
        review.apply({
          ...command(action, version),
          ...patch,
        } as ReviewTransition);

      expect(attempt).toThrow(InvalidReviewInputError);
      expect(attempt).toThrow(expect.objectContaining({ field }));
      expect(review.history).toEqual(history);
      expect(review.status).toBe(status);
      expect(review.version).toBe(version);
    },
  );

  it('accepts verification without a decision note', () => {
    const review = reviewIn('in_review');
    review.apply({ action: 'verify', actor, occurredAt, expectedVersion: 2 });
    expect(review.status).toBe('verified');
  });

  it.each(['CorrectionRejected', 'CorrectionCancelled'] as const)(
    'keeps the base Review locked after %s',
    (action) => {
      const review = reviewIn('correction_requested');
      review.apply(command(action, review.version));
      expect(() =>
        review.apply(command('RevisionApplied', review.version)),
      ).toThrow(InvalidReviewTransitionError);
      expect(review.status).toBe('correction_requested');
    },
  );

  it('rejects correction approval and resubmission as review transitions', () => {
    const review = reviewIn('correction_requested');
    const input = command('CorrectionCancelled', review.version);

    for (const action of ['CorrectionApproved', 'CorrectionResubmitted']) {
      expect(() =>
        review.apply({ ...input, action } as ReviewTransition),
      ).toThrow(InvalidReviewTransitionError);
    }
    expect(review.status).toBe('correction_requested');
    expect(review.version).toBe(3);
  });
});
