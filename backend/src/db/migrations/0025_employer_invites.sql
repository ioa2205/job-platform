CREATE TABLE "interview_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"created_by" uuid,
	"starts_at" timestamp with time zone NOT NULL,
	"duration_minutes" integer DEFAULT 60 NOT NULL,
	"format" text NOT NULL,
	"location" text,
	"meeting_url" text,
	"note" text,
	"status" text DEFAULT 'proposed' NOT NULL,
	"decline_reason" text,
	"responded_at" timestamp with time zone,
	"interview_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interview_invites" ADD CONSTRAINT "interview_invites_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_invites" ADD CONSTRAINT "interview_invites_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interview_invites" ADD CONSTRAINT "interview_invites_interview_id_interviews_id_fk" FOREIGN KEY ("interview_id") REFERENCES "public"."interviews"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "interview_invites_submission_idx" ON "interview_invites" USING btree ("submission_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "interview_invites_one_proposed_idx" ON "interview_invites" USING btree ("submission_id") WHERE "interview_invites"."status" = 'proposed';--> statement-breakpoint
CREATE INDEX "interview_invites_status_idx" ON "interview_invites" USING btree ("status","starts_at");