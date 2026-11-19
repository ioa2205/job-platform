ALTER TABLE "postings" ADD COLUMN "assist" jsonb;--> statement-breakpoint
-- Must-haves and nice-to-haves (HIRING_PLAN.md H2). Every posting with a requirements list, claimed ones included:
-- the first 8 lines that fit a criterion (200 characters) become must-haves, the next 8 nice-to-haves, and
-- `requirements` is rewritten from both. Longer lines and anything beyond 16 are appended to the description as a
-- list, so nothing is lost.
WITH req AS (
  SELECT p."id", e."value", e."ord",
    CASE WHEN char_length(e."value") <= 200
      THEN row_number() OVER (PARTITION BY p."id", char_length(e."value") <= 200 ORDER BY e."ord") END AS "n"
  FROM "postings" p
  CROSS JOIN LATERAL jsonb_array_elements_text(p."content"->'requirements') WITH ORDINALITY AS e("value", "ord")
  WHERE jsonb_typeof(p."content"->'requirements') = 'array' AND NOT (p."content" ? 'mustHaves')
    AND btrim(e."value") <> ''
),
grouped AS (
  SELECT "id",
    coalesce(jsonb_agg(to_jsonb(btrim("value")) ORDER BY "ord") FILTER (WHERE "n" <= 8), '[]'::jsonb) AS "must",
    coalesce(jsonb_agg(to_jsonb(btrim("value")) ORDER BY "ord") FILTER (WHERE "n" > 8 AND "n" <= 16), '[]'::jsonb) AS "nice",
    string_agg('- ' || btrim("value"), E'\n' ORDER BY "ord") FILTER (WHERE "n" IS NULL OR "n" > 16) AS "rest"
  FROM req GROUP BY "id"
)
UPDATE "postings" p SET "content" = p."content"
  || jsonb_build_object('mustHaves', g."must", 'niceToHaves', g."nice", 'requirements', g."must" || g."nice")
  || CASE WHEN g."rest" IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('description', left(
       CASE WHEN coalesce(btrim(p."content"->>'description'), '') = '' THEN g."rest"
         ELSE (p."content"->>'description') || E'\n\n' || g."rest" END, 8000)) END
FROM grouped g WHERE g."id" = p."id";--> statement-breakpoint
-- Postings with an empty or missing list get the two empty lists, so every posting has the same shape.
UPDATE "postings" SET "content" = "content" || '{"mustHaves": [], "niceToHaves": [], "requirements": []}'::jsonb
WHERE NOT ("content" ? 'mustHaves');
