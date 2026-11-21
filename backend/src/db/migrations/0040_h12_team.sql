CREATE TABLE "submission_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"author_id" uuid,
	"body" text NOT NULL,
	"mentions" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "interview_invites" ADD COLUMN "interviewer_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "postings" ADD COLUMN "owner_user_id" uuid;--> statement-breakpoint
ALTER TABLE "postings" ADD COLUMN "team" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "assignee_user_id" uuid;--> statement-breakpoint
ALTER TABLE "submission_notes" ADD CONSTRAINT "submission_notes_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_notes" ADD CONSTRAINT "submission_notes_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_notes" ADD CONSTRAINT "submission_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "submission_notes_submission_idx" ON "submission_notes" USING btree ("submission_id","created_at");--> statement-breakpoint
ALTER TABLE "postings" ADD CONSTRAINT "postings_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "submissions_assignee_idx" ON "submissions" USING btree ("company_id","assignee_user_id");--> statement-breakpoint
-- H12: each applicant's old private notes become the first note of their thread. The author is the member who last
-- saved them (from the `submission.notes_updated` event) while still in the company, else unknown; the time is that
-- save, else the row's last change. Notes of people who withdrew or were purged were already cleared.
INSERT INTO "submission_notes" ("submission_id", "company_id", "author_id", "body", "created_at")
SELECT s."id", s."company_id",
  (SELECT e."user_id" FROM "events" e
    WHERE e."type" = 'submission.notes_updated' AND e."entity_type" = 'submission' AND e."entity_id" = s."id"
      AND EXISTS (SELECT 1 FROM "company_members" m WHERE m."company_id" = s."company_id" AND m."user_id" = e."user_id")
    ORDER BY e."created_at" DESC LIMIT 1),
  left(btrim(s."internal_notes"), 2000),
  coalesce((SELECT max(e."created_at") FROM "events" e
    WHERE e."type" = 'submission.notes_updated' AND e."entity_type" = 'submission' AND e."entity_id" = s."id"), s."updated_at")
FROM "submissions" s
WHERE s."internal_notes" IS NOT NULL AND btrim(s."internal_notes") <> '' AND s."snapshot" IS NOT NULL;
