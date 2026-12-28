import assert from 'node:assert/strict';
import type { Client } from 'pg';
import {
  barrier,
  fixture,
  lock,
  movedScope,
  scope,
  sqlState,
  transaction,
  type Fence,
  type Fixture,
  type Hook,
} from './fixture';
import { decide, intent, mutate } from './protocol';
import { actualReview } from './actual-review';

const full: Fence[] = ['identity', 'capture', 'review'];
type Decision = Awaited<ReturnType<typeof decide>>;
type State = Awaited<ReturnType<Fixture['state']>>;

function committed(
  initial: State,
  result: Decision,
  status = 'verified',
): State {
  assert(result.result === 'success' && 'transition' in result);
  return {
    ...initial,
    version: 2,
    status,
    audit: [result.transition],
    receipts: [result.transition],
  };
}

function trace(order: Fence[]): Hook {
  return (fence) => {
    order.push(fence);
    return Promise.resolve();
  };
}

async function race<A, B>(
  f: Fixture,
  first: (pause: () => Promise<void>) => Promise<A>,
  second: () => Promise<B>,
  precommit: () => Promise<void>,
) {
  const held = barrier();
  const release = barrier();
  const a = first(async () => {
    held.open();
    await release.reached;
  });
  let b: Promise<B> | undefined;
  try {
    await Promise.race([
      held.reached,
      a.then(() =>
        assert.fail('Holder completed before its precommit barrier'),
      ),
    ]);
    b = second();
    void b.catch(() => undefined);
    await f.blocked(f.b, f.a);
    await precommit();
    release.open();
    return await Promise.all([a, b]);
  } finally {
    release.open();
    await Promise.allSettled(b ? [a, b] : [a]);
  }
}

type Variant = {
  name: string;
  fences: Fence[];
  sql: string[];
  delta: Partial<State>;
  result: 'denied' | 'revision_conflict' | 'success';
  rejectedLocks?: Fence[];
  setup?: string;
};

async function producerRace(variant: Variant) {
  for (const producerFirst of [true, false]) {
    await fixture(async (f) => {
      if (variant.setup) await f.observer.query(variant.setup);
      const initial = await f.state();
      const producerLocks: Fence[] = [];
      const reviewLocks: Fence[] = [];
      const producer = (db: Client, pause?: () => Promise<void>) =>
        mutate(db, variant.fences, variant.sql, trace(producerLocks), pause);
      const review = (db: Client, pause?: () => Promise<void>) =>
        decide(db, intent, { hook: trace(reviewLocks), beforeCommit: pause });
      const observe = async () => {
        assert.deepEqual(await f.state(), initial);
      };
      if (producerFirst) {
        const [mutation, decision] = await race(
          f,
          (pause) => producer(f.a, pause),
          () => review(f.b),
          observe,
        );
        assert.equal(mutation, 'committed');
        assert.equal(decision.result, variant.result);
        assert.deepEqual(reviewLocks, variant.rejectedLocks ?? full);
        const changed = { ...initial, ...variant.delta };
        assert.deepEqual(
          await f.state(),
          variant.result === 'success' ? committed(changed, decision) : changed,
        );
      } else {
        // The absent membership case starts unauthorized. Pause with the
        // Identity fence held, before evaluating the negative predicate.
        const first = variant.setup
          ? (pause: () => Promise<void>) =>
              decide(f.a, intent, {
                hook: async (fence) => {
                  await trace(reviewLocks)(fence);
                  await pause();
                },
              })
          : (pause: () => Promise<void>) => review(f.a, pause);
        const [decision, mutation] = await race(
          f,
          first,
          () => producer(f.b),
          observe,
        );
        assert.equal(mutation, 'committed');
        assert.deepEqual(reviewLocks, variant.setup ? ['identity'] : full);
        const expected = variant.setup ? initial : committed(initial, decision);
        if (variant.setup) assert.deepEqual(decision, { result: 'denied' });
        assert.deepEqual(await f.state(), { ...expected, ...variant.delta });
        if (variant.result === 'denied') {
          assert.deepEqual(await decide(f.a, intent, { receiptOnly: true }), {
            result: 'denied',
          });
          assert.deepEqual(await decide(f.a, { ...intent, key: 'later' }), {
            result: 'denied',
          });
        }
      }
      assert.deepEqual(producerLocks, variant.fences);
    });
  }
  console.log('  ' + variant.name + ' (both orders)');
}

const identity = (name: string, sql: string, delta: Partial<State>) =>
  producerRace({
    name,
    fences: ['identity'],
    sql: [sql, 'update identity set generation = generation + 1'],
    delta,
    result: 'denied',
    rejectedLocks: ['identity'],
  });

async function statementSnapshots() {
  await fixture(async (f) => {
    const original = await f.state();
    const read = async () => {
      const {
        rows: [row],
      } = await f.a.query<{ active: boolean }>(
        'select active from identity where id = 1',
      );
      return row.active;
    };
    await transaction(f.a, async () => {
      assert.equal(await read(), true);
      assert.equal(
        await mutate(f.b, ['identity'], ['update identity set active = false']),
        'committed',
      );
      assert.equal(await read(), false);
    });
    assert.deepEqual(await f.state(), { ...original, active: false });
  });
  console.log(
    '  unfenced READ COMMITTED statements observed different committed authority',
  );
}

const scenarios: [string, () => Promise<void>][] = [
  [
    'Identity revocation',
    async () => {
      await statementSnapshots();
      await identity(
        'account disablement',
        'update identity set active = false',
        { active: false },
      );
      await identity(
        'session revocation',
        'update identity set session_valid = false',
        { session_valid: false },
      );
      await identity('grant removal', 'update identity set permitted = false', {
        permitted: false,
      });
    },
  ],
  [
    'Scope modification',
    async () => {
      await producerRace({
        name: 'membership removal',
        fences: ['identity'],
        sql: ['delete from membership'],
        delta: { memberships: [] },
        result: 'denied',
        rejectedLocks: ['identity'],
      });
      await producerRace({
        name: 'same-estate division change',
        fences: ['identity'],
        sql: ["update membership set scope = 'estate/other-division'"],
        delta: { memberships: [movedScope] },
        result: 'denied',
        rejectedLocks: ['identity'],
      });
      await identity(
        'policy change',
        'update identity set policy_allowed = false',
        { policy_allowed: false },
      );
      await producerRace({
        name: 'insertion at absent predicate',
        fences: ['identity'],
        setup: 'delete from membership',
        sql: ["insert into membership values ('estate/division')"],
        delta: { memberships: [scope] },
        result: 'success',
      });
      await producerRace({
        name: 'authority-preserving insertion',
        fences: ['identity'],
        sql: ["insert into membership values ('estate/other-division')"],
        delta: { memberships: [scope, movedScope] },
        result: 'success',
      });
      await producerRace({
        name: 'atomic scope transfer',
        fences: full,
        sql: [
          "update capture set scope = 'estate/other-division'",
          "update review set scope = 'estate/other-division'",
        ],
        delta: { capture_scope: movedScope, review_scope: movedScope },
        result: 'denied',
      });
    },
  ],
  [
    'Capture supersession',
    async () => {
      await producerRace({
        name: 'atomic promotion',
        fences: ['capture', 'review'],
        sql: [
          'update capture set effective = submitted',
          "update review set effective = 'R2'",
        ],
        delta: { capture_revision: 'R2', review_revision: 'R2' },
        result: 'revision_conflict',
      });
      await producerRace({
        name: 'withdrawal',
        fences: ['capture'],
        sql: ['update capture set effective = null, eligible = false'],
        delta: { eligible: false, capture_revision: null },
        result: 'revision_conflict',
      });
      await producerRace({
        name: 'evidence ineligibility',
        fences: ['capture'],
        sql: ['update capture set eligible = false'],
        delta: { eligible: false },
        result: 'revision_conflict',
      });
      await producerRace({
        name: 'Capture pointer only',
        fences: ['capture'],
        sql: ['update capture set effective = submitted'],
        delta: { capture_revision: 'R2' },
        result: 'revision_conflict',
      });
      await producerRace({
        name: 'Review pointer only',
        fences: ['review'],
        sql: ["update review set effective = 'R2'"],
        delta: { review_revision: 'R2' },
        result: 'revision_conflict',
      });
    },
  ],
  [
    'Competing Review decisions',
    async () => {
      for (const action of ['verify', 'flag'] as const)
        await fixture(async (f) => {
          const initial = await f.state();
          const a: Fence[] = [],
            b: Fence[] = [];
          const [winner, loser] = await race(
            f,
            (beforeCommit) =>
              decide(
                f.a,
                { ...intent, action },
                { beforeCommit, hook: trace(a) },
              ),
            () =>
              decide(
                f.b,
                {
                  ...intent,
                  action: action === 'verify' ? 'flag' : 'verify',
                  key: 'other',
                },
                { hook: trace(b) },
              ),
            async () => {
              assert.deepEqual(await f.state(), initial);
            },
          );
          assert.deepEqual(loser, { result: 'state_conflict' });
          assert.deepEqual(a, full);
          assert.deepEqual(b, full);
          assert.deepEqual(
            await f.state(),
            committed(
              initial,
              winner,
              action === 'verify' ? 'verified' : 'flagged',
            ),
          );
        });
    },
  ],
  [
    'Duplicate idempotency key',
    async () => {
      for (const displayed of ['R1', 'R2'])
        await fixture(async (f) => {
          const initial = await f.state();
          const a: Fence[] = [],
            b: Fence[] = [],
            replay: Fence[] = [];
          let original: Decision | undefined;
          const [publicResult, duplicate] = await race(
            f,
            async (beforeCommit) => {
              original = await decide(f.a, intent, {
                beforeCommit,
                hook: trace(a),
              });
              // Suppress the original response to model lost acknowledgement.
              return 'acknowledgement_lost';
            },
            () => decide(f.b, { ...intent, displayed }, { hook: trace(b) }),
            async () => {
              assert.deepEqual(await f.state(), initial);
            },
          );
          assert.equal(publicResult, 'acknowledgement_lost');
          assert(original);
          assert.deepEqual(
            duplicate,
            displayed === 'R1' ? original : { result: 'replay_conflict' },
          );
          assert.deepEqual(a, full);
          assert.deepEqual(b, full);
          assert.deepEqual(
            await mutate(
              f.b,
              ['capture'],
              ['update capture set effective = submitted'],
            ),
            'committed',
          );
          assert.deepEqual(
            await decide(f.b, intent, {
              receiptOnly: true,
              hook: trace(replay),
            }),
            original,
          );
          assert.deepEqual(replay, ['identity', 'review']);
          assert.deepEqual(
            await mutate(
              f.b,
              ['identity'],
              ['update identity set active = false'],
            ),
            'committed',
          );
          assert.deepEqual(await decide(f.b, intent, { receiptOnly: true }), {
            result: 'denied',
          });
          assert.deepEqual(await f.state(), {
            ...committed(initial, original),
            active: false,
            capture_revision: 'R2',
          });
        });
    },
  ],
  [
    'Transaction rollback',
    async () => {
      await fixture(async (f) => {
        const initial = await f.state();
        const a: Fence[] = [],
          b: Fence[] = [];
        const [aborted, retried] = await race(
          f,
          (beforeCommit) =>
            decide(f.a, intent, {
              beforeCommit,
              failure: 'rollback',
              hook: trace(a),
            }),
          () => decide(f.b, intent, { hook: trace(b) }),
          async () => {
            assert.deepEqual(await f.state(), initial);
          },
        );
        assert.deepEqual(aborted, { result: 'persistence_failure' });
        assert.deepEqual(a, full);
        assert.deepEqual(b, full);
        assert.deepEqual(await f.state(), committed(initial, retried));
      });
    },
  ],
  [
    'Producer failure',
    async () => {
      for (const dependency of ['identity', 'capture'] as const)
        await fixture(async (f) => {
          const initial = await f.state();
          const locks: Fence[] = [];
          assert.deepEqual(
            await decide(f.a, intent, {
              failure: dependency,
              hook: trace(locks),
            }),
            { result: dependency + '_unavailable' },
          );
          assert.deepEqual(
            locks,
            dependency === 'identity' ? ['identity'] : ['identity', 'capture'],
          );
          assert.deepEqual(await f.state(), initial);
          const retried = await decide(f.b);
          assert.deepEqual(await f.state(), committed(initial, retried));
        });
    },
  ],
  [
    'Deadlock, timeout and retry',
    async () => {
      for (const revoked of [false, true])
        await fixture(async (f) => {
          const initial = await f.state();
          const held = barrier();
          const closeCycle = barrier();
          const a: Fence[] = [],
            b: Fence[] = [],
            retry: Fence[] = [];
          await f.a.query("set deadlock_timeout = '3s'");
          await f.b.query("set deadlock_timeout = '8s'");
          const writer = transaction(f.b, async () => {
            await lock(f.b, 'cycle', trace(b));
            held.open();
            await closeCycle.reached;
            await lock(f.b, 'identity', trace(b));
            await f.b.query('update identity set active = $1, generation = 2', [
              !revoked,
            ]);
            return 'committed';
          });
          let decision: Promise<Decision> | undefined;
          try {
            await Promise.race([
              held.reached,
              writer.then(() => assert.fail('Cycle holder ended early')),
            ]);
            decision = decide(f.a, intent, {
              hook: trace(a),
              beforeCommit: () => lock(f.a, 'cycle', trace(a)),
            });
            void decision.catch(() => undefined);
            await f.blocked(f.a, f.b);
            assert.deepEqual(await f.state(), initial);
            closeCycle.open();
            await f.blocked(f.b, f.a);
            assert.deepEqual(await decision, {
              result: 'retryable',
              code: '40P01',
            });
            assert.equal(await writer, 'committed');
            assert.deepEqual(a, full);
            assert.deepEqual(b, ['cycle', 'identity']);
            const changed = { ...initial, active: !revoked };
            assert.deepEqual(await f.state(), changed);
            const retried = await decide(f.a, intent, { hook: trace(retry) });
            assert.deepEqual(retry, revoked ? ['identity'] : full);
            if (revoked) assert.deepEqual(retried, { result: 'denied' });
            else {
              const {
                rows: [audit],
              } = await f.observer.query<{ identity_generation: number }>(
                'select identity_generation from audit',
              );
              assert.equal(audit.identity_generation, 2);
            }
            assert.deepEqual(
              await f.state(),
              revoked ? changed : committed(changed, retried),
            );
          } finally {
            closeCycle.open();
            await Promise.allSettled(decision ? [writer, decision] : [writer]);
          }
        });
      await fixture(async (f) => {
        const initial = await f.state();
        const held = barrier(),
          release = barrier();
        await f.a.query("set lock_timeout = '500ms'");
        const holder = mutate(f.b, ['identity'], [], undefined, async () => {
          held.open();
          await release.reached;
        });
        try {
          await Promise.race([
            held.reached,
            holder.then(() => assert.fail('Timeout holder ended early')),
          ]);
          const acquired: Fence[] = [];
          for (let attempt = 0; attempt < 2; attempt++) {
            const pending = decide(f.a, intent, { hook: trace(acquired) });
            void pending.catch(() => undefined);
            await f.blocked(f.a, f.b);
            assert.deepEqual(await pending, {
              result: 'retryable',
              code: '55P03',
            });
          }
          assert.deepEqual(acquired, []);
          assert.deepEqual(await f.state(), initial);
        } finally {
          release.open();
          assert.equal(await holder, 'committed');
        }
        assert.deepEqual(await f.state(), initial);
      });
    },
  ],
  [
    'Audit persistence',
    async () => {
      await fixture(async (f) => {
        const initial = await f.state();
        const a: Fence[] = [],
          b: Fence[] = [];
        assert.deepEqual(
          await decide(f.a, intent, { failure: 'audit', hook: trace(a) }),
          { result: 'persistence_failure' },
        );
        assert.deepEqual(await f.state(), initial);
        const time = async () => {
          const {
            rows: [row],
          } = await f.observer.query<{ now: Date }>(
            'select clock_timestamp() as now',
          );
          return row.now;
        };
        const start = await time();
        const decision = await decide(f.b, intent, {
          correlation: 'audit-fixture',
          hook: trace(b),
        });
        const end = await time();
        assert.deepEqual(a, full);
        assert.deepEqual(b, full);
        assert.deepEqual(await f.state(), committed(initial, decision));
        const {
          rows: [audit],
        } = await f.observer.query<{
          id: string;
          version: number;
          action: string;
          actor: string;
          scope: string;
          revision: string;
          correlation: string;
          identity_generation: number;
          capture_generation: number;
          identity_checked: Date;
          capture_checked: Date;
        }>('select * from audit');
        const { identity_checked, capture_checked, ...fields } = audit;
        assert.deepEqual(fields, {
          id: committed(initial, decision).audit[0],
          version: 2,
          action: 'verify',
          actor: 'actor',
          scope,
          revision: 'R1',
          correlation: 'audit-fixture',
          identity_generation: 1,
          capture_generation: 1,
        });
        assert(
          start <= identity_checked &&
            identity_checked <= capture_checked &&
            capture_checked <= end,
        );
      });
    },
  ],
];

async function main() {
  for (const [index, [name, run]] of scenarios.entries()) {
    const start = performance.now();
    try {
      await run();
      console.log(
        'PASS ' +
          (index + 1) +
          ' ' +
          name +
          ' (' +
          Math.round(performance.now() - start) +
          ' ms)',
      );
    } catch (error) {
      process.exitCode = 1;
      console.error('FAIL ' + (index + 1) + ' ' + name);
      if (error instanceof assert.AssertionError) console.error(error.stack);
      else
        console.error(
          'Database or harness error (' +
            (sqlState(error) ?? 'no SQLSTATE') +
            '). Verify the disposable test configuration.',
        );
    }
  }
  console.log('UNVERIFIED 10 Outbox publication and recovery (RI-09 pending)');
  try {
    await actualReview(race);
  } catch (error) {
    process.exitCode = 1;
    console.error('FAIL Actual Review');
    if (error instanceof assert.AssertionError) console.error(error.stack);
    else console.error('Actual Review database or harness error.');
  }
}

void main();
