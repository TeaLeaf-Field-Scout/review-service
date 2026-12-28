import {
  isAuthenticatedReviewActor,
  type AuthenticatedReviewActor,
} from './review-authorization';
import type { ReviewScope } from './review-identity-port';
import type { ReviewQueueRecord, ReviewReadPage } from './review-repository';
import { reviewStatuses, type ReviewStatus } from '../domain/review-status';

type QueryFailure = {
  readonly ok: false;
  readonly code:
    | 'invalid_input'
    | 'forbidden'
    | 'authorization_unavailable'
    | 'not_found'
    | 'persistence_failure';
};

export interface ReviewQueueQuery {
  readonly status?: ReviewStatus;
  readonly limit: number;
  readonly offset: number;
}

export const reviewQueueDefaults = { limit: 25, offset: 0 } as const;
export const reviewQueueBounds = { limit: 100, offset: 10_000 } as const;

/** A trusted server adapter resolves exact scope pairs for the authenticated principal. */
export abstract class ReviewReadAuthorization {
  abstract resolve(
    actor: AuthenticatedReviewActor,
  ): Promise<
    | { readonly kind: 'allowed'; readonly scopes: readonly ReviewScope[] }
    | { readonly kind: 'denied' | 'unavailable' }
  >;
}

function validScopeId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    !value.includes('\0') &&
    Buffer.from(value).toString('utf8') === value
  );
}

async function resolveScopes(
  actor: AuthenticatedReviewActor,
  policy: ReviewReadAuthorization | undefined,
) {
  try {
    if (policy && isAuthenticatedReviewActor(actor)) {
      const decision = await policy.resolve(actor);
      if (decision?.kind === 'denied')
        return { ok: false, code: 'forbidden' } as const;
      if (decision?.kind === 'allowed' && Array.isArray(decision.scopes)) {
        const scopes: ReviewScope[] = [];
        for (const scope of decision.scopes) {
          if (
            !validScopeId(scope?.estateId) ||
            !validScopeId(scope?.divisionId)
          )
            return { ok: false, code: 'authorization_unavailable' } as const;
          scopes.push({
            estateId: scope.estateId,
            divisionId: scope.divisionId,
          });
        }
        return { ok: true, scopes } as const;
      }
    }
  } catch {
    return { ok: false, code: 'authorization_unavailable' } as const;
  }
  return { ok: false, code: 'authorization_unavailable' } as const;
}

export class ListReviews {
  constructor(
    private readonly repository: {
      listQueue(
        scopes: readonly ReviewScope[],
        query: ReviewQueueQuery,
      ): Promise<ReviewQueueRecord[]>;
    },
    private readonly authorization?: ReviewReadAuthorization,
  ) {}

  async execute(
    actor: AuthenticatedReviewActor,
    query: ReviewQueueQuery,
  ): Promise<
    | QueryFailure
    | { ok: true; items: ReviewQueueRecord[]; nextOffset: number | null }
  > {
    if (
      !query ||
      !Number.isInteger(query.limit) ||
      query.limit < 1 ||
      query.limit > reviewQueueBounds.limit ||
      !Number.isInteger(query.offset) ||
      query.offset < 0 ||
      query.offset > reviewQueueBounds.offset ||
      (query.status !== undefined && !reviewStatuses.includes(query.status))
    )
      return { ok: false, code: 'invalid_input' };

    const access = await resolveScopes(actor, this.authorization);
    if (!access.ok) return access;
    if (!access.scopes.length) return { ok: true, items: [], nextOffset: null };
    try {
      const rows = await this.repository.listQueue(access.scopes, query);
      const next = query.offset + query.limit;
      return {
        ok: true,
        items: rows.slice(0, query.limit),
        nextOffset:
          rows.length > query.limit && next <= reviewQueueBounds.offset
            ? next
            : null,
      };
    } catch {
      return { ok: false, code: 'persistence_failure' };
    }
  }
}

export const reviewHistoryPageSize = 100;
export const maxReviewVersion = 2_147_483_647;

export class GetReview {
  constructor(
    private readonly repository: {
      findReadPage(
        id: string,
        scopes: readonly ReviewScope[],
        afterVersion: number,
      ): Promise<ReviewReadPage | undefined>;
    },
    private readonly authorization?: ReviewReadAuthorization,
  ) {}

  async execute(
    actor: AuthenticatedReviewActor,
    id: string,
    afterVersion = 0,
  ): Promise<QueryFailure | { ok: true; page: ReviewReadPage }> {
    if (
      !Number.isInteger(afterVersion) ||
      afterVersion < 0 ||
      afterVersion > maxReviewVersion
    )
      return { ok: false, code: 'invalid_input' };
    const access = await resolveScopes(actor, this.authorization);
    if (!access.ok)
      return access.code === 'forbidden'
        ? { ok: false, code: 'not_found' }
        : access;
    if (!access.scopes.length) return { ok: false, code: 'not_found' };

    try {
      const snapshot = await this.repository.findReadPage(
        id,
        access.scopes,
        afterVersion,
      );
      if (
        snapshot &&
        access.scopes.some(
          ({ estateId, divisionId }) =>
            estateId === snapshot.resource.scope.estateId &&
            divisionId === snapshot.resource.scope.divisionId,
        )
      )
        return { ok: true, page: snapshot };
      return { ok: false, code: 'not_found' };
    } catch {
      return { ok: false, code: 'persistence_failure' };
    }
  }
}
