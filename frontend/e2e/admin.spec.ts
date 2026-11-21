import { expect, test, type Page } from "@playwright/test";
import type { User } from "../src/api/types";
import type {
  CompanySignal,
  AdminCompany,
  AdminCompanyDetail,
  AdminVacancy,
  AiReport,
  Analytics,
  AuditReport,
  ChannelsReport,
  CostItem,
  CostsReport,
  DirectoryReport,
  GrowthReport,
  ListingsReport,
  MarketplaceReport,
  ReportGroup,
  SourcesReport,
  SystemReport,
  UserDetailReport,
} from "../src/features/admin/queries";

const owner: User = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "admin@example.com",
  phone: null,
  displayName: "Platform owner",
  avatarUrl: null,
  locale: "en",
  role: "admin",
  paused: false,
  onboardingStep: "cv",
  discoveryReady: false,
  telegram: { linked: false, username: null },
  google: { linked: false },
  hasPassword: true,
  homeWorkspace: "candidate",
  companies: [],
  createdAt: "2026-09-01T00:00:00Z",
};

function report(days = 30): Analytics {
  return {
    costControls: {
      enabled: true,
      mainModel: "gemini-3.8-flash",
      fastModel: "gemini-3.1-flash-lite",
      resetAt: "2026-10-01T00:00:00Z",
      userDailyUsd: 0.5,
      budgets: [
        { scope: "ingestion", limitUsd: 2, chargedUsd: 0.12, reservedUsd: 0.01, remainingUsd: 1.87 },
        { scope: "candidate", limitUsd: 5, chargedUsd: 0.03, reservedUsd: 0, remainingUsd: 4.97 },
      ],
      scopes: [
        { scope: "ingestion", calls: 100, estimatedCostUsd: 0.12, unknownUsage: 1 },
        { scope: "candidate", calls: 5, estimatedCostUsd: 0.03, unknownUsage: 0 },
      ],
      processing: [],
      sources: [{ id: "source1", name: "Test Jobs", posts: 240, extracted: 120, cacheHits: 48, estimatedCostUsd: 0.12 }],
      escalations: 8,
      deferred: 2,
      stale: 39,
      cacheHits: 48,
      avoidedCalls: 90,
    },
    generatedAt: "2026-09-30T08:00:00Z",
    timezone: "Asia/Tashkent",
    from: "2026-08-31T19:00:00Z",
    to: "2026-09-30T08:00:00Z",
    collectionStartedAt: "2026-09-01T00:00:00Z",
    current: {
      users: 184,
      onboarded: 129,
      paused: 8,
      gmailActive: 73,
      gmailReconnect: 2,
      activeVacancies: 842,
      queuedListings: 12,
      failedListings: 3,
      companiesPending: 0,
      postingsPending: 0,
      reportsOpen: 0,
    },
    period: {
      visits: 1286,
      pageViews: 3920,
      activeAccounts: 108,
      registrations: 64,
      cohortComplete: 42,
      applications: 96,
      submitted: 71,
      matches: 540,
      interviews: 12,
    },
    previous: {
      visits: 1100,
      activeAccounts: 95,
      registrations: 58,
      applications: 84,
      submitted: 65,
      estimatedCostUsd: 0.49,
    },
    daily: Array.from({ length: days }, (_, i) => ({
      date: `2026-09-${String(31 - days + i).padStart(2, "0")}`,
      visits: 12 + ((i * 17) % 61),
      pageViews: 60,
      registrations: 1 + (i % 5),
      calls: 20,
      failures: i % 7 === 0 ? 1 : 0,
      inputTokens: 18000 + i * 900,
      outputTokens: 3000 + i * 200,
    })),
    pages: [
      { name: "home", count: 1400 },
      { name: "jobs", count: 1200 },
      { name: "today", count: 800 },
    ],
    applicationStatuses: [
      { name: "submitted", count: 71 },
      { name: "prepared", count: 25 },
    ],
    onboarding: [
      { name: "done", count: 129 },
      { name: "cv", count: 42 },
      { name: "facts", count: 13 },
    ],
    ai: [
      {
        task: "vacancy_extract",
        provider: "gemini",
        model: "gemini-2.5-flash",
        calls: 580,
        failures: 3,
        inputTokens: 890400,
        outputTokens: 129000,
        estimatedCostUsd: 0.58962,
      },
      {
        task: "cv_extract",
        provider: "custom",
        model: "unknown-model",
        calls: 4,
        failures: 0,
        inputTokens: 1400,
        outputTokens: 300,
        estimatedCostUsd: null,
      },
    ],
    estimatedCostUsd: 0.58962,
    unpricedModels: ["unknown-model"],
    channels: [{ channel: "email", failures: 2, degradedUntil: "2026-09-30T10:00:00Z", lastSuccessAt: "2026-09-30T06:00:00Z" }],
  };
}

function buildCostsReport(days: number, items: CostItem[]): CostsReport {
  return {
    window: { days, timezone: "Asia/Tashkent", from: "2026-08-31T19:00:00Z", to: "2026-09-30T08:00:00Z" },
    usdUzsRate: 12850,
    totals: {
      aiUsd: 0.59,
      smsUsd: 0.42,
      fixedUsd: items.reduce((sum, item) => sum + item.usdEquivalent, 0),
      totalUsd: 1.01 + items.reduce((sum, item) => sum + item.usdEquivalent, 0),
      unpricedAiCalls: 4,
      unpricedSmsCount: 0,
    },
    daily: Array.from({ length: Math.min(days, 7) }, (_, i) => ({
      date: `2026-09-${String(24 + i).padStart(2, "0")}`,
      aiUsd: 0.08,
      smsUsd: 0.06,
      fixedUsd: 0.4,
      totalUsd: 0.54,
    })),
    monthToDate: {
      month: "2026-09",
      dayOfMonth: 15,
      daysInMonth: 30,
      aiUsd: 0.59,
      smsUsd: 0.42,
      fixedUsd: 12,
      totalUsd: 13.01,
      projectedMonthEndUsd: 26.02,
    },
    byCategory: [
      { category: "hosting", usd: 12 },
      { category: "ai", usd: 0.59 },
      { category: "sms", usd: 0.42 },
    ],
    unit: {
      activeCandidates: 108,
      registrations: 64,
      applicationsPrepared: 96,
      applicationsSubmitted: 71,
      newVacancies: 500,
      aiCalls: 584,
      ingestionUsd: 0.24,
      candidateUsd: 0.25,
      evaluationUsd: 0.1,
      perActiveCandidate: 0.12,
      perRegistration: 0.2,
      perApplicationPrepared: 0.135,
      perSubmitted: 0.183,
      per1000NewVacancies: 0.48,
      ingestionShare: 0.41,
    },
    budgetHistory: [{ day: "2026-09-30", scope: "ingestion", limitUsd: 2, chargedUsd: 0.12, reservedUsd: 0.01 }],
    budgetHits: { usersAtLimitDays: 1, budgetExceededErrors: 0, deferredByBudget: 2 },
    topCandidates: [
      {
        userId: owner.id,
        displayName: owner.displayName,
        email: owner.email,
        telegramUsername: null,
        calls: 42,
        inputTokens: 55000,
        outputTokens: 10000,
        estimatedCostUsd: 0.25,
      },
    ],
    sms: { sent: 120, failed: 3, pricedUnits: 120, unpricedUnits: 0, configuredPriceUzs: 45, usd: 0.42 },
    storage: {
      databaseBytes: 52428800,
      documentsBytes: 10485760,
      documents: 140,
      tables: [{ name: "vacancies", bytes: 20971520, rows: 842 }],
    },
    unpricedModels: ["unknown-model"],
    costItems: items,
  };
}

function buildAiReport(days: number): AiReport {
  return {
    window: { days, timezone: "Asia/Tashkent", from: "2026-08-31T19:00:00Z", to: "2026-09-30T08:00:00Z" },
    summary: {
      calls: 584,
      failures: 3,
      failureRate: 0.005,
      inputTokens: 891800,
      cachedInputTokens: 120000,
      visibleOutputTokens: 124000,
      thinkingTokens: 5300,
      outputTokens: 129300,
      unknownUsage: 4,
      estimatedCostUsd: 0.58962,
      avgLatencyMs: 640,
      p50LatencyMs: 520,
      p95LatencyMs: 1450,
    },
    byTaskModel: [
      {
        task: "vacancy_extract",
        provider: "gemini",
        model: "gemini-2.5-flash",
        calls: 580,
        failures: 3,
        failureRate: 0.005,
        inputTokens: 890400,
        cachedInputTokens: 120000,
        visibleOutputTokens: 123700,
        thinkingTokens: 5300,
        outputTokens: 129000,
        unknownUsage: 0,
        estimatedCostUsd: 0.58962,
        p50LatencyMs: 510,
        p95LatencyMs: 1420,
        maxLatencyMs: 2890,
      },
      {
        task: "cv_extract",
        provider: "custom",
        model: "unknown-model",
        calls: 4,
        failures: 0,
        failureRate: 0,
        inputTokens: 1400,
        cachedInputTokens: 0,
        visibleOutputTokens: 300,
        thinkingTokens: 0,
        outputTokens: 300,
        unknownUsage: 4,
        estimatedCostUsd: null,
        p50LatencyMs: 700,
        p95LatencyMs: 900,
        maxLatencyMs: 900,
      },
    ],
    dailyCost: [
      { date: "2026-09-29", ingestionUsd: 0.14, candidateUsd: 0.12, evaluationUsd: 0.04, totalUsd: 0.3, calls: 290, failures: 1 },
      { date: "2026-09-30", ingestionUsd: 0.1, candidateUsd: 0.13, evaluationUsd: 0.06, totalUsd: 0.29, calls: 294, failures: 2 },
    ],
    errorKinds: [{ kind: "rate_limited", count: 3 }],
    reasons: [{ reason: "unstructured_fallback", calls: 120, failures: 1, estimatedCostUsd: 0.18 }],
    versions: [{ version: "v2", task: "vacancy_extract", calls: 580, failures: 3 }],
    unpricedModels: ["unknown-model"],
    employerReviews: {
      calls: 12,
      failures: 1,
      estimatedCostUsd: 0.02,
      reviews: 11,
      flagged: 1,
      waitingAllowance: 0,
      reported: 1,
      reportedPer100: 9.1,
    },
    employer: {
      byTask: [{ task: "employer_applicant_review", calls: 3, failures: 0, estimatedCostUsd: 0.004 }],
      byCompany: [
        { companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Oila Market", calls: 3, failures: 0, estimatedCostUsd: 0.004 },
      ],
      drafts: { made: 2, kept: 1, discarded: 1, open: 0 },
    },
  };
}

function buildGrowthReport(days: number): GrowthReport {
  return {
    window: { days, timezone: "Asia/Tashkent", from: "2026-08-31T19:00:00Z", to: "2026-09-30T08:00:00Z" },
    collectionStartedAt: "2026-09-01T00:00:00Z",
    funnel: [
      { step: "registered", count: 64 },
      { step: "uploaded_cv", count: 52 },
      { step: "onboarding_done", count: 42 },
      { step: "application_submitted", count: 18 },
    ],
    signupMethods: [
      { name: "email", count: 40 },
      { name: "telegram", count: 24 },
    ],
    loginMethods: [
      { name: "email", count: 50 },
      { name: "google", count: 14 },
    ],
    activeSeries: [
      { date: "2026-09-29", dau: 44, wau: 89, mau: 120 },
      { date: "2026-09-30", dau: 48, wau: 92, mau: 124 },
    ],
    stickiness: 0.387,
    retention: [{ cohortWeek: "2026-09-07", size: 22, weeks: [100, 64, 45] }],
    locales: [
      { name: "uz", count: 90 },
      { name: "ru", count: 60 },
      { name: "en", count: 34 },
    ],
    readiness: { total: 184, onboarded: 129, discoveryReady: 112, paused: 8 },
    devices: {
      sessions: 410,
      os: [{ name: "Android", count: 220 }],
      browser: [{ name: "Chrome", count: 260 }],
      methods: [{ name: "email", count: 300 }],
      miniAppShare: 0.25,
    },
    heatmap: Array.from({ length: 7 }, () => Array.from({ length: 24 }, (_, h) => (h >= 9 && h <= 18 ? 14 : 2))),
    entryPages: [
      { name: "home", count: 500 },
      { name: "jobs", count: 310 },
    ],
    visit: { sessions: 1286, bounceRate: 0.28, pagesPerVisit: 3.1, medianDurationSec: 185, signedInShare: 0.62 },
    featureEvents: [{ name: "match.save", count: 210 }],
  };
}

function buildMarketplaceReport(days: number): MarketplaceReport {
  return {
    window: { days, timezone: "Asia/Tashkent", from: "2026-08-31T19:00:00Z", to: "2026-09-30T08:00:00Z" },
    vacancies: {
      newDaily: [
        { date: "2026-09-29", hh: 12, telegram: 18, manual: 2, total: 32 },
        { date: "2026-09-30", hh: 15, telegram: 20, manual: 1, total: 36 },
      ],
      activeByMarket: [
        { name: "uz", count: 780 },
        { name: "kz", count: 62 },
      ],
      activeByStatus: [{ name: "active", count: 842 }],
      topCities: [{ name: "Tashkent", count: 690 }],
      workFormats: [{ name: "hybrid", count: 340 }],
      schedules: [{ name: "full_time", count: 710 }],
      salaryDisclosedPct: 0.58,
      currencies: [
        { name: "USD", count: 290 },
        { name: "UZS", count: 200 },
      ],
      languages: [
        { name: "ru", count: 440 },
        { name: "uz", count: 280 },
      ],
      extractedBy: [{ name: "gemini:gemini-3.8-flash", count: 790 }],
      scamFlagged: 4,
      expiredInPeriod: 31,
      merged: 19,
    },
    pipeline: {
      statuses: [
        { name: "extracted", count: 410 },
        { name: "failed", count: 3 },
      ],
      reasons: [{ name: "budget_exceeded", count: 2 }],
    },
    matches: {
      total: 540,
      levels: [{ name: "strong", count: 140 }],
      decisions: [{ name: "save", count: 95 }],
      skipReasons: [{ name: "salary", count: 28 }],
      alertsSent: 185,
    },
    applications: {
      total: 96,
      byChannel: [{ channel: "email", status: "submitted", count: 61 }],
      origin: [{ name: "autopilot", count: 74 }],
      failed: 2,
      unconfirmed: 4,
      medianHoursToSubmit: 1.5,
      outcomes: [{ name: "interview", count: 12 }],
    },
    interviews: {
      total: 12,
      statuses: [{ name: "scheduled", count: 8 }],
      outcomes: [{ name: "pending", count: 8 }],
      formats: [{ name: "online", count: 9 }],
    },
    offers: 3,
  };
}

function buildSystemReport(): SystemReport {
  return {
    generatedAt: "2026-09-30T08:00:00Z",
    runtime: {
      version: "0.1.0",
      deploymentId: "dep-local",
      node: "v22.0.0",
      uptimeSec: 86400,
      rssBytes: 188743680,
      heapUsedBytes: 94371840,
      roles: ["api", "worker"],
      workerIdleMinutes: 12,
    },
    config: {
      aiProvider: "gemini",
      aiEnabled: true,
      activeAiProvider: "gemini",
      mainModel: "gemini-3.8-flash",
      fastModel: "gemini-3.1-flash-lite",
      budgetEnforced: true,
      smsProvider: "eskiz",
      smsPriced: true,
      gmailConfigured: true,
      hhConfigured: true,
      telegramMode: "webhook",
      metricsEnabled: true,
      assessmentMode: "shadow",
      timezone: "Asia/Tashkent",
    },
    database: { bytes: 52428800, version: "PostgreSQL 16", connections: { total: 10, active: 2 } },
    queue: [{ queue: "collect-due-sources", created: 4, retry: 1, active: 2, failed24h: 1, oldestWaitingSec: 25 }],
    catalogue: [{ state: "ready", count: 112 }],
    httpSince: "2026-09-29T08:00:00Z",
    http: [{ route: "GET /api/v1/jobs", count: 1420, errors4xx: 4, errors5xx: 0, p50Ms: 18, p95Ms: 64 }],
    security: { authFailures24h: 2, loginFailed24h: 1, activeSessions: 48, newSessions24h: 19, smsSent24h: 14 },
  };
}

function buildAuditReport(): AuditReport {
  return {
    items: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        at: "2026-09-30T07:50:00Z",
        adminName: "Platform owner",
        type: "admin.source_added",
        entityType: "source",
        entityId: "66666666-6666-4666-8666-666666666666",
        details: { handle: "@design_jobs", market: "uz" },
      },
    ],
    total: 1,
    page: 1,
    pageSize: 25,
  };
}

function buildUserDetail(): UserDetailReport {
  return {
    account: {
      id: owner.id,
      displayName: owner.displayName,
      email: owner.email,
      telegramUsername: null,
      phoneMasked: "+998 90 *** ** 67",
      status: "active",
      suspendedReason: null,
      locale: "en",
      role: "admin",
      onboardingStep: "done",
      discoveryReady: true,
      paused: false,
      createdAt: owner.createdAt,
      updatedAt: "2026-09-30T08:00:00Z",
      lastSeenAt: "2026-09-30T08:00:00Z",
      methods: { password: true, telegram: false, google: false, phone: true },
    },
    sessions: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        device: "Chrome · Windows",
        method: "password",
        createdAt: "2026-09-29T08:00:00Z",
        lastUsedAt: "2026-09-30T08:00:00Z",
        expiresAt: "2026-10-30T08:00:00Z",
      },
    ],
    connections: [
      {
        provider: "gmail",
        accountEmail: "admin@example.com",
        status: "active",
        scopesCount: 2,
        connectedAt: "2026-09-10T08:00:00Z",
        lastUsedAt: "2026-09-30T07:00:00Z",
      },
    ],
    preferences: {
      targetRoles: ["Frontend Engineer"],
      locations: ["Tashkent"],
      salaryMin: 2000,
      salaryCurrency: "USD",
      salaryPeriod: "monthly",
      workFormats: ["hybrid"],
      instantAlerts: true,
      digestHour: 9,
    },
    profile: {
      factsByKindStatus: [{ kind: "skill", status: "confirmed", count: 8 }],
      documents: { total: 1, processed: 1, failed: 0, uploaded: 0, processing: 0, bytes: 184320 },
      answersCount: 3,
    },
    matches: { total: 5, byDecision: [{ name: "saved", count: 3 }], byLevel: [{ name: "strong", count: 2 }] },
    applications: { total: 2, byStatus: [{ name: "submitted", count: 2 }], byChannel: [{ name: "email", count: 2 }] },
    interviews: { total: 1, byStatus: [{ name: "scheduled", count: 1 }], byOutcome: [{ name: "pending", count: 1 }] },
    ai: {
      lifetime: { calls: 42, failures: 0, inputTokens: 55000, outputTokens: 10000, estimatedCostUsd: 0.25 },
      last30d: { calls: 42, failures: 0, inputTokens: 55000, outputTokens: 10000, estimatedCostUsd: 0.25 },
      byTask: [{ task: "cv_extract", calls: 2, failures: 0, inputTokens: 8000, outputTokens: 1500, estimatedCostUsd: 0.05 }],
      budgetToday: { day: "2026-09-30", chargedUsd: 0.05, reservedUsd: 0, limitUsd: 0.5 },
    },
    pageViews90d: [{ name: "jobs", count: 34 }],
    recentEvents: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        type: "auth.login",
        actor: "user",
        entityType: "session",
        at: "2026-09-30T08:00:00Z",
      },
    ],
  };
}

async function setup(page: Page, role: "admin" | "candidate" = "admin") {
  const costItems: CostItem[] = [
    {
      id: "77777777-7777-4777-8777-777777777777",
      name: "Primary Postgres",
      category: "database",
      amount: 12,
      currency: "USD",
      usdEquivalent: 12,
      period: "monthly",
      startsOn: "2026-09-01",
      endsOn: null,
      notes: "Managed database",
      createdAt: "2026-09-01T00:00:00Z",
      updatedAt: "2026-09-01T00:00:00Z",
    },
  ];
  let channelFailures = 2;
  let listingItems: ListingsReport["items"] = [
    {
      id: "44444444-4444-4444-8444-444444444444",
      url: null,
      status: "failed",
      error: "parse_timeout",
      attempts: 2,
      processingReason: null,
      retryAfter: null,
      collectedAt: "2026-09-30T07:30:00Z",
      source: "@design_jobs",
      preview: "Senior UI Designer in Tashkent",
    },
  ];
  const sources: SourcesReport["items"] = [
    {
      id: owner.id,
      kind: "telegram_channel",
      market: "uz",
      handle: "@design_jobs",
      title: "Design jobs",
      tags: [],
      enabled: true,
      lastCheckedAt: "2026-09-30T07:55:00Z",
      lastSuccessAt: "2026-09-30T07:00:00Z",
      lastError: null,
      consecutiveFailures: 2,
      itemsCollected: 460,
    },
  ];

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ json: { user: { ...owner, role, onboardingStep: role === "admin" ? "cv" : "done" } } }),
  );
  // The admin second step (SecondStepGate) is set up and entered for this session.
  await page.route("**/api/v1/auth/second-step", (route) =>
    route.fulfill({ json: { required: role === "admin", enabled: true, verified: true, recentSignIn: true } }),
  );
  await page.route("**/api/v1/admin/analytics?*", (route) =>
    route.fulfill({ json: report(Number(new URL(route.request().url()).searchParams.get("days")) || 30) }),
  );
  await page.route("**/api/v1/admin/costs?*", (route) =>
    route.fulfill({ json: buildCostsReport(Number(new URL(route.request().url()).searchParams.get("days")) || 30, costItems) }),
  );
  await page.route("**/api/v1/admin/cost-items", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as {
        name: string;
        category: CostItem["category"];
        amount: number;
        currency: CostItem["currency"];
        period: CostItem["period"];
        startsOn: string;
        endsOn?: string | null;
        notes?: string | null;
      };
      const item: CostItem = {
        id: "88888888-8888-4888-8888-888888888888",
        name: body.name,
        category: body.category,
        amount: body.amount,
        currency: body.currency,
        usdEquivalent: body.currency === "UZS" ? body.amount / 12850 : body.amount,
        period: body.period,
        startsOn: body.startsOn,
        endsOn: body.endsOn ?? null,
        notes: body.notes ?? null,
        createdAt: "2026-09-30T08:00:00Z",
        updatedAt: "2026-09-30T08:00:00Z",
      };
      costItems.unshift(item);
      return route.fulfill({ status: 201, json: { item } });
    }
    return route.fulfill({ json: { items: costItems } });
  });
  await page.route("**/api/v1/admin/ai?*", (route) =>
    route.fulfill({ json: buildAiReport(Number(new URL(route.request().url()).searchParams.get("days")) || 30) }),
  );
  await page.route("**/api/v1/admin/growth?*", (route) =>
    route.fulfill({ json: buildGrowthReport(Number(new URL(route.request().url()).searchParams.get("days")) || 30) }),
  );
  await page.route("**/api/v1/admin/marketplace?*", (route) =>
    route.fulfill({ json: buildMarketplaceReport(Number(new URL(route.request().url()).searchParams.get("days")) || 30) }),
  );
  await page.route("**/api/v1/admin/system", (route) => route.fulfill({ json: buildSystemReport() }));
  await page.route("**/api/v1/admin/audit?*", (route) => route.fulfill({ json: buildAuditReport() }));
  await page.route("**/api/v1/admin/directory?*", (route) => {
    const query = new URL(route.request().url()).searchParams.get("q");
    const payload: DirectoryReport = {
      items: query
        ? []
        : [
            {
              id: owner.id,
              email: owner.email,
              displayName: owner.displayName,
              telegramUsername: null,
              locale: "en",
              role: "admin",
              onboardingStep: "cv",
              paused: false,
              createdAt: owner.createdAt,
              lastSeenAt: "2026-09-30T08:00:00Z",
              tokens: 65000,
              costUsd: 0.25,
              applications: 2,
              matches: 5,
              methods: { email: true, telegram: false, google: false, phone: false },
            },
          ],
      total: query ? 0 : 1,
      page: 1,
      pageSize: 25,
    };
    return route.fulfill({ json: payload });
  });
  await page.route("**/api/v1/admin/users/*/detail", (route) => route.fulfill({ json: buildUserDetail() }));
  await page.route("**/api/v1/admin/sources", (route) => route.fulfill({ json: { items: sources } }));
  await page.route("**/api/v1/admin/listings?*", (route) => route.fulfill({ json: { items: listingItems } }));
  await page.route("**/api/v1/admin/listings/*/retry", (route) => {
    listingItems = [];
    return route.fulfill({ json: { listing: { id: "44444444-4444-4444-8444-444444444444", status: "new" } } });
  });
  await page.route("**/api/v1/admin/channels", (route) => {
    const payload: ChannelsReport = {
      items: [
        {
          channel: "email",
          consecutiveFailures: channelFailures,
          degradedUntil: channelFailures ? "2026-09-30T10:00:00Z" : null,
          lastError: channelFailures ? "smtp_timeout" : null,
          lastFailureAt: channelFailures ? "2026-09-30T07:45:00Z" : null,
          lastSuccessAt: "2026-09-30T06:00:00Z",
        },
      ],
    };
    return route.fulfill({ json: payload });
  });
  await page.route("**/api/v1/admin/channels/*/reset", (route) => {
    channelFailures = 0;
    return route.fulfill({ json: { channel: "email", consecutiveFailures: 0, degradedUntil: null } });
  });
}

test("admin overview, costs, traffic and AI usage fit desktop and mobile", async ({ page }, testInfo) => {
  await setup(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Platform overview" })).toBeVisible();
  await expect(page.getByText("1,286", { exact: true })).toBeVisible();
  await expect(page.getByText(/Cost excludes unpriced models/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Needs attention" })).toBeVisible();

  await page.getByLabel("Reporting period").selectOption("7");
  await expect(page).toHaveURL(/days=7/);
  await expect.poll(() => page.locator("svg[role=img] rect").count()).toBe(14);
  await page.locator("summary").filter({ hasText: "View daily data" }).click();
  await expect(page.getByRole("table", { name: "View daily data" })).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export daily CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^admin-daily-.*\.csv$/);
  await page.screenshot({ path: testInfo.outputPath("admin-overview.png"), fullPage: true });

  await page.getByRole("button", { name: "Costs", exact: true }).click();
  await expect(page).toHaveURL(/tab=costs/);
  await expect(page.getByRole("heading", { name: "Unit economics & total platform spend" })).toBeVisible();
  await page.getByRole("button", { name: "Add cost item" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Item name").fill("Railway worker");
  await dialog.getByLabel("Amount").fill("35");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Cost item saved.")).toBeVisible();
  await expect(page.getByText("Railway worker")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("button", { name: "Traffic", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Where people go" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hourly traffic heatmap" })).toBeVisible();
  // The visits chart is on Overview only.
  await expect(page.locator("summary").filter({ hasText: "View daily data" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("button", { name: "AI usage", exact: true }).click();
  await expect(page.getByRole("table", { name: "Usage by task and model" })).toContainText("unknown-model");
  await expect(page.getByRole("table", { name: "Spending controls", exact: true })).toContainText("Shared catalogue");
  await expect(page.getByText(/Routine extraction:/)).toContainText("gemini-3.1-flash-lite");
  // Budget history lives with the spending controls now, not on Costs.
  await page.locator("summary").filter({ hasText: "AI budget utilization history" }).click();
  await expect(page.getByRole("table", { name: "AI budget utilization history" })).toBeVisible();
  const budgetCsv = page.waitForEvent("download");
  await page.locator("details").filter({ hasText: "AI budget utilization history" }).getByRole("button", { name: "Export CSV" }).click();
  expect((await budgetCsv).suggestedFilename()).toMatch(/^admin-ai-budgets-\d+d\.csv$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("admin-cost-controls.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("admin growth, marketplace, directory drawer, operations and system audit fit desktop and mobile", async ({ page }, testInfo) => {
  await setup(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/admin?tab=growth&days=7");
  await expect(page.getByRole("heading", { name: "Conversion, retention & audience" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Period registration cohort funnel" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("button", { name: "Marketplace", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Vacancy supply & hiring pipeline" })).toBeVisible();
  await expect(page.getByText("Deferred: daily AI budget")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("button", { name: "People", exact: true }).click();
  await expect(page.getByRole("table", { name: "People" })).toContainText("admin@example.com");
  await page.getByRole("button", { name: "Platform owner", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText("+998 90 *** ** 67");
  await expect(drawer).toContainText("Inspecting this account detail is recorded in the admin audit log.");
  await page.keyboard.press("Escape");
  await page.getByRole("searchbox").fill("missing");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No accounts found" })).toBeVisible();

  await page.getByRole("button", { name: "Operations", exact: true }).click();
  await expect(page.getByRole("table", { name: "Job sources" })).toContainText("Needs attention");
  await page.getByRole("button", { name: "Retry now" }).first().click();
  await expect(page.getByText("Listing re-queued for extraction.")).toBeVisible();
  await page.getByRole("button", { name: "Reset circuit breaker" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset circuit breaker" }).click();
  await expect(page.getByText("Channel reset to healthy.")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("admin-operations.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.getByRole("button", { name: "System", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Runtime, database & audit trail" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Admin audit log" })).toContainText("Job source added");
  // Storage moved here from Costs.
  await expect(page.getByRole("table", { name: "Database & file storage footprint" })).toContainText("vacancies");

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test("admin URL search params restore tab and reporting window", async ({ page }) => {
  await setup(page);
  await page.goto("/admin?tab=costs&days=7");
  await expect(page.getByRole("heading", { name: "Unit economics & total platform spend" })).toBeVisible();
  await expect(page.getByLabel("Reporting period")).toHaveValue("7");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("candidates cannot open the admin interface", async ({ page }) => {
  await setup(page, "candidate");
  let reports = 0;
  page.on("request", (request) => {
    if (request.url().includes("/admin/analytics")) reports++;
  });
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/today$/);
  expect(reports).toBe(0);
});

test("admin API errors show a retry state rather than empty statistics", async ({ page }) => {
  await setup(page);
  await page.route("**/api/v1/admin/analytics?*", (route) =>
    route.fulfill({ status: 403, json: { error: { code: "forbidden", message: "Admin required" } } }),
  );
  await page.goto("/admin");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: /Try again|Retry/ })).toBeVisible();
  await expect(page.getByText("1,286", { exact: true })).toHaveCount(0);
});

function companyRow(id: string, name: string, extra: Partial<AdminCompany> = {}): AdminCompany {
  return {
    id,
    name,
    kind: "company",
    city: "Toshkent",
    verification: "pending",
    suspended: false,
    membersCount: 2,
    addedApplicants: 0,
    livePostings: 0,
    createdAt: "2026-09-20T08:00:00Z",
    duplicateStir: false,
    health: {
      answerRate: null,
      medianDaysToAnswer: null,
      waitingOver7d: 0,
      cvDownloads30d: 0,
      exports30d: 0,
      added30d: 0,
      reports30d: 0,
      aiUsd30d: 0,
      lastActiveAt: null,
    },
    request: {
      legalName: `${name} MChJ`,
      stir: "301234567",
      proof: "Call the office number on our website and ask for HR.",
      requestedAt: "2026-09-29T08:00:00Z",
    },
    ...extra,
  };
}

/** Stateful fake of the Employers API: decisions and suspension change what the next request returns. */
async function setupEmployers(page: Page) {
  const companies = [
    companyRow("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Oila Market", { duplicateStir: true }),
    companyRow("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "Qurilish Servis Toshkent Xususiy Korxonasi", { kind: "agency" }),
  ];
  const posts: Array<{ url: string; body: unknown }> = [];
  const pending = () => companies.filter((c) => c.verification === "pending" && !c.suspended).length;
  await page.route("**/api/v1/admin/analytics?*", (route) => {
    const data = report(30);
    return route.fulfill({ json: { ...data, current: { ...data.current, companiesPending: pending() } } });
  });
  // The at-a-glance numbers (M7); left to the real API it answers 401 and signs the page out.
  await page.route("**/api/v1/admin/employers/summary?*", (route) =>
    route.fulfill({
      json: {
        days: Number(new URL(route.request().url()).searchParams.get("days")) || 30,
        companies: { unverified: 0, pending: pending(), verified: 0, rejected: 0, suspended: 0 },
        liveDirectPostings: 0,
        platformApplications: 0,
        answeredWithin7d: null,
        medianDaysToFirstAction: null,
      },
    }),
  );
  await page.route("**/api/v1/admin/companies?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const items = companies.filter(
      (c) =>
        (!params.get("verification") || c.verification === params.get("verification")) &&
        (!params.get("suspended") || String(c.suspended) === params.get("suspended")),
    );
    return route.fulfill({ json: { items, total: items.length, page: 1, pageSize: 25 } });
  });
  await page.route(/\/api\/v1\/admin\/companies\/[0-9a-f-]+(\/(verification|suspension))?$/, (route) => {
    const url = new URL(route.request().url());
    const [, , , , , id, action] = url.pathname.split("/");
    const company = companies.find((c) => c.id === id)!;
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { decision?: AdminCompany["verification"]; suspended?: boolean };
      posts.push({ url: url.pathname, body });
      if (action === "verification") company.verification = body.decision!;
      if (action === "suspension") company.suspended = body.suspended!;
      return route.fulfill({ json: { company } });
    }
    const detail: AdminCompanyDetail = {
      company: {
        ...company,
        legalName: company.request?.legalName ?? null,
        stir: company.request?.stir ?? null,
        slug: null,
        images: { logo: null, photos: [] },
        industry: "Retail",
        size: "11-50",
        about: "Groceries in Chilonzor.",
        website: "https://oila.example.uz",
        telegram: "@oila_hr",
        phone: "+998901234567",
        market: "uz",
        verifiedAt: company.verification === "verified" ? "2026-09-30T08:00:00Z" : null,
        verifiedByName: company.verification === "verified" ? "Platform owner" : null,
        reviewReason: null,
        suspendedAt: company.suspended ? "2026-09-30T08:00:00Z" : null,
        suspendedReason: company.suspended ? "fraud" : null,
      },
      members: [
        {
          userId: owner.id,
          displayName: "Dilnoza Karimova",
          role: "owner",
          phoneMasked: "+998 ** *** 45 67",
          telegramUsername: "dilnoza",
          joinedAt: "2026-09-20T08:00:00Z",
        },
      ],
      postings: {},
      submissions: {},
      claims: [],
      history: [
        {
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          at: "2026-09-29T08:00:00Z",
          actor: "employer",
          actorName: "Dilnoza Karimova",
          type: "company.verification_requested",
          details: { verification: "pending" },
          note: null,
        },
      ],
    };
    return route.fulfill({ json: detail });
  });
  // H13: signals, the verification helper and limits.
  const signals: CompanySignal[] = [
    {
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      code: "ghosting",
      company: { id: companies[1]!.id, name: companies[1]!.name, suspended: false },
      posting: null,
      data: { waiting: 24 },
      firstSeenAt: "2026-09-29T01:00:00Z",
      lastSeenAt: "2026-09-30T01:00:00Z",
      dismissedAt: null,
      dismissedByName: null,
      dismissNote: null,
    },
  ];
  await page.route("**/api/v1/admin/signals?*", (route) => {
    const status = new URL(route.request().url()).searchParams.get("status") ?? "open";
    const items = signals.filter((s) => (status === "open" ? !s.dismissedAt : !!s.dismissedAt));
    return route.fulfill({ json: { items, total: items.length } });
  });
  await page.route(/\/api\/v1\/admin\/signals\/[0-9a-f-]+\/dismiss$/, (route) => {
    const url = new URL(route.request().url());
    const body = route.request().postDataJSON() as { note: string };
    posts.push({ url: url.pathname, body });
    const signal = signals.find((s) => url.pathname.includes(s.id))!;
    Object.assign(signal, { dismissedAt: "2026-09-30T09:00:00Z", dismissedByName: "Platform owner", dismissNote: body.note });
    return route.fulfill({ json: { dismissed: true } });
  });
  await page.route(/\/api\/v1\/admin\/companies\/[0-9a-f-]+\/verification-help$/, (route) =>
    route.fulfill({
      json: {
        stir: { value: "301234567", valid: true },
        website: "https://oila.example.uz",
        telegram: "@oila_hr",
        comparisons: [
          { name: "legal", against: "website", score: 0.4, level: "differs" },
          { name: "brand", against: "telegram", score: 0.9, level: "match" },
        ],
        registryUrl: "https://registry.example.uz/find?tin=301234567",
      },
    }),
  );
  await page.route(/\/api\/v1\/admin\/companies\/[0-9a-f-]+\/verification-check$/, (route) => {
    posts.push({ url: new URL(route.request().url()).pathname, body: null });
    return route.fulfill({
      json: { outcome: "done", check: { consistency: "unclear", note: "The website names another shop; I would ask the owner." } },
    });
  });
  const limits = {
    effective: { livePostings: 20, aiDailyUsd: 1, addedPerDay: 50 },
    defaults: { livePostings: 20, aiDailyUsd: 1, addedPerDay: 50 },
    overrides: {} as Record<string, number>,
  };
  await page.route(/\/api\/v1\/admin\/employers\/[0-9a-f-]+\/limits$/, (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as Record<string, number | null>;
      posts.push({ url: new URL(route.request().url()).pathname, body });
      for (const [k, v] of Object.entries(body)) {
        if (v === null) delete limits.overrides[k];
        else limits.overrides[k] = v;
        (limits.effective as Record<string, number>)[k] = v ?? (limits.defaults as Record<string, number>)[k]!;
      }
    }
    return route.fulfill({ json: { limits } });
  });
  return posts;
}

test("admin Employers: verify and refuse from the queue, then suspend from the drawer", async ({ page, isMobile }, testInfo) => {
  // The narrowest phone the plan supports.
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });
  await setup(page);
  const posts = await setupEmployers(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/admin");
  await expect(page.getByRole("region", { name: "Needs attention" })).toContainText("Companies waiting for verification: 2");
  await page.getByRole("button", { name: /Companies waiting for verification: 2/ }).click();
  await expect(page).toHaveURL(/tab=employers/);

  const queue = page.getByRole("region", { name: "Waiting for verification" });
  await expect(queue).toContainText("Oila Market MChJ");
  await expect(queue).toContainText("301234567");
  await expect(queue).toContainText("Call the office number on our website");
  await expect(queue).toContainText("Another company uses the same STIR");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("admin-employers.png"), fullPage: true });

  await queue.getByRole("button", { name: "Verify" }).first().click();
  let dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Verify Oila Market?");
  await dialog.getByLabel("Internal note").fill("Called the office");
  await dialog.getByRole("button", { name: "Verify" }).click();
  await expect(dialog).toBeHidden();
  expect(posts[0]).toEqual({
    url: "/api/v1/admin/companies/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/verification",
    body: { decision: "verified", note: "Called the office" },
  });

  await queue.getByRole("button", { name: "Refuse" }).click();
  dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("button", { name: "Refuse" })).toBeDisabled();
  await dialog.getByLabel("Reason").selectOption("details_mismatch");
  await dialog.getByRole("button", { name: "Refuse" }).click();
  await expect(dialog).toBeHidden();
  expect(posts[1]?.body).toEqual({ decision: "rejected", reason: "details_mismatch" });
  await expect(queue).toContainText("Nobody is waiting");

  const table = page.getByRole("table", { name: "All companies" });
  await expect(table).toContainText("Verified");
  await expect(table).toContainText("Refused");
  await table.getByRole("button", { name: "Oila Market" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText("+998 ** *** 45 67");
  await expect(drawer).toContainText("Verification requested");
  await drawer.getByRole("button", { name: "Suspend" }).click();
  dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Reason").selectOption("fraud");
  await dialog.getByRole("button", { name: "Suspend" }).click();
  await expect(dialog).toBeHidden();
  expect(posts[2]?.body).toEqual({ suspended: true, reason: "fraud" });
  await expect(drawer.getByRole("button", { name: "Restore" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("admin-employers-drawer.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("admin Employers: health, signals, the verification helper and limits (H13)", async ({ page, isMobile }, testInfo) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });
  await setup(page);
  const posts = await setupEmployers(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/admin?tab=employers");

  const signals = page.getByRole("region", { name: /Signals/ });
  await expect(signals).toContainText("Leaves people without an answer");
  await expect(signals).toContainText("People waiting more than 7 days: 24");
  await signals.getByRole("button", { name: "Dismiss" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("button", { name: "Dismiss" })).toBeDisabled();
  await dialog.getByLabel("Why (internal note)").fill("Seasonal hiring; owner called");
  await dialog.getByRole("button", { name: "Dismiss" }).click();
  await expect(dialog).toBeHidden();
  expect(posts.at(-1)).toEqual({
    url: "/api/v1/admin/signals/ffffffff-ffff-4fff-8fff-ffffffffffff/dismiss",
    body: { note: "Seasonal hiring; owner called" },
  });
  await expect(signals).toContainText("No open signals.");
  await signals.getByLabel("Signals to show").selectOption("dismissed");
  await expect(signals).toContainText("“Seasonal hiring; owner called”");

  const queue = page.getByRole("region", { name: "Waiting for verification" });
  const helper = queue.getByTestId("verification-helper").first();
  await expect(helper).toContainText("The STIR has 9 digits");
  await expect(helper).toContainText("Legal name and website: differ");
  await expect(helper.getByRole("link", { name: "Check in the registry" })).toHaveAttribute(
    "href",
    "https://registry.example.uz/find?tin=301234567",
  );
  await helper.getByRole("button", { name: "Ask the assistant" }).click();
  await expect(helper.getByRole("status")).toContainText("The website names another shop");

  const table = page.getByRole("table", { name: "All companies" });
  await expect(table.getByRole("columnheader", { name: "Waiting 7+ days" })).toBeVisible();
  await page.getByLabel("Sort by").selectOption("waiting");
  await table.getByRole("button", { name: "Oila Market" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByTestId("admin-health")).toContainText("Last active");
  const limitsForm = drawer.getByTestId("admin-limits");
  await limitsForm.getByLabel("AI allowance per day, USD").fill("0");
  await limitsForm.getByRole("button", { name: "Save limits" }).click();
  await expect(limitsForm).toContainText("Applies now: $0");
  expect(posts.at(-1)).toEqual({ url: "/api/v1/admin/employers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/limits", body: { aiDailyUsd: 0 } });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("admin-employers-h13.png"), fullPage: true });
  expect(errors).toEqual([]);
});

/** Stateful fake of the M4 safety API: resolving, takedowns and suspension change what the next request returns. */
async function setupSafety(page: Page) {
  const posts: Array<{ url: string; body: unknown }> = [];
  const reported: AdminVacancy = {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    title: "Kassir kerak, kuniga 500 000 so‘m",
    company: "Tez Pul Savdo",
    status: "active",
    sourceKinds: ["telegram_channel"],
    companyId: null,
    postingStatus: null,
    hidden: true,
  };
  const found: AdminVacancy = {
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    title: "Omborchi (Chilonzor filiali, smenali ish jadvali)",
    company: "Oila Market",
    status: "active",
    sourceKinds: ["employer"],
    companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    postingStatus: "published",
    hidden: false,
  };
  let open = true;
  let status: "active" | "suspended" = "active";
  await page.route("**/api/v1/admin/analytics?*", (route) => {
    const data = report(30);
    return route.fulfill({ json: { ...data, current: { ...data.current, reportsOpen: open ? 1 : 0 } } });
  });
  await page.route("**/api/v1/admin/postings?*", (route) => route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 25 } }));
  await page.route("**/api/v1/admin/reports?*", (route) => {
    const group: ReportGroup = {
      vacancy: reported,
      reports: 3,
      reasons: [{ reason: "asks_for_money", count: 3 }],
      latestDetails: ["They asked for 200 000 so‘m for the uniform before the first day"],
      firstReportedAt: "2026-09-29T08:00:00Z",
      lastReportedAt: "2026-09-30T08:00:00Z",
      resolution: null,
    };
    return route.fulfill({ json: { items: open ? [group] : [], total: open ? 1 : 0, page: 1, pageSize: 25 } });
  });
  await page.route("**/api/v1/admin/reports/vacancy/*/resolve", (route) => {
    posts.push({ url: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    open = false;
    reported.status = "removed";
    return route.fulfill({ json: { resolved: 3, vacancy: reported } });
  });
  await page.route("**/api/v1/admin/vacancies?*", (route) => route.fulfill({ json: { items: [found] } }));
  await page.route("**/api/v1/admin/vacancies/*/status", (route) => {
    const body = route.request().postDataJSON() as { status: "removed" | "active" };
    posts.push({ url: new URL(route.request().url()).pathname, body });
    found.status = body.status;
    return route.fulfill({ json: { vacancy: found } });
  });
  await page.route("**/api/v1/admin/users/*/detail", (route) => {
    const detail = buildUserDetail();
    const account = { ...detail.account, role: "candidate" as const, status, suspendedReason: status === "suspended" ? "fraud" : null };
    return route.fulfill({ json: { ...detail, account } });
  });
  await page.route("**/api/v1/admin/users/*/suspension", (route) => {
    const body = route.request().postDataJSON() as { suspended: boolean };
    posts.push({ url: new URL(route.request().url()).pathname, body });
    status = body.suspended ? "suspended" : "active";
    return route.fulfill({ json: { status, suspendedReason: body.suspended ? "fraud" : null, sessionsEnded: 2 } });
  });
  return posts;
}

test("admin safety: resolve a report, remove and restore a vacancy, suspend an account", async ({ page, isMobile }, testInfo) => {
  if (isMobile) await page.setViewportSize({ width: 360, height: 780 });
  await setup(page);
  const posts = await setupSafety(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto("/admin");
  await expect(page.getByRole("region", { name: "Needs attention" })).toContainText("Reported vacancies: 1");
  await page.goto("/admin?tab=moderation");
  const reports = page.getByRole("region", { name: "Reported vacancies" });
  await expect(reports).toContainText("Kassir kerak");
  await expect(reports).toContainText("Asks for money · 3");
  await expect(reports).toContainText("They asked for 200 000");
  await expect(reports).toContainText("Hidden from matches after money reports");
  await fits();
  await page.screenshot({ path: testInfo.outputPath("admin-safety-reports.png"), fullPage: true });

  await reports.getByRole("button", { name: "Remove" }).click();
  let dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Remove “Kassir kerak");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(dialog).toBeHidden();
  expect(posts[0]).toEqual({
    url: "/api/v1/admin/reports/vacancy/dddddddd-dddd-4ddd-8ddd-dddddddddddd/resolve",
    body: { resolution: "removed" },
  });
  await expect(reports).toContainText("No open reports.");

  const find = page.getByRole("region", { name: "Find a vacancy" });
  await find.getByLabel("Id, title or company").fill("Omborchi");
  await expect(find).toContainText("Omborchi (Chilonzor filiali");
  await expect(find).toContainText("Employer");
  await find.getByRole("button", { name: "Remove" }).click();
  dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("button", { name: "Remove" })).toBeDisabled();
  await dialog.getByLabel("Reason (internal, up to 200 characters)").fill("Pay in the text does not match the call");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(dialog).toBeHidden();
  expect(posts[1]?.body).toEqual({ status: "removed", reason: "Pay in the text does not match the call" });
  await expect(find).toContainText("Removed");
  await find.getByRole("button", { name: "Restore" }).click();
  dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Reason (internal, up to 200 characters)").fill("Employer fixed the pay");
  await dialog.getByRole("button", { name: "Restore" }).click();
  await expect(dialog).toBeHidden();
  expect(posts[2]?.body).toEqual({ status: "active", reason: "Employer fixed the pay" });
  await fits();
  await page.screenshot({ path: testInfo.outputPath("admin-safety-find.png"), fullPage: true });

  await page.getByRole("button", { name: "People", exact: true }).click();
  await page.getByRole("button", { name: "Platform owner", exact: true }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toContainText("Active");
  await drawer.getByRole("button", { name: "Suspend account" }).click();
  dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("signed out everywhere");
  await expect(dialog.getByRole("button", { name: "Suspend account" })).toBeDisabled();
  await dialog.getByLabel("Reason").selectOption("fraud");
  await dialog.getByRole("button", { name: "Suspend account" }).click();
  await expect(dialog).toBeHidden();
  expect(posts[3]).toEqual({
    url: "/api/v1/admin/users/11111111-1111-4111-8111-111111111111/suspension",
    body: { suspended: true, reason: "fraud" },
  });
  await expect(drawer).toContainText("Suspended · Fraud");
  await expect(drawer.getByRole("button", { name: "Restore account" })).toBeVisible();
  await fits();
  await page.screenshot({ path: testInfo.outputPath("admin-safety-suspend.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("a suspended account is told why it cannot sign in, with the way to support", async ({ page }) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 401, json: { error: { code: "unauthorized", message: "Please sign in" }, requestId: "r" } }),
  );
  await page.route("**/api/v1/auth/login", (route) =>
    route.fulfill({ status: 403, json: { error: { code: "account_suspended", message: "This account is suspended." }, requestId: "r" } }),
  );
  // The sign-in page asks which ways to sign in are on.
  await page.route("**/api/v1/auth/config", (route) =>
    route.fulfill({
      json: {
        botUsername: null,
        aiEnabled: false,
        telegramEnabled: false,
        googleEnabled: false,
        phoneEnabled: false,
        emailEnabled: true,
        employerEnabled: false,
        employerPublic: false,
      },
    }),
  );
  await page.addInitScript(() => localStorage.setItem("ui.locale", "en"));
  await page.goto("/login/email");
  await page.getByLabel("Email").fill("someone@example.com");
  await page.getByLabel("Password").fill("Long-enough-password-1");
  await page.getByRole("button", { name: "Log in" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("This account is suspended, so it can’t sign in.");
  await expect(alert.getByRole("link", { name: "Write to support" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
