import { Review } from '../domain/review';
import { InMemoryReviewRepository } from '../infrastructure/testing/in-memory-review-repository';
import {
  reviewDecisionPermission,
  type ReviewAuthorization,
} from './review-authorization';
import { ClaimReview, FlagReview, VerifyReview } from './review-use-cases';

const input = { reviewId: 'review-1', expectedVersion: 1 };
const decision = { ...input, expectedVersion: 2 };
const flag = { ...decision, reason: 'Evidence is unclear.' };
const actor = { id: 'supervisor-1', permissions: [reviewDecisionPermission] };
const now = () => new Date('2026-12-01T08:00:00.000Z');
const authorization: ReviewAuthorization = {
  allows: (principal, _operation, review) =>
    Promise.resolve(principal.id === actor.id && review.id === input.reviewId),
};

function setup(
  repository = new InMemoryReviewRepository([new Review(input.reviewId)]),
  policy = authorization,
) {
  return {
    repository,
    claim: new ClaimReview(repository, policy, now),
    verify: new VerifyReview(repository, policy, now),
    flagReview: new FlagReview(repository, policy, now),
  };
}

describe('Review application commands', () => {
  it.each(['verify', 'flag'] as const)(
    'claims and then commits %s with audit',
    async (action) => {
      const { claim, verify, flagReview, repository } = setup();
      const claimed = await claim.execute(actor, input);
      expect(claimed).toMatchObject({
        ok: true,
        transition: { action: 'claim', actorId: actor.id, version: 2 },
      });
      const result =
        action === 'verify'
          ? await verify.execute(actor, {
              ...decision,
              note: 'Evidence checked.',
            })
          : await flagReview.execute(actor, flag);
      const status = action === 'verify' ? 'verified' : 'flagged';
      expect(result).toMatchObject({
        ok: true,
        transition: {
          reviewId: input.reviewId,
          actorId: actor.id,
          action,
          from: 'in_review',
          to: status,
          version: 3,
          occurredAt: now().toISOString(),
          reason: action === 'verify' ? 'Evidence checked.' : flag.reason,
        },
      });
      const stored = await repository.findById(input.reviewId);
      expect(stored).toMatchObject({ status, version: 3 });
      expect(stored?.history).toEqual([
        claimed.ok && claimed.transition,
        result.ok && result.transition,
      ]);
    },
  );

  it('validates required input and reports a missing review', async () => {
    const { claim, verify, flagReview } = setup();
    await expect(
      claim.execute(actor, { ...input, reviewId: '' }),
    ).resolves.toMatchObject({ code: 'invalid_input', field: 'reviewId' });
    await expect(
      claim.execute(actor, { ...input, expectedVersion: 0 }),
    ).resolves.toMatchObject({
      code: 'invalid_input',
      field: 'expectedVersion',
    });
    await expect(
      claim.execute({ ...actor, id: ' ' }, input),
    ).resolves.toMatchObject({ code: 'invalid_input', field: 'actor.id' });
    await expect(
      claim.execute(actor, { ...input, reviewId: 'missing' }),
    ).resolves.toEqual({ ok: false, code: 'not_found' });
    await expect(
      verify.execute(actor, { ...decision, note: ' ' }),
    ).resolves.toMatchObject({ code: 'invalid_input', field: 'note' });
    await expect(
      flagReview.execute(actor, { ...flag, reason: '' }),
    ).resolves.toMatchObject({ code: 'invalid_input', field: 'reason' });
  });

  it('requires authorization before revealing a version conflict', async () => {
    const { claim, verify, flagReview, repository } = setup();
    const outsideScope = { ...actor, id: 'outside-scope' };
    await expect(claim.execute(outsideScope, decision)).resolves.toEqual({
      ok: false,
      code: 'forbidden',
    });
    await claim.execute(actor, input);
    const forbidden = { ok: false, code: 'forbidden' };
    await expect(verify.execute(outsideScope, decision)).resolves.toEqual(
      forbidden,
    );
    await expect(flagReview.execute(outsideScope, flag)).resolves.toEqual(
      forbidden,
    );
    const withoutPermission = { ...actor, permissions: [] };
    await expect(verify.execute(withoutPermission, decision)).resolves.toEqual(
      forbidden,
    );
    await expect(flagReview.execute(withoutPermission, flag)).resolves.toEqual(
      forbidden,
    );
    expect((await repository.findById(input.reviewId))?.history).toHaveLength(
      1,
    );
  });

  it('fails closed when the authorization check fails', async () => {
    const { claim, repository } = setup(undefined, {
      allows: () => Promise.reject(new Error('Authorization unavailable')),
    });
    await expect(claim.execute(actor, input)).resolves.toEqual({
      ok: false,
      code: 'authorization_unavailable',
    });
    expect((await repository.findById(input.reviewId))?.history).toEqual([]);
  });

  it('rejects invalid transitions and stale versions for all commands', async () => {
    const { claim, verify, flagReview, repository } = setup();
    const invalid = { ok: false, code: 'invalid_transition' };
    const stale = { ok: false, code: 'version_conflict' };
    await expect(verify.execute(actor, input)).resolves.toEqual(invalid);
    await expect(
      flagReview.execute(actor, { ...flag, ...input }),
    ).resolves.toEqual(invalid);
    await claim.execute(actor, input);
    await expect(claim.execute(actor, decision)).resolves.toEqual(invalid);
    await expect(claim.execute(actor, input)).resolves.toEqual(stale);
    await expect(verify.execute(actor, input)).resolves.toEqual(stale);
    await expect(
      flagReview.execute(actor, { ...flag, ...input }),
    ).resolves.toEqual(stale);
    expect((await repository.findById(input.reviewId))?.history).toHaveLength(
      1,
    );
  });

  it('cannot reopen a pending correction through a caller-supplied action', async () => {
    const seed = new Review(input.reviewId);
    seed.apply({
      action: 'claim',
      actor,
      expectedVersion: 1,
      occurredAt: now(),
    });
    seed.apply({
      action: 'requestCorrection',
      actor,
      expectedVersion: 2,
      occurredAt: now(),
      reason: 'Update evidence',
    });
    const { claim, verify, flagReview, repository } = setup(
      new InMemoryReviewRepository([seed]),
    );
    const forged = {
      ...flag,
      expectedVersion: 3,
      action: 'RevisionApplied',
      eventId: 'caller-event',
    };
    const blocked = { ok: false, code: 'invalid_transition' };
    await expect(claim.execute(actor, forged)).resolves.toEqual(blocked);
    await expect(verify.execute(actor, forged)).resolves.toEqual(blocked);
    await expect(flagReview.execute(actor, forged)).resolves.toEqual(blocked);
    const stored = await repository.findById(input.reviewId);
    expect(stored?.status).toBe('correction_requested');
    expect(stored?.history).toEqual(seed.history);
  });

  it.each(['claims', 'decisions'] as const)(
    'commits exactly one of two concurrent %s',
    async (race) => {
      const { claim, verify, flagReview, repository } = setup();
      if (race === 'decisions') {
        await claim.execute(actor, input);
      }
      const attempts =
        race === 'claims'
          ? [claim.execute(actor, input), claim.execute(actor, input)]
          : [verify.execute(actor, decision), flagReview.execute(actor, flag)];
      const results = await Promise.all(attempts);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect(results).toContainEqual({ ok: false, code: 'version_conflict' });
      const winner = results.find((result) => result.ok);
      const stored = await repository.findById(input.reviewId);
      const version = race === 'claims' ? 2 : 3;
      expect(stored?.version).toBe(version);
      expect(stored?.history).toHaveLength(version - 1);
      expect(stored?.history.at(-1)).toEqual(winner?.transition);
    },
  );

  it.each(['beforeStateWrite', 'beforeAuditWrite'] as const)(
    'rolls back when %s fails and permits retry',
    async (stage) => {
      let fail = false;
      const repository = new InMemoryReviewRepository(
        [new Review(input.reviewId)],
        {
          [stage]: () => {
            if (fail) {
              throw new Error('Injected write failure');
            }
          },
        },
      );
      const { claim, flagReview } = setup(repository);
      await claim.execute(actor, input);
      const before = await repository.findById(input.reviewId);
      fail = true;
      await expect(flagReview.execute(actor, flag)).resolves.toEqual({
        ok: false,
        code: 'persistence_failure',
      });
      const after = await repository.findById(input.reviewId);
      expect(after).toMatchObject({ status: 'in_review', version: 2 });
      expect(after?.history).toEqual(before?.history);
      fail = false;
      await expect(flagReview.execute(actor, flag)).resolves.toMatchObject({
        ok: true,
      });
      expect((await repository.findById(input.reviewId))?.history).toHaveLength(
        2,
      );
    },
  );
});
