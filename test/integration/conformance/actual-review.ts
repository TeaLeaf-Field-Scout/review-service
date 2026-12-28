import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Client, QueryConfig } from 'pg';
import { reviewDecisionPermission } from '../../../src/review/application/review-authorization';
import type { ReviewCapturePort } from '../../../src/review/application/review-capture-port';
import {
  ClaimReview,
  FlagReview,
  VerifyReview,
} from '../../../src/review/application/review-use-cases';
import { PostgresReviewRepository } from '../../../src/review/infrastructure/database/postgres-review-repository';
import { ReviewDatabase } from '../../../src/review/infrastructure/database/review-database';
import { ReviewWorkflowStore } from '../../../src/review/infrastructure/database/review-workflow-store';
import * as schema from '../../../src/review/infrastructure/database/schema';
import { fixture, type Fixture } from './fixture';

function schemaSql(sql: string, namespace: string) {
  return sql.replaceAll('"review".', '"' + namespace + '".');
}

async function initialize(observer: Client, namespace: string) {
  const migration = await readFile(
    'drizzle/review/0000_review_core.sql',
    'utf8',
  );
  // The runtime grants target the installed Review schema. The existing
  // migration and integration suites exercise those grants separately.
  for (const statement of migration.split('--> statement-breakpoint')) {
    if (!statement.trimStart().startsWith('DO $$'))
      await observer.query(schemaSql(statement, namespace));
  }
}

class FixtureDatabase extends ReviewDatabase {
  private readonly db: ReviewDatabase['client'];

  constructor(
    db: Client,
    namespace: string,
    beforeCommit?: () => Promise<void>,
  ) {
    super(new ConfigService());
    const client = new Proxy(db, {
      get(target, property, receiver) {
        if (property !== 'query')
          return Reflect.get(target, property, receiver);
        return async (query: QueryConfig, params?: unknown[]) => {
          if (query.text === 'commit') await beforeCommit?.();
          return target.query(
            { ...query, text: schemaSql(query.text, namespace) },
            params,
          );
        };
      },
    });
    this.db = drizzle(client, { schema });
  }

  override get client() {
    return this.db;
  }
}

const scope = { estateId: 'estate', divisionId: 'division' };
const actor = { id: 'actor', permissions: [reviewDecisionPermission] };

export async function actualReview(
  race: <A, B>(
    f: Fixture,
    first: (pause: () => Promise<void>) => Promise<A>,
    second: () => Promise<B>,
    precommit: () => Promise<void>,
  ) => Promise<[A, B]>,
) {
  for (const scenario of ['verify-first', 'flag-first', 'exact', 'changed']) {
    await fixture(async (f, namespace) => {
      let pause: (() => Promise<void>) | undefined;
      let decisionEvaluated = false;
      const a = new FixtureDatabase(f.a, namespace, async () => {
        if (decisionEvaluated) await pause?.();
      });
      const b = new FixtureDatabase(f.b, namespace);
      const observer = new FixtureDatabase(f.observer, namespace).client;
      const repoA = new PostgresReviewRepository(a);
      const repoB = new PostgresReviewRepository(b);
      const authorization = { allows: () => Promise.resolve(true) };
      const observationId = randomUUID();
      const revision = {
        observationId,
        revisionId: 'R1',
        revisionNumber: 1,
        status: 'fixture',
      };
      const capture: ReviewCapturePort = {
        readForReview: () =>
          Promise.resolve({
            kind: 'found',
            snapshot: {
              observationId,
              scope,
              currentSubmittedRevision: revision,
              effectiveRevision: revision,
              correction: null,
            },
          }),
      };
      const captureA: ReviewCapturePort = {
        readForReview(request) {
          decisionEvaluated = true;
          return capture.readForReview(request);
        },
      };
      const created = await new ReviewWorkflowStore(a.client).create(
        observationId,
        {
          ...scope,
          actorId: actor.id,
          sourceNamespace: 'conformance.setup',
          replayKey: 'create',
          requestHash: createHash('sha256').update(observationId).digest(),
          resultingEffectiveRevisionId: revision.revisionId,
        },
      );
      assert(created.outcome === 'committed');
      const { reviewId } = created.receipt;
      assert(
        (
          await new ClaimReview(repoA, authorization).execute(actor, {
            reviewId,
            expectedVersion: 1,
          })
        ).ok,
      );
      const verifyA = new VerifyReview(
        repoA,
        authorization,
        undefined,
        captureA,
      );
      const flagA = new FlagReview(repoA, authorization, undefined, captureA);
      const verifyB = new VerifyReview(
        repoB,
        authorization,
        undefined,
        capture,
      );
      const flagB = new FlagReview(repoB, authorization, undefined, capture);
      const input = { reviewId, expectedVersion: 2 };
      const flagFirst = scenario === 'flag-first';
      const duplicate = scenario === 'exact' || scenario === 'changed';
      const snapshot = async () => {
        const [review] = await observer.select().from(schema.reviews);
        const audit = await observer
          .select()
          .from(schema.reviewTransitions)
          .orderBy(schema.reviewTransitions.reviewVersion);
        return { review, audit };
      };
      const initial = await snapshot();
      const [winner, contender] = await race(
        f,
        (beforeCommit) => {
          pause = beforeCommit;
          return flagFirst
            ? flagA.execute(actor, { ...input, reason: 'flagged' })
            : verifyA.execute(actor, {
                ...input,
                note: 'verified',
                ...(duplicate && { idempotencyKey: 'decision' }),
              });
        },
        () => {
          if (duplicate)
            return verifyB.execute(actor, {
              ...input,
              idempotencyKey: 'decision',
              note: scenario === 'changed' ? 'changed' : 'verified',
            });
          return flagFirst
            ? verifyB.execute(actor, input)
            : flagB.execute(actor, { ...input, reason: 'flagged' });
        },
        async () => assert.deepEqual(await snapshot(), initial),
      );
      assert(winner.ok);
      assert.deepEqual(
        contender,
        scenario === 'exact'
          ? winner
          : {
              ok: false,
              code: duplicate ? 'replay_conflict' : 'version_conflict',
            },
      );
      const committed = await snapshot();
      assert.equal(committed.review.version, 3);
      assert.equal(committed.review.status, flagFirst ? 'flagged' : 'verified');
      assert.equal(committed.review.effectiveRevisionId, revision.revisionId);
      assert.equal(committed.audit.length, 3);
      assert.deepEqual(committed.audit.slice(0, 2), initial.audit);
      const decision = committed.audit[2];
      assert.equal(decision.reviewId, reviewId);
      assert.equal(decision.reviewVersion, 3);
      assert.equal(decision.action, flagFirst ? 'flag' : 'verify');
      assert.equal(decision.evaluatedRevisionId, revision.revisionId);
      if (duplicate) assert.equal(decision.replayKey, 'client/decision');
    }, initialize);
    console.log('  Actual Review ' + scenario);
  }
}
