import { reviewDecisionPermission } from '../../application/review-authorization';
import type { CaptureReviewSnapshot } from '../../application/review-capture-port';
import type { ReviewIdentityRequest } from '../../application/review-identity-port';
import { SyntheticReviewCapture } from './synthetic-review-capture';
import { SyntheticReviewIdentity } from './synthetic-review-identity';

const scope = { estateId: 'EST-001', divisionId: 'DIV-001' };
const actor = { id: 'USR-SUP-001', permissions: [reviewDecisionPermission] };
const identityRequest: ReviewIdentityRequest = {
  actor,
  operation: 'verify',
  resource: { reviewId: 'REV-001', observationId: 'OBS-001', scope },
  requiredPermission: reviewDecisionPermission,
};
const captureRequest = { actor, observationId: 'OBS-001', scope };
const effectiveRevision = {
  observationId: 'OBS-001',
  revisionId: 'OBS-001-R1',
  revisionNumber: 1,
  status: 'submitted',
};
const snapshot: CaptureReviewSnapshot = {
  observationId: 'OBS-001',
  scope,
  effectiveRevision,
  currentSubmittedRevision: effectiveRevision,
  correction: null,
};

describe('Review Identity contract with synthetic authorization', () => {
  const allowed = { kind: 'allowed', actor, scopes: [scope] } as const;

  it('returns current scoped grants for an authenticated actor', async () => {
    const identity = new SyntheticReviewIdentity((request) =>
      request.actor.id === actor.id ? allowed : undefined,
    );
    await expect(identity.authorize(identityRequest)).resolves.toEqual(allowed);
  });

  it.each(['', 'USR-UNKNOWN'])(
    'rejects an invalid actor identity %j',
    async (id) => {
      const identity = new SyntheticReviewIdentity(() => allowed);
      await expect(
        identity.authorize({ ...identityRequest, actor: { ...actor, id } }),
      ).resolves.toEqual({ kind: 'invalid-actor' });
    },
  );

  it('denies permissions removed after authentication', async () => {
    const identity = new SyntheticReviewIdentity(() => ({
      ...allowed,
      actor: { ...actor, permissions: [] },
    }));
    await expect(identity.authorize(identityRequest)).resolves.toEqual({
      kind: 'permission-denied',
    });
  });

  it.each([
    { name: 'missing', grants: [] },
    {
      name: 'mismatched',
      grants: [
        { estateId: 'EST-001', divisionId: 'DIV-002' },
        { estateId: 'EST-002', divisionId: 'DIV-001' },
      ],
    },
  ])('denies $name scope pairs', async ({ grants }) => {
    const identity = new SyntheticReviewIdentity(() => ({
      ...allowed,
      scopes: grants,
    }));
    await expect(identity.authorize(identityRequest)).resolves.toEqual({
      kind: 'scope-denied',
    });
  });

  it('honors a resource denial even with matching permission and scope', async () => {
    const identity = new SyntheticReviewIdentity((request) =>
      request.resource.reviewId === 'REV-002'
        ? { kind: 'resource-denied' }
        : allowed,
    );
    await expect(
      identity.authorize({
        ...identityRequest,
        resource: { ...identityRequest.resource, reviewId: 'REV-002' },
      }),
    ).resolves.toEqual({ kind: 'resource-denied' });
  });

  it.each(['expired', 'revoked', 'unavailable'] as const)(
    'reports %s without granting access',
    async (kind) => {
      const identity = new SyntheticReviewIdentity(() => ({ kind }));
      await expect(identity.authorize(identityRequest)).resolves.toEqual({
        kind,
      });
    },
  );
});

describe('Review Capture contract with synthetic observation reads', () => {
  const found = { kind: 'found', snapshot } as const;
  const fixture = { observationId: snapshot.observationId, result: found };

  it('returns scoped observation and revision references', async () => {
    const capture = new SyntheticReviewCapture([fixture]);
    await expect(capture.readForReview(captureRequest)).resolves.toEqual(found);
  });

  it('can describe a resubmission while the earlier revision remains effective', async () => {
    const result = {
      kind: 'found',
      snapshot: {
        ...snapshot,
        currentSubmittedRevision: {
          ...effectiveRevision,
          revisionId: 'OBS-001-R2',
          revisionNumber: 2,
        },
        correction: { correctionId: 'COR-001', status: 'resubmitted' },
      },
    } as const;
    const capture = new SyntheticReviewCapture([{ ...fixture, result }]);
    await expect(capture.readForReview(captureRequest)).resolves.toEqual(
      result,
    );
  });

  it('reports an unknown observation', async () => {
    const capture = new SyntheticReviewCapture([fixture]);
    await expect(
      capture.readForReview({
        ...captureRequest,
        observationId: 'OBS-UNKNOWN',
      }),
    ).resolves.toEqual({ kind: 'unknown-observation' });
  });

  it.each([
    'missing-revision',
    'stale-revision',
    'invalid-correction-reference',
    'unavailable',
  ] as const)(
    'represents a scripted %s response (including superseded revisions as stale)',
    async (kind) => {
      const capture = new SyntheticReviewCapture([
        { ...fixture, result: { kind } },
      ]);
      await expect(capture.readForReview(captureRequest)).resolves.toEqual({
        kind,
      });
    },
  );

  it('rejects a mismatched observation scope', async () => {
    const capture = new SyntheticReviewCapture([fixture]);
    await expect(
      capture.readForReview({
        ...captureRequest,
        scope: { ...scope, divisionId: 'DIV-002' },
      }),
    ).resolves.toEqual({ kind: 'scope-denied' });
  });

  it('detects duplicate observation fixtures', async () => {
    const capture = new SyntheticReviewCapture([fixture, fixture]);
    await expect(capture.readForReview(captureRequest)).resolves.toEqual({
      kind: 'inconsistent-reference',
    });
  });

  it.each([
    { ...snapshot, observationId: 'OBS-002' },
    {
      ...snapshot,
      effectiveRevision: { ...effectiveRevision, observationId: 'OBS-002' },
    },
    {
      ...snapshot,
      currentSubmittedRevision: { ...effectiveRevision, revisionNumber: 2 },
    },
  ])(
    'detects inconsistent observation or revision references',
    async (inconsistentSnapshot) => {
      const capture = new SyntheticReviewCapture([
        { ...fixture, result: { ...found, snapshot: inconsistentSnapshot } },
      ]);
      await expect(capture.readForReview(captureRequest)).resolves.toEqual({
        kind: 'inconsistent-reference',
      });
    },
  );
});
