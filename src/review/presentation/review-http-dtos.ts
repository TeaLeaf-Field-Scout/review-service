import { BadRequestException, type PipeTransform } from '@nestjs/common';
import {
  maxReviewVersion,
  reviewHistoryPageSize,
  reviewQueueBounds,
  reviewQueueDefaults,
  type ReviewQueueQuery,
} from '../application/review-queries';
import type {
  ReviewQueueRecord,
  ReviewHistoryEntry,
  ReviewReadPage,
} from '../application/review-repository';
import type { ReviewAuditEntry } from '../domain/review';
import { reviewStatuses, type ReviewStatus } from '../domain/review-status';

export class ReviewQueueQueryPipe implements PipeTransform {
  transform(query: Record<string, unknown>): ReviewQueueQuery {
    if (
      Object.keys(query).some(
        (key) => !['status', 'limit', 'offset'].includes(key),
      )
    )
      throw new BadRequestException('Unexpected Review queue query parameter');
    const { status, limit, offset } = query;
    if (
      status !== undefined &&
      !reviewStatuses.some((value) => value === status)
    )
      throw new BadRequestException('Invalid Review status');
    return {
      status: status as ReviewStatus | undefined,
      limit: this.integer(
        limit,
        reviewQueueDefaults.limit,
        1,
        reviewQueueBounds.limit,
      ),
      offset: this.integer(
        offset,
        reviewQueueDefaults.offset,
        0,
        reviewQueueBounds.offset,
      ),
    };
  }

  private integer(
    value: unknown,
    fallback: number,
    min: number,
    max: number,
  ): number {
    if (value === undefined) return fallback;
    if (
      typeof value !== 'string' ||
      !/^\d{1,5}$/.test(value) ||
      Number(value) < min ||
      Number(value) > max
    )
      throw new BadRequestException('Invalid Review queue pagination');
    return Number(value);
  }
}

export class ReviewHistoryQueryPipe implements PipeTransform {
  transform(query: Record<string, unknown>): number {
    if (Object.keys(query).some((key) => key !== 'after_version'))
      throw new BadRequestException(
        'Unexpected Review history query parameter',
      );
    const value = query.after_version;
    if (value === undefined) return 0;
    if (
      typeof value !== 'string' ||
      !/^\d{1,10}$/.test(value) ||
      Number(value) > maxReviewVersion
    )
      throw new BadRequestException('Invalid Review history continuation');
    return Number(value);
  }
}

export class ReviewQueueItemResponse {
  readonly review_id: string;
  readonly observation_id: string;
  readonly estate_id: string;
  readonly division_id: string;
  readonly status: ReviewStatus;
  readonly version: number;
  readonly created_at: string;

  constructor(record: ReviewQueueRecord) {
    this.review_id = record.id;
    this.observation_id = record.observationId;
    this.estate_id = record.estateId;
    this.division_id = record.divisionId;
    this.status = record.status;
    this.version = record.version;
    this.created_at = record.createdAt.toISOString();
  }
}

export class ReviewQueueResponse {
  readonly items: readonly ReviewQueueItemResponse[];
  readonly next_offset: number | null;

  constructor(items: readonly ReviewQueueRecord[], nextOffset: number | null) {
    this.items = items.map((item) => new ReviewQueueItemResponse(item));
    this.next_offset = nextOffset;
  }
}

export interface ReviewCommandBody {
  readonly expected_version: number;
}

export interface VerifyReviewBody extends ReviewCommandBody {
  readonly reason?: string;
}

export interface ReviewReasonBody extends ReviewCommandBody {
  readonly reason: string;
}

function isText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    !value.includes('\0') &&
    Buffer.from(value).toString('utf8') === value
  );
}

export class ReviewCommandBodyPipe implements PipeTransform {
  constructor(private readonly reason?: 'optional' | 'required') {}

  transform(value: unknown): ReviewCommandBody {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
      throw new BadRequestException('Expected a JSON object');

    const body = value as Record<string, unknown>;
    if (
      Object.keys(body).some(
        (key) =>
          key !== 'expected_version' && !(key === 'reason' && this.reason),
      )
    )
      throw new BadRequestException('Unexpected request field');

    const version = body.expected_version;
    if (
      typeof version !== 'number' ||
      !Number.isInteger(version) ||
      version < 1 ||
      version > 2_147_483_647
    )
      throw new BadRequestException('Invalid expected_version');

    if (
      (this.reason === 'required' || body.reason !== undefined) &&
      (!isText(body.reason) || Array.from(body.reason).length > 2000)
    )
      throw new BadRequestException('Invalid reason');

    return body as unknown as ReviewCommandBody;
  }
}

export class ReviewIdPipe implements PipeTransform {
  transform(value: string): string {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value))
      throw new BadRequestException('Invalid Review identifier');
    return value.toLowerCase();
  }
}

export class ReviewIdempotencyKeyPipe implements PipeTransform {
  transform(value: unknown): string {
    if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(value))
      throw new BadRequestException('Invalid or missing Idempotency-Key');
    return value;
  }
}

export class ReviewTransitionResponse {
  readonly review_id: string;
  readonly action: ReviewAuditEntry['action'];
  readonly from_status: ReviewStatus;
  readonly to_status: ReviewStatus;
  readonly version: number;
  readonly occurred_at: string;
  readonly actor_id?: string;
  readonly reason?: string;
  readonly event_id?: string;

  constructor(entry: ReviewAuditEntry) {
    this.review_id = entry.reviewId;
    this.action = entry.action;
    this.from_status = entry.from;
    this.to_status = entry.to;
    this.version = entry.version;
    this.occurred_at = entry.occurredAt;
    this.actor_id = entry.actorId;
    this.reason = entry.reason;
    this.event_id = entry.eventId;
  }
}

class ReviewHistoryEntryResponse {
  readonly review_id: string;
  readonly action: ReviewHistoryEntry['action'];
  readonly from_status: ReviewHistoryEntry['from'];
  readonly to_status: ReviewStatus;
  readonly version: number;
  readonly occurred_at: string;
  readonly actor_id?: string;
  readonly reason?: string;
  readonly event_id?: string;

  constructor(entry: ReviewHistoryEntry) {
    this.review_id = entry.reviewId;
    this.action = entry.action;
    this.from_status = entry.from;
    this.to_status = entry.to;
    this.version = entry.version;
    this.occurred_at = entry.occurredAt;
    this.actor_id = entry.actorId;
    this.reason = entry.reason;
    this.event_id = entry.eventId;
  }
}

export class ReviewHistoryResponse {
  readonly review_id: string;
  readonly history: readonly ReviewHistoryEntryResponse[];
  readonly next_after_version: number | null;

  constructor(page: ReviewReadPage) {
    this.review_id = page.resource.reviewId;
    this.history = page.history
      .slice(0, reviewHistoryPageSize)
      .map((entry) => new ReviewHistoryEntryResponse(entry));
    this.next_after_version =
      page.history.length > reviewHistoryPageSize
        ? page.history[reviewHistoryPageSize - 1].version
        : null;
  }
}

export class ReviewDetailResponse extends ReviewHistoryResponse {
  readonly observation_id: string;
  readonly estate_id: string;
  readonly division_id: string;
  readonly revision_id: string;
  readonly claimed_by: string | null;
  readonly status: ReviewStatus;
  readonly version: number;

  constructor(page: ReviewReadPage) {
    super(page);
    this.observation_id = page.resource.observationId;
    this.estate_id = page.resource.scope.estateId;
    this.division_id = page.resource.scope.divisionId;
    this.revision_id = page.effectiveRevisionId;
    this.claimed_by = page.claimantActorId;
    this.status = page.status;
    this.version = page.version;
  }
}
