import type {
  CaptureReviewRequest,
  CaptureReviewResult,
  ReviewCapturePort,
} from '../../application/review-capture-port';

/** Test only. Failures can be scripted without defining producer policy. */
export class SyntheticReviewCapture implements ReviewCapturePort {
  constructor(
    private readonly fixtures: readonly {
      readonly observationId: string;
      readonly result: CaptureReviewResult;
    }[],
  ) {}

  async readForReview(
    request: CaptureReviewRequest,
  ): Promise<CaptureReviewResult> {
    const matches = this.fixtures.filter(
      (fixture) => fixture.observationId === request.observationId,
    );
    if (matches.length > 1) return { kind: 'inconsistent-reference' };
    const result = matches[0]?.result;
    if (!result) return { kind: 'unknown-observation' };
    if (result.kind !== 'found') return result;

    const {
      observationId,
      scope,
      currentSubmittedRevision,
      effectiveRevision,
    } = result.snapshot;
    if (
      observationId !== request.observationId ||
      currentSubmittedRevision.observationId !== observationId ||
      effectiveRevision.observationId !== observationId ||
      (currentSubmittedRevision.revisionId === effectiveRevision.revisionId &&
        currentSubmittedRevision.revisionNumber !==
          effectiveRevision.revisionNumber)
    ) {
      return { kind: 'inconsistent-reference' };
    }

    if (
      scope.estateId !== request.scope.estateId ||
      scope.divisionId !== request.scope.divisionId
    ) {
      return { kind: 'scope-denied' };
    }
    return result;
  }
}
