import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { sqlClient as sql } from "../../db/client.js";
import { nonNeg } from "./window.js";

const PAGE_SIZE = 25;
const SAFE_DETAIL_KEYS = new Set([
  "handle",
  "enabled",
  "tags",
  "channel",
  "results",
  "name",
  "category",
  "period",
  "currency",
  "status",
  // Employer side (EMPLOYER_ADMIN_PLAN.md M2): codes and booleans only, never the admin's free-text note.
  "reason",
  "decision",
  "verification",
  "suspended",
  // M4: how reports were resolved.
  "resolution",
  // M8: what proved a claimed vacancy was the company's (telegram | phone). Not "proof": that is the employer's free
  // text in a verification request.
  "claimProof",
  // Hiring v2 H0: a company's working language, and which limits an admin changed and their new values.
  "workingLanguage",
  "fields",
  "livePostings",
  "aiDailyUsd",
  "addedPerDay",
  // Hiring v2 H11: which kind of image an admin removed (logo | photo), and a company page's new address.
  "image",
  "slug",
  // Hiring v2 H13: which signal an admin dismissed (a code), and how a verification check went (a code).
  "signal",
  "outcome",
]);

type DetailValue = string | number | boolean | string[];

export function sanitizeAuditDetails(data: Record<string, unknown> | null | undefined): Record<string, DetailValue> {
  if (!data || typeof data !== "object") return {};
  const out: Record<string, DetailValue> = {};
  for (const key of Object.keys(data)) {
    if (!SAFE_DETAIL_KEYS.has(key)) continue;
    const val = data[key];
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
      out[key] = typeof val === "string" ? val.slice(0, 120) : val;
    } else if (Array.isArray(val) && val.every((x) => typeof x === "string")) {
      out[key] = val.slice(0, 10).map((x) => x.slice(0, 40));
    }
  }
  return out;
}

const AuditEntry = z.object({
  id: z.uuid(),
  at: z.string(),
  adminName: z.string().nullable(),
  type: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])),
});

const AuditResponse = z.object({
  items: z.array(AuditEntry),
  total: nonNeg,
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});

/** Registered under the parent admin plugin, inheriting requireAdmin. */
export const auditRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/audit",
    {
      schema: {
        tags: ["admin"],
        description: "Paginated admin audit log with strictly whitelisted detail fields.",
        querystring: z.object({
          page: z.coerce.number().int().min(1).max(10000).default(1),
        }),
        response: { 200: AuditResponse },
      },
    },
    async (request) => {
      const { page } = request.query;
      const offset = (page - 1) * PAGE_SIZE;
      const [countRows, rows] = await sql.begin(async (tx) => {
        await tx`set transaction isolation level repeatable read`;
        const c = await tx<{ total: number }[]>`select count(*)::int as total from events where actor = 'admin'`;
        const r = await tx<
          {
            id: string;
            at: Date;
            adminName: string | null;
            type: string;
            entityType: string | null;
            entityId: string | null;
            data: Record<string, unknown> | null;
          }[]
        >`select
          e.id,
          e.created_at as at,
          coalesce(u.display_name, u.telegram_username, u.email) as "adminName",
          e.type,
          e.entity_type as "entityType",
          e.entity_id::text as "entityId",
          e.data
        from events e
        left join users u on u.id = e.user_id
        where e.actor = 'admin'
        order by e.created_at desc, e.id desc
        limit ${PAGE_SIZE} offset ${offset}`;
        return [c, r] as const;
      });

      return {
        items: rows.map((row) => ({
          id: row.id,
          at: new Date(row.at).toISOString(),
          adminName: row.adminName,
          type: row.type,
          entityType: row.entityType,
          entityId: row.entityId,
          details: sanitizeAuditDetails(row.data),
        })),
        total: countRows[0]?.total ?? 0,
        page,
        pageSize: PAGE_SIZE,
      };
    },
  );
};
