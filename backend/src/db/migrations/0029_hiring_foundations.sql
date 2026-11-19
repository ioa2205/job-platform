ALTER TABLE "ai_usage" ADD COLUMN "company_id" uuid;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "working_language" text DEFAULT 'uz_latn' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "limits" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_company_created_idx" ON "ai_usage" USING btree ("company_id","created_at");--> statement-breakpoint
-- Existing companies write in their creator's language (HIRING_PLAN.md H0); Uzbek accounts use the Latin script.
UPDATE "companies" SET "working_language" = CASE u."locale" WHEN 'ru' THEN 'ru' WHEN 'en' THEN 'en' ELSE 'uz_latn' END
FROM "users" u WHERE u."id" = "companies"."created_by";--> statement-breakpoint
-- Private notes leave with the CV: rows already withdrawn or purged lose the notes they kept until now (section 6.6).
UPDATE "submissions" SET "internal_notes" = NULL
WHERE "internal_notes" IS NOT NULL AND "snapshot" IS NULL AND ("stage" = 'withdrawn' OR "purged_at" IS NOT NULL);
