/**
 * The public company page's address (HIRING_PLAN.md H11, D14): `/c/<slug>`. A slug is given when an admin verifies the
 * company, from its name in Latin letters, made unique with a number suffix ("oila-market", "oila-market-2"). Only
 * admins change it afterwards; the company's members cannot.
 */
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { companies } from "../../db/schema.js";
import { ApiError } from "../../http/errors.js";
import { isSlug, slugify, SLUG_MAX } from "../../lib/translit.js";

const FALLBACK = "company";

/** The base slug for a name: at least 3 characters, never empty. */
export function baseSlug(name: string): string {
  const slug = slugify(name);
  return slug.length >= 3 ? slug : slug ? `${slug}-${FALLBACK}` : FALLBACK;
}

const isUniqueViolation = (err: unknown): boolean =>
  !!err && typeof err === "object" && (("code" in err && err.code === "23505") || ("cause" in err && isUniqueViolation(err.cause)));

/** The first free slug of `base`, `base-2`, `base-3` … (other companies' slugs only). */
async function freeSlug(base: string, companyId: string): Promise<string> {
  const rows = await db
    .select({ slug: companies.slug })
    .from(companies)
    .where(and(ne(companies.id, companyId), sql`(${companies.slug} = ${base} or ${companies.slug} like ${`${base}-%`})`));
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Gives a company its slug if it has none yet, and returns the slug. Safe to repeat and to run concurrently: two
 * companies racing for the same slug both retry, and one that already has a slug keeps it.
 */
export async function assignSlug(companyId: string): Promise<string | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const company = await db.query.companies.findFirst({ where: eq(companies.id, companyId), columns: { name: true, slug: true } });
    if (!company) return null;
    if (company.slug) return company.slug;
    const slug = await freeSlug(baseSlug(company.name), companyId);
    try {
      const [row] = await db
        .update(companies)
        .set({ slug })
        .where(and(eq(companies.id, companyId), isNull(companies.slug)))
        .returning({ slug: companies.slug });
      if (row) return row.slug;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  throw new Error("Could not assign a company slug");
}

/** Verified companies from before H11 get their slug in the daily maintenance. */
export async function assignMissingSlugs(): Promise<number> {
  const rows = await db
    .select({ id: companies.id })
    .from(companies)
    .where(and(eq(companies.verification, "verified"), isNull(companies.slug)))
    .limit(500);
  for (const row of rows) await assignSlug(row.id);
  return rows.length;
}

export const slugTaken = () => new ApiError(409, "slug_taken", "Another company already uses this address");

/** An admin sets the slug. Refused when another company has it (`slug_taken`) or it isn't a valid slug. */
export async function setSlug(companyId: string, slug: string): Promise<{ previous: string | null; slug: string }> {
  if (!isSlug(slug)) throw new ApiError(400, "invalid_slug", "Use 3–50 lower-case Latin letters, digits and dashes");
  const current = await db.query.companies.findFirst({ where: eq(companies.id, companyId), columns: { slug: true } });
  if (!current) throw new ApiError(404, "not_found", "Company not found");
  try {
    await db.update(companies).set({ slug, updatedAt: new Date() }).where(eq(companies.id, companyId));
  } catch (err) {
    if (isUniqueViolation(err)) throw slugTaken();
    throw err;
  }
  return { previous: current.slug, slug };
}
