import { sql, type SQLWrapper } from 'drizzle-orm';
import {
  check,
  customType,
  foreignKey,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  reviewStatuses,
  type ReviewStatus,
} from '../../../domain/review-status';

const review = pgSchema('review');
const correctionStatuses = [
  'requested',
  'resubmitted',
  'approved',
  'applied',
  'rejected',
  'cancelled',
] as const;
type CorrectionStatus = (typeof correctionStatuses)[number];
const correctionActions = [
  'request_correction',
  'resubmit_correction',
  'approve_correction',
  'apply_correction',
  'reject_correction',
  'cancel_correction',
] as const;
const actions = [
  'create',
  'claim',
  'verify',
  'flag',
  'reopen',
  'reconcile_scope',
  ...correctionActions,
] as const;
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const recordedAt = (name: string) =>
  timestamp(name, { withTimezone: true }).defaultNow().notNull();
const values = (items: readonly string[]) =>
  sql.join(
    items.map((item) => sql.raw("'" + item + "'")),
    sql`, `,
  );
const nonblank = (...columns: SQLWrapper[]) =>
  sql.join(
    columns.map((column) => sql`${column} ~ '[^[:space:]]'`),
    sql` AND `,
  );

export const reviews = review.table(
  'reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    observationId: text('observation_id').notNull().unique(),
    estateId: text('estate_id').notNull(),
    divisionId: text('division_id').notNull(),
    status: text('status').$type<ReviewStatus>().default('submitted').notNull(),
    version: integer('version').default(1).notNull(),
    claimantActorId: text('claimant_actor_id'),
    effectiveRevisionId: text('effective_revision_id').notNull(),
    createdAt: recordedAt('created_at'),
    updatedAt: recordedAt('updated_at'),
  },
  (t) => [
    check('reviews_status', sql`${t.status} in (${values(reviewStatuses)})`),
    check('reviews_version', sql`${t.version} > 0`),
    check('reviews_timestamps', sql`${t.updatedAt} >= ${t.createdAt}`),
    check(
      'reviews_references',
      nonblank(
        t.observationId,
        t.estateId,
        t.divisionId,
        t.claimantActorId,
        t.effectiveRevisionId,
      ),
    ),
    index('reviews_queue').on(
      t.estateId,
      t.divisionId,
      t.status,
      t.createdAt.desc(),
      t.id.desc(),
    ),
  ],
);

export const correctionRequests = review.table(
  'correction_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reviewId: uuid('review_id')
      .notNull()
      .references(() => reviews.id, {
        onDelete: 'restrict',
        onUpdate: 'restrict',
      }),
    baseRevisionId: text('base_revision_id').notNull(),
    requestedByActorId: text('requested_by_actor_id').notNull(),
    requestReason: text('request_reason').notNull(),
    status: text('status')
      .$type<CorrectionStatus>()
      .default('requested')
      .notNull(),
    version: integer('version').default(1).notNull(),
    submittedRevisionId: text('submitted_revision_id'),
    appliedRevisionId: text('applied_revision_id'),
    createdAt: recordedAt('created_at'),
    updatedAt: recordedAt('updated_at'),
  },
  (t) => {
    const active = sql`${t.status} in ('requested', 'resubmitted', 'approved')`;
    return [
      unique('correction_requests_review_id_id').on(t.reviewId, t.id),
      uniqueIndex('correction_requests_one_active')
        .on(t.reviewId)
        .where(active),
      index('correction_requests_queue')
        .on(t.status, t.updatedAt, t.id)
        .where(active),
      index('correction_requests_history').on(
        t.reviewId,
        t.createdAt.desc(),
        t.id.desc(),
      ),
      index('correction_requests_locked_revision').on(
        t.reviewId,
        t.baseRevisionId,
      ),
      check(
        'correction_requests_status',
        sql`${t.status} in (${values(correctionStatuses)})`,
      ),
      check('correction_requests_version', sql`${t.version} > 0`),
      check(
        'correction_requests_timestamps',
        sql`${t.updatedAt} >= ${t.createdAt}`,
      ),
      check(
        'correction_requests_references',
        nonblank(
          t.baseRevisionId,
          t.requestedByActorId,
          t.requestReason,
          t.submittedRevisionId,
          t.appliedRevisionId,
        ),
      ),
      check(
        'correction_requests_revisions',
        sql`
      (${t.submittedRevisionId} is not null) = (${t.status} in ('resubmitted', 'approved', 'applied', 'rejected'))
      and (${t.appliedRevisionId} is not null) = (${t.status} = 'applied')
      and ${t.submittedRevisionId} <> ${t.baseRevisionId}
      and ${t.appliedRevisionId} <> ${t.baseRevisionId}
    `,
      ),
    ];
  },
);

export const reviewTransitions = review.table(
  'review_transitions',
  {
    reviewId: uuid('review_id')
      .notNull()
      .references(() => reviews.id, {
        onDelete: 'restrict',
        onUpdate: 'restrict',
      }),
    reviewVersion: integer('review_version').notNull(),
    action: text('action').$type<(typeof actions)[number]>().notNull(),
    fromStatus: text('from_status').$type<ReviewStatus>(),
    toStatus: text('to_status').$type<ReviewStatus>().notNull(),
    reason: text('reason'),
    actorId: text('actor_id'),
    producerEventId: text('producer_event_id'),
    sourceNamespace: text('source_namespace').notNull(),
    replayKey: text('replay_key').notNull(),
    requestHash: bytea('request_hash').notNull(),
    estateId: text('estate_id').notNull(),
    divisionId: text('division_id').notNull(),
    evaluatedRevisionId: text('evaluated_revision_id'),
    previousEffectiveRevisionId: text('previous_effective_revision_id'),
    resultingEffectiveRevisionId: text(
      'resulting_effective_revision_id',
    ).notNull(),
    resultingClaimantActorId: text('resulting_claimant_actor_id'),
    correctionId: uuid('correction_id'),
    correctionVersion: integer('correction_version'),
    fromCorrectionStatus: text(
      'from_correction_status',
    ).$type<CorrectionStatus>(),
    toCorrectionStatus: text('to_correction_status').$type<CorrectionStatus>(),
    submittedRevisionId: text('submitted_revision_id'),
    createdAt: recordedAt('created_at'),
  },
  (t) => [
    primaryKey({ columns: [t.reviewId, t.reviewVersion] }),
    foreignKey({
      name: 'review_transitions_correction_fk',
      columns: [t.reviewId, t.correctionId],
      foreignColumns: [correctionRequests.reviewId, correctionRequests.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    unique('review_transitions_replay').on(
      t.reviewId,
      t.sourceNamespace,
      t.replayKey,
    ),
    uniqueIndex('review_transitions_correction_history')
      .on(t.correctionId, t.correctionVersion)
      .where(sql`${t.correctionId} is not null`),
    check(
      'review_transitions_action',
      sql`${t.action} in (${values(actions)})`,
    ),
    check(
      'review_transitions_status',
      sql`${t.fromStatus} in (${values(reviewStatuses)}) and ${t.toStatus} in (${values(reviewStatuses)})`,
    ),
    check(
      'review_transitions_author',
      sql`num_nonnulls(${t.actorId}, ${t.producerEventId}) = 1 and (${t.producerEventId} is null or ${t.producerEventId} = ${t.replayKey})`,
    ),
    check('review_transitions_hash', sql`octet_length(${t.requestHash}) = 32`),
    check(
      'review_transitions_references',
      nonblank(
        t.actorId,
        t.producerEventId,
        t.sourceNamespace,
        t.replayKey,
        t.estateId,
        t.divisionId,
        t.evaluatedRevisionId,
        t.previousEffectiveRevisionId,
        t.resultingEffectiveRevisionId,
        t.resultingClaimantActorId,
        t.submittedRevisionId,
        t.reason,
      ),
    ),
    check(
      'review_transitions_reason',
      sql`${t.action} not in ('flag', 'reopen', 'request_correction', 'reject_correction') or ${t.reason} is not null`,
    ),
    check(
      'review_transitions_creation',
      sql`
    (${t.action} = 'create') = (${t.reviewVersion} = 1)
    and (${t.action} = 'create') = (${t.fromStatus} is null)
    and (${t.action} = 'create') = (${t.previousEffectiveRevisionId} is null)
    and (${t.action} <> 'create' or (${t.toStatus} = 'submitted' and ${t.resultingClaimantActorId} is null))
    and ${t.reviewVersion} > 0
  `,
    ),
    check(
      'review_transitions_decision_revision',
      sql`${t.action} not in ('verify', 'flag') or (
    ${t.evaluatedRevisionId} is not null
    and ${t.evaluatedRevisionId} = ${t.previousEffectiveRevisionId}
    and ${t.evaluatedRevisionId} = ${t.resultingEffectiveRevisionId}
  )`,
    ),
    check(
      'review_transitions_correction',
      sql`
    (${t.action} in (${values(correctionActions)})) = (${t.correctionId} is not null)
    and (${t.correctionId} is not null) = (${t.correctionVersion} is not null)
    and (${t.correctionId} is not null) = (${t.toCorrectionStatus} is not null)
    and (${t.action} in (${values(correctionActions.slice(1))})) = (${t.fromCorrectionStatus} is not null)
    and (${t.correctionVersion} is null or (${t.correctionVersion} > 0 and (${t.correctionVersion} = 1) = (${t.action} = 'request_correction')))
    and ${t.fromCorrectionStatus} in (${values(correctionStatuses)})
    and ${t.toCorrectionStatus} in (${values(correctionStatuses)})
  `,
    ),
    check(
      'review_transitions_correction_lock',
      sql`
    ${t.action} not in ('request_correction', 'reject_correction', 'cancel_correction')
    or (${t.toStatus} = 'correction_requested' and ${t.previousEffectiveRevisionId} = ${t.resultingEffectiveRevisionId})
  `,
    ),
  ],
);
