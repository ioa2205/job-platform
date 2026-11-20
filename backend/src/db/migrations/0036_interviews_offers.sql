CREATE TABLE "interview_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invite_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"ratings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"overall" text NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interview_kits" (
	"submission_id" uuid PRIMARY KEY NOT NULL,
	"posting_id" uuid,
	"checklist_hash" text NOT NULL,
	"review_hash" text NOT NULL,
	"language" text NOT NULL,
	"role" jsonb NOT NULL,
	"person" jsonb NOT NULL,
	"role_source" text NOT NULL,
	"person_source" text NOT NULL,
	"model" text,
	"prompt_version" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"amount" integer NOT NULL,
	"currency" text NOT NULL,
	"period" text NOT NULL,
	"gross" boolean,
	"start_date" date,
	"answer_by" date NOT NULL,
	"note" text,
	"status" text DEFAULT 'sent' NOT NULL,
	"responded_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interview_invites" ADD COLUMN "kind" text DEFAULT 'invite' NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_invites" ADD COLUMN "slots" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_invites" ADD COLUMN "chosen_slot" integer;--> statement-breakpoint
ALTER TABLE "interview_invites" ADD COLUMN "reminders_sent" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_invites" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "interview_invites" ADD COLUMN "outcome_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "interview_invites" ADD COLUMN "outcome_by" uuid;--> statement-breakpoint
ALTER TABLE "interview_feedback" ADD CONSTRAINT "interview_feedback_invite_id_interview_invites_id_fk" FOREIGN KEY ("invite_id") REFERENCES "public"."interview_invites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_feedback" ADD CONSTRAINT "interview_feedback_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_feedback" ADD CONSTRAINT "interview_feedback_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_kits" ADD CONSTRAINT "interview_kits_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_kits" ADD CONSTRAINT "interview_kits_posting_id_postings_id_fk" FOREIGN KEY ("posting_id") REFERENCES "public"."postings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_kits" ADD CONSTRAINT "interview_kits_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offers" ADD CONSTRAINT "offers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "interview_feedback_author_idx" ON "interview_feedback" USING btree ("invite_id","author_id");--> statement-breakpoint
CREATE INDEX "interview_feedback_submission_idx" ON "interview_feedback" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "interview_kits_posting_idx" ON "interview_kits" USING btree ("posting_id","checklist_hash","language");--> statement-breakpoint
CREATE INDEX "offers_submission_idx" ON "offers" USING btree ("submission_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "offers_one_open_idx" ON "offers" USING btree ("submission_id") WHERE "offers"."status" in ('sent', 'discuss');--> statement-breakpoint
CREATE INDEX "offers_status_idx" ON "offers" USING btree ("status","answer_by");--> statement-breakpoint
ALTER TABLE "interview_invites" ADD CONSTRAINT "interview_invites_outcome_by_users_id_fk" FOREIGN KEY ("outcome_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- H7: every existing invitation offered one time; an accepted one chose it.
UPDATE "interview_invites" SET "slots" = jsonb_build_array(jsonb_build_object('startsAt', to_char("starts_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'durationMinutes', "duration_minutes")), "chosen_slot" = CASE WHEN "status" = 'accepted' THEN 0 END;--> statement-breakpoint
-- Interviews that already started before this release get no late reminder or "How did it go?".
UPDATE "interview_invites" SET "reminders_sent" = ARRAY['soon', 'outcome']::text[] WHERE "starts_at" <= now();
