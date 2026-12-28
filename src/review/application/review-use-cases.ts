import {
  InvalidReviewInputError,
  InvalidReviewTransitionError,
} from '../domain/review-errors';
import type { ReviewAuditEntry } from '../domain/review';
import {
  reviewDecisionPermission,
  type AuthenticatedReviewActor,
  type ReviewAuthorization,
} from './review-authorization';
import type { ReviewCapturePort } from './review-capture-port';
import type {
  ReviewReceipt,
  ReviewRepository,
  ReviewRequest,
  ReviewSnapshot,
} from './review-repository';

export interface ReviewCommandInput {
  readonly reviewId: string;
  readonly expectedVersion: number;
  readonly idempotencyKey?: string;
}

export interface VerifyReviewInput extends ReviewCommandInput {
  readonly note?: string;
}

export interface FlagReviewInput extends ReviewCommandInput {
  readonly reason: string;
}

export type ReviewApplicationResult =
  | { readonly ok: true; readonly transition: ReviewAuditEntry }
  | {
      readonly ok: false;
      readonly code: 'invalid_input';
      readonly field: string;
    }
  | {
      readonly ok: false;
      readonly code:
        | 'not_found'
        | 'forbidden'
        | 'authorization_unavailable'
        | 'version_conflict'
        | 'replay_conflict'
        | 'capture_unavailable'
        | 'revision_conflict'
        | 'correction_unavailable'
        | 'invalid_transition'
        | 'persistence_failure';
    };

type CommandDetails =
  | { action: 'claim' }
  | { action: 'verify'; reason?: string }
  | { action: 'flag'; reason: string };

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function receiptResult(receipt: ReviewReceipt): ReviewApplicationResult {
  if ('transition' in receipt)
    return { ok: true, transition: receipt.transition };
  return { ok: false, code: receipt.outcome };
}

async function evaluateRevision(
  capture: ReviewCapturePort | undefined,
  actor: AuthenticatedReviewActor,
  snapshot: ReviewSnapshot,
): Promise<'matched' | 'capture_unavailable' | 'revision_conflict'> {
  if (!capture) return 'capture_unavailable';
  const { observationId, scope } = snapshot.resource;
  try {
    const result = await capture.readForReview({ actor, observationId, scope });
    if (result.kind === 'unavailable') return 'capture_unavailable';
    if (result.kind !== 'found') return 'revision_conflict';
    const { snapshot: source } = result;
    const { effectiveRevision, currentSubmittedRevision } = source;
    if (
      source.observationId !== observationId ||
      source.scope.estateId !== scope.estateId ||
      source.scope.divisionId !== scope.divisionId ||
      effectiveRevision.observationId !== observationId ||
      currentSubmittedRevision.observationId !== observationId ||
      effectiveRevision.revisionId !== snapshot.effectiveRevisionId ||
      !hasText(currentSubmittedRevision.revisionId) ||
      ![
        effectiveRevision.revisionNumber,
        currentSubmittedRevision.revisionNumber,
      ].every((version) => Number.isSafeInteger(version) && version > 0) ||
      (effectiveRevision.revisionId === currentSubmittedRevision.revisionId) !==
        (effectiveRevision.revisionNumber ===
          currentSubmittedRevision.revisionNumber)
    )
      return 'revision_conflict';
    return 'matched';
  } catch {
    return 'capture_unavailable';
  }
}

class ReviewCommand {
  constructor(
    private readonly repository: ReviewRepository,
    private readonly authorization: ReviewAuthorization,
    private readonly now: () => Date = () => new Date(),
    private readonly capture?: ReviewCapturePort,
  ) {}

  protected async run(
    actor: AuthenticatedReviewActor,
    input: ReviewCommandInput,
    details: CommandDetails,
  ): Promise<ReviewApplicationResult> {
    const { action } = details;
    const { reviewId, expectedVersion, idempotencyKey } = input;
    if (!hasText(actor?.id)) {
      return { ok: false, code: 'invalid_input', field: 'actor.id' };
    }
    if (!hasText(reviewId)) {
      return { ok: false, code: 'invalid_input', field: 'reviewId' };
    }
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
      return { ok: false, code: 'invalid_input', field: 'expectedVersion' };
    }
    if (
      idempotencyKey !== undefined &&
      (!hasText(idempotencyKey) ||
        idempotencyKey.includes('\0') ||
        Buffer.byteLength(idempotencyKey) > 256)
    ) {
      return { ok: false, code: 'invalid_input', field: 'idempotencyKey' };
    }
    if (action === 'flag' && !hasText(details.reason)) {
      return { ok: false, code: 'invalid_input', field: 'reason' };
    }
    if (
      action === 'verify' &&
      details.reason !== undefined &&
      !hasText(details.reason)
    ) {
      return { ok: false, code: 'invalid_input', field: 'note' };
    }
    if (
      action !== 'claim' &&
      (!Array.isArray(actor.permissions) ||
        !actor.permissions.includes(reviewDecisionPermission))
    ) {
      return { ok: false, code: 'forbidden' };
    }

    let review;
    let snapshot;
    try {
      if (this.repository.findSnapshot) {
        snapshot = await this.repository.findSnapshot(reviewId);
        review = snapshot?.review;
      } else {
        review = await this.repository.findById(reviewId);
      }
    } catch {
      return { ok: false, code: 'persistence_failure' };
    }
    if (!review) {
      return { ok: false, code: 'not_found' };
    }

    try {
      const allowed = await this.authorization.allows(actor, action, {
        id: review.id,
        history: review.history,
        ...(snapshot && {
          resource: snapshot.resource,
          claimantActorId: snapshot.claimantActorId,
        }),
      });
      if (allowed !== true) {
        return { ok: false, code: 'forbidden' };
      }
    } catch {
      return { ok: false, code: 'authorization_unavailable' };
    }
    const request: ReviewRequest = {
      actorId: actor.id,
      action,
      expectedVersion,
      reason: 'reason' in details ? details.reason : undefined,
      idempotencyKey,
    };
    if (snapshot && idempotencyKey !== undefined) {
      try {
        const prior = await this.repository.findReplay?.(snapshot, request);
        if (prior) return receiptResult(prior);
      } catch {
        return { ok: false, code: 'persistence_failure' };
      }
    }
    if (review.version !== expectedVersion) {
      return { ok: false, code: 'version_conflict' };
    }

    let transition;
    try {
      transition = review.apply({
        ...details,
        actor,
        expectedVersion,
        occurredAt: this.now(),
      });
    } catch (error) {
      if (error instanceof InvalidReviewTransitionError) {
        return { ok: false, code: 'invalid_transition' };
      }
      if (error instanceof InvalidReviewInputError) {
        return { ok: false, code: 'invalid_input', field: error.field };
      }
      throw error;
    }

    let evaluatedRevisionId;
    if (snapshot && action !== 'claim') {
      const evaluation = await evaluateRevision(this.capture, actor, snapshot);
      if (evaluation !== 'matched') return { ok: false, code: evaluation };
      evaluatedRevisionId = snapshot.effectiveRevisionId;
    }

    try {
      const outcome = snapshot
        ? await this.repository.commit(expectedVersion, transition, {
            snapshot,
            request,
            evaluatedRevisionId,
          })
        : await this.repository.commit(expectedVersion, transition);
      if (typeof outcome !== 'string') return receiptResult(outcome);
      return outcome === 'committed'
        ? { ok: true, transition }
        : { ok: false, code: 'version_conflict' };
    } catch {
      return { ok: false, code: 'persistence_failure' };
    }
  }
}

export class ClaimReview extends ReviewCommand {
  execute(actor: AuthenticatedReviewActor, input: ReviewCommandInput) {
    return this.run(actor, input, { action: 'claim' });
  }
}

export class VerifyReview extends ReviewCommand {
  execute(actor: AuthenticatedReviewActor, input: VerifyReviewInput) {
    return this.run(actor, input, { action: 'verify', reason: input.note });
  }
}

export class FlagReview extends ReviewCommand {
  execute(actor: AuthenticatedReviewActor, input: FlagReviewInput) {
    return this.run(actor, input, { action: 'flag', reason: input.reason });
  }
}

export class RequestReviewCorrection {
  execute(
    _actor: AuthenticatedReviewActor,
    _input: FlagReviewInput,
  ): ReviewApplicationResult {
    return { ok: false, code: 'correction_unavailable' };
  }
}
