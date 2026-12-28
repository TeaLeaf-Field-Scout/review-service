export const reviewStatuses = [
  'submitted',
  'in_review',
  'verified',
  'flagged',
  'correction_requested',
] as const;

export type ReviewStatus = (typeof reviewStatuses)[number];
