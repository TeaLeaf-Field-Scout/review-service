import {
  Body,
  Controller,
  createParamDecorator,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedReviewActor } from '../application/review-authorization';
import {
  GetReview,
  ListReviews,
  type ReviewQueueQuery,
} from '../application/review-queries';
import {
  ClaimReview,
  FlagReview,
  RequestReviewCorrection,
  VerifyReview,
  type ReviewApplicationResult,
} from '../application/review-use-cases';
import { ReviewActor, ReviewAuthenticationGuard } from './review-http-auth';
import {
  ReviewCommandBodyPipe,
  ReviewDetailResponse,
  ReviewHistoryQueryPipe,
  ReviewHistoryResponse,
  ReviewIdempotencyKeyPipe,
  ReviewIdPipe,
  ReviewTransitionResponse,
  ReviewQueueQueryPipe,
  ReviewQueueResponse,
  type ReviewCommandBody,
  type ReviewReasonBody,
  type VerifyReviewBody,
} from './review-http-dtos';

const IdempotencyKey = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<Request>().headers['idempotency-key'],
);

const errors = {
  invalid_input: [400, 'Invalid Review input'],
  forbidden: [403, 'Review access denied'],
  not_found: [404, 'Review not found'],
  version_conflict: [409, 'Review version conflict'],
  replay_conflict: [409, 'Idempotency key conflict'],
  revision_conflict: [409, 'Capture revision conflict'],
  invalid_transition: [409, 'Review state does not allow this operation'],
  authorization_unavailable: [503, 'Review authorization unavailable'],
  capture_unavailable: [503, 'Capture revision validation unavailable'],
  correction_unavailable: [503, 'Review correction requests unavailable'],
  persistence_failure: [503, 'Review persistence unavailable'],
} as const;

function fail(code: keyof typeof errors): never {
  const [statusCode, message] = errors[code];
  throw new HttpException({ statusCode, message, code }, statusCode);
}

function toResponse(result: ReviewApplicationResult): ReviewTransitionResponse {
  if (!result.ok) fail(result.code);
  return new ReviewTransitionResponse(result.transition);
}

@Controller('v1/reviews')
@UseGuards(ReviewAuthenticationGuard)
export class ReviewController {
  constructor(
    private readonly listReviews: ListReviews,
    private readonly getReview: GetReview,
    private readonly claimReview: ClaimReview,
    private readonly verifyReview: VerifyReview,
    private readonly flagReview: FlagReview,
    private readonly requestCorrection: RequestReviewCorrection,
  ) {}

  @Get()
  async list(
    @ReviewActor() actor: AuthenticatedReviewActor,
    @Query(ReviewQueueQueryPipe) query: ReviewQueueQuery,
  ): Promise<ReviewQueueResponse> {
    const result = await this.listReviews.execute(actor, query);
    if (!result.ok) fail(result.code);
    return new ReviewQueueResponse(result.items, result.nextOffset);
  }

  @Get(':id/history')
  async history(
    @ReviewActor() actor: AuthenticatedReviewActor,
    @Param('id', ReviewIdPipe) id: string,
    @Query(ReviewHistoryQueryPipe) afterVersion: number,
  ): Promise<ReviewHistoryResponse> {
    const result = await this.getReview.execute(actor, id, afterVersion);
    if (!result.ok) fail(result.code);
    return new ReviewHistoryResponse(result.page);
  }

  @Get(':id')
  async detail(
    @ReviewActor() actor: AuthenticatedReviewActor,
    @Param('id', ReviewIdPipe) id: string,
  ): Promise<ReviewDetailResponse> {
    const result = await this.getReview.execute(actor, id);
    if (!result.ok) fail(result.code);
    return new ReviewDetailResponse(result.page);
  }

  @Post(':id/claim')
  @HttpCode(HttpStatus.OK)
  async claim(
    @ReviewActor() actor: AuthenticatedReviewActor,
    @Param('id', ReviewIdPipe) reviewId: string,
    @IdempotencyKey(undefined, ReviewIdempotencyKeyPipe) idempotencyKey: string,
    @Body(new ReviewCommandBodyPipe()) body: ReviewCommandBody,
  ): Promise<ReviewTransitionResponse> {
    return toResponse(
      await this.claimReview.execute(actor, {
        reviewId,
        expectedVersion: body.expected_version,
        idempotencyKey,
      }),
    );
  }

  @Post(':id/verify')
  @HttpCode(HttpStatus.OK)
  async verify(
    @ReviewActor() actor: AuthenticatedReviewActor,
    @Param('id', ReviewIdPipe) reviewId: string,
    @IdempotencyKey(undefined, ReviewIdempotencyKeyPipe) idempotencyKey: string,
    @Body(new ReviewCommandBodyPipe('optional')) body: VerifyReviewBody,
  ): Promise<ReviewTransitionResponse> {
    return toResponse(
      await this.verifyReview.execute(actor, {
        reviewId,
        expectedVersion: body.expected_version,
        idempotencyKey,
        note: body.reason,
      }),
    );
  }

  @Post(':id/flag')
  @HttpCode(HttpStatus.OK)
  async flag(
    @ReviewActor() actor: AuthenticatedReviewActor,
    @Param('id', ReviewIdPipe) reviewId: string,
    @IdempotencyKey(undefined, ReviewIdempotencyKeyPipe) idempotencyKey: string,
    @Body(new ReviewCommandBodyPipe('required')) body: ReviewReasonBody,
  ): Promise<ReviewTransitionResponse> {
    return toResponse(
      await this.flagReview.execute(actor, {
        reviewId,
        expectedVersion: body.expected_version,
        idempotencyKey,
        reason: body.reason,
      }),
    );
  }

  @Post(':id/correction-requests')
  request(
    @ReviewActor() actor: AuthenticatedReviewActor,
    @Param('id', ReviewIdPipe) reviewId: string,
    @IdempotencyKey(undefined, ReviewIdempotencyKeyPipe) idempotencyKey: string,
    @Body(new ReviewCommandBodyPipe('required')) body: ReviewReasonBody,
  ): ReviewTransitionResponse {
    return toResponse(
      this.requestCorrection.execute(actor, {
        reviewId,
        expectedVersion: body.expected_version,
        idempotencyKey,
        reason: body.reason,
      }),
    );
  }
}
