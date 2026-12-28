import { Module } from '@nestjs/common';
import { IdentityReviewAuthorization } from './application/identity-review-authorization';
import type { ReviewCapturePort } from './application/review-capture-port';
import type { ReviewIdentityPort } from './application/review-identity-port';
import {
  GetReview,
  ListReviews,
  ReviewReadAuthorization,
} from './application/review-queries';
import {
  ClaimReview,
  FlagReview,
  RequestReviewCorrection,
  VerifyReview,
} from './application/review-use-cases';
import { PostgresReviewRepository } from './infrastructure/database/postgres-review-repository';
import { ReviewDatabase } from './infrastructure/database/review-database';
import { ReviewDatabaseModule } from './infrastructure/database/review-database.module';
import {
  ReviewAuthenticationGuard,
  ReviewHttpAuthentication,
} from './presentation/review-http-auth';
import { ReviewController } from './presentation/review.controller';

const identity: ReviewIdentityPort = {
  authorize: () => Promise.resolve({ kind: 'unavailable' }),
};
const capture: ReviewCapturePort = {
  readForReview: () => Promise.resolve({ kind: 'unavailable' }),
};

const commands = [ClaimReview, VerifyReview, FlagReview];

@Module({
  imports: [ReviewDatabaseModule],
  controllers: [ReviewController],
  providers: [
    ReviewAuthenticationGuard,
    {
      provide: ReviewHttpAuthentication,
      useValue: {
        authenticate: () =>
          Promise.reject(
            new Error('Review HTTP authentication is unavailable.'),
          ),
      } satisfies ReviewHttpAuthentication,
    },
    {
      provide: ReviewReadAuthorization,
      useValue: {
        resolve: () => Promise.resolve({ kind: 'unavailable' }),
      } satisfies ReviewReadAuthorization,
    },
    {
      provide: ListReviews,
      inject: [PostgresReviewRepository, ReviewReadAuthorization],
      useFactory: (
        repository: PostgresReviewRepository,
        policy: ReviewReadAuthorization,
      ) => new ListReviews(repository, policy),
    },
    RequestReviewCorrection,
    {
      provide: GetReview,
      inject: [PostgresReviewRepository, ReviewReadAuthorization],
      useFactory: (
        repository: PostgresReviewRepository,
        policy: ReviewReadAuthorization,
      ) => new GetReview(repository, policy),
    },
    {
      provide: PostgresReviewRepository,
      inject: [ReviewDatabase],
      useFactory: (database: ReviewDatabase) =>
        new PostgresReviewRepository(database),
    },
    ...commands.map((Command) => ({
      provide: Command,
      inject: [PostgresReviewRepository],
      useFactory: (repository: PostgresReviewRepository) =>
        new Command(
          repository,
          new IdentityReviewAuthorization(identity),
          undefined,
          capture,
        ),
    })),
  ],
  exports: commands,
})
export class ReviewModule {}
