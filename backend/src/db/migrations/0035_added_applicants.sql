ALTER TABLE "submissions" ALTER COLUMN "application_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ALTER COLUMN "candidate_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "source" text DEFAULT 'platform' NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "added_by" uuid;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "added_via" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "document" jsonb;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "contact_keys" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "submissions_contact_keys_idx" ON "submissions" USING gin ("contact_keys");--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_source_check" CHECK (("submissions"."source" = 'platform' and "submissions"."application_id" is not null and "submissions"."candidate_user_id" is not null) or ("submissions"."source" = 'added' and "submissions"."application_id" is null and "submissions"."candidate_user_id" is null));