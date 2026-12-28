import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import {
  GetReview,
  ListReviews,
} from '../src/review/application/review-queries';
import type { ReviewScope } from '../src/review/application/review-identity-port';
import { PostgresReviewRepository } from '../src/review/infrastructure/database/postgres-review-repository';
import { ReviewDatabase } from '../src/review/infrastructure/database/review-database';
import * as schema from '../src/review/infrastructure/database/schema';

const actor = { id: 'task-132', permissions: [] };
const estateId = 'task-132';
const division = (divisionId: string) => ({ estateId, divisionId });
const id = (n: number) =>
  '13200000-0000-0000-0000-' + String(n).padStart(12, '0');

function connect(role: 'app' | 'migrator') {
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
    user: 'review_test_' + role,
    password,
    connectionTimeoutMillis: 3000,
    statement_timeout: 15000,
  });
}

async function verify() {
  assert.equal(process.env.NODE_ENV, 'test');
  const writer = connect('migrator');
  const reader = connect('app');
  try {
    await Promise.all([writer.connect(), reader.connect()]);
    const version = await reader.query<{ server_version_num: string }>(
      'show server_version_num',
    );
    assert.equal(version.rows[0].server_version_num, '170012');
    const readPid = await reader.query<{ pid: number }>(
      'select pg_backend_pid() as pid',
    );
    const writePid = await writer.query<{ pid: number }>(
      'select pg_backend_pid() as pid',
    );
    assert.notEqual(readPid.rows[0].pid, writePid.rows[0].pid);

    let lastQuery: { query: string; params: unknown[] } | undefined;
    const db = drizzle(reader, {
      schema,
      logger: {
        logQuery(query, params) {
          lastQuery = { query, params };
        },
      },
    });
    const database = new (class extends ReviewDatabase {
      override get client() {
        return db;
      }
    })(new ConfigService());
    const repository = new PostgresReviewRepository(database);
    let scopes: ReviewScope[] = [division('concurrency')];
    const policy = {
      resolve: async () => ({ kind: 'allowed' as const, scopes }),
    };
    const queue = new ListReviews(repository, policy);
    const detail = new GetReview(repository, policy);

    async function ids(offset: number) {
      const result = await queue.execute(actor, {
        status: 'submitted',
        limit: 2,
        offset,
      });
      assert(result.ok);
      return {
        ids: result.items.map((row) => row.id),
        next: result.nextOffset,
      };
    }

    const insert = (n: number) =>
      writer.query(
        "insert into review.reviews (id, observation_id, estate_id, division_id, effective_revision_id, created_at, updated_at) values ($1, $1::uuid::text, $2, 'concurrency', 'r1', '2026-01-01T00:00:00.123456Z', '2026-01-01T00:00:00.123456Z')",
        [id(n), estateId],
      );
    for (let n = 1; n <= 4; n++) await insert(n);
    assert.deepEqual(await ids(0), { ids: [id(4), id(3)], next: 2 });
    assert.deepEqual(await ids(2), { ids: [id(2), id(1)], next: null });
    assert.deepEqual(await ids(4), { ids: [], next: null });

    await writer.query('begin');
    await insert(5);
    assert.deepEqual(await ids(2), { ids: [id(2), id(1)], next: null });
    await writer.query('commit');
    assert.deepEqual(await ids(2), { ids: [id(3), id(2)], next: 4 }); // duplicate 3

    assert.deepEqual(await ids(0), { ids: [id(5), id(4)], next: 2 });
    await writer.query(
      "update review.reviews set status = 'in_review' where id = $1",
      [id(5)],
    );
    assert.deepEqual(await ids(2), { ids: [id(2), id(1)], next: null }); // skipped 3

    assert.deepEqual(await ids(0), { ids: [id(4), id(3)], next: 2 });
    await writer.query(
      "update review.reviews set division_id = 'outside' where id = $1",
      [id(4)],
    );
    assert.deepEqual(await ids(2), { ids: [id(1)], next: null }); // skipped 2
    scopes = [division('outside')];
    assert.deepEqual(await ids(0), { ids: [id(4)], next: null }); // policy reevaluated
    scopes = [division('concurrency')];
    assert.deepEqual(await ids(0), { ids: [id(3), id(2)], next: 2 });

    // Proposal-only SQL test: preserve six fractional digits in the exclusive seek key.
    await writer.query(
      "update review.reviews set created_at = '2026-01-01T00:00:00.123457Z', updated_at = '2026-01-01T00:00:00.123457Z' where id = $1",
      [id(5)],
    );
    const seek = await reader.query<{ id: string }>(
      "select id from review.reviews where estate_id = $1 and division_id = 'concurrency' and (created_at, id) < ($2::timestamptz, $3::uuid) order by created_at desc, id desc",
      [estateId, '2026-01-01T00:00:00.123457Z', id(5)],
    );
    assert.deepEqual(
      seek.rows.map((row) => row.id),
      [id(3), id(2), id(1)],
    );
    const tie = await reader.query<{ id: string }>(
      "select id from review.reviews where estate_id = $1 and division_id = 'concurrency' and (created_at, id) < ($2::timestamptz, $3::uuid) order by created_at desc, id desc",
      [estateId, '2026-01-01T00:00:00.123456Z', id(3)],
    );
    assert.deepEqual(
      tie.rows.map((row) => row.id),
      [id(2), id(1)],
    );
    console.log(
      'Passed PostgreSQL visibility, tie order, offset drift, scope refresh and proposed seek boundary assertions.',
    );

    await writer.query(
      "insert into review.reviews (id, observation_id, estate_id, division_id, status, effective_revision_id, created_at, updated_at, version, claimant_actor_id) select md5('task-132-' || n)::uuid, 'task-132-' || n, $1, 'd' || (n % 10), case when (n / 10) % 5 = 0 then 'submitted' else 'in_review' end, 'r1', t, t, case when (n / 10) % 5 = 0 then 1 else 2 end, case when (n / 10) % 5 <> 0 then 'synthetic' end from generate_series(1, 60000) as n cross join lateral (select '2025-01-01Z'::timestamptz + n * interval '1 second' as t) as timestamps",
      [estateId],
    );
    await writer.query(
      "insert into review.review_transitions (review_id, review_version, action, to_status, actor_id, source_namespace, replay_key, request_hash, estate_id, division_id, resulting_effective_revision_id) select id, 1, 'create', 'submitted', 'synthetic', 'task-132', 'create', decode(repeat('00', 32), 'hex'), estate_id, division_id, 'r1' from review.reviews where estate_id = $1 and division_id like 'd%'",
      [estateId],
    );
    await writer.query(
      "insert into review.review_transitions (review_id, review_version, action, from_status, to_status, actor_id, source_namespace, replay_key, request_hash, estate_id, division_id, previous_effective_revision_id, resulting_effective_revision_id, resulting_claimant_actor_id) select id, 2, 'claim', 'submitted', 'in_review', 'synthetic', 'task-132', 'claim', decode(repeat('00', 32), 'hex'), estate_id, division_id, 'r1', 'r1', 'synthetic' from review.reviews where estate_id = $1 and division_id like 'd%' and version = 2",
      [estateId],
    );
    await writer.query('analyze review.reviews, review.review_transitions');

    scopes = Array.from({ length: 10 }, (_, n) => division('d' + n));
    for (const offset of [0, 5000, 10000]) {
      const result = await queue.execute(actor, { limit: 100, offset });
      assert(result.ok);
      assert.equal(result.items.length, 100);
      assert.equal(result.nextOffset, offset < 10000 ? offset + 100 : null);
    }
    for (const query of [
      { limit: 101, offset: 0 },
      { limit: 0, offset: 0 },
      { limit: 1, offset: 10001 },
      { limit: 1, offset: -1 },
      { limit: 1.5, offset: 0 },
    ]) {
      assert.deepEqual(await queue.execute(actor, query), {
        ok: false,
        code: 'invalid_input',
      });
    }

    async function measure(
      label: string,
      execute: () => Promise<{ ok: boolean }>,
    ) {
      const durations: number[] = [];
      for (let run = 0; run < 8; run++) {
        const start = performance.now();
        const result = await execute();
        assert(result.ok, JSON.stringify(result));
        if (run > 0) durations.push(performance.now() - start);
      }
      assert(lastQuery);
      const plan = await reader.query<{ 'QUERY PLAN': string }>(
        'explain (analyze, buffers) ' + lastQuery.query,
        lastQuery.params,
      );
      durations.sort((a, b) => a - b);
      console.log(
        label +
          ' | app median ' +
          durations[3].toFixed(2) +
          ' ms | ' +
          plan.rows.map((line) => line['QUERY PLAN'].trim()).join(' | '),
      );
    }

    for (const offset of [0, 5000, 10000]) {
      await measure('ten scopes offset ' + offset, () =>
        queue.execute(actor, { limit: 25, offset }),
      );
    }
    scopes = [division('d0')];
    await measure('one scope all statuses', () =>
      queue.execute(actor, { limit: 25, offset: 0 }),
    );
    await measure('one scope submitted', () =>
      queue.execute(actor, { limit: 25, offset: 0, status: 'submitted' }),
    );
    scopes = [
      ...scopes,
      ...Array.from({ length: 32 }, (_, n) => division('missing-' + n)),
    ];
    await measure('33 exact scope pairs', () =>
      queue.execute(actor, { limit: 25, offset: 0 }),
    );
    scopes = [division('d0')];
    const target = await reader.query<{ id: string }>(
      "select id from review.reviews where observation_id = 'task-132-20'",
    );
    await measure('detail first page', () =>
      detail.execute(actor, target.rows[0].id),
    );
    await measure('history after version 1', () =>
      detail.execute(actor, target.rows[0].id, 1),
    );
  } finally {
    await Promise.all([reader.end(), writer.end()]);
  }
}

void verify().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
