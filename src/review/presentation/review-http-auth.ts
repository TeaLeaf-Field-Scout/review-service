import {
  createParamDecorator,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  isAuthenticatedReviewActor,
  type AuthenticatedReviewActor,
} from '../application/review-authorization';

const actorContext = Symbol('authenticated Review actor');
type ReviewRequest = Request & {
  [actorContext]: AuthenticatedReviewActor;
};

export abstract class ReviewHttpAuthentication {
  abstract authenticate(
    request: Request,
  ): Promise<AuthenticatedReviewActor | null>;
}

@Injectable()
export class ReviewAuthenticationGuard implements CanActivate {
  constructor(private readonly authentication: ReviewHttpAuthentication) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ReviewRequest>();
    let actor;
    try {
      actor = await this.authentication.authenticate(request);
    } catch {
      throw new ServiceUnavailableException(
        'Review authentication unavailable',
      );
    }
    if (!isAuthenticatedReviewActor(actor)) throw new UnauthorizedException();
    request[actorContext] = actor;
    return true;
  }
}

export const ReviewActor = createParamDecorator(
  (_: unknown, context: ExecutionContext): AuthenticatedReviewActor =>
    context.switchToHttp().getRequest<ReviewRequest>()[actorContext],
);
