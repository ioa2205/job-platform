ALTER TABLE "companies" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "logo" jsonb;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "photos" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "telegram_channel" jsonb;--> statement-breakpoint
ALTER TABLE "postings" ADD COLUMN "company_channel_post" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "companies_slug_idx" ON "companies" USING btree ("slug");