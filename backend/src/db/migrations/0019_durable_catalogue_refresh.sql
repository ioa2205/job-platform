CREATE TABLE "catalogue_refreshes" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"requested_version" text NOT NULL,
	"completed_version" text,
	"state" text DEFAULT 'queued' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"enqueued_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"processed" integer DEFAULT 0 NOT NULL,
	"error_code" text
);
--> statement-breakpoint
ALTER TABLE "catalogue_refreshes" ADD CONSTRAINT "catalogue_refreshes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "catalogue_refresh_pending_idx" ON "catalogue_refreshes" USING btree ("state","requested_at");--> statement-breakpoint
CREATE INDEX "matches_user_updated_idx" ON "matches" USING btree ("user_id","updated_at");