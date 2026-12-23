import { z } from "zod";

/**
 * All runtime settings come from environment variables (see .env.example).
 * Parsing happens once at startup so a bad value fails fast with a clear message.
 */
const bool = z.enum(["true", "false", "1", "0", ""]).transform((v) => v === "true" || v === "1");

/**
 * Neon's address asks for `channel_binding`, which postgres.js would send to the server as an unknown setting and be
 * refused. It is dropped, and the server's certificate is verified instead.
 */
export function neonUrl(value: string): string {
  if (!value.includes("channel_binding=")) return value;
  const url = new URL(value);
  url.searchParams.delete("channel_binding");
  url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Product name shown in the API reference and sent in outbound User-Agent headers.
  APP_NAME: z.string().min(1).default("ISH"),
  // Which parts of the backend this process runs: any of api, worker, bot.
  PROCESS_ROLES: z.string().default("api,worker,bot"),
  // Opt-in for Railway Serverless: pause workers after signed-in activity ends. 0 = always on.
  WORKER_IDLE_MINUTES: z.coerce.number().int().min(0).max(60).default(0),
  // Set by vercel.ts: this process is a function that is frozen between requests, so nothing may poll or stay connected.
  SERVERLESS: bool.default(false),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default("0.0.0.0"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  DATABASE_URL: z.string().default("postgres://jobassistant:jobassistant@localhost:5433/jobassistant").transform(neonUrl),
  // Apply database migrations and seed sources on startup (convenient in development).
  AUTO_MIGRATE: bool.default(false),

  // Browser origins allowed to call the API (comma-separated). The frontend is a separate app.
  CORS_ORIGINS: z.string().default("http://localhost:5173"),
  // Public URL of the frontend; used in bot buttons and links.
  WEB_APP_URL: z.string().default("http://localhost:5173"),

  // Where uploaded documents are stored, always encrypted (src/lib/storage.ts): disk (UPLOAD_DIR) or a private
  // Vercel Blob store (its credentials come from the connected store).
  STORAGE: z.enum(["disk", "vercel-blob"]).default("disk"),
  UPLOAD_DIR: z.string().default("./uploads"),
  MAX_UPLOAD_MB: z.coerce.number().default(10),

  // AI provider: anthropic | openai | gemini | custom | none. "auto" picks the first provider with a key.
  AI_PROVIDER: z.enum(["auto", "anthropic", "openai", "gemini", "custom", "none"]).default("auto"),
  // Main model (writing, explanations). Empty = provider default.
  AI_MODEL: z.string().default(""),
  // Model for high-volume extraction. Empty = provider's inexpensive default.
  AI_MODEL_FAST: z.string().default(""),
  AI_BUDGET_ENFORCED: bool.default(true),
  // Independent UTC-day budgets. Candidate limit also applies per account.
  AI_INGESTION_DAILY_USD: z.coerce.number().positive().default(2),
  AI_CANDIDATE_DAILY_USD: z.coerce.number().positive().default(5),
  AI_USER_DAILY_USD: z.coerce.number().positive().default(0.5),
  AI_EVALUATION_DAILY_USD: z.coerce.number().positive().default(2),
  // Hiring assistant (HIRING_PLAN.md D9): all employers together, and each company (admins can override per company).
  AI_EMPLOYER_DAILY_USD: z.coerce.number().positive().default(5),
  AI_COMPANY_DAILY_USD: z.coerce.number().positive().default(1),
  VACANCY_MAX_AGE_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  VACANCY_EXTRACTION_CACHE: bool.default(true),
  ANTHROPIC_API_KEY: z.string().default(""),
  OPENAI_API_KEY: z.string().default(""),
  OPENAI_BASE_URL: z.string().default(""),
  GEMINI_API_KEY: z.string().default(""),
  // Any OpenAI-compatible endpoint (OpenRouter, DeepSeek, Groq, local Ollama, ...).
  CUSTOM_AI_BASE_URL: z.string().default(""),
  CUSTOM_AI_API_KEY: z.string().default(""),
  CUSTOM_AI_SUPPORTS_JSON_SCHEMA: bool.default(true),

  TELEGRAM_BOT_TOKEN: z.string().default(""),
  TELEGRAM_BOT_USERNAME: z.string().default(""),
  // Production: the public https URL of POST /telegram/webhook on this API. Empty = long polling (development).
  TELEGRAM_WEBHOOK_URL: z.string().default(""),
  // Random secret Telegram sends with every update (X-Telegram-Bot-Api-Secret-Token). Required with the URL.
  TELEGRAM_WEBHOOK_SECRET: z.string().default(""),
  // Bearer token for GET /metrics (Prometheus). Empty = the endpoint is off.
  METRICS_TOKEN: z.string().default(""),

  // HeadHunter API: a registered app at dev.hh.ru. The application token is obtained from the client
  // credentials once and stored encrypted; HH_APP_TOKEN overrides it when set.
  HH_CLIENT_ID: z.string().default(""),
  HH_CLIENT_SECRET: z.string().default(""),
  HH_APP_TOKEN: z.string().default(""),
  // HH asks for the app name and a contact email, e.g. "ISH/1.0 (support@ish.uz)". Empty = APP_NAME only.
  HH_USER_AGENT: z.string().default(""),
  HH_HOST: z.string().default("hh.uz"),

  // Google OAuth app for sending email from the candidate's own Gmail (the gmail.send permission only).
  // Empty = email applications stay at Prepare. See .env.example → Gmail.
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  // Must equal an authorized redirect URI of the Google app. Served by this API.
  GOOGLE_REDIRECT_URL: z.string().default("http://localhost:4000/api/v1/connections/google/callback"),
  // Redirect URI for "Sign in with Google" (same client, second authorized redirect URI).
  GOOGLE_LOGIN_REDIRECT_URL: z.string().default("http://localhost:4000/api/v1/auth/google/callback"),

  // SMS for signing in with a phone number: eskiz (Eskiz.uz) | log (development only: codes go to the log) | none.
  SMS_PROVIDER: z.enum(["none", "eskiz", "log"]).default("none"),
  ESKIZ_EMAIL: z.string().default(""),
  ESKIZ_PASSWORD: z.string().default(""),
  // Sender name registered with Eskiz; "4546" is Eskiz's default.
  ESKIZ_FROM: z.string().default("4546"),
  // Operators in Uzbekistan deliver only approved texts: register this exact template with Eskiz. {code} is replaced.
  SMS_CODE_TEMPLATE: z.string().default("ISH: kirish kodi {code}. Kodni hech kimga bermang."),
  // Price per sent SMS in UZS for admin cost reports; 0 = price not configured.
  SMS_PRICE_UZS: z.coerce.number().nonnegative().default(0),

  // Email to people (sign-up and password-reset codes; LAUNCH_PLAN.md L2): smtp | log (development only) | none.
  // Gmail works with SMTP_HOST=smtp.gmail.com, SMTP_PORT=465, the address as SMTP_USER and MAIL_FROM, and an app password.
  MAIL_PROVIDER: z.enum(["none", "smtp", "log"]).default("none"),
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  // true = TLS from the start (port 465); false = STARTTLS (port 587), which is then required.
  SMTP_SECURE: bool.default(true),
  SMTP_USER: z.string().default(""),
  SMTP_PASSWORD: z.string().default(""),
  // The sender address people see; the name in front of it is APP_NAME.
  MAIL_FROM: z.string().default(""),

  // Collection and matching.
  COLLECT_INTERVAL_MINUTES: z.coerce.number().int().min(1).default(5),
  // shadow computes new assessments but preserves the legacy feed; legacy is the rollback switch.
  CANDIDATE_ASSESSMENT_MODE: z.enum(["legacy", "shadow", "enabled"]).default("shadow"),
  USD_UZS_RATE: z.coerce.number().positive().default(12600),
  TIMEZONE: z.string().default("Asia/Tashkent"),

  // Employer side (EMPLOYER_ADMIN_PLAN.md 4.7). off = every /api/v1/employer route answers 404 and clients hide it.
  // off | admins (owner preview: admin accounts only, nothing public) | on. LAUNCH_PLAN.md L1.
  EMPLOYER_SIDE: z.enum(["off", "admins", "on"]).default("off"),
  // Admin endpoints need an authenticator-app code once per session (LAUNCH_PLAN.md L3). Off only for tests.
  ADMIN_SECOND_STEP: bool.default(true),
  // Postings from companies that are not verified wait for an admin before candidates see them.
  EMPLOYER_REVIEW_UNVERIFIED: bool.default(true),
  // Live (published or waiting for review) postings a company may have before and after verification.
  EMPLOYER_MAX_ACTIVE_UNVERIFIED: z.coerce.number().int().min(0).default(3),
  EMPLOYER_MAX_ACTIVE_VERIFIED: z.coerce.number().int().min(0).default(20),
  // HIRING_PLAN.md H0. off = every employer AI feature uses its fallback without calling a provider.
  EMPLOYER_AI: z.enum(["on", "off"]).default("on"),
  // Model tier for applicant summaries and checklists (HIRING_PLAN.md H3, D9). fast once the evaluation agrees.
  EMPLOYER_REVIEW_TIER: z.enum(["main", "fast"]).default("main"),
  // CVs a company may add from elsewhere per day (used from H6). Admins can override it per company.
  EMPLOYER_ADDED_PER_DAY: z.coerce.number().int().min(0).default(50),
  // Days an applicant's CV and message stay in the employer's inbox after the posting closed (M5).
  EMPLOYER_SNAPSHOT_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(180),
  // M7: a Telegram channel (@name or its numeric -100… id) where the bot posts verified companies' live vacancies.
  // Empty = off. The bot must be an admin of the channel. It is never collected from (POST /admin/sources refuses it).
  TELEGRAM_JOBS_CHANNEL: z
    .string()
    .trim()
    .regex(/^(|@[a-zA-Z][a-zA-Z0-9_]{3,31}|-100\d{5,})$/, "TELEGRAM_JOBS_CHANNEL must be @channel or a -100… channel id")
    .default(""),
  // HIRING_PLAN.md H13: the tax registry's lookup page, with a {stir} placeholder, for the admin's "Check in the
  // registry" link. Empty = no link. The server never opens it; the admin's browser does.
  STIR_LOOKUP_URL: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^https:\/\/[^\s]+$/.test(v) && v.includes("{stir}")), "STIR_LOOKUP_URL must be https and contain {stir}")
    .default(""),

  // Security.
  // 32-byte key (base64) that encrypts stored documents. Generate: `pnpm secrets:generate`.
  DATA_ENCRYPTION_KEY: z.string().default(""),
  // Send cookies only over HTTPS. Must be true in production.
  COOKIE_SECURE: bool.default(false),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  // Number of reverse proxies in front of the API (for correct client IPs in rate limits).
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  // Shared with the frontend's Nginx, which adds it as X-Proxy-Secret. When set, /api and the Telegram webhook
  // only answer requests that came through that proxy, so client IPs from X-Forwarded-For can be trusted.
  // Empty = any caller may reach the API directly (development).
  PROXY_SHARED_SECRET: z.string().default(""),
  // Vercel sends it as a bearer token with every scheduled call (src/vercel.ts).
  CRON_SECRET: z.string().default(""),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).default(300),
  // Sign-in, registration and password endpoints, per IP.
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(30),
});

export type Config = z.infer<typeof schema>;

function load(): Config {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const cfg = parsed.data;
  if (cfg.WORKER_IDLE_MINUTES > 0) {
    const processRoles = cfg.PROCESS_ROLES.split(",").map((role) => role.trim());
    if (!processRoles.includes("api") || !processRoles.includes("worker"))
      throw new Error("WORKER_IDLE_MINUTES requires api and worker in the same process");
    if (processRoles.includes("bot") && cfg.TELEGRAM_BOT_TOKEN && !cfg.TELEGRAM_WEBHOOK_URL)
      throw new Error("WORKER_IDLE_MINUTES requires Telegram webhook mode; long polling prevents sleep");
  }
  if (cfg.SERVERLESS && cfg.WORKER_IDLE_MINUTES > 0) throw new Error("WORKER_IDLE_MINUTES must be 0 with SERVERLESS");
  if (cfg.NODE_ENV === "production") {
    const problems: string[] = [];
    if (cfg.SERVERLESS && cfg.STORAGE === "disk") problems.push("STORAGE must be vercel-blob: a function's disk is not kept");
    if (cfg.SERVERLESS && cfg.CRON_SECRET.length < 32) problems.push("CRON_SECRET must be at least 32 characters");
    if (cfg.SERVERLESS && cfg.TELEGRAM_BOT_TOKEN && !cfg.TELEGRAM_WEBHOOK_URL)
      problems.push("TELEGRAM_WEBHOOK_URL is required: a function cannot poll Telegram");
    if (Buffer.from(cfg.DATA_ENCRYPTION_KEY, "base64").length !== 32) {
      problems.push("DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
    }
    if (!cfg.COOKIE_SECURE) problems.push("COOKIE_SECURE must be true");
    if (!cfg.WEB_APP_URL.startsWith("https://")) problems.push("WEB_APP_URL must use https");
    if (corsList(cfg.CORS_ORIGINS).some((o) => !o.startsWith("https://"))) problems.push("CORS_ORIGINS must use https");
    if (cfg.GOOGLE_CLIENT_ID && !cfg.GOOGLE_REDIRECT_URL.startsWith("https://")) problems.push("GOOGLE_REDIRECT_URL must use https");
    if (cfg.GOOGLE_CLIENT_ID && !cfg.GOOGLE_LOGIN_REDIRECT_URL.startsWith("https://"))
      problems.push("GOOGLE_LOGIN_REDIRECT_URL must use https");
    if (cfg.SMS_PROVIDER === "log") problems.push("SMS_PROVIDER=log would write sign-in codes to the log");
    if (cfg.MAIL_PROVIDER === "log") problems.push("MAIL_PROVIDER=log would write sign-in codes to the log");
    if (cfg.MAIL_PROVIDER === "smtp" && (!cfg.SMTP_HOST || !cfg.SMTP_USER || !cfg.SMTP_PASSWORD || !cfg.MAIL_FROM))
      problems.push("MAIL_PROVIDER=smtp needs SMTP_HOST, SMTP_USER, SMTP_PASSWORD and MAIL_FROM");
    if (cfg.TELEGRAM_WEBHOOK_URL && !cfg.TELEGRAM_WEBHOOK_URL.startsWith("https://")) problems.push("TELEGRAM_WEBHOOK_URL must use https");
    if (cfg.TELEGRAM_WEBHOOK_URL && cfg.TELEGRAM_WEBHOOK_SECRET.length < 32)
      problems.push("TELEGRAM_WEBHOOK_SECRET must be at least 32 characters");
    if (cfg.METRICS_TOKEN && cfg.METRICS_TOKEN.length < 32) problems.push("METRICS_TOKEN must be at least 32 characters");
    if (cfg.PROXY_SHARED_SECRET && cfg.PROXY_SHARED_SECRET.length < 32) problems.push("PROXY_SHARED_SECRET must be at least 32 characters");
    if (problems.length) throw new Error(`Unsafe production configuration:\n  ${problems.join("\n  ")}`);
  }
  return cfg;
}

function corsList(value: string): string[] {
  return value
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

export const config = load();

export const roles = new Set(
  config.PROCESS_ROLES.split(",")
    .map((r) => r.trim())
    .filter(Boolean),
);
export const corsOrigins = corsList(config.CORS_ORIGINS);
