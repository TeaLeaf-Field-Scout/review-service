import {
  InvalidReviewInputError,
  InvalidReviewTransitionError,
  ReviewVersionConflictError,
} from './review-errors';
import type { ReviewStatus } from './review-status';

export interface ReviewActor {
  readonly id: string;
}

interface TransitionContext {
  readonly expectedVersion: number;
  readonly occurredAt: Date;
}

export type ReviewTransition = TransitionContext &
  (
    | {
        readonly action: 'claim' | 'verify' | 'CorrectionCancelled';
        readonly actor: ReviewActor;
        readonly reason?: string;
      }
    | {
        readonly action:
          'flag' | 'requestCorrection' | 'reopen' | 'CorrectionRejected';
        readonly actor: ReviewActor;
        readonly reason: string;
      }
    | {
        readonly action: 'RevisionApplied';
        readonly eventId: string;
      }
  );

export type ReviewAuditEntry = Readonly<{
  reviewId: string;
  action:
    | ReviewTransition['action']
    | 'correctionResubmitted'
    | 'correctionApproved'
    | 'scopeReconciled';
  from: ReviewStatus;
  to: ReviewStatus;
  version: number;
  occurredAt: string;
  actorId?: string;
  eventId?: string;
  reason?: string;
}>;

const transitions: Record<
  ReviewTransition['action'],
  { from: readonly ReviewStatus[]; to: ReviewStatus }
> = {
  claim: { from: ['submitted'], to: 'in_review' },
  verify: { from: ['in_review'], to: 'verified' },
  flag: { from: ['in_review'], to: 'flagged' },
  requestCorrection: { from: ['in_review'], to: 'correction_requested' },
  reopen: { from: ['verified', 'flagged'], to: 'in_review' },
  RevisionApplied: { from: ['correction_requested'], to: 'in_review' },
  CorrectionRejected: {
    from: ['correction_requested'],
    to: 'correction_requested',
  },
  CorrectionCancelled: {
    from: ['correction_requested'],
    to: 'correction_requested',
  },
};

function requireText(value: unknown, field: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new InvalidReviewInputError(field);
  }
}

export class Review {
  #status: ReviewStatus = 'submitted';
  #version = 1;
  readonly #history: ReviewAuditEntry[] = [];

  constructor(readonly id: string) {
    requireText(id, 'id');
  }

  static restore(id: string, history: readonly ReviewAuditEntry[]): Review {
    const review = new Review(id);
    for (const entry of history) {
      if (
        entry.reviewId !== id ||
        entry.version !== review.#version + 1 ||
        entry.from !== review.#status
      ) {
        throw new Error('Invalid committed Review history.');
      }
      review.#history.push(Object.freeze({ ...entry }));
      review.#version = entry.version;
      review.#status = entry.to;
    }
    return review;
  }

  get status(): ReviewStatus {
    return this.#status;
  }

  get version(): number {
    return this.#version;
  }

  get history(): readonly ReviewAuditEntry[] {
    return this.#history.slice();
  }

  apply(command: ReviewTransition): ReviewAuditEntry {
    const { action, expectedVersion, occurredAt } = command;
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
      throw new InvalidReviewInputError('expectedVersion');
    }
    if (expectedVersion !== this.#version) {
      throw new ReviewVersionConflictError(expectedVersion, this.#version);
    }

    if (
      !Object.hasOwn(transitions, action) ||
      !transitions[action].from.includes(this.#status) ||
      (this.#status === 'correction_requested' &&
        this.#history.some(
          (entry) =>
            entry.action === 'CorrectionRejected' ||
            entry.action === 'CorrectionCancelled',
        ))
    ) {
      throw new InvalidReviewTransitionError(this.#status, action);
    }
    if (
      !(occurredAt instanceof Date) ||
      !Number.isFinite(occurredAt.getTime())
    ) {
      throw new InvalidReviewInputError('occurredAt');
    }

    const source = this.auditSource(command);
    const entry: ReviewAuditEntry = Object.freeze({
      reviewId: this.id,
      action,
      from: this.#status,
      to: transitions[action].to,
      version: this.#version + 1,
      occurredAt: occurredAt.toISOString(),
      ...source,
    });

    this.#history.push(entry);
    this.#status = entry.to;
    this.#version = entry.version;
    return entry;
  }

  private auditSource(
    command: ReviewTransition,
  ): Pick<ReviewAuditEntry, 'actorId' | 'eventId' | 'reason'> {
    if (command.action === 'RevisionApplied') {
      requireText(command.eventId, 'eventId');
      return { eventId: command.eventId };
    }

    requireText(command.actor?.id, 'actor.id');
    if (
      command.reason !== undefined ||
      command.action === 'flag' ||
      command.action === 'requestCorrection' ||
      command.action === 'reopen' ||
      command.action === 'CorrectionRejected'
    ) {
      requireText(command.reason, 'reason');
    }
    return { actorId: command.actor.id, reason: command.reason };
  }
}
