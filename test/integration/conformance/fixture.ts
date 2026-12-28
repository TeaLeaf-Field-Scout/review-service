import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as poll } from 'node:timers/promises';
import { Client } from 'pg';

export type Fence = 'identity' | 'capture' | 'review' | 'cycle';
export type Hook = (fence: Fence) => Promise<void>;

export function barrier() {
  let open!: () => void;
  const reached = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { reached, open };
}

export function sqlState(error: unknown) {
  if (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string'
  )
    return error.code;
}

export async function transaction<T>(db: Client, work: () => Promise<T>) {
  await db.query('begin isolation level read committed');
  try {
    const result = await work();
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback');
    throw error;
  }
}

export async function lock(db: Client, fence: Fence, hook?: Hook) {
  await db.query('select id from ' + fence + ' where id = 1 for update');
  await hook?.(fence);
}

export const scope = 'estate/division';
export const movedScope = 'estate/other-division';

export class Fixture {
  constructor(
    readonly a: Client,
    readonly b: Client,
    readonly observer: Client,
    private readonly pids: Map<Client, number>,
  ) {}

  async blocked(waiter: Client, holder: Client) {
    const deadline = performance.now() + 3000;
    do {
      const { rows } = await this.observer.query<{ blocked: boolean }>(
        'select $2::int = any(pg_blocking_pids($1::int)) as blocked',
        [this.pids.get(waiter), this.pids.get(holder)],
      );
      if (rows[0].blocked) return;
      await poll(10);
    } while (performance.now() < deadline);
    assert.fail('PostgreSQL did not report the expected blocker');
  }

  async state() {
    const { rows } = await this.observer.query<{
      version: number;
      status: string;
      review_revision: string;
      review_scope: string;
      capture_revision: string | null;
      capture_scope: string;
      eligible: boolean;
      active: boolean;
      session_valid: boolean;
      permitted: boolean;
      policy_allowed: boolean;
      memberships: string[];
      audit: string[];
      receipts: string[];
    }>(
      'select r.version, r.status, r.effective review_revision, r.scope review_scope,' +
        ' c.effective capture_revision, c.scope capture_scope, c.eligible,' +
        ' i.active, i.session_valid, i.permitted, i.policy_allowed,' +
        ' array(select scope from membership order by scope) memberships,' +
        ' array(select id::text from audit order by version) audit,' +
        ' array(select transition::text from receipt order by key) receipts' +
        ' from review r cross join capture c cross join identity i',
    );
    return rows[0];
  }
}

const schema = [
  'create table identity (id int primary key, active boolean, session_valid boolean, permitted boolean, policy_allowed boolean, generation int)',
  'create table membership (scope text primary key)',
  'create table capture (id int primary key, submitted text, effective text, scope text, eligible boolean, generation int)',
  'create table review (id int primary key, version int, status text, claimant text, effective text, scope text, correction_locked boolean)',
  'create table cycle (id int primary key)',
  'create table audit (id uuid primary key, version int unique, action text not null, actor text, scope text, revision text, correlation text, identity_generation int, capture_generation int, identity_checked timestamptz, capture_checked timestamptz)',
  'create table receipt (actor text, namespace text, review_id int, key text, fingerprint text, scope text, transition uuid not null references audit(id), primary key (actor, namespace, review_id, key))',
  'insert into identity values (1, true, true, true, true, 1)',
  "insert into membership values ('estate/division')",
  "insert into capture values (1, 'R2', 'R1', 'estate/division', true, 1)",
  "insert into review values (1, 1, 'in_review', 'actor', 'R1', 'estate/division', false)",
  'insert into cycle values (1)',
];

export async function fixture(
  run: (f: Fixture, namespace: string) => Promise<void>,
  initialize?: (observer: Client, namespace: string) => Promise<void>,
) {
  const password = process.env.REVIEW_TEST_DB_BOOTSTRAP_PASSWORD;
  const port = Number(process.env.REVIEW_TEST_DB_PORT ?? '55433');
  assert(process.env.NODE_ENV === 'test' && password && Number.isInteger(port));
  assert(port > 0 && port <= 65535);
  // The disposable bootstrap role owns the generated schema and allows
  // per-session deadlock detector settings.
  const sessions = Array.from(
    { length: 3 },
    () =>
      new Client({
        host: '127.0.0.1',
        port,
        database: 'review_test',
        user: 'postgres',
        password,
        ssl: false,
        connectionTimeoutMillis: 10000,
        statement_timeout: 12000,
      }),
  );
  const [a, b, observer] = sessions;
  const namespace = 'conformance_' + randomUUID().replaceAll('-', '');
  const pids = new Map<Client, number>();
  let created = false;
  try {
    for (const db of sessions) {
      await db.connect();
      const {
        rows: [info],
      } = await db.query<{ pid: number; version: string; safe: boolean }>(
        "select pg_backend_pid() pid, current_setting('server_version') version," +
          " current_database() = 'review_test' and current_user = 'postgres'" +
          " and current_setting('server_version_num')::int / 10000 = 17 as safe",
      );
      assert(info.safe, 'Expected disposable PostgreSQL 17 review_test');
      pids.set(db, info.pid);
      if (db === observer)
        console.log('PostgreSQL ' + info.version + ', READ COMMITTED');
    }
    assert.equal(new Set(pids.values()).size, 3);
    await observer.query('create schema ' + namespace);
    created = true;
    for (const db of sessions)
      await db.query('set search_path to ' + namespace + ', pg_catalog');
    if (initialize) await initialize(observer, namespace);
    else for (const statement of schema) await observer.query(statement);
    await run(new Fixture(a, b, observer, pids), namespace);
  } finally {
    try {
      await Promise.all([a.end(), b.end()]);
      if (created)
        await observer.query('drop schema ' + namespace + ' cascade');
    } finally {
      await observer.end();
    }
  }
}
