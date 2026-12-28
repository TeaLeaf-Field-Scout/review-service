import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, gt, or, sql } from 'drizzle-orm';
import type { ReviewScope } from '../../application/review-identity-port';
import {
  reviewHistoryPageSize,
  type ReviewQueueQuery,
} from '../../application/review-queries';
import type {
  ReviewCommitContext,
  ReviewQueueRecord,
  ReviewReadPage,
  ReviewHistoryEntry,
  ReviewReceipt,
  ReviewRepository,
  ReviewRequest,
  ReviewSnapshot,
} from '../../application/review-repository';
import { Review, type ReviewAuditEntry } from '../../domain/review';
import type { ReviewDatabase } from './review-database';
import { ReviewWorkflowStore } from './review-workflow-store';
import { reviews, reviewTransitions } from './schema';

type Row = typeof reviewTransitions.$inferSelect;
type StoreResult = Awaited<ReturnType<ReviewWorkflowStore['commit']>>;

const actions = {
  claim: 'claim',
  verify: 'verify',
  flag: 'flag',
  reopen: 'reopen',
  request_correction: 'requestCorrection',
  resubmit_correction: 'correctionResubmitted',
  approve_correction: 'correctionApproved',
  apply_correction: 'RevisionApplied',
  reject_correction: 'CorrectionRejected',
  cancel_correction: 'CorrectionCancelled',
  reconcile_scope: 'scopeReconciled',
} as const satisfies Record<
  Exclude<Row['action'], 'create'>,
  ReviewAuditEntry['action']
>;

function toAudit(
  row: Pick<
    Row,
    | 'action'
    | 'reviewId'
    | 'fromStatus'
    | 'toStatus'
    | 'reviewVersion'
    | 'createdAt'
    | 'actorId'
    | 'reason'
    | 'producerEventId'
  >,
): ReviewAuditEntry {
  if (row.action === 'create' || !row.fromStatus) {
    throw new Error('Invalid stored Review transition.');
  }
  return Object.freeze({
    reviewId: row.reviewId,
    action: actions[row.action],
    from: row.fromStatus,
    to: row.toStatus,
    version: row.reviewVersion,
    occurredAt: new Date(row.createdAt).toISOString(),
    ...(row.actorId !== null && {
      actorId: row.actorId,
      reason: row.reason ?? undefined,
    }),
    ...(row.producerEventId !== null && { eventId: row.producerEventId }),
  });
}

function commandKey(reviewId: string, request: ReviewRequest) {
  const { actorId, action, expectedVersion, reason, idempotencyKey } = request;
  return {
    reviewId,
    sourceNamespace: `review.command/v1/${actorId}`,
    replayKey:
      idempotencyKey === undefined
        ? `generated/${randomUUID()}`
        : `client/${idempotencyKey}`,
    requestHash: createHash('sha256')
      .update(
        JSON.stringify([
          reviewId,
          actorId,
          action,
          expectedVersion,
          reason ?? null,
        ]),
      )
      .digest(),
  };
}

function toReceipt(
  result: StoreResult,
  snapshot: ReviewSnapshot,
): ReviewReceipt {
  if (!('receipt' in result)) return result;
  const { estateId, divisionId } = snapshot.resource.scope;
  if (
    result.receipt.estateId !== estateId ||
    result.receipt.divisionId !== divisionId
  ) {
    return { outcome: 'version_conflict' };
  }
  return { outcome: result.outcome, transition: toAudit(result.receipt) };
}

function inReadScope(scopes: readonly ReviewScope[]) {
  if (scopes.length === 0) return sql`false`;
  // Let PostgreSQL use the queue index for a short list of exact scope pairs.
  if (scopes.length <= 32) {
    return or(
      ...scopes.map(({ estateId, divisionId }) =>
        and(eq(reviews.estateId, estateId), eq(reviews.divisionId, divisionId)),
      ),
    );
  }
  // Bind larger sets as one parameter to avoid an oversized SQL predicate.
  return sql`exists (
    select 1 from jsonb_to_recordset(${JSON.stringify(scopes)}::jsonb)
      as allowed("estateId" text, "divisionId" text)
    where allowed."estateId" = ${reviews.estateId}
      and allowed."divisionId" = ${reviews.divisionId}
  )`;
}

export class PostgresReviewRepository implements ReviewRepository {
  constructor(private readonly database: ReviewDatabase) {}

  async findById(reviewId: string): Promise<Review | undefined> {
    return (await this.findSnapshot(reviewId))?.review;
  }

  async listQueue(
    scopes: readonly ReviewScope[],
    query: ReviewQueueQuery,
  ): Promise<ReviewQueueRecord[]> {
    return this.database.client
      .select({
        id: reviews.id,
        observationId: reviews.observationId,
        estateId: reviews.estateId,
        divisionId: reviews.divisionId,
        status: reviews.status,
        version: reviews.version,
        createdAt: reviews.createdAt,
      })
      .from(reviews)
      .where(
        and(
          inReadScope(scopes),
          query.status === undefined
            ? undefined
            : eq(reviews.status, query.status),
        ),
      )
      .orderBy(
        sql`${reviews.createdAt} desc nulls last`,
        sql`${reviews.id} desc nulls last`,
      )
      .limit(query.limit + 1)
      .offset(query.offset);
  }

  async findReadPage(
    reviewId: string,
    scopes: readonly ReviewScope[],
    afterVersion: number,
  ): Promise<ReviewReadPage | undefined> {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(reviewId))
      return undefined;
    const rows = await this.database.client
      .select({
        observationId: reviews.observationId,
        estateId: reviews.estateId,
        divisionId: reviews.divisionId,
        effectiveRevisionId: reviews.effectiveRevisionId,
        claimantActorId: reviews.claimantActorId,
        status: reviews.status,
        version: reviews.version,
        audit: {
          action: reviewTransitions.action,
          reviewId: reviewTransitions.reviewId,
          fromStatus: reviewTransitions.fromStatus,
          toStatus: reviewTransitions.toStatus,
          reviewVersion: reviewTransitions.reviewVersion,
          createdAt: reviewTransitions.createdAt,
          actorId: reviewTransitions.actorId,
          reason: reviewTransitions.reason,
          producerEventId: reviewTransitions.producerEventId,
        },
      })
      .from(reviews)
      .leftJoin(
        reviewTransitions,
        and(
          eq(reviews.id, reviewTransitions.reviewId),
          gt(reviewTransitions.reviewVersion, afterVersion),
        ),
      )
      .where(and(eq(reviews.id, reviewId), inReadScope(scopes)))
      .orderBy(asc(reviewTransitions.reviewVersion))
      .limit(reviewHistoryPageSize + 1);
    const first = rows[0];
    if (!first) return undefined;
    const history = rows.flatMap<ReviewHistoryEntry>(({ audit }) => {
      if (!audit) return [];
      if (audit.action !== 'create') return [toAudit(audit)];
      return [
        {
          reviewId: audit.reviewId,
          action: 'create' as const,
          from: null,
          to: audit.toStatus,
          version: audit.reviewVersion,
          occurredAt: audit.createdAt.toISOString(),
          actorId: audit.actorId ?? undefined,
          eventId: audit.producerEventId ?? undefined,
        },
      ];
    });
    const expectedLength = Math.min(
      reviewHistoryPageSize + 1,
      Math.max(0, first.version - afterVersion),
    );
    if (
      history.length !== expectedLength ||
      history.some(
        (entry, index) => entry.version !== afterVersion + index + 1,
      ) ||
      (history.length > 0 &&
        history.at(-1)?.version === first.version &&
        history.at(-1)?.to !== first.status)
    )
      throw new Error('Review state differs from its audit history.');
    return {
      resource: {
        reviewId,
        observationId: first.observationId,
        scope: { estateId: first.estateId, divisionId: first.divisionId },
      },
      effectiveRevisionId: first.effectiveRevisionId,
      claimantActorId: first.claimantActorId,
      status: first.status,
      version: first.version,
      history,
    };
  }

  async findSnapshot(
    reviewId: string,
    scopes?: readonly ReviewScope[],
  ): Promise<ReviewSnapshot | undefined> {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(reviewId))
      return undefined;
    const rows = await this.database.client
      .select({ state: reviews, audit: reviewTransitions })
      .from(reviews)
      .leftJoin(reviewTransitions, eq(reviews.id, reviewTransitions.reviewId))
      .where(and(eq(reviews.id, reviewId), scopes && inReadScope(scopes)))
      .orderBy(asc(reviewTransitions.reviewVersion));
    const first = rows[0];
    if (!first) return undefined;
    const { state, audit } = first;
    if (audit?.action !== 'create' || audit.reviewVersion !== 1) {
      throw new Error('Review creation audit is missing.');
    }
    const history = rows.slice(1).map(({ audit }) => {
      if (!audit) throw new Error('Review audit is missing.');
      return toAudit(audit);
    });
    const review = Review.restore(state.id, history);
    if (review.version !== state.version || review.status !== state.status) {
      throw new Error('Review state differs from its audit history.');
    }
    return {
      review,
      resource: {
        reviewId: state.id,
        observationId: state.observationId,
        scope: { estateId: state.estateId, divisionId: state.divisionId },
      },
      claimantActorId: state.claimantActorId,
      effectiveRevisionId: state.effectiveRevisionId,
      creationAudit: {
        occurredAt: new Date(audit.createdAt).toISOString(),
        actorId: audit.actorId ?? undefined,
        eventId: audit.producerEventId ?? undefined,
      },
    };
  }

  async findReplay(
    snapshot: ReviewSnapshot,
    request: ReviewRequest,
  ): Promise<ReviewReceipt | undefined> {
    if (request.idempotencyKey === undefined) return undefined;
    const result = await new ReviewWorkflowStore(
      this.database.client,
    ).findReplay(
      { ...snapshot.resource.scope, version: request.expectedVersion },
      commandKey(snapshot.resource.reviewId, request),
    );
    return result && toReceipt(result, snapshot);
  }

  async commit(
    expectedVersion: number,
    transition: ReviewAuditEntry,
    context?: ReviewCommitContext,
  ): Promise<ReviewReceipt> {
    if (!context)
      throw new Error(
        'PostgreSQL Review writes require the authorized snapshot.',
      );
    const { snapshot, request, evaluatedRevisionId } = context;
    const { actorId, action } = request;
    if (
      transition.reviewId !== snapshot.resource.reviewId ||
      transition.version !== expectedVersion + 1 ||
      request.expectedVersion !== expectedVersion ||
      transition.actorId !== actorId ||
      transition.action !== action ||
      transition.reason !== request.reason ||
      (action !== 'claim' &&
        evaluatedRevisionId !== snapshot.effectiveRevisionId)
    )
      return { outcome: 'invalid_transition' };

    const { scope } = snapshot.resource;
    const result = await new ReviewWorkflowStore(this.database.client).commit(
      { ...scope, version: expectedVersion },
      {
        ...commandKey(transition.reviewId, request),
        ...scope,
        actorId,
        action,
        fromStatus: transition.from,
        toStatus: transition.to,
        reason: transition.reason,
        evaluatedRevisionId,
        previousEffectiveRevisionId: snapshot.effectiveRevisionId,
        resultingEffectiveRevisionId: snapshot.effectiveRevisionId,
        resultingClaimantActorId:
          action === 'claim' ? actorId : snapshot.claimantActorId,
      },
      true,
    );
    return toReceipt(result, snapshot);
  }
}
