import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { and, eq, sql } from 'drizzle-orm';
import { Client, escapeLiteral } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { IdentityReviewAuthorization } from '../src/review/application/identity-review-authorization';
import { reviewDecisionPermission } from '../src/review/application/review-authorization';
import {
  GetReview,
  ListReviews,
  ReviewReadAuthorization,
} from '../src/review/application/review-queries';
import { ReviewHttpAuthentication } from '../src/review/presentation/review-http-auth';
import {
  ReviewDetailResponse,
  ReviewHistoryResponse,
  ReviewQueueQueryPipe,
} from '../src/review/presentation/review-http-dtos';
import type { CaptureReviewResult } from '../src/review/application/review-capture-port';
import {
  ClaimReview,
  FlagReview,
  VerifyReview,
} from '../src/review/application/review-use-cases';
import { PostgresReviewRepository } from '../src/review/infrastructure/database/postgres-review-repository';
import { ReviewDatabase } from '../src/review/infrastructure/database/review-database';
import { ReviewWorkflowStore } from '../src/review/infrastructure/database/review-workflow-store';
import { reviewTransitions } from '../src/review/infrastructure/database/schema';
import { SyntheticReviewCapture } from '../src/review/infrastructure/testing/synthetic-review-capture';
import { SyntheticReviewIdentity } from '../src/review/infrastructure/testing/synthetic-review-identity';

const scope = { estateId: 'estate', divisionId: 'division' };
const actor = {
  id: 'supervisor',
  permissions: ['test.claim', reviewDecisionPermission],
};
const effectiveRevisionId = 'revision-1';
const now = () => new Date();

async function verifyReadHttp(
  database: ReviewDatabase,
  fixture: {
    id: string;
    exactId: string;
    outsideId: string;
    otherId: string;
    permitted: typeof scope;
    differentEstate: typeof scope;
  },
) {
  const detail = '/v1/reviews/' + fixture.id;
  const history = detail + '/history';
  const masked = {
    statusCode: 404,
    message: 'Review not found',
    code: 'not_found',
  };
  const allowed = (...scopes: (typeof scope)[]) => ({
    kind: 'allowed' as const,
    scopes,
  });
  const defaultDecision = allowed(fixture.permitted);
  let decision: Awaited<ReturnType<ReviewReadAuthorization['resolve']>> =
    defaultDecision;
  let principal: unknown = actor;
  let policyError = false;
  const closed = new ReviewDatabase(new ConfigService());
  let activeDatabase = database;
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(ReviewDatabase)
    .useValue({
      get client() {
        return activeDatabase.client;
      },
    })
    .overrideProvider(ReviewHttpAuthentication)
    .useValue({ authenticate: () => Promise.resolve(principal) })
    .overrideProvider(ReviewReadAuthorization)
    .useValue({
      resolve: () =>
        policyError
          ? Promise.reject(new Error('private policy failure'))
          : Promise.resolve(decision),
    } satisfies ReviewReadAuthorization)
    .compile();
  const app = module.createNestApplication<INestApplication<App>>();
  try {
    await app.init();
    const http = request(app.getHttpServer());
    const routes = (id: string) => [
      '/v1/reviews/' + id,
      '/v1/reviews/' + id + '/history',
    ];
    const versions = (response: { body: { history: { version: number }[] } }) =>
      response.body.history.map((entry) => entry.version);
    const firstHundred = Array.from({ length: 100 }, (_, index) => index + 1);

    for (const route of routes(fixture.exactId)) {
      const exact = await http.get(route).expect(200);
      assert.deepEqual(versions(exact), firstHundred);
      assert.equal(exact.body.next_after_version, null);
    }
    const first = await http.get(history).expect(200);
    const preview = await http.get(detail).expect(200);
    for (const page of [first, preview]) {
      assert.deepEqual(versions(page), firstHundred);
      assert.equal(page.body.next_after_version, versions(page).at(-1));
    }
    assert.equal(preview.body.version, 101);
    const continuation =
      history + '?after_version=' + first.body.next_after_version;
    const last = await http.get(continuation).expect(200);
    assert.deepEqual(versions(last), [101]);
    assert.equal(last.body.next_after_version, null);
    await http.get(history + '?after_version=101').expect(200, {
      review_id: fixture.id,
      history: [],
      next_after_version: null,
    });
    console.log('PASS A: history and detail page boundaries');

    for (const wrongPair of [
      { ...fixture.permitted, divisionId: fixture.differentEstate.divisionId },
      { ...fixture.permitted, estateId: fixture.differentEstate.estateId },
    ]) {
      decision = allowed(wrongPair);
      for (const route of [detail, history])
        await http.get(route).expect(404, masked);
    }
    decision = allowed(fixture.permitted, fixture.differentEstate);
    for (const id of [fixture.id, fixture.otherId]) {
      for (const route of routes(id)) await http.get(route).expect(200);
    }
    const [outsideDetail, outsideHistory] = routes(fixture.outsideId);
    for (const route of [outsideDetail, outsideHistory]) {
      await http.get(route).expect(404, masked);
    }
    const clientScope = {
      estate_id: fixture.permitted.estateId,
      division_id: fixture.differentEstate.divisionId,
    };
    await http.get(outsideDetail).query(clientScope).expect(404, masked);
    await http.get(outsideHistory).query(clientScope).expect(400, {
      statusCode: 400,
      message: 'Unexpected Review history query parameter',
      error: 'Bad Request',
    });
    console.log('PASS B: exact scope pairs, masking and caller-supplied scope');

    for (const changedDecision of [
      { kind: 'denied' as const },
      allowed(fixture.differentEstate),
    ]) {
      decision = defaultDecision;
      const page = await http.get(history).expect(200);
      assert.equal(page.body.next_after_version, 100);
      decision = changedDecision;
      await http
        .get(history)
        .query({ after_version: page.body.next_after_version })
        .expect(404, masked);
    }
    decision = defaultDecision;
    console.log(
      'PASS C: synthetic grant removal and scope change between requests',
    );

    for (const route of [detail, history]) {
      for (const untrusted of [null, { ...actor, id: 42 }]) {
        principal = untrusted;
        await http.get(route).expect(401);
      }
      principal = actor;
      policyError = true;
      await http.get(route).expect(503, {
        statusCode: 503,
        message: 'Review authorization unavailable',
        code: 'authorization_unavailable',
      });
      policyError = false;
    }
    await closed.client.execute(sql`select 1`);
    await closed.onApplicationShutdown();
    activeDatabase = closed;
    for (const route of [detail, history]) {
      await http.get(route).expect(503, {
        statusCode: 503,
        message: 'Review persistence unavailable',
        code: 'persistence_failure',
      });
    }
    activeDatabase = database;
    const defaults = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const defaultApp = defaults.createNestApplication<INestApplication<App>>();
    try {
      await defaultApp.init();
      const defaultHttp = request(defaultApp.getHttpServer());
      for (const route of [detail, history]) {
        await defaultHttp
          .get(route)
          .set('Authorization', 'Bearer untrusted')
          .expect(503, {
            statusCode: 503,
            message: 'Review authentication unavailable',
            error: 'Service Unavailable',
          });
      }
    } finally {
      await defaultApp.close();
    }
    console.log(
      'PASS D: default providers, invalid principals and sanitized failures',
    );

    // The migration harness supplies rejected and cancelled correction fixtures.
    // Transition rows contain the persisted replay receipts.
    const snapshot = async () => {
      const result = await database.client.execute(sql`
        select r.id, r.estate_id, r.division_id, to_jsonb(r) as state,
          (select jsonb_agg(to_jsonb(t) order by t.review_version)
            from review.review_transitions t where t.review_id = r.id) as transitions,
          (select jsonb_agg(to_jsonb(c) order by c.id)
            from review.correction_requests c where c.review_id = r.id) as corrections
        from review.reviews r
        where r.id = ${fixture.id}
          or r.observation_id in ('observation', 'cancel-observation')
        order by r.id
      `);
      return result.rows;
    };
    const before = await snapshot();
    assert.equal(before.length, 3);
    for (const row of before) {
      assert(typeof row.id === 'string');
      assert(
        typeof row.estate_id === 'string' &&
          typeof row.division_id === 'string',
      );
      assert(Array.isArray(row.transitions) && row.transitions.length > 0);
      if (row.id !== fixture.id) {
        assert(Array.isArray(row.corrections) && row.corrections.length === 1);
      }
      decision = allowed({
        estateId: row.estate_id,
        divisionId: row.division_id,
      });
      for (const route of routes(row.id)) {
        const response = await http.get(route).expect(200);
        await http.get(route).expect(200, response.body as object);
      }
    }
    decision = defaultDecision;
    const fixedFirst = await http
      .get(history)
      .expect(200, first.body as object);
    const fixedLast = await http
      .get(continuation)
      .expect(200, last.body as object);
    assert.deepEqual(
      [...versions(fixedFirst), ...versions(fixedLast)],
      [...firstHundred, 101],
    );
    for (const id of [fixture.outsideId, randomUUID()]) {
      for (const route of routes(id)) await http.get(route).expect(404, masked);
    }
    assert.deepEqual(await snapshot(), before);
    console.log(
      'PASS E: fixed pagination, masked absence and persisted read integrity',
    );
  } finally {
    await app.close();
  }
}

async function verifyReadSide(
  database: ReviewDatabase,
  repository: PostgresReviewRepository,
) {
  const estateId = randomUUID();
  const permitted = { estateId, divisionId: 'permitted' };
  const differentEstate = { estateId: randomUUID(), divisionId: 'outside' };
  const create = async (
    store: ReviewWorkflowStore,
    fixtureScope: typeof scope,
  ) => {
    const observationId = randomUUID();
    const result = await store.create(observationId, {
      ...fixtureScope,
      actorId: actor.id,
      sourceNamespace: 'integration.read',
      replayKey: 'create',
      requestHash: createHash('sha256').update(observationId).digest(),
      resultingEffectiveRevisionId: effectiveRevisionId,
    });
    assert(result.outcome === 'committed');
    return result.receipt;
  };
  const claimFixture = async (store: ReviewWorkflowStore, reviewId: string) => {
    const claim = await store.commit(
      { ...permitted, version: 1 },
      {
        ...permitted,
        reviewId,
        actorId: actor.id,
        sourceNamespace: 'integration.read',
        replayKey: 'claim',
        requestHash: createHash('sha256').update(reviewId).digest(),
        action: 'claim',
        fromStatus: 'submitted',
        toStatus: 'in_review',
        previousEffectiveRevisionId: effectiveRevisionId,
        resultingEffectiveRevisionId: effectiveRevisionId,
        resultingClaimantActorId: actor.id,
      },
      true,
    );
    assert(claim.outcome === 'committed');
    return claim.receipt;
  };
  const [first, second, outside] = await database.client.transaction(
    async (tx) => {
      const store = new ReviewWorkflowStore(tx);
      const first = await create(store, permitted);
      const second = await create(store, permitted);
      const outside = await create(store, {
        estateId,
        divisionId: differentEstate.divisionId,
      });
      const claim = await claimFixture(store, first.reviewId);
      assert.equal(first.createdAt.getTime(), claim.createdAt.getTime());
      return [first, second, outside];
    },
  );

  const policy: ReviewReadAuthorization = {
    resolve: () =>
      Promise.resolve({
        kind: 'allowed',
        scopes: [permitted, differentEstate],
      }),
  };
  const queue = new ListReviews(repository, policy);
  const queryPipe = new ReviewQueueQueryPipe();
  assert.throws(() =>
    queryPipe.transform({
      estate_id: estateId,
      division_id: outside.divisionId,
    }),
  );
  const singleScopeQueue = new ListReviews(repository, {
    resolve: () => Promise.resolve({ kind: 'allowed', scopes: [permitted] }),
  });
  const singleScope = await singleScopeQueue.execute(
    actor,
    queryPipe.transform({ status: 'submitted' }),
  );
  assert(singleScope.ok);
  assert.deepEqual(
    singleScope.items.map((row) => row.id),
    [second.reviewId],
  );
  const detail = new GetReview(repository, policy);
  const largeScopeQueue = new ListReviews(repository, {
    resolve: () =>
      Promise.resolve({
        kind: 'allowed',
        scopes: [
          permitted,
          differentEstate,
          ...Array.from({ length: 32 }, () => ({
            estateId: randomUUID(),
            divisionId: 'other',
          })),
        ],
      }),
  });
  const largeScope = await largeScopeQueue.execute(
    actor,
    queryPipe.transform({ status: 'submitted' }),
  );
  assert(largeScope.ok);
  assert.deepEqual(
    largeScope.items.map((row) => row.id),
    [second.reviewId],
  );
  const page1 = await queue.execute(actor, { limit: 1, offset: 0 });
  assert(page1.ok && page1.nextOffset === 1);
  const page2 = await queue.execute(actor, {
    limit: 1,
    offset: page1.nextOffset,
  });
  assert(page2.ok && page2.nextOffset === null);
  assert.deepEqual(
    [...page1.items, ...page2.items].map((row) => row.id),
    [first.reviewId, second.reviewId].sort().reverse(),
  );
  assert.equal(
    page1.items[0].createdAt.getTime(),
    page2.items[0].createdAt.getTime(),
  );

  const filtered = await queue.execute(actor, {
    limit: 25,
    offset: 0,
    status: 'submitted',
  });
  assert(filtered.ok);
  assert.deepEqual(
    filtered.items.map((row) => row.id),
    [second.reviewId],
  );
  assert.deepEqual(
    await queue.execute(actor, { limit: 25, offset: 0, status: 'verified' }),
    { ok: true, items: [], nextOffset: null },
  );

  const read = await detail.execute(actor, first.reviewId);
  assert(read.ok);
  const history = new ReviewDetailResponse(read.page).history;
  assert.deepEqual(
    history.map((entry) => [entry.version, entry.action]),
    [
      [1, 'create'],
      [2, 'claim'],
    ],
  );
  assert.equal(history[0].occurred_at, history[1].occurred_at);
  assert.deepEqual(await detail.execute(actor, outside.reviewId), {
    ok: false,
    code: 'not_found',
  });
  assert.deepEqual(await detail.execute(actor, randomUUID()), {
    ok: false,
    code: 'not_found',
  });

  const continuation = await detail.execute(actor, first.reviewId, 1);
  assert(continuation.ok);
  assert.deepEqual(
    continuation.page.history.map((entry) => entry.version),
    [2],
  );
  const exhausted = await detail.execute(actor, first.reviewId, 2);
  assert(exhausted.ok);
  assert.deepEqual(exhausted.page.history, []);

  const extendHistory = async (
    store: ReviewWorkflowStore,
    reviewId: string,
    toVersion: number,
  ) => {
    for (let version = 2; version < toVersion; version++) {
      const result = await store.commit(
        { ...permitted, version },
        {
          ...permitted,
          reviewId,
          actorId: actor.id,
          sourceNamespace: 'integration.read',
          replayKey: 'scope-' + version,
          requestHash: createHash('sha256').update(String(version)).digest(),
          action: 'reconcile_scope',
          fromStatus: 'in_review',
          toStatus: 'in_review',
          previousEffectiveRevisionId: effectiveRevisionId,
          resultingEffectiveRevisionId: effectiveRevisionId,
          resultingClaimantActorId: actor.id,
        },
      );
      assert.equal(result.outcome, 'committed');
    }
  };
  const [exact, other] = await database.client.transaction(async (tx) => {
    const store = new ReviewWorkflowStore(tx);
    const exact = await create(store, permitted);
    await claimFixture(store, exact.reviewId);
    await extendHistory(store, exact.reviewId, 100);
    await extendHistory(store, first.reviewId, 101);
    return [exact, await create(store, differentEstate)];
  });
  await verifyReadHttp(database, {
    id: first.reviewId,
    exactId: exact.reviewId,
    outsideId: outside.reviewId,
    otherId: other.reviewId,
    permitted,
    differentEstate,
  });
  const firstHistory = await detail.execute(actor, first.reviewId);
  assert(firstHistory.ok);
  const firstPage = new ReviewDetailResponse(firstHistory.page);
  assert.deepEqual(
    firstPage.history.map((entry) => entry.version),
    Array.from({ length: 100 }, (_, index) => index + 1),
  );
  assert.equal(firstPage.version, 101);
  assert.equal(firstPage.next_after_version, 100);
  const lastHistory = await detail.execute(
    actor,
    first.reviewId,
    firstPage.next_after_version,
  );
  assert(lastHistory.ok);
  const lastPage = new ReviewHistoryResponse(lastHistory.page);
  assert.deepEqual(
    lastPage.history.map((entry) => entry.version),
    [101],
  );
  assert.equal(lastPage.next_after_version, null);
  assert.deepEqual(await detail.execute(actor, outside.reviewId, 100), {
    ok: false,
    code: 'not_found',
  });

  const closed = new ReviewDatabase(new ConfigService());
  await closed.client.execute(sql`select 1`);
  await closed.onApplicationShutdown();
  const unavailable = new PostgresReviewRepository(closed);
  assert.deepEqual(
    await new ListReviews(unavailable, policy).execute(actor, {
      limit: 25,
      offset: 0,
    }),
    { ok: false, code: 'persistence_failure' },
  );
  assert.deepEqual(
    await new GetReview(unavailable, policy).execute(actor, first.reviewId),
    { ok: false, code: 'persistence_failure' },
  );
  console.log(
    'Verified scoped queue, status filter, tied pagination, history and safe database errors.',
  );
}

async function verify(): Promise<void> {
  assert.equal(process.env.NODE_ENV, 'test');
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
  });
  try {
    const database = app.get(ReviewDatabase);
    const repo = app.get(PostgresReviewRepository);
    const db = database.client;
    const identity = await db.execute(sql`
      select current_database() = 'review_test'
        and current_user = 'review_test_app'
        and current_setting('server_version_num')::int = 170012 as ready,
        current_setting('server_version') as version
    `);
    assert.equal(identity.rows[0].ready, true);
    console.log('PostgreSQL version:', identity.rows[0].version);
    await verifyReadSide(database, repo);
    const store = new ReviewWorkflowStore(db);
    const fixture = async () => {
      const observationId = randomUUID();
      const created = await store.create(observationId, {
        ...scope,
        actorId: actor.id,
        sourceNamespace: 'integration.fixture',
        replayKey: 'create',
        requestHash: createHash('sha256').update(observationId).digest(),
        resultingEffectiveRevisionId: effectiveRevisionId,
      });
      assert(created.outcome === 'committed');
      const revision = {
        observationId,
        revisionId: effectiveRevisionId,
        revisionNumber: 1,
        status: 'fixture',
      };
      return {
        reviewId: created.receipt.reviewId,
        observationId,
        captureResult: {
          kind: 'found',
          snapshot: {
            observationId,
            scope,
            currentSubmittedRevision: {
              ...revision,
              revisionId: 'revision-2',
              revisionNumber: 2,
            },
            effectiveRevision: revision,
            correction: null,
          },
        } satisfies CaptureReviewResult,
      };
    };
    const allowed = new IdentityReviewAuthorization(
      new SyntheticReviewIdentity((request) =>
        request.resource.observationId
          ? { kind: 'allowed', actor, scopes: [scope] }
          : undefined,
      ),
      'test.claim',
    );
    const claim = new ClaimReview(repo, allowed);
    const a = await fixture();
    const b = await fixture();
    const capture = new SyntheticReviewCapture([
      { observationId: a.observationId, result: a.captureResult },
      { observationId: b.observationId, result: b.captureResult },
    ]);
    const verification = new VerifyReview(repo, allowed, now, capture);
    const flag = new FlagReview(repo, allowed, now, capture);
    const first = { reviewId: a.reviewId, expectedVersion: 1 };
    const second = { ...first, expectedVersion: 2, idempotencyKey: 'decision' };

    assert.equal(await repo.findById(randomUUID()), undefined);
    const detached = await repo.findById(a.reviewId);
    assert(detached);
    detached.apply({
      action: 'claim',
      actor,
      expectedVersion: 1,
      occurredAt: now(),
    });
    assert.equal((await repo.findById(a.reviewId))?.status, 'submitted');

    assert.deepEqual(await app.get(ClaimReview).execute(actor, first), {
      ok: false,
      code: 'authorization_unavailable',
    });
    const race = await Promise.all([
      claim.execute(actor, { ...first, idempotencyKey: 'claim-a' }),
      claim.execute(actor, { ...first, idempotencyKey: 'claim-b' }),
    ]);
    assert.equal(race.filter((result) => result.ok).length, 1);
    assert(
      race.some((result) => !result.ok && result.code === 'version_conflict'),
    );
    assert.deepEqual(await claim.execute(actor, first), {
      ok: false,
      code: 'version_conflict',
    });

    for (const kind of [
      'expired',
      'revoked',
      'unavailable',
      'missing',
    ] as const) {
      const denied = new IdentityReviewAuthorization(
        new SyntheticReviewIdentity(() =>
          kind === 'missing' ? undefined : { kind },
        ),
      );
      assert.deepEqual(
        await new VerifyReview(repo, denied, now, capture).execute(
          actor,
          second,
        ),
        {
          ok: false,
          code:
            kind === 'unavailable' ? 'authorization_unavailable' : 'forbidden',
        },
      );
    }
    for (const Command of [VerifyReview, FlagReview]) {
      const decision = { ...second, reason: 'fixture' };
      assert.deepEqual(await app.get(Command).execute(actor, decision), {
        ok: false,
        code: 'authorization_unavailable',
      });
    }
    for (const kind of [
      'unavailable',
      'inconsistent-reference',
      'stale-revision',
    ] as const) {
      const denied = new SyntheticReviewCapture([
        { observationId: a.observationId, result: { kind } },
      ]);
      assert.deepEqual(
        await new VerifyReview(repo, allowed, now, denied).execute(
          actor,
          second,
        ),
        {
          ok: false,
          code:
            kind === 'unavailable'
              ? 'capture_unavailable'
              : 'revision_conflict',
        },
      );
    }
    const mismatched = new SyntheticReviewCapture([
      {
        observationId: a.observationId,
        result: {
          kind: 'found',
          snapshot: {
            ...a.captureResult.snapshot,
            effectiveRevision:
              a.captureResult.snapshot.currentSubmittedRevision,
          },
        },
      },
    ]);
    assert.deepEqual(
      await new VerifyReview(repo, allowed, now, mismatched).execute(
        actor,
        second,
      ),
      {
        ok: false,
        code: 'revision_conflict',
      },
    );

    // PostgreSQL rejects a NUL in the audit reason. The state update contains no reason.
    assert.deepEqual(
      await verification.execute(actor, { ...second, note: 'invalid\0audit' }),
      {
        ok: false,
        code: 'persistence_failure',
      },
    );
    const rolledBack = await repo.findById(a.reviewId);
    assert.equal(rolledBack?.status, 'in_review');
    assert.equal(rolledBack.version, 2);
    assert.equal(rolledBack.history.length, 1);

    const decision = { ...second, note: 'verified' };
    const readAudit = () =>
      db
        .select()
        .from(reviewTransitions)
        .where(eq(reviewTransitions.reviewId, a.reviewId))
        .orderBy(reviewTransitions.reviewVersion);
    const auditBeforeSuppression = await readAudit();
    const migrationPassword = process.env.REVIEW_TEST_DB_MIGRATION_PASSWORD;
    assert(migrationPassword, 'Configure disposable migration credentials.');
    const migrator = new Client({
      host: '127.0.0.1',
      port: Number(process.env.REVIEW_TEST_DB_PORT || 55433),
      database: 'review_test',
      user: 'review_test_migrator',
      password: migrationPassword,
      connectionTimeoutMillis: 3000,
      statement_timeout: 5000,
    });
    try {
      await migrator.connect();
      await migrator.query(`
        create function review.test_suppress_review_update()
        returns trigger language plpgsql as $$ begin return null; end; $$;
      `);
      try {
        await migrator.query(`
          create trigger test_suppress_review_update
          before update on review.reviews
          for each row when (old.id = ${escapeLiteral(a.reviewId)})
          execute function review.test_suppress_review_update()
        `);
        try {
          assert.deepEqual(await verification.execute(actor, decision), {
            ok: false,
            code: 'persistence_failure',
          });
          const afterSuppression = await repo.findById(a.reviewId);
          assert(afterSuppression);
          assert.equal(afterSuppression.status, rolledBack.status);
          assert.equal(afterSuppression.version, rolledBack.version);
          assert.deepEqual(afterSuppression.history, rolledBack.history);
          // The audit row is also the persisted replay receipt.
          assert.deepEqual(await readAudit(), auditBeforeSuppression);
        } finally {
          await migrator.query(
            'drop trigger test_suppress_review_update on review.reviews',
          );
        }
      } finally {
        await migrator.query(
          'drop function review.test_suppress_review_update()',
        );
      }
    } finally {
      await migrator.end();
    }

    const verified = await verification.execute(actor, decision);
    assert(verified.ok);
    assert.deepEqual(
      await verification.execute(actor, { ...second, note: 'verified' }),
      verified,
    );
    assert.deepEqual(
      await verification.execute(actor, { ...second, note: 'changed' }),
      { ok: false, code: 'replay_conflict' },
    );
    const saved = await repo.findById(a.reviewId);
    assert.equal(saved?.status, 'verified');
    assert.equal(saved.version, rolledBack.version + 1);
    assert.equal((await readAudit()).length, auditBeforeSuppression.length + 1);
    assert.deepEqual(saved.history.at(-1), verified.transition);
    const [audit] = await db
      .select()
      .from(reviewTransitions)
      .where(
        and(
          eq(reviewTransitions.reviewId, a.reviewId),
          eq(reviewTransitions.reviewVersion, 3),
        ),
      );
    assert.equal(audit.evaluatedRevisionId, effectiveRevisionId);
    assert.equal(
      audit.previousEffectiveRevisionId,
      audit.resultingEffectiveRevisionId,
    );

    assert(
      (await claim.execute(actor, { reviewId: b.reviewId, expectedVersion: 1 }))
        .ok,
    );
    assert(
      (
        await flag.execute(actor, {
          reviewId: b.reviewId,
          expectedVersion: 2,
          reason: 'flagged',
        })
      ).ok,
    );
    assert.equal((await repo.findById(b.reviewId))?.status, 'flagged');

    // The migration suite creates these two independent terminal correction fixtures.
    for (const observationId of ['observation', 'cancel-observation']) {
      const [creation] = await db
        .execute(
          sql`
        select id from review.reviews where observation_id = ${observationId}
      `,
        )
        .then((result) => result.rows);
      assert.equal(typeof creation?.id, 'string');
      const locked = await repo.findSnapshot(creation.id as string);
      assert(locked);
      assert.equal(locked.review.status, 'correction_requested');
      assert.equal(locked.effectiveRevisionId, effectiveRevisionId);
      assert.deepEqual(
        await verification.execute(actor, {
          reviewId: locked.review.id,
          expectedVersion: locked.review.version,
        }),
        { ok: false, code: 'invalid_transition' },
      );
    }

    for (const statement of [
      sql`update review.review_transitions set reason = null where review_id = ${a.reviewId}`,
      sql`delete from review.review_transitions where review_id = ${a.reviewId}`,
    ]) {
      await assert.rejects(db.execute(statement), (error: unknown) => {
        const cause = error instanceof Error ? error.cause : undefined;
        return (
          cause instanceof Error && 'code' in cause && cause.code === '42501'
        );
      });
    }
    console.log(
      'PostgreSQL repository, Review commands, fail-closed ports, rollback, concurrency, replay, correction lock and audit permissions passed.',
    );
  } finally {
    await app.close();
  }
}

void verify().catch((error: unknown) => {
  console.error(
    error instanceof assert.AssertionError
      ? error.stack
      : 'Disposable PostgreSQL Review integration failed.',
  );
  process.exitCode = 1;
});
