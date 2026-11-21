/**
 * Database schema. Mirrors "Core records" in PLAN.md → Technical foundation.
 * After changing this file run `pnpm db:generate` to create a migration, then `pnpm db:migrate`.
 */
import { sql } from "drizzle-orm";
import type { Assessment, HardRules } from "../modules/matching/assessment.js";
import {
  bigint,
  check,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export type Locale = "uz" | "ru" | "en";

/**
 * Job market (country). Everything is Uzbekistan today; neighbouring markets (PLAN.md → Later expansion) get
 * their own sources, and vacancies carry the market of the source they came from.
 */
export type Market = "uz" | "kz" | "kg" | "tj";

// ── Accounts ────────────────────────────────────────────────────────────────

export const users = pgTable(
  "users",
  {
    id: id(),
    email: text("email").unique(),
    // Set when the person proved they read this address (an email code, or Google saying it verified it).
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    passwordHash: text("password_hash"),
    telegramId: bigint("telegram_id", { mode: "number" }).unique(),
    telegramUsername: text("telegram_username"),
    // The Google account used for "Sign in with Google" (Google's stable account id, not the email).
    googleSub: text("google_sub").unique(),
    // Verified mobile number (+998XXXXXXXXX), for signing in with an SMS code.
    phone: text("phone").unique(),
    phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true }),
    // Admin second step (LAUNCH_PLAN.md L3): the authenticator secret sealed with the server key, when setup was
    // confirmed, the last 30-second step used (no code works twice) and keyed hashes of the unused backup codes.
    totpSecret: text("totp_secret"),
    totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true }),
    totpLastStep: integer("totp_last_step"),
    totpBackupCodes: jsonb("totp_backup_codes").$type<string[]>(),
    // The session that started a setup not yet confirmed; only that session can confirm it.
    totpSetupSessionId: uuid("totp_setup_session_id"),
    displayName: text("display_name"),
    avatar: jsonb("avatar").$type<{ storageKey: string; version: string }>(),
    locale: text("locale").$type<Locale>().notNull().default("uz"),
    role: text("role").$type<"candidate" | "admin">().notNull().default("candidate"),
    // Candidate paused the assistant: no alerts, no background actions.
    paused: boolean("paused").notNull().default(false),
    onboardingStep: text("onboarding_step").$type<"cv" | "facts" | "preferences" | "done">().notNull().default("cv"),
    discoveryReady: boolean("discovery_ready").notNull().default(false),
    discoveryDraft: jsonb("discovery_draft").$type<{ targetRole?: string; location?: string } | null>(),
    // Where the person lands after sign-in: looking for work or hiring (EMPLOYER_ADMIN_PLAN.md 4.1). Null = candidate.
    homeWorkspace: text("home_workspace").$type<Workspace | null>(),
    // An admin can suspend an account (EMPLOYER_ADMIN_PLAN.md M4): its sessions end and no sign-in method works.
    status: text("status").$type<UserStatus>().notNull().default("active"),
    // A code (`USER_SUSPENSION_REASONS` in modules/admin/safety.ts), never free text.
    suspendedReason: text("suspended_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("users_created_idx").on(t.createdAt)],
);

export type Workspace = "candidate" | "employer";
export type UserStatus = "active" | "suspended";

export type SignInMethod =
  | "password"
  | "registration"
  | "telegram_mini_app"
  | "telegram_widget"
  | "telegram_link"
  // Confirmed in the bot after scanning a code or opening a link on the web ("Confirm in Telegram").
  | "telegram_confirm"
  | "phone"
  | "google"
  // A password set with an email code (forgotten password).
  | "email_code";

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    // How and from which device the candidate signed in, for the list of signed-in devices.
    method: text("method").$type<SignInMethod>().notNull().default("password"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    // When this session passed the admin second step (authenticator code); null = not yet.
    secondStepAt: timestamp("second_step_at", { withTimezone: true }),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export type OneTimeCodePurpose = "telegram_link" | "login" | "oauth_google";

/** One-time codes: linking Telegram to a web account, sign-in links sent through Telegram, OAuth state. */
export const oneTimeCodes = pgTable("one_time_codes", {
  id: id(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  purpose: text("purpose").$type<OneTimeCodePurpose>().notNull(),
  codeHash: text("code_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/**
 * "Confirm in Telegram": the web page shows a link or QR code to the bot and polls with a secret only it
 * holds; the candidate confirms in the bot; the page then receives a session. Expires after 5 minutes.
 */
export const loginRequests = pgTable("login_requests", {
  id: id(),
  // Hash of the code in the bot link (t.me/<bot>?start=login_<code>).
  codeHash: text("code_hash").notNull().unique(),
  // Hash of the secret the web page polls with.
  pollTokenHash: text("poll_token_hash").notNull(),
  status: text("status").$type<"pending" | "confirmed" | "denied" | "consumed">().notNull().default("pending"),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  // The browser that asked, shown in the bot ("Sign in on Chrome on Windows?").
  userAgent: text("user_agent"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** SMS codes for signing in with a phone number or verifying a new number. Hashed; 5 attempts; 5 minutes. */
export const phoneCodes = pgTable(
  "phone_codes",
  {
    id: id(),
    phone: text("phone").notNull(),
    purpose: text("purpose").$type<"login" | "verify">().notNull(),
    // For "verify": the signed-in candidate adding this number.
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("phone_codes_phone_idx").on(t.phone, t.createdAt)],
);

/** One-time codes sent by email (LAUNCH_PLAN.md L3): creating an account and resetting a password. */
export const emailCodes = pgTable(
  "email_codes",
  {
    id: id(),
    // Lower-cased address the code was sent to.
    email: text("email").notNull(),
    purpose: text("purpose").$type<"signup" | "reset">().notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("email_codes_email_idx").on(t.email, t.createdAt)],
);

// ── Profile ─────────────────────────────────────────────────────────────────

export const documents = pgTable(
  "documents",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"cv_original" | "cv_generated">().notNull(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    textContent: text("text_content"),
    status: text("status").$type<"uploaded" | "processing" | "processed" | "failed">().notNull().default("uploaded"),
    error: text("error"),
    // Result of reading the CV: questions to ask the candidate, how it was read.
    analysis: jsonb("analysis").$type<{
      questions: string[];
      extractedBy: string;
      factCount: number;
      profileUpdate?: {
        revision: string;
        selection: string;
        added: number;
        updated: number;
        unchanged: number;
        skipped: number;
        appliedAt: string;
      };
    } | null>(),
    createdAt: createdAt(),
  },
  (t) => [index("documents_user_idx").on(t.userId)],
);

export type FactKind =
  | "experience"
  | "project"
  | "volunteering"
  | "education"
  | "skill"
  | "language"
  | "certificate"
  | "achievement"
  | "summary"
  | "headline"
  | "location"
  | "contact"
  | "other";

/** One statement about the candidate. Materials may only use confirmed facts. */
export const facts = pgTable(
  "facts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<FactKind>().notNull(),
    // Human-readable statement shown to the candidate.
    text: text("text").notNull(),
    // Structured fields for the kind (e.g. title/company/start/end for experience).
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    source: text("source").$type<"cv" | "candidate" | "answer">().notNull(),
    status: text("status").$type<"suggested" | "confirmed" | "rejected">().notNull().default("suggested"),
    documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("facts_user_idx").on(t.userId, t.kind)],
);

/** Confirmed reusable answers (salary expectation, notice period, ...). Used from M2. */
export const answers = pgTable(
  "answers",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    questionKey: text("question_key").notNull(),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("answers_user_key_idx").on(t.userId, t.questionKey)],
);

export type WorkFormat = "office" | "remote" | "hybrid";
export type Schedule = "full_time" | "part_time" | "shift" | "flexible";
export type SalaryPeriod = "month" | "hour" | "day" | "week" | "year" | "project";
export type Currency = "UZS" | "USD" | "EUR" | "RUB";

export const preferences = pgTable("preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  targetRoles: text("target_roles")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  salaryMin: bigint("salary_min", { mode: "number" }),
  salaryCurrency: text("salary_currency").$type<Currency>().notNull().default("UZS"),
  salaryPeriod: text("salary_period").$type<SalaryPeriod>().notNull().default("month"),
  salaryGross: boolean("salary_gross"),
  // Null is a legacy rule set: never infer that soft preferences were confirmed mandatory.
  hardRules: jsonb("hard_rules").$type<HardRules | null>(),
  // Cities or regions; empty = anywhere.
  locations: text("locations")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  workFormats: text("work_formats")
    .array()
    .$type<WorkFormat[]>()
    .notNull()
    .default(sql`'{}'::text[]`),
  schedules: text("schedules")
    .array()
    .$type<Schedule[]>()
    .notNull()
    .default(sql`'{}'::text[]`),
  // Words that must not appear in a job (e.g. "night shift", "sales plan").
  dealBreakers: text("deal_breakers")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  blockedCompanies: text("blocked_companies")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  // Minimum match score (0–100) for instant Telegram alerts.
  alertMinScore: integer("alert_min_score").notNull().default(75),
  instantAlerts: boolean("instant_alerts").notNull().default(true),
  // Local hour (0–23, candidate timezone) for the daily shortlist; null = off.
  digestHour: integer("digest_hour").default(9),
  // HIRING_PLAN.md H10: employers this person applied to may invite them to new vacancies (on by default). Per-company
  // opt-outs live in `invitation_opt_outs`.
  employerInvitations: boolean("employer_invitations").notNull().default(true),
  updatedAt: updatedAt(),
});

// ── Vacancies ───────────────────────────────────────────────────────────────

export const sources = pgTable(
  "sources",
  {
    id: id(),
    kind: text("kind").$type<"telegram_channel" | "hh" | "manual">().notNull(),
    market: text("market").$type<Market>().notNull().default("uz"),
    // Per-source options, e.g. HeadHunter's site and region: { hhHost: "hh.kz", hhArea: "40" }.
    settings: jsonb("settings").$type<{ hhHost?: string; hhArea?: string }>().notNull().default({}),
    // Channel username for Telegram, search key for HH, "manual" for candidate-added vacancies.
    handle: text("handle").notNull(),
    title: text("title"),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    enabled: boolean("enabled").notNull().default(true),
    // Last collected item id (Telegram message id, HH published date).
    cursor: text("cursor"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    lastError: text("last_error"),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    itemsCollected: integer("items_collected").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("sources_kind_handle_idx").on(t.kind, t.handle)],
);

/** A vacancy exactly as collected from one source. */
export const listings = pgTable(
  "listings",
  {
    id: id(),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    url: text("url"),
    rawText: text("raw_text").notNull().default(""),
    imageUrls: text("image_urls")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    collectedAt: timestamp("collected_at", { withTimezone: true }).notNull().defaultNow(),
    // Who added it, for candidate-added listings.
    addedByUserId: uuid("added_by_user_id").references(() => users.id, { onDelete: "set null" }),
    status: text("status").$type<"new" | "extracted" | "not_vacancy" | "failed" | "deferred">().notNull().default("new"),
    processingReason: text("processing_reason"),
    retryAfter: timestamp("retry_after", { withTimezone: true }),
    processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
  },
  (t) => [
    uniqueIndex("listings_source_external_idx").on(t.sourceId, t.externalId),
    index("listings_status_idx").on(t.status),
    index("listings_retry_idx").on(t.retryAfter),
  ],
);

/** Validated results only. Leases prevent simultaneous workers paying for identical content. */
export const extractionCache = pgTable("extraction_cache", {
  key: text("key").primaryKey(),
  result: jsonb("result").$type<Record<string, unknown>>(),
  owner: uuid("owner"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  createdAt: createdAt(),
});

/**
 * `platform` (EMPLOYER_ADMIN_PLAN.md 4.3) is a vacancy posted on the platform by its employer; its value is the
 * posting id. Applying through it (M5) delivers the application to the employer's inbox (`submissions`).
 */
export type ApplyMethod = {
  type: "telegram" | "email" | "phone" | "url" | "form" | "hh" | "platform";
  value: string;
};

export type VacancyFlag = {
  code: string;
  severity: "info" | "warning" | "danger";
};

/** The merged, standard job record. One vacancy can have many listings. */
export const vacancies = pgTable(
  "vacancies",
  {
    id: id(),
    market: text("market").$type<Market>().notNull().default("uz"),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    company: text("company"),
    salaryMin: bigint("salary_min", { mode: "number" }),
    salaryMax: bigint("salary_max", { mode: "number" }),
    salaryCurrency: text("salary_currency").$type<Currency>(),
    salaryPeriod: text("salary_period").$type<SalaryPeriod>(),
    salaryGross: boolean("salary_gross"),
    salaryNegotiable: boolean("salary_negotiable").notNull().default(false),
    salaryText: text("salary_text"),
    city: text("city"),
    locationText: text("location_text"),
    workFormat: text("work_format").$type<WorkFormat>(),
    schedule: text("schedule").$type<Schedule>(),
    experienceYearsMin: real("experience_years_min"),
    requirements: text("requirements")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    responsibilities: text("responsibilities")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    benefits: text("benefits")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    skills: text("skills")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    languagesRequired: text("languages_required")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    applyMethods: jsonb("apply_methods").$type<ApplyMethod[]>().notNull().default([]),
    deadline: timestamp("deadline", { withTimezone: true }),
    postLanguage: text("post_language").$type<"uz_latn" | "uz_cyrl" | "ru" | "en" | "mixed">(),
    description: text("description").notNull().default(""),
    flags: jsonb("flags").$type<VacancyFlag[]>().notNull().default([]),
    scamScore: integer("scam_score").notNull().default(0),
    // Duplicate detection: exact key plus fuzzy text (pg_trgm).
    fingerprint: text("fingerprint").notNull(),
    searchText: text("search_text").notNull(),
    discoveryText: text("discovery_text").notNull().default(""),
    status: text("status").$type<"active" | "expired" | "removed">().notNull().default("active"),
    // How the record was produced: which AI provider/model, or "heuristic".
    extractedBy: text("extracted_by"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    // Set for vacancies an employer posted on the platform (EMPLOYER_ADMIN_PLAN.md 4.2). The posting decides
    // whether candidates can see it; see `employerVacancyLive` in vacancies/visibility.ts.
    companyId: uuid("company_id").references((): AnyPgColumn => companies.id, { onDelete: "set null" }),
    // HIRING_PLAN.md H10: the second language of an employer's vacancy, copied from its posting. Candidates see an entry
    // only while its `contentHash` matches the vacancy's current text (`translationHash`).
    translations: jsonb("translations").$type<VacancyTranslations>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index("vacancies_company_idx").on(t.companyId),
    index("vacancies_fingerprint_idx").on(t.fingerprint),
    index("vacancies_status_seen_idx").on(t.status, t.lastSeenAt),
    index("vacancies_match_scan_idx").on(t.status, t.lastSeenAt, t.id),
    index("vacancies_created_idx").on(t.createdAt),
    index("vacancies_search_trgm_idx").using("gin", sql`${t.searchText} gin_trgm_ops`),
    index("vacancies_discovery_trgm_idx").using("gin", sql`${t.discoveryText} gin_trgm_ops`),
  ],
);

export const vacancyListings = pgTable(
  "vacancy_listings",
  {
    vacancyId: uuid("vacancy_id")
      .notNull()
      .references(() => vacancies.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("vacancy_listings_pk").on(t.vacancyId, t.listingId), index("vacancy_listings_listing_idx").on(t.listingId)],
);

// ── Matching ────────────────────────────────────────────────────────────────

/** A reason, gap or unknown, stored as a code + params so each screen can show it in its own language. */
export type MatchNote = { code: string; params?: Record<string, string | number> };

export const matches = pgTable(
  "matches",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    vacancyId: uuid("vacancy_id")
      .notNull()
      .references(() => vacancies.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
    // Legacy score remains the only numeric scale used by existing alerts and sending thresholds.
    assessment: jsonb("assessment").$type<Assessment | null>(),
    level: text("level").$type<"strong" | "good" | "possible" | "low">().notNull(),
    reasons: jsonb("reasons").$type<MatchNote[]>().notNull().default([]),
    gaps: jsonb("gaps").$type<MatchNote[]>().notNull().default([]),
    unknowns: jsonb("unknowns").$type<MatchNote[]>().notNull().default([]),
    // Set when a deal-breaker removed the job; such matches are never shown.
    excludedBy: jsonb("excluded_by").$type<MatchNote | null>(),
    decision: text("decision").$type<"none" | "apply" | "save" | "skip">().notNull().default("none"),
    skipReason: text("skip_reason"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("matches_user_vacancy_idx").on(t.userId, t.vacancyId),
    index("matches_user_feed_idx").on(t.userId, t.decision, t.score),
    index("matches_user_updated_idx").on(t.userId, t.updatedAt),
    index("matches_created_idx").on(t.createdAt),
  ],
);

/** Durable discovery refresh coordination; results remain in matches while work runs. */
export const catalogueRefreshes = pgTable(
  "catalogue_refreshes",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    requestedVersion: text("requested_version").notNull(),
    completedVersion: text("completed_version"),
    state: text("state").$type<"queued" | "running" | "ready" | "failed">().notNull().default("queued"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    enqueuedAt: timestamp("enqueued_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    leaseToken: uuid("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    processed: integer("processed").notNull().default(0),
    errorCode: text("error_code"),
  },
  (t) => [index("catalogue_refresh_pending_idx").on(t.state, t.requestedAt)],
);

/** Private, reusable discovery URLs; never notification subscriptions. */
export const savedSearches = pgTable(
  "saved_searches",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    filters: jsonb("filters").$type<Record<string, string | number | boolean>>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("saved_searches_user_idx").on(t.userId, t.createdAt)],
);

export const dailyPlanSettings = pgTable("daily_plan_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  budget: integer("budget").notNull().default(15),
  timezone: text("timezone"),
  updatedAt: updatedAt(),
});

export const dailyPlanChoices = pgTable(
  "daily_plan_choices",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actionKey: text("action_key").notNull(),
    revision: text("revision").notNull(),
    choice: text("choice").$type<"snooze" | "dismiss">().notNull(),
    until: timestamp("until", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("daily_plan_choices_user_action_idx").on(t.userId, t.actionKey)],
);

// ── History ─────────────────────────────────────────────────────────────────

/** Append-only history of every action by the candidate, the assistant, or the system. */
export type EventActor = "candidate" | "assistant" | "system" | "admin" | "employer";

export const events = pgTable(
  "events",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    actor: text("actor").$type<EventActor>().notNull(),
    type: text("type").notNull(),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index("events_user_idx").on(t.userId, t.createdAt),
    index("events_type_created_idx").on(t.type, t.createdAt),
    index("events_actor_created_idx").on(t.actor, t.createdAt),
    // H12: a vacancy's activity reads the events of the vacancy and its applicants.
    index("events_entity_idx").on(t.entityType, t.entityId, t.createdAt),
  ],
);

/** AI usage per call, for cost tracking per candidate and per task. */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    // The company an employer-scope call worked for (HIRING_PLAN.md H0); cost per company.
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    task: text("task").notNull(),
    scope: text("scope").notNull().default("candidate"),
    listingId: uuid("listing_id").references(() => listings.id, { onDelete: "set null" }),
    sourceId: uuid("source_id").references(() => sources.id, { onDelete: "set null" }),
    operationId: uuid("operation_id"),
    reason: text("reason"),
    version: text("version"),
    latencyMs: integer("latency_ms"),
    visibleOutputTokens: integer("visible_output_tokens"),
    thinkingTokens: integer("thinking_tokens"),
    cachedInputTokens: integer("cached_input_tokens"),
    usageKnown: boolean("usage_known").notNull().default(false),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    ok: boolean("ok").notNull(),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [
    index("ai_usage_created_idx").on(t.createdAt),
    index("ai_usage_user_created_idx").on(t.userId, t.createdAt),
    index("ai_usage_company_created_idx").on(t.companyId, t.createdAt),
  ],
);

/** Dollar values are integer microdollars to keep reservations exact. */
export const aiBudgetDays = pgTable("ai_budget_days", {
  key: text("key").primaryKey(),
  day: text("day").notNull(),
  scope: text("scope").notNull(),
  reservedMicros: bigint("reserved_micros", { mode: "number" }).notNull().default(0),
  chargedMicros: bigint("charged_micros", { mode: "number" }).notNull().default(0),
});

export const aiReservations = pgTable("ai_reservations", {
  id: id(),
  keys: text("keys").array().notNull(),
  amountMicros: bigint("amount_micros", { mode: "number" }).notNull(),
  chargedMicros: bigint("charged_micros", { mode: "number" }),
  settledAt: timestamp("settled_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** Minimal first-party traffic. Route categories only; never URLs, query strings or IPs. */
export const pageViews = pgTable(
  "page_views",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    page: text("page").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("page_views_created_idx").on(t.createdAt),
    index("page_views_session_idx").on(t.sessionId),
    index("page_views_user_created_idx").on(t.userId, t.createdAt),
  ],
);

export const analyticsMeta = pgTable("analytics_meta", {
  key: text("key").primaryKey(),
  startedAt: createdAt(),
});

/** Metered non-AI services (SMS today; extensible). Money is stored in integer micro-units of `currency`. */
export const usageMeters = pgTable(
  "usage_meters",
  {
    id: id(),
    service: text("service").$type<"sms" | "email">().notNull(),
    units: integer("units").notNull().default(1),
    unitPriceMicros: bigint("unit_price_micros", { mode: "number" }),
    currency: text("currency").$type<"UZS" | "USD">().notNull(),
    ok: boolean("ok").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    meta: jsonb("meta").$type<{ purpose?: string; provider?: string }>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("usage_meters_created_idx").on(t.service, t.createdAt)],
);

export type CostCategory = "hosting" | "database" | "storage" | "domain" | "sms" | "ai" | "email" | "tools" | "marketing" | "other";

export type CostPeriod = "monthly" | "yearly" | "one_time";

/** Owner-entered fixed, subscription and one-off platform costs for unit economics in /admin. */
export const adminCostItems = pgTable(
  "admin_cost_items",
  {
    id: id(),
    name: text("name").notNull(),
    category: text("category").$type<CostCategory>().notNull(),
    amountMicros: bigint("amount_micros", { mode: "number" }).notNull(),
    currency: text("currency").$type<"USD" | "UZS">().notNull(),
    period: text("period").$type<CostPeriod>().notNull(),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on"),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("admin_cost_items_dates_idx").on(t.startsOn, t.endsOn)],
);

/**
 * Failed sign-in attempts, keyed by a hash of the email (also for emails with no account, so throttling
 * does not reveal which accounts exist). Old rows are purged daily.
 */
export const authFailures = pgTable(
  "auth_failures",
  {
    id: id(),
    keyHash: text("key_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("auth_failures_key_idx").on(t.keyHash, t.createdAt)],
);

/**
 * Credentials the service obtains for itself, such as the HeadHunter application token. The value is
 * encrypted with DATA_ENCRYPTION_KEY (AES-256-GCM) and stored base64-encoded.
 */
export const serviceCredentials = pgTable("service_credentials", {
  name: text("name").primaryKey(),
  secret: text("secret").notNull(),
  obtainedAt: timestamp("obtained_at", { withTimezone: true }).notNull().defaultNow(),
});

// ── Applications (M2) ───────────────────────────────────────────────────────

export type ApplicationStatus =
  | "preparing"
  | "prepared"
  // Approved for sending; waits out the undo window (sendAt), then a worker sends it.
  | "approved"
  | "sending"
  | "failed"
  | "submitted"
  | "submission_unconfirmed"
  // Test mode: recorded exactly as it would have been sent, but not sent.
  | "test_recorded"
  // Only when the source reports it (HH.uz).
  | "viewed"
  | "responded"
  | "interview"
  | "offer"
  | "rejected"
  | "no_response"
  | "withdrawn";

// `platform` (EMPLOYER_ADMIN_PLAN.md M5): delivered to the employer's inbox on the platform (a `submissions` row).
export type ApplicationChannel = "platform" | "telegram" | "email" | "phone" | "url" | "form" | "hh";
export type MaterialLanguage = "uz" | "uz_cyrl" | "ru" | "en";

/** A statement in generated materials and the facts that support it. */
export type SourcedText = { text: string; factIds: string[] };

export type CvEntry = {
  factId: string;
  title: string;
  company: string | null;
  period: string | null;
  location?: string | null;
  url?: string | null;
  bullets: SourcedText[];
};

export type ApplicationMaterials = {
  /** Confirmed profile content used to prepare this snapshot; absent on legacy applications. */
  profileRevision?: string;
  /** A separately requested updated CV. The original CV/message and sending evidence stay intact. */
  currentCv?: {
    requestId: string;
    status: "preparing" | "ready" | "failed";
    profileRevision: string;
    requestedAt: string;
    completedAt?: string;
    cv?: ApplicationMaterials["cv"];
    error?: string;
  };
  cv: {
    fullName: string | null;
    headline: string | null;
    contacts: Array<{ type: string; value: string; label?: string }>;
    location?: string | null;
    summary: SourcedText | null;
    experience: CvEntry[];
    education: Array<SourcedText & { title?: string; institution?: string | null; period?: string | null; details?: string[] }>;
    projects?: CvEntry[];
    volunteering?: CvEntry[];
    achievements?: SourcedText[];
    skills: Array<SourcedText & { category?: string }>;
    languages: SourcedText[];
    certificates: SourcedText[];
  };
  message: { subject: string | null; body: string };
  answers: Array<{ question: string; answer: string; answerId: string | null }>;
  /** The employer's screening questions (H9), platform applications only. Nothing is sent while one is unanswered. */
  questions?: MaterialsQuestion[];
  editedByCandidate: boolean;
};

export type MaterialsCheck = {
  removed: Array<{ section: string; text: string; reason: "unknown_source" | "number_not_in_facts" | "skill_not_in_facts" }>;
  checkedAt: string;
};

export type OfferDetails = {
  salary: number | null;
  currency: Currency;
  period: SalaryPeriod;
  gross: boolean | null;
  startDate: string | null;
  deadline: string | null;
  notes: string | null;
};

export type ApplicationEvidence = {
  kind: "candidate_confirmed" | "email_sent" | "api" | "test_mode" | "platform";
  at: string;
  details?: string;
};

export const applications = pgTable(
  "applications",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    vacancyId: uuid("vacancy_id")
      .notNull()
      .references(() => vacancies.id, { onDelete: "cascade" }),
    matchId: uuid("match_id").references(() => matches.id, { onDelete: "set null" }),
    channel: text("channel").$type<ApplicationChannel>().notNull(),
    target: text("target").notNull(),
    status: text("status").$type<ApplicationStatus>().notNull().default("preparing"),
    language: text("language").$type<MaterialLanguage>().notNull(),
    materials: jsonb("materials").$type<ApplicationMaterials | null>(),
    check: jsonb("check").$type<MaterialsCheck | null>(),
    generatedBy: text("generated_by"),
    // How we know it was sent: the candidate confirmed it, or a channel returned proof.
    evidence: jsonb("evidence").$type<ApplicationEvidence | null>(),
    // Who started it: the candidate (Apply) or Autopilot.
    origin: text("origin").$type<"candidate" | "autopilot">().notNull().default("candidate"),
    // When an approved application is sent (the end of the undo window).
    sendAt: timestamp("send_at", { withTimezone: true }),
    // Follow-up (M4): when the assistant asked "any reply?", the draft, and when the candidate sent it.
    checkInAt: timestamp("check_in_at", { withTimezone: true }),
    followUpDraft: jsonb("follow_up_draft").$type<{ subject: string | null; body: string } | null>(),
    followUpSentAt: timestamp("follow_up_sent_at", { withTimezone: true }),
    // Offer details the candidate entered, for comparing offers.
    offer: jsonb("offer").$type<OfferDetails | null>(),
    error: text("error"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // One application per job per candidate (duplicates of a job are merged into one vacancy).
    uniqueIndex("applications_user_vacancy_idx").on(t.userId, t.vacancyId),
    index("applications_user_status_idx").on(t.userId, t.status, t.statusChangedAt),
    index("applications_created_idx").on(t.createdAt),
  ],
);

// ── Assistant levels and Autopilot (M3) ─────────────────────────────────────

/** 0 Suggest · 1 Prepare · 2 Send on approval · 3 Autopilot (PLAN.md → How much the assistant does). */
export type AssistantLevel = 0 | 1 | 2 | 3;

/** Rules for Autopilot. Autopilot itself is switched on per channel by choosing level 3. */
export type AutopilotRules = {
  // Minimum match score (0–100).
  minScore: number;
  // Lowest pay, in the preferences' currency and period; null = the preferences' salary floor.
  salaryMin: number | null;
  // Whether vacancies without a stated salary may be sent automatically.
  allowUnknownSalary: boolean;
};

export const DEFAULT_AUTOPILOT: AutopilotRules = { minScore: 80, salaryMin: null, allowUnknownSalary: false };

/** The candidate's automation settings. A missing row means the defaults. */
export const assistantSettings = pgTable("assistant_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  // Chosen level per channel; channels not listed use the default (Send on approval, capped by the channel).
  levels: jsonb("levels").$type<Partial<Record<ApplicationChannel, AssistantLevel>>>().notNull().default({}),
  autopilot: jsonb("autopilot").$type<AutopilotRules>().notNull().default(DEFAULT_AUTOPILOT),
  // Automatic sends per day across all channels (approved and Autopilot).
  dailyLimit: integer("daily_limit").notNull().default(10),
  // Minutes between approval and sending, during which the candidate can undo.
  undoMinutes: integer("undo_minutes").notNull().default(10),
  // Prepare and record applications without sending them.
  testMode: boolean("test_mode").notNull().default(false),
  // No repeat application to the same employer within this many days.
  repeatEmployerDays: integer("repeat_employer_days").notNull().default(60),
  updatedAt: updatedAt(),
});

/** Health of each automatic sending channel. A failing channel drops back to Prepare for everyone. */
export const channelHealth = pgTable("channel_health", {
  channel: text("channel").$type<ApplicationChannel>().primaryKey(),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  // While set and in the future, automatic sending on this channel is off.
  degradedUntil: timestamp("degraded_until", { withTimezone: true }),
  lastError: text("last_error"),
  lastFailureAt: timestamp("last_failure_at", { withTimezone: true }),
  lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  updatedAt: updatedAt(),
});

// ── Notifications ───────────────────────────────────────────────────────────

/** Everything the assistant told the candidate: the in-app inbox, and a record of delivery to other channels. */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    // Delivery channels that accepted it (telegram, push, email).
    deliveredVia: text("delivered_via")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

// ── Connected accounts ──────────────────────────────────────────────────────

/**
 * The candidate's own accounts the assistant may act through, such as Gmail for sending applications.
 * Tokens are encrypted with DATA_ENCRYPTION_KEY; only the permissions a feature needs are requested.
 */
export const connectedAccounts = pgTable(
  "connected_accounts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"google" | "microsoft">().notNull(),
    accountEmail: text("account_email").notNull(),
    scopes: text("scopes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    refreshToken: text("refresh_token").notNull(),
    accessToken: text("access_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    // needs_reconnect: the provider refused the token (revoked, password changed); the candidate must reconnect.
    status: text("status").$type<"active" | "needs_reconnect">().notNull().default("active"),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("connected_accounts_user_provider_idx").on(t.userId, t.provider)],
);

// ── Interviews (M4) ─────────────────────────────────────────────────────────

export type PracticeFeedback = { score: number; strengths: string[]; improvements: string[]; suggestion: string | null };

export type InterviewPrep = {
  // What the job involves and what the employer says about itself, each point with where it came from.
  brief: { role: string[]; company: string[]; sources: Array<{ label: string; url: string | null }> };
  questions: Array<{
    id: string;
    question: string;
    // Why it is likely (a requirement, a gap, a common question).
    why: string;
    // Points the candidate could make, each backed by confirmed facts.
    outline: SourcedText[];
    practice: Array<{ answer: string; feedback: PracticeFeedback; at: string }>;
  }>;
  language: MaterialLanguage;
  generatedBy: string;
  generatedAt: string;
};

export const interviews = pgTable(
  "interviews",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    applicationId: uuid("application_id").references(() => applications.id, { onDelete: "set null" }),
    vacancyId: uuid("vacancy_id").references(() => vacancies.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    company: text("company"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(60),
    format: text("format").$type<"online" | "in_person" | "phone">().notNull().default("online"),
    location: text("location"),
    meetingUrl: text("meeting_url"),
    contactName: text("contact_name"),
    notes: text("notes"),
    status: text("status").$type<"scheduled" | "done" | "cancelled">().notNull().default("scheduled"),
    outcome: text("outcome").$type<"waiting" | "next_round" | "offer" | "rejected" | null>(),
    prep: jsonb("prep").$type<InterviewPrep | null>(),
    // Reminders already sent: day_before, soon.
    remindersSent: text("reminders_sent")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("interviews_user_idx").on(t.userId, t.startsAt), index("interviews_starts_idx").on(t.status, t.startsAt)],
);

// ── Employers (EMPLOYER_ADMIN_PLAN.md) ─────────────────────────────────────

export type CompanyKind = "company" | "agency" | "individual";
export type CompanySize = "1-10" | "11-50" | "51-200" | "201-1000" | "1000+";
export type CompanyVerification = "unverified" | "pending" | "verified" | "rejected";
/**
 * A member's role (HIRING_PLAN.md H12, D13). Owners and recruiters decide; an interviewer sees only the applicants
 * assigned to them or on their interviews, without contacts, and writes notes and feedback.
 */
export const COMPANY_ROLES = ["owner", "recruiter", "interviewer"] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];
/** A member's Telegram setting (HIRING_PLAN.md H5). The in-app inbox always gets everything. */
export const MEMBER_NOTIFY = ["instant", "brief", "off"] as const;
export type MemberNotify = (typeof MEMBER_NOTIFY)[number];
export const BRIEF_DAYS = ["weekdays", "daily"] as const;
export type BriefDays = (typeof BRIEF_DAYS)[number];
/** The language and script the assistant writes in for a company's team (HIRING_PLAN.md D10). */
export const WORKING_LANGUAGES = ["uz_latn", "uz_cyrl", "ru", "en"] as const;
export type WorkingLanguage = (typeof WORKING_LANGUAGES)[number];
/** Admin overrides of a company's limits (HIRING_PLAN.md H0, D18). A missing key means the configured default. */
export type CompanyLimitOverrides = { livePostings?: number; aiDailyUsd?: number; addedPerDay?: number };

/** A processed company image (HIRING_PLAN.md H11): WebP without metadata. `version` changes with every upload. */
export type CompanyImage = { id: string; storageKey: string; version: string };

/** Why the last post to a company's own channel failed (H11). Shown on the Company page. */
export type CompanyChannelError = "post_failed" | "edit_failed";

/**
 * The company's own Telegram channel (H11, D15): connected by a member who administers it, while the bot is an admin
 * allowed to post. `chatId` is Telegram's numeric id; the @username is kept for display.
 */
export type CompanyChannel = {
  username: string;
  chatId: number;
  title: string | null;
  connectedBy: string;
  connectedAt: string;
  lastError: CompanyChannelError | null;
  lastErrorAt: string | null;
};

/**
 * A hiring organisation. Being an employer is membership of a company, not a user role, so one account can both
 * hire and look for work. The public profile fields are shown to candidates once postings exist (M3).
 */
export const companies = pgTable(
  "companies",
  {
    id: id(),
    name: text("name").notNull(),
    kind: text("kind").$type<CompanyKind>().notNull().default("company"),
    // Optional until verification is requested. `stir` is the 9-digit tax number; not unique on purpose.
    legalName: text("legal_name"),
    stir: text("stir"),
    industry: text("industry"),
    size: text("size").$type<CompanySize | null>(),
    city: text("city"),
    about: text("about"),
    website: text("website"),
    telegram: text("telegram"),
    phone: text("phone"),
    market: text("market").$type<Market>().notNull().default("uz"),
    verification: text("verification").$type<CompanyVerification>().notNull().default("unverified"),
    verificationRequest: jsonb("verification_request").$type<{
      legalName: string;
      stir: string;
      proof: string;
      requestedBy: string;
      requestedAt: string;
    } | null>(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
    reviewReason: text("review_reason"),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspendedReason: text("suspended_reason"),
    workingLanguage: text("working_language").$type<WorkingLanguage>().notNull().default("uz_latn"),
    limits: jsonb("limits").$type<CompanyLimitOverrides>().notNull().default({}),
    // H11: the public page's address (set at verification, changed only by admins), the logo, up to 6 photos, and
    // the company's own Telegram channel.
    slug: text("slug"),
    logo: jsonb("logo").$type<CompanyImage | null>(),
    photos: jsonb("photos").$type<CompanyImage[]>().notNull().default([]),
    telegramChannel: jsonb("telegram_channel").$type<CompanyChannel | null>(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("companies_verification_idx").on(t.verification, t.createdAt),
    index("companies_created_by_idx").on(t.createdBy),
    uniqueIndex("companies_slug_idx").on(t.slug),
  ],
);

export const companyMembers = pgTable(
  "company_members",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<CompanyRole>().notNull(),
    // What this member hears in Telegram (HIRING_PLAN.md H5): every new applicant, only the morning brief, or nothing.
    notify: text("notify").$type<MemberNotify>().notNull().default("instant"),
    // The brief's local hour in `config.TIMEZONE`, "HH:00", and on which days it comes.
    briefTime: text("brief_time").notNull().default("09:00"),
    briefDays: text("brief_days").$type<BriefDays>().notNull().default("weekdays"),
    lastBriefAt: timestamp("last_brief_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("company_members_company_user_idx").on(t.companyId, t.userId), index("company_members_user_idx").on(t.userId)],
);

/** Single-use links that let a colleague join a company. Only a SHA-256 of the code is stored, like one_time_codes. */
export const companyInvites = pgTable(
  "company_invites",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    role: text("role").$type<CompanyRole>().notNull(),
    codeHash: text("code_hash").notNull().unique(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    usedBy: uuid("used_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("company_invites_company_idx").on(t.companyId, t.usedAt)],
);

export type PostingStatus = "draft" | "pending_review" | "published" | "paused" | "closed" | "rejected";
export type PostingClosedReason = "filled" | "cancelled" | "expired" | "other";

/**
 * A collected vacancy as it was when a company claimed it (EMPLOYER_ADMIN_PLAN.md M8): what proved it was theirs,
 * and the columns the claim and later edits change, so an admin's unclaim puts the collected record back exactly.
 * Public vacancy data only; dates as ISO strings.
 */
export type ClaimedFrom = {
  vacancyId: string;
  proof: "telegram" | "phone";
  unclaimedAt?: string;
  vacancy: {
    title: string;
    company: string | null;
    salaryMin: number | null;
    salaryMax: number | null;
    salaryCurrency: Currency | null;
    salaryPeriod: SalaryPeriod | null;
    salaryGross: boolean | null;
    salaryNegotiable: boolean;
    salaryText: string | null;
    city: string | null;
    locationText: string | null;
    workFormat: WorkFormat | null;
    schedule: Schedule | null;
    experienceYearsMin: number | null;
    requirements: string[];
    responsibilities: string[];
    benefits: string[];
    skills: string[];
    languagesRequired: string[];
    applyMethods: ApplyMethod[];
    deadline: string | null;
    postLanguage: "uz_latn" | "uz_cyrl" | "ru" | "en" | "mixed" | null;
    description: string;
    flags: VacancyFlag[];
    scamScore: number;
    fingerprint: string;
    searchText: string;
    discoveryText: string;
    extractedBy: string | null;
    expiresAt: string | null;
  };
};

/** What the employer wrote. Validated by `PostingContentSchema` (modules/employers/posting-content.ts). */
export type PostingContent = {
  title?: string;
  description?: string;
  responsibilities?: string[];
  /**
   * Written by the server on every save as `[...mustHaves, ...niceToHaves]` (HIRING_PLAN.md H2), so the vacancy row,
   * matching and the candidate's job page keep reading one list. Clients never send it.
   */
  requirements?: string[];
  /** What the employer really needs (up to 8). Every applicant's CV is checked against these (H3). */
  mustHaves?: string[];
  /** Good to have (up to 8). */
  niceToHaves?: string[];
  benefits?: string[];
  skills?: string[];
  languagesRequired?: string[];
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: Currency | null;
  salaryPeriod?: SalaryPeriod | null;
  salaryGross?: boolean | null;
  salaryNegotiable?: boolean;
  city?: string | null;
  locationText?: string | null;
  workFormat?: WorkFormat | null;
  schedule?: Schedule | null;
  experienceYearsMin?: number | null;
  // A calendar date, YYYY-MM-DD, at most 60 days ahead.
  deadline?: string | null;
  extraContacts?: Array<{ type: "phone" | "telegram"; value: string }>;
  /** Screening questions (HIRING_PLAN.md H9): up to 3, answered by every platform applicant before sending. */
  questions?: PostingQuestion[];
};

/** A standard question's key: its text comes from `STANDARD_QUESTIONS` (profile/answers.ts) in the reader's language. */
export type StandardQuestionKey =
  "salary_expectation" | "start_date" | "notice_period" | "relocation" | "business_travel" | "work_format" | "portfolio";

/**
 * One screening question (H9). `standard` questions have a `key`; `yes_no` and `text` questions have the employer's
 * own `text` (up to 200 characters). `mustBeYes` only on yes/no questions: it adds a line to the H3 checklist.
 */
export type PostingQuestion = {
  id: string;
  type: "standard" | "yes_no" | "text";
  key?: StandardQuestionKey;
  text?: string;
  mustBeYes?: boolean;
};

/** A question as an application carries it (H9): the text in the candidate's language and their answer. */
export type MaterialsQuestion = {
  id: string;
  type: PostingQuestion["type"];
  key: StandardQuestionKey | null;
  text: string;
  mustBeYes: boolean;
  /** "yes" or "no" for yes/no questions; the candidate's words otherwise; null while unanswered. */
  answer: string | null;
  /** Filled from the candidate's saved answers (profile → answers), not typed for this application. */
  fromSaved: boolean;
};

/** What the employer receives for one question (H9): the question as asked and the answer, in the snapshot. */
export type SnapshotAnswer = Omit<MaterialsQuestion, "fromSaved"> & { answer: string };

/** List fields the writing assistant may propose lines for (HIRING_PLAN.md H2). */
export type SuggestedField = "responsibilities" | "mustHaves" | "niceToHaves";

/** One suggestion of the assistant's check (HIRING_PLAN.md H2 step 4). Rule codes come from code, model codes from one call. */
export type PostingSuggestion = {
  id: string;
  code: string;
  field: string;
  index?: number;
  severity: "important" | "improve";
  /** The model's words, in the company's working language; null for rule codes (the client words them). */
  message: string | null;
  replacement?: string | null;
  /** Rule codes only: values the client puts into its sentence (a phrase, a market figure). */
  params?: Record<string, string | number>;
};

/**
 * The writing assistant's state for a posting (HIRING_PLAN.md H2): lines it proposed that the employer has not kept or
 * removed yet (by text, so edits elsewhere do not move them), what it left out of a draft, and the cached check for
 * one content version. Never shown to candidates.
 */
export type PostingAssist = {
  suggested?: Array<{ field: SuggestedField; text: string }>;
  leftOut?: Array<{ code: "exclusionary"; text: string }>;
  check?: {
    hash: string;
    checkedAt: string;
    /** How the model part went; rules always run. */
    ai: "done" | "unavailable" | "budget_exceeded" | "failed";
    /** Rule suggestions as of `checkedAt` (recomputed on every check). */
    rules: PostingSuggestion[];
    /** The model's suggestions for this content version, reused until the content changes. */
    model: PostingSuggestion[];
    dismissed: string[];
  };
};

/** The languages a vacancy is translated into (HIRING_PLAN.md H10): Uzbek (Latin) and Russian. */
export type TranslationLanguage = "uz_latn" | "ru";

/**
 * One translation of a vacancy's text (H10). `machine` came from the `translate-posting` job; `edited` was saved by the
 * employer, which means checked. `contentHash` is the original's `translationHash` when it was written: a different
 * hash means the original changed since. `replacedEdit`: the original changed after the employer's edit, so the job
 * translated it again and the employer should check it.
 */
export type VacancyTranslation = {
  title: string;
  description: string;
  responsibilities: string[];
  requirements: string[];
  benefits: string[];
  source: "machine" | "edited";
  contentHash: string;
  translatedAt: string;
  replacedEdit?: boolean;
};

export type VacancyTranslations = Partial<Record<TranslationLanguage, VacancyTranslation>>;

export type DiagnosticCode =
  | "few_fit"
  | "pay_below_market"
  | "pay_missing"
  | "low_open_rate"
  | "low_apply_rate"
  | "language_gate"
  | "too_many_must_haves"
  | "slow_answers";

/** One rule-based diagnosis of a live vacancy (H10): a code, the field of the editor to change, and its numbers. */
export type PostingDiagnostic = { code: DiagnosticCode; field: string | null; params: Record<string, string | number> };

/** Diagnoses as of the last daily run (H10), in the plan's order. The vacancy page shows the first two. */
export type PostingDiagnostics = { computedAt: string; items: PostingDiagnostic[] };

/**
 * The employer's editable record of a vacancy (EMPLOYER_ADMIN_PLAN.md 4.2 and M3). Publishing writes a normal
 * `vacancies` row with `companyId` set; drafts never create one.
 */
export const postings = pgTable(
  "postings",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    origin: text("origin").$type<"direct" | "claimed">().notNull().default("direct"),
    status: text("status").$type<PostingStatus>().notNull().default("draft"),
    content: jsonb("content").$type<PostingContent>().notNull().default({}),
    // The pasted original, if the employer started from an existing post.
    sourceText: text("source_text"),
    vacancyId: uuid("vacancy_id").references(() => vacancies.id, { onDelete: "set null" }),
    reviewReason: text("review_reason"),
    closedReason: text("closed_reason").$type<PostingClosedReason | null>(),
    // When it last closed, by the employer, an admin or at expiry (HIRING_PLAN.md H4); cleared when an expired
    // vacancy is extended. Fourteen days later its waiting applicants move to `closed`.
    closedAt: timestamp("closed_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastConfirmedAt: timestamp("last_confirmed_at", { withTimezone: true }),
    expiryNotifiedAt: timestamp("expiry_notified_at", { withTimezone: true }),
    // Telegram message id when the vacancy was posted to the jobs channel (M7).
    channelMessageId: bigint("channel_message_id", { mode: "number" }),
    // H11: the message in the company's own channel, with that channel's id (the channel may be replaced later).
    // `messageId` is 0 while sending and -1 once withdrawn, like `channelMessageId`.
    companyChannelPost: jsonb("company_channel_post").$type<{ chatId: number; messageId: number } | null>(),
    // Set when `origin` is "claimed" (M8): the proof and the collected record before the claim.
    claimedFrom: jsonb("claimed_from").$type<ClaimedFrom>(),
    // The writing assistant's suggestions, left-out notes and cached check (HIRING_PLAN.md H2).
    assist: jsonb("assist").$type<PostingAssist>(),
    // H10: the second language (machine or edited by the employer) and the daily diagnoses of a live vacancy.
    translation: jsonb("translation").$type<VacancyTranslations>(),
    diagnostics: jsonb("diagnostics").$type<PostingDiagnostics>(),
    // H12: who is responsible for the vacancy (the creator by default) and the colleagues who hire for it. Cards,
    // briefs and reminders about it go to them; when none of them still decides in the company, to every owner and
    // recruiter (`postingAudience`).
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    team: uuid("team")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("postings_company_status_idx").on(t.companyId, t.status),
    index("postings_status_created_idx").on(t.status, t.createdAt),
    index("postings_vacancy_idx").on(t.vacancyId),
  ],
);

export type VacancyReportReason = "asks_for_money" | "fake_or_misleading" | "closed" | "duplicate" | "offensive" | "other";

/**
 * A candidate's report about a vacancy (EMPLOYER_ADMIN_PLAN.md M4). One per account and vacancy; reporting again
 * updates it. Admins see reports grouped by vacancy and never learn who reported.
 */
export const vacancyReports = pgTable(
  "vacancy_reports",
  {
    id: id(),
    vacancyId: uuid("vacancy_id")
      .notNull()
      .references(() => vacancies.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reason: text("reason").$type<VacancyReportReason>().notNull(),
    details: text("details"),
    status: text("status").$type<"open" | "resolved">().notNull().default("open"),
    resolution: text("resolution").$type<"removed" | "kept" | null>(),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: createdAt(),
    // Last time the reporter sent or changed it; the daily limit counts these.
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("vacancy_reports_vacancy_user_idx").on(t.vacancyId, t.userId),
    index("vacancy_reports_status_idx").on(t.status, t.vacancyId),
    index("vacancy_reports_user_updated_idx").on(t.userId, t.updatedAt),
  ],
);

/** `closed` (HIRING_PLAN.md H4): the vacancy closed before a decision about this person. Final, and not a rejection. */
export type SubmissionStage =
  "new" | "viewed" | "shortlisted" | "contacted" | "interview" | "offer" | "hired" | "rejected" | "withdrawn" | "closed";
/** H4: `unreachable` is offered in the Not a fit dialog; `vacancy_closed` (hiring cancelled) is set only by closing. */
export type SubmissionRejectionReason =
  "position_filled" | "other_candidate" | "requirements_not_met" | "not_stated" | "unreachable" | "vacancy_closed";

/** What the CV mentions of the vacancy's skills and languages. Never a score (EMPLOYER_ADMIN_PLAN.md 3.3). */
export type Coverage = {
  skills: { mentioned: string[]; notMentioned: string[] };
  languages: { mentioned: string[]; notMentioned: string[] };
};

/** Exactly what the candidate sent, copied at delivery. Later profile edits never change it. */
export type SubmissionSnapshot = {
  fullName: string | null;
  headline: string | null;
  language: MaterialLanguage;
  cv: ApplicationMaterials["cv"];
  /** Null for an applicant the employer added (HIRING_PLAN.md H6): only a CV came with them. */
  message: ApplicationMaterials["message"] | null;
  coverage: Coverage;
  /** Answers to this posting's screening questions (H9). Absent for added applicants and before H9. */
  answers?: SnapshotAnswer[];
};

/** Where an applicant came from (HIRING_PLAN.md H6): applied on the platform, or added by the employer. */
export type SubmissionSource = "platform" | "added";
/** How an added applicant reached the inbox: uploaded on the web, or sent to the bot. */
export type AddedVia = "upload" | "telegram";
/** An added CV's reading (`read-added-cv`): waiting, read into the snapshot, or "couldn't read" (the file stays). */
export type AddedReadStatus = "reading" | "read" | "failed";
/** The original file of an added applicant, stored encrypted (`lib/storage.ts`). Removed with the row and at the purge. */
export type SubmissionDocument = {
  storageKey: string;
  mediaType:
    | "application/pdf"
    | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    | "image/jpeg"
    | "image/png"
    | "image/webp";
  bytes: number;
  status: AddedReadStatus;
};

/** One applicant card sent to one member in Telegram (HIRING_PLAN.md H5). Ids only. */
export type TelegramCard = { userId: string; chatId: number; messageId: number };

/**
 * One applicant in the employer's inbox (EMPLOYER_ADMIN_PLAN.md 4.3, 4.4 and M5). Either an application delivered on
 * the platform (`source = platform`: it has an application and a candidate account) or a CV the employer added from
 * elsewhere (`source = added`, HIRING_PLAN.md H6: neither). A check constraint holds that rule.
 * The snapshot is cleared when the candidate withdraws and purged after the posting closed; a platform row goes with
 * the candidate's account, an added one when the employer deletes it.
 */
export const submissions = pgTable(
  "submissions",
  {
    id: id(),
    applicationId: uuid("application_id")
      .unique()
      .references(() => applications.id, { onDelete: "cascade" }),
    vacancyId: uuid("vacancy_id")
      .notNull()
      .references(() => vacancies.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    postingId: uuid("posting_id").references(() => postings.id, { onDelete: "set null" }),
    // Never returned by an employer endpoint. Null for added applicants: they have no account here.
    candidateUserId: uuid("candidate_user_id").references(() => users.id, { onDelete: "cascade" }),
    source: text("source").$type<SubmissionSource>().notNull().default("platform"),
    // H6: who added the CV and how; the original file. Null for platform applicants.
    addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
    addedVia: text("added_via").$type<AddedVia | null>(),
    document: jsonb("document").$type<SubmissionDocument | null>(),
    // H6: keyed hashes (HMAC with the server key) of the normalized phone, email and Telegram handle, for "seen
    // before" within one company. Cleared with the snapshot.
    contactKeys: text("contact_keys")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    stage: text("stage").$type<SubmissionStage>().notNull().default("new"),
    snapshot: jsonb("snapshot").$type<SubmissionSnapshot | null>(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }).notNull().defaultNow(),
    firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }),
    // The first stage beyond "viewed".
    firstActionAt: timestamp("first_action_at", { withTimezone: true }),
    // When the candidate first heard back (HIRING_PLAN.md D19): contacted, invited, offered, hired or not selected.
    // Viewing or shortlisting is not an answer. Reply time and answer rates use this.
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    rejectionReason: text("rejection_reason").$type<SubmissionRejectionReason | null>(),
    // H12: the member this applicant is assigned to ("Assigned to me"); an interviewer sees only theirs.
    assigneeUserId: uuid("assignee_user_id").references(() => users.id, { onDelete: "set null" }),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    // HIRING_PLAN.md H5: when the members were told about this applicant (once), and the Telegram cards sent, so a
    // card can be edited after a decision or a withdrawal.
    noticeSentAt: timestamp("notice_sent_at", { withTimezone: true }),
    telegramCards: jsonb("telegram_cards").$type<TelegramCard[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("submissions_company_stage_idx").on(t.companyId, t.stage, t.deliveredAt),
    index("submissions_vacancy_idx").on(t.vacancyId, t.deliveredAt),
    index("submissions_posting_idx").on(t.postingId),
    index("submissions_contact_keys_idx").using("gin", t.contactKeys),
    index("submissions_assignee_idx").on(t.companyId, t.assigneeUserId),
    check(
      "submissions_source_check",
      sql`(${t.source} = 'platform' and ${t.applicationId} is not null and ${t.candidateUserId} is not null) or (${t.source} = 'added' and ${t.applicationId} is null and ${t.candidateUserId} is null)`,
    ),
  ],
);

export type ReviewStatus = "pending" | "ready" | "failed" | "waiting_allowance" | "unavailable";
export type ReviewBand = "all" | "most" | "some" | "none" | "no_checklist" | "check";
/** How the assistant answered one checklist line (HIRING_PLAN.md 4.1). */
export type ReviewResult = "meets" | "partly" | "not_shown" | "interview";

/**
 * One line of the must-have checklist, answered (HIRING_PLAN.md H3). The text is the line as the employer wrote it
 * when the review ran, so the page shows what was checked even after the vacancy changes.
 */
export type ReviewItem = {
  /** From the line's text, so editing one line keeps the other lines' ids. */
  id: string;
  kind: "must" | "nice";
  /** Where the line comes from: the employer's lists, or added by code from the experience and languages fields. */
  source: "must_have" | "nice_to_have" | "experience" | "language" | "question";
  text: string;
  /** H9: the screening question a `question` line comes from; decided by rule from the answer, never by the model. */
  questionId?: string;
  /** Automatic lines: the years asked for, or the language. */
  years?: number;
  language?: string;
  result: ReviewResult;
  /** The CV's own words, found by code (`findQuote`). Only for meets and partly. */
  quote: string | null;
  /** The model's short note, in the working language; null when code changed the answer. */
  note: string | null;
  /** Why code changed the model's answer: the quote was not in the CV, or the dated experience is shorter. */
  adjusted?: "no_quote" | "years_short" | "answered_no" | "not_asked";
};

export type ReviewCounts = { mustTotal: number; mustMet: number; mustPartly: number; niceTotal: number; niceMet: number };

/** An employer's own check of one line ("I checked: has it"), kept across re-checks while the line's text is the same. */
export type ReviewOverride = { verdict: "meets" | "not_met"; by: string | null; at: string };

/**
 * The assistant's summary and must-have checklist for one applicant (HIRING_PLAN.md H3, section 4.1). Code, not the
 * model, sets the counts and the band. Removed with the snapshot (withdrawal, retention purge) and with the row.
 * `requirementsHash` is the checklist the stored items answer; while it differs from the vacancy's current checklist,
 * the review is shown as "checked against your earlier must-haves".
 */
export const applicantReviews = pgTable(
  "applicant_reviews",
  {
    submissionId: uuid("submission_id")
      .primaryKey()
      .references(() => submissions.id, { onDelete: "cascade" }),
    requirementsHash: text("requirements_hash").notNull(),
    status: text("status").$type<ReviewStatus>().notNull().default("pending"),
    summary: text("summary"),
    items: jsonb("items").$type<ReviewItem[]>().notNull().default([]),
    counts: jsonb("counts").$type<ReviewCounts | null>(),
    band: text("band").$type<ReviewBand | null>(),
    flags: text("flags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    overrides: jsonb("overrides").$type<Record<string, ReviewOverride>>().notNull().default({}),
    language: text("language").$type<WorkingLanguage | null>(),
    model: text("model"),
    promptVersion: text("prompt_version"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("applicant_reviews_status_idx").on(t.status, t.createdAt)],
);

export type InviteStatus = "proposed" | "accepted" | "declined" | "cancelled" | "expired";
export type InviteDeclineReason = "time" | "not_interested";
/** One time an employer offers (HIRING_PLAN.md H7). An invitation has 1–3, at least 30 minutes apart. */
export type InviteSlot = { startsAt: string; durationMinutes: number };
/**
 * `invite`: a platform applicant answers it. `scheduled` (H7): an interview with someone the employer added, arranged
 * outside the platform; accepted when created, and nobody outside the team hears about it.
 */
export type InviteKind = "invite" | "scheduled";
/** What happened at the interview, from "How did it go?" (H7). `no_show` stays with the company. */
export type InterviewOutcome = "next_round" | "offer" | "not_fit" | "no_show";

/**
 * An employer's interview invitation to one applicant (EMPLOYER_ADMIN_PLAN.md M6). Accepting it creates an ordinary
 * row in `interviews` for the candidate, so the calendar file, brief and reminders work as for one typed by hand.
 * At most one `proposed` invitation per applicant (partial unique index).
 * H7: `startsAt`/`durationMinutes` are the earliest slot while proposed and the chosen slot once accepted.
 */
export const interviewInvites = pgTable(
  "interview_invites",
  {
    id: id(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind").$type<InviteKind>().notNull().default("invite"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(60),
    // H7: the times offered, earliest first; `chosenSlot` is the index the candidate picked.
    slots: jsonb("slots").$type<InviteSlot[]>().notNull().default([]),
    chosenSlot: integer("chosen_slot"),
    format: text("format").$type<"online" | "in_person" | "phone">().notNull(),
    location: text("location"),
    meetingUrl: text("meeting_url"),
    note: text("note"),
    status: text("status").$type<InviteStatus>().notNull().default("proposed"),
    declineReason: text("decline_reason").$type<InviteDeclineReason | null>(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    interviewId: uuid("interview_id").references(() => interviews.id, { onDelete: "set null" }),
    // H7: the employer's reminders already sent (`soon`, `outcome`), each claimed once; and "How did it go?".
    remindersSent: text("reminders_sent")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    outcome: text("outcome").$type<InterviewOutcome | null>(),
    outcomeAt: timestamp("outcome_at", { withTimezone: true }),
    outcomeBy: uuid("outcome_by").references(() => users.id, { onDelete: "set null" }),
    // H12: the members who interview; they get the reminder and the kit, and an interviewer sees this applicant.
    interviewerIds: uuid("interviewer_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("interview_invites_submission_idx").on(t.submissionId, t.createdAt),
    uniqueIndex("interview_invites_one_proposed_idx")
      .on(t.submissionId)
      .where(sql`${t.status} = 'proposed'`),
    index("interview_invites_status_idx").on(t.status, t.startsAt),
  ],
);

/** One question of an interview kit (HIRING_PLAN.md H7). `itemId` is the checklist line it asks about, if any. */
export type KitQuestion = { id: string; text: string; goodAnswer: string | null; itemId: string | null };

/**
 * An interview kit for one applicant (HIRING_PLAN.md H7): the role part (one question per must-have first, cached per
 * posting and checklist) and the person part (from the review's open lines, cached per applicant). Removed with the
 * snapshot, like the review.
 */
export const interviewKits = pgTable(
  "interview_kits",
  {
    submissionId: uuid("submission_id")
      .primaryKey()
      .references(() => submissions.id, { onDelete: "cascade" }),
    postingId: uuid("posting_id").references(() => postings.id, { onDelete: "set null" }),
    checklistHash: text("checklist_hash").notNull(),
    // Which review answers the person part was built from, so a new review builds it again.
    reviewHash: text("review_hash").notNull(),
    language: text("language").$type<WorkingLanguage>().notNull(),
    role: jsonb("role").$type<KitQuestion[]>().notNull(),
    person: jsonb("person").$type<KitQuestion[]>().notNull(),
    roleSource: text("role_source").$type<"ai" | "template">().notNull(),
    personSource: text("person_source").$type<"ai" | "template">().notNull(),
    model: text("model"),
    promptVersion: text("prompt_version"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("interview_kits_posting_idx").on(t.postingId, t.checklistHash, t.language)],
);

export type FeedbackRating = "strong" | "ok" | "weak" | "not_covered";
export type FeedbackOverall = "yes" | "maybe" | "no";

/**
 * One interviewer's feedback on one interview (HIRING_PLAN.md H7, D8): a rating per checklist line, an overall answer
 * and notes. Colleagues' feedback is shown to deciders always and to others only after their own. Removed at
 * withdrawal and at the retention purge.
 */
export const interviewFeedback = pgTable(
  "interview_feedback",
  {
    id: id(),
    inviteId: uuid("invite_id")
      .notNull()
      .references(() => interviewInvites.id, { onDelete: "cascade" }),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ratings: jsonb("ratings").$type<Record<string, FeedbackRating>>().notNull().default({}),
    overall: text("overall").$type<FeedbackOverall>().notNull(),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("interview_feedback_author_idx").on(t.inviteId, t.authorId),
    index("interview_feedback_submission_idx").on(t.submissionId),
  ],
);

/**
 * The team's notes about one applicant (HIRING_PLAN.md H12): a thread, each note up to 2,000 characters, with the
 * members it mentions. Notes are about the person, so they leave with the CV: at withdrawal, at the retention purge and
 * with the row. Never logged, never shown to admins or the candidate. The author stays only as an id.
 */
export const submissionNotes = pgTable(
  "submission_notes",
  {
    id: id(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    mentions: uuid("mentions")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    createdAt: createdAt(),
  },
  (t) => [index("submission_notes_submission_idx").on(t.submissionId, t.createdAt)],
);

export type OfferStatus = "sent" | "accepted" | "discuss" | "declined" | "withdrawn" | "expired";

/**
 * A job offer to one platform applicant (HIRING_PLAN.md H7). At most one open (`sent` or `discuss`) per applicant.
 * Kept with the row; the note is cleared at the retention purge. `answerBy` is a local date (`TIMEZONE`).
 */
export const offers = pgTable(
  "offers",
  {
    id: id(),
    submissionId: uuid("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    currency: text("currency").$type<Currency>().notNull(),
    period: text("period").$type<SalaryPeriod>().notNull(),
    gross: boolean("gross"),
    startDate: date("start_date", { mode: "string" }),
    answerBy: date("answer_by", { mode: "string" }).notNull(),
    note: text("note"),
    status: text("status").$type<OfferStatus>().notNull().default("sent"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("offers_submission_idx").on(t.submissionId, t.createdAt),
    uniqueIndex("offers_one_open_idx")
      .on(t.submissionId)
      .where(sql`${t.status} in ('sent', 'discuss')`),
    index("offers_status_idx").on(t.status, t.answerBy),
  ],
);

/**
 * Unique signed-in opens of an employer's vacancy (HIRING_PLAN.md H1): one row per person, recorded by the candidate's
 * vacancy page on the server. Members of the company and admins are not counted. Removed 90 days after the posting
 * closed, and with the account.
 */
export const vacancyViews = pgTable(
  "vacancy_views",
  {
    vacancyId: uuid("vacancy_id")
      .notNull()
      .references(() => vacancies.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.vacancyId, t.userId] }), index("vacancy_views_vacancy_opened_idx").on(t.vacancyId, t.firstOpenedAt)],
);

/** Opens of an employer vacancy's public link per local day (HIRING_PLAN.md H1). A count, never who. Kept 400 days. */
export const vacancyLinkOpens = pgTable(
  "vacancy_link_opens",
  {
    vacancyId: uuid("vacancy_id")
      .notNull()
      .references(() => vacancies.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.vacancyId, t.day] })],
);

/** One vacancy's numbers for one week of the employer's weekly report (HIRING_PLAN.md H8). Numbers only. */
export type ReportNumbers = {
  // People whose feed suggested the vacancy that week; null below 10, rounded down (principle 7).
  suggestedTo: number | null;
  opened: number;
  applied: number;
  answered: number;
  // Median whole days from applying to hearing back, of those answered that week; null below 5 answered.
  medianAnswerDays: number | null;
  interviews: number;
  offers: number;
  hires: number;
};

export type ReportSuggestion = {
  code: "pay_below_market" | "no_applicants" | "slow_answers";
  postingId: string | null;
  days: number | null;
};

/** What a weekly report stores: ids, dates and numbers, never a name or a text (HIRING_PLAN.md H8). */
export type EmployerReportData = {
  version: 1;
  // The week reported on: [from, to), local Monday 00:00 to the next Monday 00:00. `previous` is the week before.
  from: string;
  to: string;
  vacancies: Array<{ postingId: string; current: ReportNumbers; previous: ReportNumbers }>;
  // The answer rate (share of the last 90 days' platform applicants who heard back) and the median reply time (D19).
  company: { answerRate: number | null; replyDays: number | null };
  suggestions: ReportSuggestion[];
};

/**
 * The employer's weekly report (HIRING_PLAN.md H8): one row per company and week, made on Monday at 10:00 (local) for
 * companies with a live vacancy or one closed in the last 7 days. Numbers only. Removed after 400 days.
 */
export const employerReports = pgTable(
  "employer_reports",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    // The local Monday the reported week starts on (YYYY-MM-DD).
    week: date("week", { mode: "string" }).notNull(),
    data: jsonb("data").$type<EmployerReportData>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("employer_reports_company_week_idx").on(t.companyId, t.week)],
);

/**
 * An employer invited one of its past applicants to a new vacancy (HIRING_PLAN.md H10, D7). One per person and vacancy,
 * at most one per person and company every 14 days. The candidate then applies the normal way. Removed after 400
 * days, and with the account, the company or the posting.
 */
export const vacancyInvitations = pgTable(
  "vacancy_invitations",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    postingId: uuid("posting_id")
      .notNull()
      .references(() => postings.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // The earlier application the invitation was made from; the member who sent it.
    fromSubmissionId: uuid("from_submission_id").references(() => submissions.id, { onDelete: "set null" }),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("vacancy_invitations_posting_user_idx").on(t.postingId, t.userId),
    index("vacancy_invitations_company_user_idx").on(t.companyId, t.userId, t.createdAt),
  ],
);

/** "Don't invite me again (this company)" (H10): the candidate never appears in that company's past applicants. */
export const invitationOptOuts = pgTable(
  "invitation_opt_outs",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.companyId] })],
);

/** Signals the daily `company-signals` job raises for an admin to look at (HIRING_PLAN.md H13). */
export const COMPANY_SIGNAL_CODES = ["harvesting", "ghosting", "risky_edit", "exclusionary_published", "review_mistakes"] as const;
export type CompanySignalCode = (typeof COMPANY_SIGNAL_CODES)[number];

/**
 * One signal about a company (H13): what the daily job found, counts only. `subject` is the posting a vacancy signal is
 * about, or "" for the company itself. A signal not found again is cleared; found again after that, it opens anew.
 * Dismissing keeps it out of the list while it lasts. Nothing happens to the company automatically.
 */
export const companySignals = pgTable(
  "company_signals",
  {
    id: id(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    code: text("code").$type<CompanySignalCode>().notNull(),
    subject: text("subject").notNull().default(""),
    postingId: uuid("posting_id").references(() => postings.id, { onDelete: "cascade" }),
    // Numbers only (counts, shares), never text about a person.
    data: jsonb("data").$type<Record<string, number>>().notNull().default({}),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    clearedAt: timestamp("cleared_at", { withTimezone: true }),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    dismissedBy: uuid("dismissed_by").references(() => users.id, { onDelete: "set null" }),
    // The admin's internal note on dismissing. Admin-only; never in the audit log.
    dismissNote: text("dismiss_note"),
  },
  (t) => [
    uniqueIndex("company_signals_company_code_subject_idx").on(t.companyId, t.code, t.subject),
    index("company_signals_open_idx").on(t.clearedAt, t.dismissedAt, t.lastSeenAt),
  ],
);
