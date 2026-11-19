import { sql } from "drizzle-orm";
import { db } from "../src/db/client.js";
import { buildServer, type App } from "../src/http/server.js";

export async function resetDb() {
  await db.execute(
    sql`TRUNCATE users, auth_failures, sources, listings, vacancies, vacancy_listings, matches, applications, answers, events, ai_usage, service_credentials, notifications, channel_health, connected_accounts, phone_codes, email_codes, login_requests, page_views, extraction_cache, ai_budget_days, ai_reservations, usage_meters, admin_cost_items, companies, company_members, company_invites, postings, vacancy_reports, submissions, interview_invites, vacancy_views, vacancy_link_opens RESTART IDENTITY CASCADE`,
  );
}

export const ORIGIN = "http://localhost:5173";

/** A small HTTP client over app.inject that keeps the session cookie, like a browser. */
export class Client {
  cookie = "";
  constructor(readonly app: App) {}

  async req(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await this.app.inject({
      method,
      url,
      headers: {
        origin: ORIGIN,
        ...(method === "GET" ? {} : { "x-requested-with": "fetch" }),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      payload: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = res.headers["set-cookie"];
    const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    if (first) {
      const [pair] = first.split(";");
      this.cookie = pair!.endsWith("=") ? "" : pair!;
    }
    return { status: res.statusCode, body: res.body ? safeJson(res.body) : null, headers: res.headers };
  }
}

function safeJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function newApp(): Promise<App> {
  const app = await buildServer();
  await app.ready();
  return app;
}
