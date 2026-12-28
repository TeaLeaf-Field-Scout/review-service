CREATE TABLE "review"."correction_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"review_id" uuid NOT NULL,
	"base_revision_id" text NOT NULL,
	"requested_by_actor_id" text NOT NULL,
	"request_reason" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"submitted_revision_id" text,
	"applied_revision_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "correction_requests_review_id_id" UNIQUE("review_id","id"),
	CONSTRAINT "correction_requests_status" CHECK ("review"."correction_requests"."status" in ('requested', 'resubmitted', 'approved', 'applied', 'rejected', 'cancelled')),
	CONSTRAINT "correction_requests_version" CHECK ("review"."correction_requests"."version" > 0),
	CONSTRAINT "correction_requests_timestamps" CHECK ("review"."correction_requests"."updated_at" >= "review"."correction_requests"."created_at"),
	CONSTRAINT "correction_requests_references" CHECK ("review"."correction_requests"."base_revision_id" ~ '[^[:space:]]' AND "review"."correction_requests"."requested_by_actor_id" ~ '[^[:space:]]' AND "review"."correction_requests"."request_reason" ~ '[^[:space:]]' AND "review"."correction_requests"."submitted_revision_id" ~ '[^[:space:]]' AND "review"."correction_requests"."applied_revision_id" ~ '[^[:space:]]'),
	CONSTRAINT "correction_requests_revisions" CHECK (
      ("review"."correction_requests"."submitted_revision_id" is not null) = ("review"."correction_requests"."status" in ('resubmitted', 'approved', 'applied', 'rejected'))
      and ("review"."correction_requests"."applied_revision_id" is not null) = ("review"."correction_requests"."status" = 'applied')
      and "review"."correction_requests"."submitted_revision_id" <> "review"."correction_requests"."base_revision_id"
      and "review"."correction_requests"."applied_revision_id" <> "review"."correction_requests"."base_revision_id"
    )
);
--> statement-breakpoint
CREATE TABLE "review"."review_transitions" (
	"review_id" uuid NOT NULL,
	"review_version" integer NOT NULL,
	"action" text NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"reason" text,
	"actor_id" text,
	"producer_event_id" text,
	"source_namespace" text NOT NULL,
	"replay_key" text NOT NULL,
	"request_hash" "bytea" NOT NULL,
	"estate_id" text NOT NULL,
	"division_id" text NOT NULL,
	"evaluated_revision_id" text,
	"previous_effective_revision_id" text,
	"resulting_effective_revision_id" text NOT NULL,
	"resulting_claimant_actor_id" text,
	"correction_id" uuid,
	"correction_version" integer,
	"from_correction_status" text,
	"to_correction_status" text,
	"submitted_revision_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_transitions_review_id_review_version_pk" PRIMARY KEY("review_id","review_version"),
	CONSTRAINT "review_transitions_replay" UNIQUE("review_id","source_namespace","replay_key"),
	CONSTRAINT "review_transitions_action" CHECK ("review"."review_transitions"."action" in ('create', 'claim', 'verify', 'flag', 'reopen', 'reconcile_scope', 'request_correction', 'resubmit_correction', 'approve_correction', 'apply_correction', 'reject_correction', 'cancel_correction')),
	CONSTRAINT "review_transitions_status" CHECK ("review"."review_transitions"."from_status" in ('submitted', 'in_review', 'verified', 'flagged', 'correction_requested') and "review"."review_transitions"."to_status" in ('submitted', 'in_review', 'verified', 'flagged', 'correction_requested')),
	CONSTRAINT "review_transitions_author" CHECK (num_nonnulls("review"."review_transitions"."actor_id", "review"."review_transitions"."producer_event_id") = 1 and ("review"."review_transitions"."producer_event_id" is null or "review"."review_transitions"."producer_event_id" = "review"."review_transitions"."replay_key")),
	CONSTRAINT "review_transitions_hash" CHECK (octet_length("review"."review_transitions"."request_hash") = 32),
	CONSTRAINT "review_transitions_references" CHECK ("review"."review_transitions"."actor_id" ~ '[^[:space:]]' AND "review"."review_transitions"."producer_event_id" ~ '[^[:space:]]' AND "review"."review_transitions"."source_namespace" ~ '[^[:space:]]' AND "review"."review_transitions"."replay_key" ~ '[^[:space:]]' AND "review"."review_transitions"."estate_id" ~ '[^[:space:]]' AND "review"."review_transitions"."division_id" ~ '[^[:space:]]' AND "review"."review_transitions"."evaluated_revision_id" ~ '[^[:space:]]' AND "review"."review_transitions"."previous_effective_revision_id" ~ '[^[:space:]]' AND "review"."review_transitions"."resulting_effective_revision_id" ~ '[^[:space:]]' AND "review"."review_transitions"."resulting_claimant_actor_id" ~ '[^[:space:]]' AND "review"."review_transitions"."submitted_revision_id" ~ '[^[:space:]]' AND "review"."review_transitions"."reason" ~ '[^[:space:]]'),
	CONSTRAINT "review_transitions_reason" CHECK ("review"."review_transitions"."action" not in ('flag', 'reopen', 'request_correction', 'reject_correction') or "review"."review_transitions"."reason" is not null),
	CONSTRAINT "review_transitions_creation" CHECK (
    ("review"."review_transitions"."action" = 'create') = ("review"."review_transitions"."review_version" = 1)
    and ("review"."review_transitions"."action" = 'create') = ("review"."review_transitions"."from_status" is null)
    and ("review"."review_transitions"."action" = 'create') = ("review"."review_transitions"."previous_effective_revision_id" is null)
    and ("review"."review_transitions"."action" <> 'create' or ("review"."review_transitions"."to_status" = 'submitted' and "review"."review_transitions"."resulting_claimant_actor_id" is null))
    and "review"."review_transitions"."review_version" > 0
  ),
	CONSTRAINT "review_transitions_decision_revision" CHECK ("review"."review_transitions"."action" not in ('verify', 'flag') or (
    "review"."review_transitions"."evaluated_revision_id" is not null
    and "review"."review_transitions"."evaluated_revision_id" = "review"."review_transitions"."previous_effective_revision_id"
    and "review"."review_transitions"."evaluated_revision_id" = "review"."review_transitions"."resulting_effective_revision_id"
  )),
	CONSTRAINT "review_transitions_correction" CHECK (
    ("review"."review_transitions"."action" in ('request_correction', 'resubmit_correction', 'approve_correction', 'apply_correction', 'reject_correction', 'cancel_correction')) = ("review"."review_transitions"."correction_id" is not null)
    and ("review"."review_transitions"."correction_id" is not null) = ("review"."review_transitions"."correction_version" is not null)
    and ("review"."review_transitions"."correction_id" is not null) = ("review"."review_transitions"."to_correction_status" is not null)
    and ("review"."review_transitions"."action" in ('resubmit_correction', 'approve_correction', 'apply_correction', 'reject_correction', 'cancel_correction')) = ("review"."review_transitions"."from_correction_status" is not null)
    and ("review"."review_transitions"."correction_version" is null or ("review"."review_transitions"."correction_version" > 0 and ("review"."review_transitions"."correction_version" = 1) = ("review"."review_transitions"."action" = 'request_correction')))
    and "review"."review_transitions"."from_correction_status" in ('requested', 'resubmitted', 'approved', 'applied', 'rejected', 'cancelled')
    and "review"."review_transitions"."to_correction_status" in ('requested', 'resubmitted', 'approved', 'applied', 'rejected', 'cancelled')
  ),
	CONSTRAINT "review_transitions_correction_lock" CHECK (
    "review"."review_transitions"."action" not in ('request_correction', 'reject_correction', 'cancel_correction')
    or ("review"."review_transitions"."to_status" = 'correction_requested' and "review"."review_transitions"."previous_effective_revision_id" = "review"."review_transitions"."resulting_effective_revision_id")
  )
);
--> statement-breakpoint
CREATE TABLE "review"."reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"observation_id" text NOT NULL,
	"estate_id" text NOT NULL,
	"division_id" text NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"claimant_actor_id" text,
	"effective_revision_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_observation_id_unique" UNIQUE("observation_id"),
	CONSTRAINT "reviews_status" CHECK ("review"."reviews"."status" in ('submitted', 'in_review', 'verified', 'flagged', 'correction_requested')),
	CONSTRAINT "reviews_version" CHECK ("review"."reviews"."version" > 0),
	CONSTRAINT "reviews_timestamps" CHECK ("review"."reviews"."updated_at" >= "review"."reviews"."created_at"),
	CONSTRAINT "reviews_references" CHECK ("review"."reviews"."observation_id" ~ '[^[:space:]]' AND "review"."reviews"."estate_id" ~ '[^[:space:]]' AND "review"."reviews"."division_id" ~ '[^[:space:]]' AND "review"."reviews"."claimant_actor_id" ~ '[^[:space:]]' AND "review"."reviews"."effective_revision_id" ~ '[^[:space:]]')
);
--> statement-breakpoint
ALTER TABLE "review"."correction_requests" ADD CONSTRAINT "correction_requests_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "review"."reviews"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "review"."review_transitions" ADD CONSTRAINT "review_transitions_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "review"."reviews"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "review"."review_transitions" ADD CONSTRAINT "review_transitions_correction_fk" FOREIGN KEY ("review_id","correction_id") REFERENCES "review"."correction_requests"("review_id","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
CREATE UNIQUE INDEX "correction_requests_one_active" ON "review"."correction_requests" USING btree ("review_id") WHERE "review"."correction_requests"."status" in ('requested', 'resubmitted', 'approved');--> statement-breakpoint
CREATE INDEX "correction_requests_queue" ON "review"."correction_requests" USING btree ("status","updated_at","id") WHERE "review"."correction_requests"."status" in ('requested', 'resubmitted', 'approved');--> statement-breakpoint
CREATE INDEX "correction_requests_history" ON "review"."correction_requests" USING btree ("review_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "correction_requests_locked_revision" ON "review"."correction_requests" USING btree ("review_id","base_revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "review_transitions_correction_history" ON "review"."review_transitions" USING btree ("correction_id","correction_version") WHERE "review"."review_transitions"."correction_id" is not null;--> statement-breakpoint
CREATE INDEX "reviews_queue" ON "review"."reviews" USING btree ("estate_id","division_id","status","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
DO $$
DECLARE
  runtime_role text := current_database() || '_app';
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA review TO %I', runtime_role);
  EXECUTE format('GRANT SELECT, INSERT ON review.reviews, review.correction_requests, review.review_transitions TO %I', runtime_role);
  EXECUTE format('GRANT UPDATE (estate_id, division_id, status, version, claimant_actor_id, effective_revision_id, updated_at) ON review.reviews TO %I', runtime_role);
  EXECUTE format('GRANT UPDATE (status, version, submitted_revision_id, applied_revision_id, updated_at) ON review.correction_requests TO %I', runtime_role);
END
$$;
-- The bootstrap admin provisions review and the isolated drizzle journal schema.
