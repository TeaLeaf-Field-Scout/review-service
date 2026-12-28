import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { IdentityReviewAuthorization } from '../src/review/application/identity-review-authorization';
import type { CaptureReviewResult } from '../src/review/application/review-capture-port';
import type { ReviewRepository } from '../src/review/application/review-repository';
import { SyntheticReviewCapture } from '../src/review/infrastructure/testing/synthetic-review-capture';
import { SyntheticReviewIdentity } from '../src/review/infrastructure/testing/synthetic-review-identity';
import { reviewDecisionPermission } from '../src/review/application/review-authorization';
import {
  GetReview,
  ListReviews,
  type ReviewReadAuthorization,
} from '../src/review/application/review-queries';
import {
  ClaimReview,
  FlagReview,
  RequestReviewCorrection,
  VerifyReview,
} from '../src/review/application/review-use-cases';
import { Review } from '../src/review/domain/review';
import { InMemoryReviewRepository } from '../src/review/infrastructure/testing/in-memory-review-repository';
import { ReviewHttpAuthentication } from '../src/review/presentation/review-http-auth';

const id = 'ea52127b-1ebe-4b74-8517-4b78a2ce0398';
const missingId = '7a71a44c-a88a-4186-8755-d6429bc57a90';
const base = '/v1/reviews';
const path = `${base}/${id}`;
const actor = {
  id: 'trusted-supervisor',
  permissions: [reviewDecisionPermission],
};
const now = () => new Date('2026-12-01T00:00:00Z');
const scope = { estateId: 'estate', divisionId: 'division' };
const observationId = 'observation';
const revision = {
  observationId,
  revisionId: 'revision-1',
  revisionNumber: 1,
  status: 'submitted',
};
const found: CaptureReviewResult = {
  kind: 'found',
  snapshot: {
    observationId,
    scope,
    currentSubmittedRevision: revision,
    effectiveRevision: revision,
    correction: null,
  },
};

describe('Review API (e2e)', () => {
  let app: INestApplication<App>;
  const authenticate = jest.fn<Promise<typeof actor | null>, []>();
  const resolve = jest.fn<ReturnType<ReviewReadAuthorization['resolve']>, []>();
  const listQueue = jest.fn<
    ReturnType<ConstructorParameters<typeof ListReviews>[0]['listQueue']>,
    []
  >();
  let repository: InMemoryReviewRepository;
  const captureResult = jest.fn<Promise<CaptureReviewResult>, []>();
  const lookupReplay = jest.fn<
    ReturnType<NonNullable<ReviewRepository['findReplay']>>,
    Parameters<NonNullable<ReviewRepository['findReplay']>>
  >();
  const identityScenario = jest.fn<
    ReturnType<ConstructorParameters<typeof SyntheticReviewIdentity>[0]>,
    []
  >();
  const beforeAuditWrite = jest.fn();
  let queue: ListReviews;
  let detail: GetReview;
  let claim: ClaimReview;
  let verify: VerifyReview;
  let flag: FlagReview;
  let correction: RequestReviewCorrection;

  beforeEach(async () => {
    authenticate.mockReset().mockResolvedValue(actor);
    resolve.mockReset().mockResolvedValue({ kind: 'allowed', scopes: [scope] });
    listQueue.mockReset().mockResolvedValue([
      {
        id,
        observationId,
        ...scope,
        status: 'submitted',
        version: 1,
        createdAt: now(),
      },
    ]);
    const locked = new Review(missingId);
    locked.apply({
      action: 'claim',
      actor,
      expectedVersion: 1,
      occurredAt: now(),
    });
    locked.apply({
      action: 'requestCorrection',
      actor,
      expectedVersion: 2,
      occurredAt: now(),
      reason: 'Needs a separate Capture revision',
    });
    captureResult.mockReset().mockResolvedValue(found);
    lookupReplay.mockReset().mockResolvedValue(undefined);
    beforeAuditWrite.mockReset();
    identityScenario.mockReset().mockReturnValue({
      kind: 'allowed',
      actor,
      scopes: [scope],
    });
    repository = new InMemoryReviewRepository([new Review(id), locked], {
      beforeAuditWrite,
    });
    const commandRepository = {
      findById: repository.findById.bind(repository),
      async findSnapshot(reviewId: string) {
        const review = await repository.findById(reviewId);
        return (
          review && {
            review,
            resource: { reviewId, observationId, scope },
            effectiveRevisionId: revision.revisionId,
            claimantActorId: review.history[0]?.actorId ?? null,
            creationAudit: { occurredAt: now().toISOString() },
          }
        );
      },
      commit: repository.commit.bind(repository),
      findReplay: lookupReplay,
    };
    const authorization = new IdentityReviewAuthorization(
      new SyntheticReviewIdentity(identityScenario),
      reviewDecisionPermission,
    );
    const capture = {
      async readForReview(input) {
        const result = await captureResult();
        return new SyntheticReviewCapture([
          { observationId, result },
        ]).readForReview(input);
      },
    } satisfies ConstructorParameters<typeof VerifyReview>[3];
    claim = new ClaimReview(commandRepository, authorization, now);
    verify = new VerifyReview(commandRepository, authorization, now, capture);
    flag = new FlagReview(commandRepository, authorization, now, capture);
    queue = new ListReviews({ listQueue }, { resolve });
    correction = new RequestReviewCorrection();
    detail = new GetReview(
      {
        async findReadPage(reviewId, _scopes, afterVersion) {
          const snapshot = await commandRepository.findSnapshot(reviewId);
          if (!snapshot) return undefined;
          return {
            ...snapshot,
            status: snapshot.review.status,
            version: snapshot.review.version,
            history: [
              {
                reviewId,
                action: 'create' as const,
                from: null,
                to: 'submitted' as const,
                version: 1,
                occurredAt: snapshot.creationAudit.occurredAt,
              },
              ...snapshot.review.history,
            ].filter((entry) => entry.version > afterVersion),
          };
        },
      },
      { resolve },
    );
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ReviewHttpAuthentication)
      .useValue({ authenticate })
      .overrideProvider(ListReviews)
      .useValue(queue)
      .overrideProvider(GetReview)
      .useValue(detail)
      .overrideProvider(ClaimReview)
      .useValue(claim)
      .overrideProvider(VerifyReview)
      .useValue(verify)
      .overrideProvider(FlagReview)
      .useValue(flag)
      .overrideProvider(RequestReviewCorrection)
      .useValue(correction)
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function post(route: string, body: object) {
    return request(app.getHttpServer())
      .post(route)
      .set(
        'Idempotency-Key',
        route.endsWith('/claim') ? 'claim-key' : 'test-key',
      )
      .send(body);
  }

  it('passes trusted actor and validated commands to the use cases', async () => {
    const claimCall = jest.spyOn(claim, 'execute');
    const verifyCall = jest.spyOn(verify, 'execute');
    await post(`${path}/claim`, { expected_version: 1 }).expect(200);
    expect(claimCall).toHaveBeenCalledWith(actor, {
      reviewId: id,
      expectedVersion: 1,
      idempotencyKey: 'claim-key',
    });
    await post(`${path}/verify`, { expected_version: 2, reason: 'Checked' })
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual({
          review_id: id,
          action: 'verify',
          from_status: 'in_review',
          to_status: 'verified',
          version: 3,
          occurred_at: now().toISOString(),
          actor_id: actor.id,
          reason: 'Checked',
        }),
      );
    expect(verifyCall).toHaveBeenCalledWith(actor, {
      reviewId: id,
      expectedVersion: 2,
      idempotencyKey: 'test-key',
      note: 'Checked',
    });
  });

  it('invokes flag and the disabled correction use case with the supplied reason', async () => {
    const flagCall = jest.spyOn(flag, 'execute');
    const correctionCall = jest.spyOn(correction, 'execute');
    await post(`${path}/claim`, { expected_version: 1 }).expect(200);
    await post(`${path}/correction-requests`, {
      expected_version: 2,
      reason: 'Blurred',
    }).expect(503, {
      statusCode: 503,
      message: 'Review correction requests unavailable',
      code: 'correction_unavailable',
    });
    await post(`${path}/flag`, {
      expected_version: 2,
      reason: 'Blurred',
    }).expect(200);
    const input = {
      reviewId: id,
      expectedVersion: 2,
      idempotencyKey: 'test-key',
      reason: 'Blurred',
    };
    expect(correctionCall).toHaveBeenCalledWith(actor, input);
    expect(flagCall).toHaveBeenCalledWith(actor, input);
  });

  it('invokes queue and detail queries and projects authorized history', async () => {
    const listCall = jest.spyOn(queue, 'execute');
    const detailCall = jest.spyOn(detail, 'execute');
    await request(app.getHttpServer())
      .get(base)
      .expect(200, {
        items: [
          {
            review_id: id,
            observation_id: observationId,
            estate_id: scope.estateId,
            division_id: scope.divisionId,
            status: 'submitted',
            version: 1,
            created_at: now().toISOString(),
          },
        ],
        next_offset: null,
      });
    expect(listCall).toHaveBeenCalledWith(actor, { limit: 25, offset: 0 });
    await request(app.getHttpServer())
      .get(`${base}/${missingId}`)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          review_id: missingId,
          status: 'correction_requested',
          version: 3,
          revision_id: 'revision-1',
          history: [
            { action: 'create' },
            { action: 'claim' },
            { action: 'requestCorrection' },
          ],
        }),
      );
    await request(app.getHttpServer())
      .get(base + '/' + missingId + '/history')
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          review_id: missingId,
          history: [{ version: 1 }, { version: 2 }, { version: 3 }],
        }),
      );
    expect(detailCall).toHaveBeenCalledWith(actor, missingId, 0);
    await request(app.getHttpServer())
      .get(base + '/' + missingId + '/history?after_version=1')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          next_after_version: null,
          history: [{ version: 2 }, { version: 3 }],
        });
      });
  });

  it.each([
    'submitted',
    'in_review',
    'verified',
    'flagged',
    'correction_requested',
  ])('forwards the %s filter and exact authorized pairs', async (status) => {
    const scopes = [
      scope,
      { estateId: 'other-estate', divisionId: 'other-division' },
    ];
    resolve.mockResolvedValueOnce({ kind: 'allowed', scopes });
    listQueue.mockResolvedValueOnce([]);
    await request(app.getHttpServer())
      .get(base + '?status=' + status)
      .expect(200, { items: [], next_offset: null });
    expect(listQueue).toHaveBeenCalledWith(scopes, {
      status,
      limit: 25,
      offset: 0,
    });
  });

  it.each(['estate_id', 'division_id'])(
    'rejects client-supplied %s before a queue read',
    async (key) => {
      await request(app.getHttpServer())
        .get(base + '?' + key + '=other')
        .expect(400);
      expect(listQueue).not.toHaveBeenCalled();
    },
  );

  it('projects the first 100 audit entries and continues at the exclusive boundary', async () => {
    const review = new Review(id);
    const entries = Array.from({ length: 101 }, (_, index) => ({
      reviewId: id,
      action: 'create' as const,
      from: null,
      to: 'submitted' as const,
      occurredAt: now().toISOString(),
      version: index + 1,
    }));
    const page = {
      resource: { reviewId: id, observationId, scope },
      effectiveRevisionId: revision.revisionId,
      claimantActorId: null,
      status: review.status,
      version: 101,
      history: entries,
    };
    const query = jest.spyOn(detail, 'execute');
    query.mockResolvedValueOnce({ ok: true, page });
    query.mockResolvedValueOnce({ ok: true, page });
    query.mockResolvedValueOnce({
      ok: true,
      page: { ...page, history: entries.slice(100) },
    });
    const http = request(app.getHttpServer());
    for (const route of [path, path + '/history']) {
      await http
        .get(route)
        .expect(200)
        .expect(({ body }) => {
          expect(body.next_after_version).toBe(100);
          expect(
            body.history.map((entry: { version: number }) => entry.version),
          ).toEqual(entries.slice(0, 100).map((entry) => entry.version));
        });
    }
    await http
      .get(path + '/history?after_version=100')
      .expect(200)
      .expect(({ body }) => {
        expect(body.next_after_version).toBeNull();
        expect(
          body.history.map((entry: { version: number }) => entry.version),
        ).toEqual([101]);
      });
    expect(query).toHaveBeenLastCalledWith(actor, id, 100);
  });

  it('rejects unsupported and malformed queue parameters and sanitizes failures', async () => {
    const http = request(app.getHttpServer());
    for (const query of [
      'estate_id=other&division_id=other',
      'limit=101',
      'limit=0',
      'limit=1.5',
      'limit=',
      'offset=-1',
      'offset=1e2',
      'limit=1&limit=2',
      'offset=10001',
      'status=resubmitted',
      'severity=high',
      'cursor=invalid',
    ])
      await http.get(base + '?' + query).expect(400);
    await http.get(base + '/bad-id/history').expect(400);
    await http
      .get(base + '/' + id + '/history?after_version=2147483648')
      .expect(400);
    await http
      .get(base + '/' + id + '/history?after_version=1&after_version=2')
      .expect(400);
    await http.get(base + '/' + id + '/history?after_version=-1').expect(400);
    await http.get(base + '/' + id + '/history?offset=0').expect(400);
    await http.get(base + '/history').expect(400);
    expect(listQueue).not.toHaveBeenCalled();
    await http.get(base + '?limit=100&offset=10000').expect(200);
    expect(listQueue).toHaveBeenLastCalledWith([scope], {
      limit: 100,
      offset: 10000,
    });
    await http
      .get(base + '/' + id + '/history?after_version=2147483647')
      .expect(200, { review_id: id, history: [], next_after_version: null });
    listQueue.mockResolvedValueOnce([]);
    await http.get(base + '?status=flagged&limit=1&offset=0').expect(200, {
      items: [],
      next_offset: null,
    });
    expect(listQueue).toHaveBeenCalledWith([scope], {
      status: 'flagged',
      limit: 1,
      offset: 0,
    });
    listQueue.mockRejectedValueOnce(new Error('private PostgreSQL query'));
    await http.get(base).expect(503, {
      statusCode: 503,
      message: 'Review persistence unavailable',
      code: 'persistence_failure',
    });
  });

  it('rejects malformed bodies, invalid identifiers, and spoofed identity', async () => {
    const execute = jest.spyOn(claim, 'execute');
    for (const body of [
      [],
      {},
      { expected_version: '1' },
      { expected_version: 1.5 },
      { expected_version: 2_147_483_648 },
      { expected_version: 1, actor_id: 'spoof' },
      { expected_version: 1, actor: { id: 'spoof', permissions: [] } },
    ]) {
      await post(`${path}/claim`, body).expect(400);
    }
    await post(`${base}/bad-id/claim`, { expected_version: 1 }).expect(400);
    await request(app.getHttpServer()).get(`${base}/bad-id`).expect(400);
    await request(app.getHttpServer())
      .post(`${path}/claim`)
      .send({ expected_version: 1 })
      .expect(400);
    await request(app.getHttpServer())
      .post(`${path}/claim`)
      .set('Content-Type', 'application/json')
      .send('{"expected_version":')
      .expect(400);
    await post(`${path}/flag`, { expected_version: 1, reason: ' ' }).expect(
      400,
    );
    await post(`${path}/verify`, { expected_version: 1, reason: null }).expect(
      400,
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('maps missing records and masks denied detail access', async () => {
    const unknown = `${base}/00000000-0000-0000-0000-000000000000`;
    const masked = {
      statusCode: 404,
      message: 'Review not found',
      code: 'not_found',
    };
    await request(app.getHttpServer()).get(unknown).expect(404, masked);
    await request(app.getHttpServer())
      .get(unknown + '/history')
      .expect(404, masked);
    resolve.mockResolvedValueOnce({
      kind: 'allowed',
      scopes: [{ ...scope, divisionId: 'outside' }],
    });
    await request(app.getHttpServer()).get(path).expect(404, masked);
    await post(`${unknown}/claim`, { expected_version: 1 }).expect(404);
    resolve.mockResolvedValue({ kind: 'denied' });
    await request(app.getHttpServer()).get(base).expect(403);
    await request(app.getHttpServer())
      .get(path + '/history')
      .expect(404);
    identityScenario.mockReturnValue({ kind: 'resource-denied' });
    await request(app.getHttpServer()).get(path).expect(404);
    await post(`${path}/claim`, { expected_version: 42 }).expect(403);
  });

  it('rejects a scoped Identity result for another division before replay or write', async () => {
    identityScenario.mockReturnValue({
      kind: 'allowed',
      actor,
      scopes: [{ ...scope, divisionId: 'other-division' }],
    });
    await post(path + '/claim', { expected_version: 1 }).expect(403, {
      statusCode: 403,
      message: 'Review access denied',
      code: 'forbidden',
    });
    expect(lookupReplay).not.toHaveBeenCalled();
    expect(beforeAuditWrite).not.toHaveBeenCalled();
  });

  it.each(['verify', 'flag'])(
    'fails closed for unavailable, stale or changed Capture revisions on %s',
    async (action) => {
      await post(path + '/claim', { expected_version: 1 }).expect(200);
      const body = { expected_version: 2, reason: 'Checked' };
      const changed = {
        ...revision,
        revisionId: 'revision-2',
        revisionNumber: 2,
      };
      captureResult
        .mockResolvedValueOnce({ kind: 'unavailable' })
        .mockRejectedValueOnce(new Error('private Capture connection details'))
        .mockResolvedValueOnce({ kind: 'stale-revision' })
        .mockResolvedValueOnce({
          kind: 'found',
          snapshot: {
            observationId,
            scope,
            effectiveRevision: changed,
            currentSubmittedRevision: changed,
            correction: null,
          },
        });
      for (const code of [
        'capture_unavailable',
        'capture_unavailable',
        'revision_conflict',
        'revision_conflict',
      ]) {
        const unavailable = code === 'capture_unavailable';
        await post(path + '/' + action, body).expect(unavailable ? 503 : 409, {
          statusCode: unavailable ? 503 : 409,
          message: unavailable
            ? 'Capture revision validation unavailable'
            : 'Capture revision conflict',
          code,
        });
      }
      expect(await repository.findById(id)).toMatchObject({
        version: 2,
        status: 'in_review',
        history: [{ action: 'claim' }],
      });
    },
  );

  it('returns the original receipt on exact replay and maps changed-payload conflicts', async () => {
    await post(path + '/claim', { expected_version: 1 }).expect(200);
    const input = { expected_version: 2, reason: 'Checked' };
    const original = await post(path + '/verify', input).expect(200);
    const saved = await repository.findById(id);
    lookupReplay
      .mockResolvedValueOnce({
        outcome: 'replayed',
        transition: saved!.history[1],
      })
      .mockResolvedValueOnce({ outcome: 'replay_conflict' });
    captureResult.mockReset().mockResolvedValue({ kind: 'unavailable' });
    await post(path + '/verify', input).expect(200, original.body);
    await post(path + '/verify', { ...input, reason: 'Changed' }).expect(409, {
      statusCode: 409,
      message: 'Idempotency key conflict',
      code: 'replay_conflict',
    });
    expect(lookupReplay).toHaveBeenLastCalledWith(expect.anything(), {
      actorId: actor.id,
      action: 'verify',
      expectedVersion: 2,
      idempotencyKey: 'test-key',
      reason: 'Changed',
    });
    expect(captureResult).not.toHaveBeenCalled();
    expect(beforeAuditWrite).toHaveBeenCalledTimes(2);
  });

  it('sanitizes a persistence failure and leaves the original state and history intact', async () => {
    await post(path + '/claim', { expected_version: 1 }).expect(200);
    beforeAuditWrite.mockImplementationOnce(() => {
      throw new Error('private PostgreSQL constraint details');
    });
    await post(path + '/flag', {
      expected_version: 2,
      reason: 'Checked',
    }).expect(503, {
      statusCode: 503,
      message: 'Review persistence unavailable',
      code: 'persistence_failure',
    });
    expect(await repository.findById(id)).toMatchObject({
      version: 2,
      status: 'in_review',
      history: [{ action: 'claim' }],
    });
  });

  it('maps stale versions and preserves the correction lock', async () => {
    await post(`${path}/claim`, { expected_version: 9 })
      .expect(409)
      .expect(({ body }) =>
        expect(body).toMatchObject({ code: 'version_conflict' }),
      );
    const locked = `${base}/${missingId}`;
    await post(`${locked}/verify`, { expected_version: 3 })
      .expect(409)
      .expect(({ body }) =>
        expect(body).toMatchObject({ code: 'invalid_transition' }),
      );
    await post(`${locked}/flag`, {
      expected_version: 3,
      reason: 'Attempt',
    }).expect(409);
    expect(await repository.findById(missingId)).toMatchObject({
      version: 3,
      status: 'correction_requested',
    });
  });

  it('fails closed for missing authentication and unavailable authorization', async () => {
    authenticate.mockResolvedValueOnce(null);
    await request(app.getHttpServer()).get(base).expect(401);
    const malformed = { ...actor, id: 42 } as unknown as typeof actor;
    authenticate.mockResolvedValueOnce(malformed);
    await request(app.getHttpServer()).get(base).expect(401);
    authenticate.mockRejectedValueOnce(new Error('private Identity details'));
    await request(app.getHttpServer()).get(path).expect(503);
    resolve.mockRejectedValue(new Error('private policy failure'));
    await request(app.getHttpServer())
      .get(path + '/history')
      .expect(503, {
        statusCode: 503,
        message: 'Review authorization unavailable',
        code: 'authorization_unavailable',
      });
    await request(app.getHttpServer()).get(base).expect(503);
    identityScenario.mockReturnValue({ kind: 'unavailable' });
    await post(`${path}/claim`, { expected_version: 1 }).expect(503);
    await request(app.getHttpServer()).get(path).expect(503);
    expect(await repository.findById(id)).toMatchObject({
      version: 1,
      history: [],
    });
  });
});

describe('Review API with the default application wiring', () => {
  it('fails closed on all seven routes, including with caller-supplied credentials', async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app: INestApplication<App> = module.createNestApplication();
    await app.init();
    try {
      const http = request(app.getHttpServer());
      await http.get(base).expect(503);
      await http.get(path).set('Authorization', 'Bearer untrusted').expect(503);
      await http.get(path + '/history').expect(503);
      for (const action of ['claim', 'verify', 'flag', 'correction-requests']) {
        await http
          .post(`${path}/${action}`)
          .set('Authorization', 'Bearer untrusted')
          .send({ expected_version: 1, actor_id: 'spoof' })
          .expect(503);
      }
    } finally {
      await app.close();
    }
  });
});
