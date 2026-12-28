import {
  GetReview,
  ListReviews,
  type ReviewReadAuthorization,
} from './review-queries';
import { ReviewQueueQueryPipe } from '../presentation/review-http-dtos';

const actor = { id: 'test', permissions: [] };
const query = { limit: 25, offset: 0 };

describe('Review read queries', () => {
  const listQueue = jest.fn();
  const findReadPage = jest.fn();
  const resolve = jest.fn<ReturnType<ReviewReadAuthorization['resolve']>, []>();
  const queue = new ListReviews({ listQueue }, { resolve });
  const detail = new GetReview({ findReadPage }, { resolve });

  beforeEach(() => jest.resetAllMocks());

  it.each([null, { id: 'test', permissions: [5] }])(
    'rejects malformed principals',
    async (principal) => {
      const invalid = principal as unknown as typeof actor;
      await expect(queue.execute(invalid, query)).resolves.toEqual({
        ok: false,
        code: 'authorization_unavailable',
      });
      expect(resolve).not.toHaveBeenCalled();
      expect(listQueue).not.toHaveBeenCalled();
    },
  );

  it('rejects a policy response with a malformed scope even if another scope is valid', async () => {
    resolve.mockResolvedValue({
      kind: 'allowed',
      scopes: [
        { estateId: 'estate', divisionId: 'division' },
        { estateId: 'estate', divisionId: ' ' },
      ],
    });
    await expect(queue.execute(actor, query)).resolves.toEqual({
      ok: false,
      code: 'authorization_unavailable',
    });
    await expect(detail.execute(actor, 'record')).resolves.toEqual({
      ok: false,
      code: 'authorization_unavailable',
    });
    expect(listQueue).not.toHaveBeenCalled();
    expect(findReadPage).not.toHaveBeenCalled();
  });

  it('returns an empty queue for authorized context with no scopes', async () => {
    resolve.mockResolvedValue({ kind: 'allowed', scopes: [] });
    await expect(queue.execute(actor, query)).resolves.toEqual({
      ok: true,
      items: [],
      nextOffset: null,
    });
    expect(listQueue).not.toHaveBeenCalled();
  });

  it.each([
    { limit: 0 },
    { limit: 101 },
    { offset: -1 },
    { offset: 10001 },
    { limit: 1.5 },
  ])('validates pagination even without an HTTP caller', async (invalid) => {
    await expect(
      queue.execute(actor, { ...query, ...invalid }),
    ).resolves.toEqual({ ok: false, code: 'invalid_input' });
    expect(resolve).not.toHaveBeenCalled();
  });
});

describe('Review queue parameters', () => {
  const pipe = new ReviewQueueQueryPipe();
  it('accepts the supported filters and bounds', () => {
    expect(pipe.transform({})).toEqual(query);
    expect(
      pipe.transform({ status: 'verified', limit: '100', offset: '10000' }),
    ).toEqual({
      status: 'verified',
      limit: 100,
      offset: 10000,
    });
  });
  it.each([
    { status: ['submitted', 'verified'] },
    { status: 'all' },
    { limit: '1e2' },
    { offset: '' },
    { severity: 'high' },
    { estate_id: 'estate' },
    { submitted_from: '2026-12-01' },
  ])('rejects invalid or unsupported input', (input) => {
    expect(() => pipe.transform(input)).toThrow();
  });
});
