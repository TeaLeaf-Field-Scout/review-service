import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { ReviewWorkflowStore } from '../src/review/infrastructure/database/review-workflow-store';
import * as schema from '../src/review/infrastructure/database/schema';

function connect(role: 'app' | 'migrator'): Client {
  const password =
    process.env[
      role === 'app'
        ? 'REVIEW_TEST_DB_PASSWORD'
        : 'REVIEW_TEST_DB_MIGRATION_PASSWORD'
    ];
  assert(password, 'Configure disposable database credentials.');
  return new Client({
    host: '127.0.0.1',
    port: Number(process.env.REVIEW_TEST_DB_PORT || 55433),
    database: 'review_test',
    user: `review_test_${role}`,
    password,
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
  });
}

function code(expected: string) {
  return (error: unknown) => {
    for (
      let current = error;
      current instanceof Error;
      current = current.cause
    ) {
      if ('code' in current && current.code === expected) return true;
    }
    return false;
  };
}

async function verify(): Promise<void> {
  const runtime = connect('app');
  const concurrent = connect('app');
  const migration = connect('migrator');
  const options = { migrationsFolder: 'drizzle/review' };
  try {
    await Promise.all([
      runtime.connect(),
      concurrent.connect(),
      migration.connect(),
    ]);
    const identity = await migration.query(`
      select current_database() = 'review_test'
        and current_user = 'review_test_migrator'
        and current_setting('server_version_num')::int / 10000 = 17
        and to_regclass('review.reviews') is null as ready
    `);
    assert.equal(identity.rows[0].ready, true);
    await assert.rejects(migrate(drizzle(runtime), options), code('42501'));
    await migrate(drizzle(migration), options);
    await migrate(drizzle(migration), options);
    for (const statement of [
      'create schema denied',
      'create table review.denied (id int)',
      'select * from drizzle.__drizzle_migrations',
      'update review.review_transitions set reason = null',
      'delete from review.review_transitions',
      'truncate review.review_transitions',
      'delete from review.reviews',
      "update review.correction_requests set base_revision_id = 'overwrite'",
    ]) {
      await assert.rejects(runtime.query(statement), code('42501'));
    }
    const membership = await runtime.query(
      "select pg_has_role('review_test_migrator', 'MEMBER') as member",
    );
    assert.equal(membership.rows[0].member, false);
    console.log('Verified migration and role permissions.');

    const store = new ReviewWorkflowStore(drizzle(runtime, { schema }));
    const parallelStore = new ReviewWorkflowStore(
      drizzle(concurrent, { schema }),
    );
    const hash = (input: string) => createHash('sha256').update(input).digest();
    const entry = (key: string) => ({
      actorId: 'actor',
      estateId: 'estate',
      divisionId: 'division',
      sourceNamespace: 'actor',
      replayKey: key,
      requestHash: hash(key),
      resultingEffectiveRevisionId: 'revision-1',
    });
    const created = await store.create('observation', entry('create'));
    assert(created.outcome === 'committed');
    const reviewId = created.receipt.reviewId;
    assert.deepEqual(await store.create('observation', entry('create')), {
      outcome: 'replayed',
      receipt: created.receipt,
    });
    await assert.rejects(
      runtime.query(
        "insert into review.correction_requests (review_id, base_revision_id, requested_by_actor_id, request_reason) values (gen_random_uuid(), 'revision', 'actor', 'reason')",
      ),
      code('23503'),
    );
    await assert.rejects(
      runtime.query(
        'insert into review.reviews (observation_id, estate_id, division_id, effective_revision_id) select observation_id, estate_id, division_id, effective_revision_id from review.reviews',
      ),
      code('23505'),
    );
    await assert.rejects(
      runtime.query('update review.reviews set version = 0'),
      code('23514'),
    );
    const expected = (version: number) => ({
      version,
      estateId: 'estate',
      divisionId: 'division',
    });
    const claim = (key: string) => ({
      ...entry(key),
      reviewId,
      action: 'claim' as const,
      fromStatus: 'submitted' as const,
      toStatus: 'in_review' as const,
      previousEffectiveRevisionId: 'revision-1',
      resultingClaimantActorId: 'actor',
    });
    await assert.rejects(
      store.commit(expected(1), {
        ...claim('bad'),
        requestHash: Buffer.alloc(1),
      }),
      code('23514'),
    );
    const race = await Promise.all([
      store.commit(expected(1), claim('claim-a')),
      parallelStore.commit(expected(1), claim('claim-b')),
    ]);
    assert.deepEqual(race.map((result) => result.outcome).sort(), [
      'committed',
      'version_conflict',
    ]);
    const winner = race.find((result) => result.outcome === 'committed');
    assert(winner?.outcome === 'committed');
    const winningClaim = claim(winner.receipt.replayKey);
    assert.deepEqual(await store.commit(expected(1), winningClaim), {
      outcome: 'replayed',
      receipt: winner.receipt,
    });
    assert.deepEqual(
      await store.commit(expected(1), {
        ...winningClaim,
        requestHash: hash('changed'),
      }),
      { outcome: 'replay_conflict' },
    );
    await assert.rejects(
      store.commit(expected(2), {
        ...claim('verify'),
        action: 'verify',
        fromStatus: 'in_review',
        toStatus: 'verified',
        evaluatedRevisionId: 'wrong-revision',
      }),
      code('23514'),
    );
    console.log(
      'Verified creation, constraint failures, rollback, exact decision binding, concurrency and replay.',
    );

    const correctionId = randomUUID();
    const correction = {
      ...claim('correct'),
      action: 'request_correction' as const,
      fromStatus: 'in_review' as const,
      toStatus: 'correction_requested' as const,
      reason: 'correct sample',
      correctionId,
      correctionVersion: 1,
      toCorrectionStatus: 'requested' as const,
    };
    assert.equal(
      (await store.commit(expected(2), correction)).outcome,
      'committed',
    );
    await assert.rejects(
      runtime.query(
        "insert into review.correction_requests (review_id, base_revision_id, requested_by_actor_id, request_reason) values ($1, 'another', 'actor', 'reason')",
        [reviewId],
      ),
      code('23505'),
    );
    const resubmit = {
      ...correction,
      ...entry('resubmit'),
      action: 'resubmit_correction' as const,
      fromStatus: 'correction_requested' as const,
      fromCorrectionStatus: 'requested' as const,
      toCorrectionStatus: 'resubmitted' as const,
      correctionVersion: 2,
    };
    await assert.rejects(
      store.commit(expected(3), {
        ...resubmit,
        submittedRevisionId: 'revision-1',
      }),
      code('23514'),
    );
    assert.equal(
      (
        await store.commit(expected(3), {
          ...resubmit,
          correctionVersion: 3,
          submittedRevisionId: 'revision-2',
        })
      ).outcome,
      'invalid_transition',
    );
    const readCorrectionState = async () =>
      (
        await runtime.query(
          `select r.version, c.version as correction_version,
                  (select count(*) from review.review_transitions t where t.review_id = r.id) as receipts
           from review.reviews r
           join review.correction_requests c on c.review_id = r.id
           where r.id = $1`,
          [reviewId],
        )
      ).rows;
    const beforeSuppression = await readCorrectionState();
    const resubmission = { ...resubmit, submittedRevisionId: 'revision-2' };
    await migration.query(`
      create function review.test_suppress_correction_update()
      returns trigger language plpgsql as $$ begin return null; end; $$;
      create trigger test_suppress_correction_update
      before update on review.correction_requests
      for each row execute function review.test_suppress_correction_update();
    `);
    try {
      await assert.rejects(
        store.commit(expected(3), resubmission),
        /Review correction update integrity failure/,
      );
      assert.deepEqual(await readCorrectionState(), beforeSuppression);
    } finally {
      await migration.query(`
        drop trigger test_suppress_correction_update on review.correction_requests;
        drop function review.test_suppress_correction_update();
      `);
    }
    assert.equal(
      (await store.commit(expected(3), resubmission)).outcome,
      'committed',
    );
    const persisted = await runtime.query(
      'select base_revision_id, submitted_revision_id, applied_revision_id, version from review.correction_requests',
    );
    assert.deepEqual(persisted.rows, [
      {
        base_revision_id: 'revision-1',
        submitted_revision_id: 'revision-2',
        applied_revision_id: null,
        version: 2,
      },
    ]);
    const rejection = {
      ...resubmit,
      ...entry('reject'),
      action: 'reject_correction' as const,
      correctionVersion: 3,
      fromCorrectionStatus: 'resubmitted' as const,
      toCorrectionStatus: 'rejected' as const,
      submittedRevisionId: 'revision-2',
    };
    assert.equal(
      (await store.commit(expected(4), { ...rejection, toStatus: 'in_review' }))
        .outcome,
      'invalid_transition',
    );
    assert.equal(
      (await store.commit(expected(4), rejection)).outcome,
      'committed',
    );
    const locked = await runtime.query(
      'select status, effective_revision_id, version from review.reviews',
    );
    assert.deepEqual(locked.rows, [
      {
        status: 'correction_requested',
        effective_revision_id: 'revision-1',
        version: 5,
      },
    ]);
    const cancellationReview = await store.create(
      'cancel-observation',
      entry('create'),
    );
    assert(cancellationReview.outcome === 'committed');
    const cancellationReviewId = cancellationReview.receipt.reviewId;
    assert.equal(
      (
        await store.commit(expected(1), {
          ...claim('claim'),
          reviewId: cancellationReviewId,
        })
      ).outcome,
      'committed',
    );
    const cancelledRequest = {
      ...correction,
      reviewId: cancellationReviewId,
      correctionId: randomUUID(),
    };
    assert.equal(
      (await store.commit(expected(2), cancelledRequest)).outcome,
      'committed',
    );
    const cancellation = {
      ...cancelledRequest,
      ...entry('cancel'),
      action: 'cancel_correction' as const,
      fromStatus: 'correction_requested' as const,
      fromCorrectionStatus: 'requested' as const,
      toCorrectionStatus: 'cancelled' as const,
      correctionVersion: 2,
    };
    assert.equal(
      (
        await store.commit(expected(3), {
          ...cancellation,
          toStatus: 'in_review',
        })
      ).outcome,
      'invalid_transition',
    );
    assert.equal(
      (await store.commit(expected(3), cancellation)).outcome,
      'committed',
    );
    console.log(
      'Verified independent correction versions, separate revision references and the base lock after rejection and cancellation.',
    );
  } finally {
    await Promise.allSettled([
      runtime.end(),
      concurrent.end(),
      migration.end(),
    ]);
  }
}

void verify().catch((error: unknown) => {
  // Database errors can contain connection or query parameters.
  console.error(
    error instanceof assert.AssertionError
      ? error.message
      : 'Disposable Review migration verification failed.',
  );
  process.exitCode = 1;
});
