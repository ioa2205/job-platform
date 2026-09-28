ALTER TABLE "sources" ADD COLUMN "market" text DEFAULT 'uz' NOT NULL;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "vacancies" ADD COLUMN "market" text DEFAULT 'uz' NOT NULL;