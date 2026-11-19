ALTER TABLE "postings" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
-- Closed postings get their last change as the close time, so the 14-day rule (HIRING_PLAN.md H4) covers them too.
UPDATE "postings" SET "closed_at" = "updated_at" WHERE "status" = 'closed' AND "closed_at" IS NULL;
