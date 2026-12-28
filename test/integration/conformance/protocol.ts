import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import {
  lock,
  scope,
  sqlState,
  transaction,
  type Fence,
  type Hook,
} from './fixture';

export type Intent = {
  action: 'verify' | 'flag';
  key: string;
  displayed: string;
};
export const intent: Intent = {
  action: 'verify',
  key: 'decision',
  displayed: 'R1',
};
type Failure =
  | 'denied'
  | 'revision_conflict'
  | 'state_conflict'
  | 'replay_conflict'
  | 'identity_unavailable'
  | 'capture_unavailable'
  | 'persistence_failure'
  | 'retryable';
class Abort extends Error {
  constructor(readonly result: Failure) {
    super(result);
  }
}

export function mutate(
  db: Client,
  order: Fence[],
  statements: string[],
  hook?: Hook,
  beforeCommit?: () => Promise<void>,
) {
  return transaction(db, async () => {
    for (const fence of order) await lock(db, fence, hook);
    for (const statement of statements) await db.query(statement);
    await beforeCommit?.();
    return 'committed';
  });
}

type Options = {
  hook?: Hook;
  beforeCommit?: () => Promise<void>;
  failure?: 'identity' | 'capture' | 'audit' | 'rollback';
  receiptOnly?: boolean;
  correlation?: string;
};

export async function decide(
  db: Client,
  request = intent,
  options: Options = {},
) {
  let dependency: 'identity' | 'capture' | undefined;
  try {
    return await transaction(db, async () => {
      await lock(db, 'identity', options.hook);
      dependency = 'identity';
      if (options.failure === 'identity') await db.query('select 1 / 0');
      const {
        rows: [identity],
      } = await db.query<{
        authorized: boolean;
        generation: number;
        checked: Date;
      }>(
        'select active and session_valid and permitted and policy_allowed' +
          ' and exists (select from membership where scope = $1) authorized,' +
          ' generation, clock_timestamp() checked from identity where id = 1',
        [scope],
      );
      dependency = undefined;
      if (!identity.authorized) throw new Abort('denied');

      let capture:
        | {
            effective: string;
            eligible: boolean;
            scope: string;
            generation: number;
            checked: Date;
          }
        | undefined;
      if (!options.receiptOnly) {
        await lock(db, 'capture', options.hook);
        dependency = 'capture';
        if (options.failure === 'capture') await db.query('select 1 / 0');
        const { rows } = await db.query<NonNullable<typeof capture>>(
          'select effective, eligible, scope, generation, clock_timestamp() checked from capture where id = 1',
        );
        capture = rows[0];
        dependency = undefined;
      }

      await lock(db, 'review', options.hook);
      const {
        rows: [review],
      } = await db.query<{
        scope: string;
        version: number;
        effective: string;
        status: string;
        claimant: string;
        correction_locked: boolean;
      }>('select * from review where id = 1');
      if (review.scope !== scope) throw new Abort('denied');
      const fingerprint = JSON.stringify([
        request.action,
        request.displayed,
        1,
      ]);
      const {
        rows: [receipt],
      } = await db.query<{
        scope: string;
        fingerprint: string;
        transition: string;
      }>(
        "select scope, fingerprint, transition from receipt where actor = 'actor' and namespace = 'decision' and review_id = 1 and key = $1",
        [request.key],
      );
      if (receipt) {
        if (receipt.scope !== review.scope) throw new Abort('denied');
        if (receipt.fingerprint !== fingerprint)
          throw new Abort('replay_conflict');
        return { result: 'success' as const, transition: receipt.transition };
      }

      if (
        review.version !== 1 ||
        review.status !== 'in_review' ||
        review.claimant !== 'actor' ||
        review.correction_locked
      )
        throw new Abort('state_conflict');
      if (
        !capture ||
        !capture.eligible ||
        capture.scope !== review.scope ||
        capture.effective !== request.displayed ||
        review.effective !== request.displayed
      ) {
        throw new Abort('revision_conflict');
      }

      const transition = randomUUID();
      await db.query(
        'update review set version = 2, status = $1 where id = 1',
        [request.action === 'verify' ? 'verified' : 'flagged'],
      );
      await db.query(
        'insert into audit values ($1, 2, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
        [
          transition,
          options.failure === 'audit' ? null : request.action,
          'actor',
          review.scope,
          request.displayed,
          options.correlation ?? 'fixture-correlation',
          identity.generation,
          capture.generation,
          identity.checked,
          capture.checked,
        ],
      );
      await db.query(
        "insert into receipt values ('actor', 'decision', 1, $1, $2, $3, $4)",
        [request.key, fingerprint, review.scope, transition],
      );
      await options.beforeCommit?.();
      if (options.failure === 'rollback')
        throw new Abort('persistence_failure');
      return { result: 'success' as const, transition };
    });
  } catch (error) {
    if (error instanceof Abort) return { result: error.result };
    const code = sqlState(error);
    if (code === '40P01' || code === '55P03')
      return { result: 'retryable' as const, code };
    if (dependency && code === '22012') {
      return {
        result:
          dependency === 'identity'
            ? 'identity_unavailable'
            : 'capture_unavailable',
      };
    }
    if (options.failure === 'audit' && code === '23502')
      return { result: 'persistence_failure' as const };
    throw error;
  }
}
