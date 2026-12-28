import { and, eq, sql } from 'drizzle-orm';
import type { ReviewDatabase } from './review-database';
import { correctionRequests, reviews, reviewTransitions } from './schema';

type Audit = typeof reviewTransitions.$inferInsert;
type Receipt = typeof reviewTransitions.$inferSelect;
type Correction = typeof correctionRequests.$inferSelect;
type Client = ReviewDatabase['client'];
type Transaction = Parameters<Parameters<Client['transaction']>[0]>[0];

type Result =
  | { outcome: 'committed' | 'replayed'; receipt: Receipt }
  | { outcome: 'version_conflict' | 'replay_conflict' | 'invalid_transition' };

type Change = Omit<Audit, 'createdAt' | 'reviewVersion'>;
type ExpectedReview = {
  version: number;
  estateId: string;
  divisionId: string;
};

const transitions = {
  claim: ['submitted', 'in_review'],
  verify: ['in_review', 'verified'],
  flag: ['in_review', 'flagged'],
  request_correction: ['in_review', 'correction_requested'],
  resubmit_correction: ['correction_requested', 'correction_requested'],
  approve_correction: ['correction_requested', 'correction_requested'],
  apply_correction: ['correction_requested', 'in_review'],
  reject_correction: ['correction_requested', 'correction_requested'],
  cancel_correction: ['correction_requested', 'correction_requested'],
} as const;
const correctionTransitions = {
  resubmit_correction: ['requested', 'resubmitted'],
  approve_correction: ['resubmitted', 'approved'],
  apply_correction: ['approved', 'applied'],
  reject_correction: ['resubmitted', 'rejected'],
  cancel_correction: ['requested', 'cancelled'],
} as const;

async function replay(
  tx: Transaction,
  audit: Pick<
    Audit,
    'reviewId' | 'sourceNamespace' | 'replayKey' | 'requestHash'
  >,
  scope?: Pick<ExpectedReview, 'estateId' | 'divisionId'>,
): Promise<Result | undefined> {
  const [receipt] = await tx
    .select()
    .from(reviewTransitions)
    .where(
      and(
        eq(reviewTransitions.reviewId, audit.reviewId),
        eq(reviewTransitions.sourceNamespace, audit.sourceNamespace),
        eq(reviewTransitions.replayKey, audit.replayKey),
      ),
    );
  if (!receipt) return undefined;
  if (
    scope &&
    (receipt.estateId !== scope.estateId ||
      receipt.divisionId !== scope.divisionId)
  )
    return { outcome: 'version_conflict' };
  return receipt.requestHash.equals(audit.requestHash)
    ? { outcome: 'replayed', receipt }
    : { outcome: 'replay_conflict' };
}

async function append(tx: Transaction, audit: Audit): Promise<Result> {
  const [receipt] = await tx
    .insert(reviewTransitions)
    .values(audit)
    .returning();
  return { outcome: 'committed', receipt };
}

function validCorrection(change: Change, correction: Correction): boolean {
  const action = change.action;
  if (!(action in correctionTransitions)) return false;
  const [from, to] =
    correctionTransitions[action as keyof typeof correctionTransitions];
  const candidate = change.submittedRevisionId ?? null;
  return (
    correction.status === from &&
    change.fromCorrectionStatus === from &&
    change.toCorrectionStatus === to &&
    change.correctionVersion === correction.version + 1 &&
    change.previousEffectiveRevisionId === correction.baseRevisionId &&
    (action === 'resubmit_correction' ||
      candidate === correction.submittedRevisionId) &&
    (action !== 'apply_correction' ||
      change.resultingEffectiveRevisionId === candidate)
  );
}

/**
 * Internal transaction primitives. Callers must validate actor/producer
 * authority, resource scope, canonical request digest and Capture correlation
 * before committing, and authorize disclosure before returning a receipt.
 */
export class ReviewWorkflowStore {
  constructor(private readonly db: Client) {}

  findReplay(
    expected: ExpectedReview,
    key: Pick<
      Audit,
      'reviewId' | 'sourceNamespace' | 'replayKey' | 'requestHash'
    >,
  ): Promise<Result | undefined> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(reviews)
        .where(eq(reviews.id, key.reviewId))
        .for('share');
      if (
        !current ||
        current.estateId !== expected.estateId ||
        current.divisionId !== expected.divisionId
      ) {
        return { outcome: 'version_conflict' };
      }
      return replay(tx, key, expected);
    });
  }

  create(
    observationId: string,
    entry: Omit<
      Change,
      | 'reviewId'
      | 'action'
      | 'fromStatus'
      | 'toStatus'
      | 'previousEffectiveRevisionId'
      | 'resultingClaimantActorId'
    >,
  ): Promise<Result> {
    return this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(reviews)
        .values({
          observationId,
          estateId: entry.estateId,
          divisionId: entry.divisionId,
          effectiveRevisionId: entry.resultingEffectiveRevisionId,
        })
        .onConflictDoNothing({ target: reviews.observationId })
        .returning();

      if (!created) {
        const [existing] = await tx
          .select({ id: reviews.id })
          .from(reviews)
          .where(eq(reviews.observationId, observationId));
        return (
          (await replay(tx, { ...entry, reviewId: existing.id })) ?? {
            outcome: 'version_conflict',
          }
        );
      }
      return append(tx, {
        ...entry,
        reviewId: created.id,
        reviewVersion: 1,
        action: 'create',
        toStatus: 'submitted',
      });
    });
  }

  commit(
    expected: ExpectedReview,
    change: Change,
    requireReceiptScope = false,
  ): Promise<Result> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(reviews)
        .where(eq(reviews.id, change.reviewId))
        .for('update');
      if (!current) return { outcome: 'version_conflict' };
      const sameScope =
        current.estateId === expected.estateId &&
        current.divisionId === expected.divisionId;
      if (requireReceiptScope && !sameScope)
        return { outcome: 'version_conflict' };
      const prior = await replay(
        tx,
        change,
        requireReceiptScope ? expected : undefined,
      );
      if (prior) return prior;
      if (
        current.version !== expected.version ||
        !sameScope ||
        current.status !== change.fromStatus ||
        current.effectiveRevisionId !== change.previousEffectiveRevisionId
      ) {
        return { outcome: 'version_conflict' };
      }

      const { action } = change;
      const statusPair = Object.hasOwn(transitions, action)
        ? transitions[action as keyof typeof transitions]
        : undefined;
      const validStatus = statusPair
        ? current.status === statusPair[0] && change.toStatus === statusPair[1]
        : (action === 'reopen' &&
            ['verified', 'flagged'].includes(current.status) &&
            change.toStatus === 'in_review') ||
          (action === 'reconcile_scope' && current.status === change.toStatus);
      if (
        !validStatus ||
        (action !== 'apply_correction' &&
          current.effectiveRevisionId !==
            change.resultingEffectiveRevisionId) ||
        (action !== 'reconcile_scope' &&
          (current.estateId !== change.estateId ||
            current.divisionId !== change.divisionId))
      ) {
        return { outcome: 'invalid_transition' };
      }

      if (
        [
          'claim',
          'verify',
          'flag',
          'reopen',
          'request_correction',
          'apply_correction',
        ].includes(action)
      ) {
        const [locked] = await tx
          .select({ id: correctionRequests.id })
          .from(correctionRequests)
          .where(
            and(
              eq(correctionRequests.reviewId, current.id),
              eq(
                correctionRequests.baseRevisionId,
                change.resultingEffectiveRevisionId,
              ),
            ),
          )
          .limit(1);
        if (locked) return { outcome: 'invalid_transition' };
      }

      if (action === 'request_correction') {
        if (
          !change.correctionId ||
          !change.actorId ||
          !change.reason ||
          change.toCorrectionStatus !== 'requested' ||
          change.submittedRevisionId != null
        ) {
          return { outcome: 'invalid_transition' };
        }
        await tx.insert(correctionRequests).values({
          id: change.correctionId,
          reviewId: current.id,
          baseRevisionId: current.effectiveRevisionId,
          requestedByActorId: change.actorId,
          requestReason: change.reason,
        });
      } else if (Object.hasOwn(correctionTransitions, action)) {
        if (!change.correctionId) return { outcome: 'invalid_transition' };
        const [correction] = await tx
          .select()
          .from(correctionRequests)
          .where(
            and(
              eq(correctionRequests.id, change.correctionId),
              eq(correctionRequests.reviewId, current.id),
            ),
          )
          .for('update');
        if (!correction || !validCorrection(change, correction))
          return { outcome: 'invalid_transition' };
        const { rowCount } = await tx
          .update(correctionRequests)
          .set({
            status: change.toCorrectionStatus ?? undefined,
            version: correction.version + 1,
            submittedRevisionId: change.submittedRevisionId ?? null,
            appliedRevisionId:
              action === 'apply_correction'
                ? change.resultingEffectiveRevisionId
                : null,
            updatedAt: sql`now()`,
          })
          .where(
            and(
              eq(correctionRequests.id, correction.id),
              eq(correctionRequests.version, correction.version),
            ),
          );
        if (rowCount !== 1) {
          throw new Error('Review correction update integrity failure.');
        }
      }

      const { rowCount } = await tx
        .update(reviews)
        .set({
          status: change.toStatus,
          version: current.version + 1,
          effectiveRevisionId: change.resultingEffectiveRevisionId,
          claimantActorId: change.resultingClaimantActorId ?? null,
          estateId: change.estateId,
          divisionId: change.divisionId,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(reviews.id, current.id),
            eq(reviews.version, expected.version),
          ),
        );
      if (rowCount === 0) {
        throw new Error('Review state transition updated no rows.');
      }
      if (rowCount !== 1) {
        throw new Error('Review state update integrity failure.');
      }
      return append(tx, { ...change, reviewVersion: current.version + 1 });
    });
  }
}
