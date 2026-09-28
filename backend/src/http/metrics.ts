/**
 * GET /metrics in the Prometheus text format, for monitoring and alerts: HTTP traffic and latency per route,
 * background job backlog and failures, source health, channel health, and AI calls. Off unless METRICS_TOKEN is
 * set; scrapers send it as a bearer token. Counters are per process (run one scrape target per API process).
 */
import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { config } from "../config.js";
import { sqlClient } from "../db/client.js";
import { logger } from "../logger.js";

type Key = string;
const requests = new Map<Key, number>();
const durations = new Map<string, { sum: number; count: number }>();

const label = (v: string) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ");

function tokenOk(header: string | undefined): boolean {
  const given = Buffer.from(/^Bearer (.+)$/.exec(header ?? "")?.[1] ?? "");
  const expected = Buffer.from(config.METRICS_TOKEN);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function gauges(): Promise<string[]> {
  const lines: string[] = [];
  const query = async (name: string, help: string, sql: Promise<Array<Record<string, unknown>>>, labels: string[]) => {
    try {
      const rows = await sql;
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`);
      for (const r of rows) {
        const l = labels.map((k) => `${k}="${label(String(r[k] ?? ""))}"`).join(",");
        lines.push(`${name}${l ? `{${l}}` : ""} ${Number(r.value ?? 0)}`);
      }
    } catch (err) {
      logger.debug({ err: String(err), name }, "Metric query failed");
    }
  };
  await query(
    "jobs",
    "Background jobs by queue and state",
    sqlClient`select name as queue, state, count(*)::int as value from pgboss.job group by name, state`,
    ["queue", "state"],
  );
  await query(
    "sources_failing",
    "Enabled sources whose last collection failed",
    sqlClient`select kind, count(*)::int as value from sources where enabled and consecutive_failures > 0 group by kind`,
    ["kind"],
  );
  await query(
    "channels_degraded",
    "Sending channels dropped back to Prepare",
    sqlClient`select channel, 1 as value from channel_health where degraded_until > now()`,
    ["channel"],
  );
  await query(
    "vacancies_active",
    "Active vacancies",
    sqlClient`select market, count(*)::int as value from vacancies where status = 'active' group by market`,
    ["market"],
  );
  await query(
    "ai_calls_last_hour",
    "AI calls in the last hour by task and outcome",
    sqlClient`select task, ok::text as ok, count(*)::int as value from ai_usage where created_at > now() - interval '1 hour' group by task, ok`,
    ["task", "ok"],
  );
  await query(
    "applications_unconfirmed",
    "Applications whose sending could not be confirmed",
    sqlClient`select count(*)::int as value from applications where status = 'submission_unconfirmed'`,
    [],
  );
  return lines;
}

export const metricsPlugin = fp(async (app: FastifyInstance) => {
  if (!config.METRICS_TOKEN) return;

  app.addHook("onResponse", async (request, reply) => {
    const route = request.routeOptions.url ?? "unmatched";
    if (route === "/metrics") return;
    const key = `${request.method} ${route} ${reply.statusCode}`;
    requests.set(key, (requests.get(key) ?? 0) + 1);
    const d = durations.get(route) ?? { sum: 0, count: 0 };
    d.sum += reply.elapsedTime / 1000;
    d.count++;
    durations.set(route, d);
  });

  app.get("/metrics", { schema: { hide: true } }, async (request, reply) => {
    if (!tokenOk(request.headers.authorization)) return reply.status(404).send();
    const lines = ["# HELP http_requests_total HTTP requests by method, route and status", "# TYPE http_requests_total counter"];
    for (const [key, n] of requests) {
      const [method, route, status] = key.split(" ");
      lines.push(`http_requests_total{method="${method}",route="${label(route!)}",status="${status}"} ${n}`);
    }
    lines.push("# HELP http_request_duration_seconds Time to respond, per route", "# TYPE http_request_duration_seconds summary");
    for (const [route, d] of durations) {
      lines.push(`http_request_duration_seconds_sum{route="${label(route)}"} ${d.sum.toFixed(3)}`);
      lines.push(`http_request_duration_seconds_count{route="${label(route)}"} ${d.count}`);
    }
    lines.push(...(await gauges()));
    reply.header("content-type", "text/plain; version=0.0.4").header("cache-control", "no-store");
    return `${lines.join("\n")}\n`;
  });
});
