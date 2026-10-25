ALTER TABLE "vacancies" ADD COLUMN "discovery_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX "vacancies_discovery_trgm_idx" ON "vacancies" USING gin ("discovery_text" gin_trgm_ops);
--> statement-breakpoint
-- Only manual-only legacy records get an owner; public listings remain independently visible.
UPDATE vacancies v SET owner_user_id = (
  SELECT l.added_by_user_id FROM vacancy_listings vl JOIN listings l ON l.id = vl.listing_id
  WHERE vl.vacancy_id = v.id AND l.added_by_user_id IS NOT NULL ORDER BY l.collected_at LIMIT 1
) WHERE NOT EXISTS (
  SELECT 1 FROM vacancy_listings vl JOIN listings l ON l.id = vl.listing_id JOIN sources s ON s.id = l.source_id
  WHERE vl.vacancy_id = v.id AND s.kind <> 'manual'
);
