import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { estimateCostUsd } from "../../ai/pricing.js";
import { config } from "../../config.js";
import { sqlClient as sql } from "../../db/client.js";
import { notFound } from "../../http/errors.js";
import { currentUser } from "../../http/security.js";
import { describeDevice } from "../auth/service.js";
import { recordEvent } from "../events/service.js";
import { nonNeg } from "./window.js";

const NameCount = z.object({ name: z.string(), count: nonNeg });
const toIso = (v: Date | string) => (v instanceof Date ? v : new Date(v)).toISOString();
const toIsoOrNull = (v: Date | string | null) => (v ? toIso(v) : null);

export function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  const tail = digits.slice(-4);
  if (phone.startsWith("+998") && digits.length === 12) {
    return `+998 ** *** ${tail.slice(0, 2)} ${tail.slice(2)}`;
  }
  const prefix = phone.startsWith("+") ? `+${digits.slice(0, Math.min(3, digits.length - 4))}` : "";
  return `${prefix ? `${prefix} ` : ""}** *** ${tail.slice(0, 2)} ${tail.slice(2)}`;
}

const AiBucket = z.object({
  calls: nonNeg,
  failures: nonNeg,
  inputTokens: nonNeg,
  outputTokens: nonNeg,
  estimatedCostUsd: nonNeg,
});

const UserDetailReport = z.object({
  account: z.object({
    id: z.uuid(),
    displayName: z.string().nullable(),
    email: z.string().nullable(),
    telegramUsername: z.string().nullable(),
    phoneMasked: z.string().nullable(),
    locale: z.string(),
    role: z.enum(["candidate", "admin"]),
    // EMPLOYER_ADMIN_PLAN.md M4: a suspended account cannot sign in; the reason is a code.
    status: z.enum(["active", "suspended"]),
    suspendedReason: z.string().nullable(),
    onboardingStep: z.string(),
    discoveryReady: z.boolean(),
    paused: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string(),
    lastSeenAt: z.string().nullable(),
    methods: z.object({
      password: z.boolean(),
      telegram: z.boolean(),
      google: z.boolean(),
      phone: z.boolean(),
    }),
  }),
  sessions: z.array(
    z.object({
      id: z.uuid(),
      device: z.string().nullable(),
      method: z.string(),
      createdAt: z.string(),
      lastUsedAt: z.string(),
      expiresAt: z.string(),
    }),
  ),
  connections: z.array(
    z.object({
      provider: z.string(),
      accountEmail: z.string(),
      status: z.string(),
      scopesCount: nonNeg,
      connectedAt: z.string(),
      lastUsedAt: z.string().nullable(),
    }),
  ),
  preferences: z
    .object({
      targetRoles: z.array(z.string()),
      locations: z.array(z.string()),
      salaryMin: z.number().nullable(),
      salaryCurrency: z.string(),
      salaryPeriod: z.string(),
      workFormats: z.array(z.string()),
      instantAlerts: z.boolean(),
      digestHour: z.number().nullable(),
    })
    .nullable(),
  profile: z.object({
    factsByKindStatus: z.array(z.object({ kind: z.string(), status: z.string(), count: nonNeg })),
    documents: z.object({
      total: nonNeg,
      processed: nonNeg,
      failed: nonNeg,
      uploaded: nonNeg,
      processing: nonNeg,
      bytes: nonNeg,
    }),
    answersCount: nonNeg,
  }),
  matches: z.object({
    total: nonNeg,
    byDecision: z.array(NameCount),
    byLevel: z.array(NameCount),
  }),
  applications: z.object({
    total: nonNeg,
    byStatus: z.array(NameCount),
    byChannel: z.array(NameCount),
  }),
  interviews: z.object({
    total: nonNeg,
    byStatus: z.array(NameCount),
    byOutcome: z.array(NameCount),
  }),
  ai: z.object({
    lifetime: AiBucket,
    last30d: AiBucket,
    byTask: z.array(
      z.object({
        task: z.string(),
        calls: nonNeg,
        failures: nonNeg,
        inputTokens: nonNeg,
        outputTokens: nonNeg,
        estimatedCostUsd: nonNeg.nullable(),
      }),
    ),
    budgetToday: z.object({
      day: z.string(),
      chargedUsd: nonNeg,
      reservedUsd: nonNeg,
      limitUsd: nonNeg,
    }),
  }),
  pageViews90d: z.array(NameCount),
  recentEvents: z.array(
    z.object({
      id: z.uuid(),
      type: z.string(),
      actor: z.string(),
      entityType: z.string().nullable(),
      at: z.string(),
    }),
  ),
});

export async function buildUserDetail(userId: string, now = new Date()) {
  const todayUtc = now.toISOString().slice(0, 10);
  const since30d = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const since90d = new Date(now.getTime() - 90 * 86_400_000).toISOString();
  const budgetKey = `${todayUtc}:user:${userId}`;

  const [
    userRows,
    sessionRows,
    connectionRows,
    prefRows,
    factRows,
    docRows,
    answerRows,
    matchDecisionRows,
    matchLevelRows,
    appStatusRows,
    appChannelRows,
    interviewStatusRows,
    interviewOutcomeRows,
    aiDailyRows,
    budgetRows,
    pageViewRows,
    eventRows,
  ] = await Promise.all([
    sql<
      {
        id: string;
        displayName: string | null;
        email: string | null;
        telegramUsername: string | null;
        phone: string | null;
        hasPassword: boolean;
        hasTelegram: boolean;
        hasGoogle: boolean;
        hasPhone: boolean;
        locale: string;
        role: "candidate" | "admin";
        status: "active" | "suspended";
        suspendedReason: string | null;
        onboardingStep: string;
        discoveryReady: boolean;
        paused: boolean;
        createdAt: Date;
        updatedAt: Date;
        lastSeenAt: Date | null;
      }[]
    >`select
      u.id,
      u.display_name as "displayName",
      u.email,
      u.telegram_username as "telegramUsername",
      u.phone,
      (u.password_hash is not null) as "hasPassword",
      (u.telegram_id is not null) as "hasTelegram",
      (u.google_sub is not null) as "hasGoogle",
      (u.phone is not null) as "hasPhone",
      u.locale,
      u.role,
      u.status,
      u.suspended_reason as "suspendedReason",
      u.onboarding_step as "onboardingStep",
      u.discovery_ready as "discoveryReady",
      u.paused,
      u.created_at as "createdAt",
      u.updated_at as "updatedAt",
      (select max(last_used_at) from sessions s where s.user_id = u.id) as "lastSeenAt"
    from users u
    where u.id = ${userId}::uuid`,

    sql<
      {
        id: string;
        method: string;
        userAgent: string | null;
        createdAt: Date;
        lastUsedAt: Date;
        expiresAt: Date;
      }[]
    >`select
      id,
      method,
      user_agent as "userAgent",
      created_at as "createdAt",
      last_used_at as "lastUsedAt",
      expires_at as "expiresAt"
    from sessions
    where user_id = ${userId}::uuid
    order by last_used_at desc
    limit 20`,

    sql<
      {
        provider: string;
        accountEmail: string;
        status: string;
        scopesCount: number;
        connectedAt: Date;
        lastUsedAt: Date | null;
      }[]
    >`select
      provider,
      account_email as "accountEmail",
      status,
      coalesce(cardinality(scopes), 0)::int as "scopesCount",
      connected_at as "connectedAt",
      last_used_at as "lastUsedAt"
    from connected_accounts
    where user_id = ${userId}::uuid
    order by connected_at desc`,

    sql<
      {
        targetRoles: string[];
        locations: string[];
        salaryMin: number | null;
        salaryCurrency: string;
        salaryPeriod: string;
        workFormats: string[];
        instantAlerts: boolean;
        digestHour: number | null;
      }[]
    >`select
      target_roles as "targetRoles",
      locations,
      salary_min::float8 as "salaryMin",
      salary_currency as "salaryCurrency",
      salary_period as "salaryPeriod",
      work_formats as "workFormats",
      instant_alerts as "instantAlerts",
      digest_hour as "digestHour"
    from preferences
    where user_id = ${userId}::uuid`,

    sql<
      { kind: string; status: string; count: number }[]
    >`select kind, status, count(*)::int as count from facts where user_id = ${userId}::uuid group by 1, 2 order by count desc, kind asc, status asc`,

    sql<{ total: number; processed: number; failed: number; uploaded: number; processing: number; bytes: number }[]>`select
      count(*)::int as total,
      count(*) filter (where status = 'processed')::int as processed,
      count(*) filter (where status = 'failed')::int as failed,
      count(*) filter (where status = 'uploaded')::int as uploaded,
      count(*) filter (where status = 'processing')::int as processing,
      coalesce(sum(size_bytes), 0)::float8 as bytes
    from documents
    where user_id = ${userId}::uuid`,

    sql<{ count: number }[]>`select count(*)::int as count from answers where user_id = ${userId}::uuid`,

    sql<
      { name: string; count: number }[]
    >`select decision as name, count(*)::int as count from matches where user_id = ${userId}::uuid group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select level as name, count(*)::int as count from matches where user_id = ${userId}::uuid group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select status as name, count(*)::int as count from applications where user_id = ${userId}::uuid group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select channel as name, count(*)::int as count from applications where user_id = ${userId}::uuid group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select status as name, count(*)::int as count from interviews where user_id = ${userId}::uuid group by 1 order by count desc, name asc`,

    sql<
      { name: string; count: number }[]
    >`select coalesce(outcome, 'pending') as name, count(*)::int as count from interviews where user_id = ${userId}::uuid group by 1 order by count desc, name asc`,

    sql<
      {
        utcDay: string;
        in30d: boolean;
        task: string;
        model: string;
        calls: number;
        failures: number;
        inputTokens: number;
        outputTokens: number;
      }[]
    >`select
      (created_at at time zone 'UTC')::date::text as "utcDay",
      (created_at >= ${since30d}::timestamptz) as "in30d",
      task,
      model,
      count(*)::int as calls,
      count(*) filter (where not ok)::int as failures,
      coalesce(sum(input_tokens), 0)::float8 as "inputTokens",
      coalesce(sum(output_tokens), 0)::float8 as "outputTokens"
    from ai_usage
    where user_id = ${userId}::uuid
    group by 1, 2, 3, 4`,

    sql<
      { chargedMicros: number; reservedMicros: number }[]
    >`select charged_micros::float8 as "chargedMicros", reserved_micros::float8 as "reservedMicros" from ai_budget_days where key = ${budgetKey}`,

    sql<
      { name: string; count: number }[]
    >`select page as name, count(*)::int as count from page_views where user_id = ${userId}::uuid and created_at >= ${since90d}::timestamptz group by 1 order by count desc, name asc`,

    sql<{ id: string; type: string; actor: string; entityType: string | null; at: Date }[]>`select
      id,
      type,
      actor,
      entity_type as "entityType",
      created_at as at
    from events
    where user_id = ${userId}::uuid
    order by created_at desc
    limit 30`,
  ]);

  const u = userRows[0];
  if (!u) return null;

  const lifetime = { calls: 0, failures: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };
  const last30d = { calls: 0, failures: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };
  const taskMap = new Map<
    string,
    { task: string; calls: number; failures: number; inputTokens: number; outputTokens: number; estimatedCostUsd: number | null }
  >();

  for (const row of aiDailyRows) {
    const cost = estimateCostUsd(row.model, row.inputTokens, row.outputTokens, new Date(row.utcDay));
    lifetime.calls += row.calls;
    lifetime.failures += row.failures;
    lifetime.inputTokens += row.inputTokens;
    lifetime.outputTokens += row.outputTokens;
    if (cost !== null) lifetime.estimatedCostUsd += cost;

    if (row.in30d) {
      last30d.calls += row.calls;
      last30d.failures += row.failures;
      last30d.inputTokens += row.inputTokens;
      last30d.outputTokens += row.outputTokens;
      if (cost !== null) last30d.estimatedCostUsd += cost;
    }

    const entry = taskMap.get(row.task) ?? {
      task: row.task,
      calls: 0,
      failures: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };
    entry.calls += row.calls;
    entry.failures += row.failures;
    entry.inputTokens += row.inputTokens;
    entry.outputTokens += row.outputTokens;
    entry.estimatedCostUsd = entry.estimatedCostUsd === null || cost === null ? null : entry.estimatedCostUsd + cost;
    taskMap.set(row.task, entry);
  }

  const byTask = [...taskMap.values()].sort((a, b) => (b.estimatedCostUsd ?? 0) - (a.estimatedCostUsd ?? 0) || b.calls - a.calls);
  const b = budgetRows[0] ?? { chargedMicros: 0, reservedMicros: 0 };

  return {
    account: {
      id: u.id,
      displayName: u.displayName,
      email: u.email,
      telegramUsername: u.telegramUsername,
      phoneMasked: maskPhone(u.phone),
      locale: u.locale,
      role: u.role,
      status: u.status,
      suspendedReason: u.suspendedReason,
      onboardingStep: u.onboardingStep,
      discoveryReady: u.discoveryReady,
      paused: u.paused,
      createdAt: toIso(u.createdAt),
      updatedAt: toIso(u.updatedAt),
      lastSeenAt: toIsoOrNull(u.lastSeenAt),
      methods: {
        password: u.hasPassword,
        telegram: u.hasTelegram,
        google: u.hasGoogle,
        phone: u.hasPhone,
      },
    },
    sessions: sessionRows.map((s) => ({
      id: s.id,
      device: describeDevice(s.userAgent),
      method: s.method,
      createdAt: toIso(s.createdAt),
      lastUsedAt: toIso(s.lastUsedAt),
      expiresAt: toIso(s.expiresAt),
    })),
    connections: connectionRows.map((c) => ({
      ...c,
      connectedAt: toIso(c.connectedAt),
      lastUsedAt: toIsoOrNull(c.lastUsedAt),
    })),
    preferences: prefRows[0] ?? null,
    profile: {
      factsByKindStatus: factRows,
      documents: docRows[0] ?? { total: 0, processed: 0, failed: 0, uploaded: 0, processing: 0, bytes: 0 },
      answersCount: answerRows[0]?.count ?? 0,
    },
    matches: {
      total: matchDecisionRows.reduce((s, r) => s + r.count, 0),
      byDecision: matchDecisionRows,
      byLevel: matchLevelRows,
    },
    applications: {
      total: appStatusRows.reduce((s, r) => s + r.count, 0),
      byStatus: appStatusRows,
      byChannel: appChannelRows,
    },
    interviews: {
      total: interviewStatusRows.reduce((s, r) => s + r.count, 0),
      byStatus: interviewStatusRows,
      byOutcome: interviewOutcomeRows,
    },
    ai: {
      lifetime,
      last30d,
      byTask,
      budgetToday: {
        day: todayUtc,
        chargedUsd: b.chargedMicros / 1_000_000,
        reservedUsd: b.reservedMicros / 1_000_000,
        limitUsd: config.AI_USER_DAILY_USD,
      },
    },
    pageViews90d: pageViewRows,
    recentEvents: eventRows.map((e) => ({
      id: e.id,
      type: e.type,
      actor: e.actor,
      entityType: e.entityType,
      at: toIso(e.at),
    })),
  };
}

/** Registered under the parent admin plugin, inheriting requireAdmin. */
export const userDetailRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/users/:id/detail",
    {
      schema: {
        tags: ["admin"],
        description: "Privacy-preserving support summary for one user (audited; phone masked; no secrets or raw CV text).",
        params: z.object({ id: z.uuid() }),
        response: { 200: UserDetailReport },
      },
    },
    async (request) => {
      const detail = await buildUserDetail(request.params.id);
      if (!detail) throw notFound("User");
      await recordEvent({
        userId: currentUser(request).id,
        actor: "admin",
        type: "admin.user_viewed",
        entityType: "user",
        entityId: request.params.id,
      });
      return detail;
    },
  );
};
