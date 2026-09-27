CREATE TABLE "service_credentials" (
	"name" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"obtained_at" timestamp with time zone DEFAULT now() NOT NULL
);
