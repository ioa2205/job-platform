ALTER TABLE "company_members" ADD COLUMN "notify" text DEFAULT 'instant' NOT NULL;--> statement-breakpoint
ALTER TABLE "company_members" ADD COLUMN "brief_time" text DEFAULT '09:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "company_members" ADD COLUMN "brief_days" text DEFAULT 'weekdays' NOT NULL;--> statement-breakpoint
ALTER TABLE "company_members" ADD COLUMN "last_brief_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "notice_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "telegram_cards" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Applicants delivered before H5 were already announced (or were past the daily cap): they never get a card.
UPDATE "submissions" SET "notice_sent_at" = "delivered_at" WHERE "notice_sent_at" IS NULL;
