CREATE TABLE "applicant_reviews" (
	"submission_id" uuid PRIMARY KEY NOT NULL,
	"requirements_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"summary" text,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"counts" jsonb,
	"band" text,
	"flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"overrides" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"language" text,
	"model" text,
	"prompt_version" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "applicant_reviews" ADD CONSTRAINT "applicant_reviews_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "applicant_reviews_status_idx" ON "applicant_reviews" USING btree ("status","created_at");