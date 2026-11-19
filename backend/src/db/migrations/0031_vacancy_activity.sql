CREATE TABLE "vacancy_link_opens" (
	"vacancy_id" uuid NOT NULL,
	"day" date NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "vacancy_link_opens_vacancy_id_day_pk" PRIMARY KEY("vacancy_id","day")
);
--> statement-breakpoint
CREATE TABLE "vacancy_views" (
	"vacancy_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"first_opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vacancy_views_vacancy_id_user_id_pk" PRIMARY KEY("vacancy_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vacancy_link_opens" ADD CONSTRAINT "vacancy_link_opens_vacancy_id_vacancies_id_fk" FOREIGN KEY ("vacancy_id") REFERENCES "public"."vacancies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacancy_views" ADD CONSTRAINT "vacancy_views_vacancy_id_vacancies_id_fk" FOREIGN KEY ("vacancy_id") REFERENCES "public"."vacancies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vacancy_views" ADD CONSTRAINT "vacancy_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vacancy_views_vacancy_opened_idx" ON "vacancy_views" USING btree ("vacancy_id","first_opened_at");--> statement-breakpoint
-- D19 backfill: the first time the candidate heard back. The earliest stage change to contacted, interview, offer,
-- hired or rejected, or the first interview invitation; without either event, first_action_at, but only for rows
-- whose stage is itself an answer (a shortlist alone also set first_action_at and is not an answer).
UPDATE "submissions" s SET "answered_at" = coalesce(
	(SELECT min(e."created_at") FROM "events" e
		WHERE e."entity_type" = 'submission' AND e."entity_id" = s."id"
		AND ((e."type" = 'submission.stage_changed' AND e."data"->>'to' IN ('contacted', 'interview', 'offer', 'hired', 'rejected'))
			OR e."type" = 'submission.invite_created')),
	CASE WHEN s."stage" IN ('contacted', 'interview', 'offer', 'hired', 'rejected') THEN s."first_action_at" END
)
WHERE s."answered_at" IS NULL;
