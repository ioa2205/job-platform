CREATE TABLE "ai_budget_days" (
	"key" text PRIMARY KEY NOT NULL,
	"day" text NOT NULL,
	"scope" text NOT NULL,
	"reserved_micros" bigint DEFAULT 0 NOT NULL,
	"charged_micros" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"keys" text[] NOT NULL,
	"amount_micros" bigint NOT NULL,
	"charged_micros" bigint,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "extraction_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"result" jsonb,
	"owner" uuid,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "scope" text DEFAULT 'candidate' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "listing_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "source_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "operation_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "version" text;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "latency_ms" integer;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "visible_output_tokens" integer;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "thinking_tokens" integer;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "cached_input_tokens" integer;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "usage_known" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "processing_reason" text;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "retry_after" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "processing_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "listings_retry_idx" ON "listings" USING btree ("retry_after");--> statement-breakpoint
UPDATE "ai_usage" SET "scope" = CASE WHEN "task" = 'vacancy_extract' AND "user_id" IS NULL THEN 'ingestion' ELSE 'candidate' END, "usage_known" = "ok";
