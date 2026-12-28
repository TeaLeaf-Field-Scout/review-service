import type { ReviewStatus } from './review-status';

export class ReviewDomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidReviewTransitionError extends ReviewDomainError {
  constructor(
    readonly status: ReviewStatus,
    readonly action: string,
  ) {
    super(`Cannot apply ${action} to a review in ${status}.`);
  }
}

export class ReviewVersionConflictError extends ReviewDomainError {
  constructor(
    readonly expectedVersion: number,
    readonly currentVersion: number,
  ) {
    super(
      `Expected review version ${expectedVersion}, found ${currentVersion}.`,
    );
  }
}

export class InvalidReviewInputError extends ReviewDomainError {
  constructor(readonly field: string) {
    super(`Invalid or missing review field: ${field}.`);
  }
}
