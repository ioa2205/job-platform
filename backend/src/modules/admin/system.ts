import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { aiStatus } from "../../ai/index.js";
import { config, roles } from "../../config.js";
import { sqlClient as sql } from "../../db/client.js";
import { httpStats } from "../../http/metrics.js";
import { nonNeg } from "./window.js";

const QueueRow = z.object({
  queue: z.string(),
  created: nonNeg,
  retry: nonNeg,
  active: nonNeg,
  failed24h: nonNeg,
  oldestWaitingSec: nonNeg.nullable(),
});

const SystemReport = z.object({
  generatedAt: z.string(),
  runtime: z.object({
    version: z.string(),
    deploymentId: z.string().nullable(),
    node: z.string(),
    uptimeSec: nonNeg,
    rssBytes: nonNeg,
    heapUsedBytes: nonNeg,
    roles: z.array(z.string()),
    workerIdleMinutes: nonNeg,
  }),
  config: z.object({
    aiProvider: z.string(),
    aiEnabled: z.boolean(),
    activeAiProvider: z.string().nullable(),
    mainModel: z.string().nullable(),
    fastModel: z.string().nullable(),
    budgetEnforced: z.boolean(),
    smsProvider: z.string(),
    smsPriced: z.boolean(),
    gmailConfigured: z.boolean(),
    hhConfigured: z.boolean(),
    telegramMode: z.enum(["webhook", "polling", "off"]),
    metricsEnabled: z.boolean(),
    assessmentMode: z.string(),
    timezone: z.string(),
  }),
  database: z.object({
    bytes: nonNeg,
    version: z.string(),
    connections: z.object({
      total: nonNeg,
      active: nonNeg,
    }),
  }),
  queue: z.array(QueueRow),
  catalogue: z.array(z.object({ state: z.string(), count: nonNeg })),
  httpSince: z.string(),
  http: z.array(
    z.object({
      route: z.string(),
      count: nonNeg,
      errors4xx: nonNeg,
      errors5xx: nonNeg,
      p50Ms: nonNeg,
      p95Ms: nonNeg,
    }),
  ),
  security: z.object({
    authFailures24h: nonNeg,
    loginFailed24h: nonNeg,
    activeSessions: nonNeg,
    newSessions24h: nonNeg,
    smsSent24h: nonNeg,
  }),
});

async function queryQueueBacklog(dayAgoIso: string) {
  try {
    return await sql<z.infer<typeof QueueRow>[]>`select
      name as queue,
      count(*) filter (where state = 'created')::int as created,
      count(*) filter (where state = 'retry')::int as retry,
      count(*) filter (where state = 'active')::int as active,
      count(*) filter (where state = 'failed' and completed_on >= ${dayAgoIso}::timestamptz)::int as "failed24h",
      greatest(0, round(extract(epoch from (now() - min(created_on) filter (where state in ('created', 'retry'))))::numeric))::float8 as "oldestWaitingSec"
    from pgboss.job
    where state in ('created', 'retry', 'active', 'failed')
    group by name
    order by (count(*) filter (where state in ('created', 'retry', 'active'))) desc, name asc`;
  } catch {
    return [];
  }
}

export async function buildSystemReport(now = new Date()) {
  const nowIso = now.toISOString();
  const dayAgoIso = new Date(now.getTime() - 86_400_000).toISOString();
  const ai = aiStatus();
  const http = httpStats();
  const mem = process.memoryUsage();

  const [dbInfoRows, connRows, queueRows, catalogueRows, securityRows] = await Promise.all([
    sql<{ bytes: number; version: string }[]>`select
      pg_database_size(current_database())::float8 as bytes,
      current_setting('server_version') as version`,

    sql<{ total: number; active: number }[]>`select
      count(*)::int as total,
      count(*) filter (where state = 'active')::int as active
    from pg_stat_activity
    where datname = current_database()`,

    queryQueueBacklog(dayAgoIso),

    sql<{ state: string; count: number }[]>`select
      state,
      count(*)::int as count
    from catalogue_refreshes
    group by 1
    order by count desc, state asc`,

    sql<{ authFailures24h: number; loginFailed24h: number; activeSessions: number; newSessions24h: number; smsSent24h: number }[]>`select
      (select count(*)::int from auth_failures where created_at >= ${dayAgoIso}::timestamptz) as "authFailures24h",
      (select count(*)::int from events where type = 'auth.login_failed' and created_at >= ${dayAgoIso}::timestamptz) as "loginFailed24h",
      (select count(*)::int from sessions where expires_at > ${nowIso}::timestamptz) as "activeSessions",
      (select count(*)::int from sessions where created_at >= ${dayAgoIso}::timestamptz) as "newSessions24h",
      (select count(*)::int from usage_meters where service = 'sms' and created_at >= ${dayAgoIso}::timestamptz) as "smsSent24h"`,
  ]);

  const telegramMode = (!config.TELEGRAM_BOT_TOKEN ? "off" : config.TELEGRAM_WEBHOOK_URL ? "webhook" : "polling") as
    "off" | "webhook" | "polling";

  return {
    generatedAt: nowIso,
    runtime: {
      version:
        (process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.RAILWAY_GIT_COMMIT_SHA)?.slice(0, 8) || process.env.npm_package_version || "dev",
      deploymentId: process.env.VERCEL_DEPLOYMENT_ID ?? process.env.RAILWAY_DEPLOYMENT_ID ?? null,
      node: process.version,
      uptimeSec: Math.round(process.uptime()),
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      roles: [...roles].sort(),
      workerIdleMinutes: config.WORKER_IDLE_MINUTES,
    },
    config: {
      aiProvider: config.AI_PROVIDER,
      aiEnabled: ai.enabled,
      activeAiProvider: ai.provider,
      mainModel: ai.mainModel,
      fastModel: ai.fastModel,
      budgetEnforced: config.AI_BUDGET_ENFORCED,
      smsProvider: config.SMS_PROVIDER,
      smsPriced: config.SMS_PRICE_UZS > 0,
      gmailConfigured: Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET),
      hhConfigured: Boolean(config.HH_CLIENT_ID && config.HH_CLIENT_SECRET) || Boolean(config.HH_APP_TOKEN),
      telegramMode,
      metricsEnabled: Boolean(config.METRICS_TOKEN),
      assessmentMode: config.CANDIDATE_ASSESSMENT_MODE,
      timezone: config.TIMEZONE,
    },
    database: {
      bytes: dbInfoRows[0]?.bytes ?? 0,
      version: dbInfoRows[0]?.version ?? "unknown",
      connections: connRows[0] ?? { total: 0, active: 0 },
    },
    queue: queueRows,
    catalogue: catalogueRows,
    httpSince: http.since,
    http: http.routes,
    security: securityRows[0] ?? {
      authFailures24h: 0,
      loginFailed24h: 0,
      activeSessions: 0,
      newSessions24h: 0,
      smsSent24h: 0,
    },
  };
}

/** Registered under the parent admin plugin, inheriting requireAdmin. */
export const systemRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/system",
    {
      schema: {
        tags: ["admin"],
        description: "Runtime info, non-secret config flags, database size, job queue backlog, HTTP latency and security signals.",
        response: { 200: SystemReport },
      },
    },
    async () => buildSystemReport(),
  );
};
