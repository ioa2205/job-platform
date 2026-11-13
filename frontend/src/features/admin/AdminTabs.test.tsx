import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import { I18nProvider } from "@/i18n";
import type {
  AiReport,
  Analytics,
  AuditReport,
  ChannelsReport,
  CostsReport,
  DirectoryReport,
  GrowthReport,
  ListingsReport,
  MarketplaceReport,
  SourcesReport,
  SystemReport,
  UserDetailReport,
} from "./queries";
import { AiTab } from "./tabs/Ai";
import { CostsTab } from "./tabs/Costs";
import { GrowthTab } from "./tabs/Growth";
import { MarketplaceTab } from "./tabs/Marketplace";
import { OperationsTab } from "./tabs/Operations";
import { OverviewTab } from "./tabs/Overview";
import { PeopleTab } from "./tabs/People";
import { SystemTab } from "./tabs/System";
import { TrafficTab } from "./tabs/Traffic";

vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});

const USER_ID = "11111111-1111-4111-8111-111111111111";

const analyticsFixture: Analytics = {
  generatedAt: "2026-09-30T08:00:00Z",
  timezone: "Asia/Tashkent",
  from: "2026-08-31T19:00:00Z",
  to: "2026-09-30T08:00:00Z",
  collectionStartedAt: "2026-09-01T00:00:00Z",
  current: {
    users: 10,
    onboarded: 8,
    paused: 1,
    gmailActive: 5,
    gmailReconnect: 1,
    activeVacancies: 40,
    queuedListings: 2,
    failedListings: 1,
  },
  period: {
    visits: 120,
    pageViews: 360,
    activeAccounts: 15,
    registrations: 6,
    cohortComplete: 4,
    applications: 12,
    submitted: 9,
    matches: 44,
    interviews: 2,
  },
  previous: {
    visits: 100,
    activeAccounts: 12,
    registrations: 5,
    applications: 10,
    submitted: 7,
    estimatedCostUsd: 0.1,
  },
  daily: [
    {
      date: "2026-09-29",
      visits: 50,
      pageViews: 150,
      registrations: 3,
      calls: 10,
      failures: 0,
      inputTokens: 1000,
      outputTokens: 200,
    },
    {
      date: "2026-09-30",
      visits: 70,
      pageViews: 210,
      registrations: 3,
      calls: 12,
      failures: 1,
      inputTokens: 1200,
      outputTokens: 250,
    },
  ],
  pages: [{ name: "jobs", count: 200 }],
  applicationStatuses: [{ name: "submitted", count: 9 }],
  onboarding: [{ name: "done", count: 8 }],
  ai: [
    {
      task: "vacancy_extract",
      provider: "gemini",
      model: "gemini-2.5-flash",
      calls: 22,
      failures: 1,
      inputTokens: 2200,
      outputTokens: 450,
      estimatedCostUsd: 0.15,
    },
  ],
  estimatedCostUsd: 0.15,
  unpricedModels: [],
  channels: [{ channel: "email", failures: 1, degradedUntil: null, lastSuccessAt: "2026-09-30T06:00:00Z" }],
  costControls: {
    enabled: true,
    mainModel: "gemini-2.5-flash",
    fastModel: "gemini-2.5-flash-lite",
    resetAt: "2026-10-01T00:00:00Z",
    userDailyUsd: 0.5,
    budgets: [{ scope: "ingestion", limitUsd: 2, chargedUsd: 1.7, reservedUsd: 0, remainingUsd: 0.3 }],
    scopes: [{ scope: "ingestion", calls: 22, estimatedCostUsd: 0.15, unknownUsage: 0 }],
    processing: [],
    sources: [],
    escalations: 1,
    deferred: 0,
    stale: 0,
    cacheHits: 4,
    avoidedCalls: 5,
  },
};

const costsFixture: CostsReport = {
  window: { days: 30, timezone: "Asia/Tashkent", from: "2026-08-31T19:00:00Z", to: "2026-09-30T08:00:00Z" },
  usdUzsRate: 12850,
  totals: { aiUsd: 0.15, smsUsd: null, fixedUsd: 10, totalUsd: 10.15, unpricedAiCalls: 0, unpricedSmsCount: 5 },
  daily: [{ date: "2026-09-30", aiUsd: 0.15, smsUsd: 0, fixedUsd: 0.33, totalUsd: 0.48 }],
  monthToDate: {
    month: "2026-09",
    dayOfMonth: 15,
    daysInMonth: 30,
    aiUsd: 0.15,
    smsUsd: 0,
    fixedUsd: 10,
    totalUsd: 10.15,
    projectedMonthEndUsd: 20.3,
  },
  byCategory: [{ category: "hosting", usd: 10 }],
  unit: {
    activeCandidates: 15,
    registrations: 6,
    applicationsPrepared: 12,
    applicationsSubmitted: 9,
    newVacancies: 40,
    aiCalls: 22,
    ingestionUsd: 0.1,
    candidateUsd: 0.05,
    evaluationUsd: 0,
    perActiveCandidate: 0.68,
    perRegistration: 1.69,
    perApplicationPrepared: 0.85,
    perSubmitted: 1.13,
    per1000NewVacancies: 2.5,
    ingestionShare: 0.67,
  },
  budgetHistory: [{ day: "2026-09-30", scope: "ingestion", limitUsd: 2, chargedUsd: 1.7, reservedUsd: 0 }],
  budgetHits: { usersAtLimitDays: 0, budgetExceededErrors: 0, deferredByBudget: 0 },
  topCandidates: [
    {
      userId: USER_ID,
      displayName: "Candidate A",
      email: "a@example.com",
      telegramUsername: null,
      calls: 5,
      inputTokens: 900,
      outputTokens: 200,
      estimatedCostUsd: 0.05,
    },
  ],
  sms: { sent: 5, failed: 0, pricedUnits: 0, unpricedUnits: 5, configuredPriceUzs: null, usd: null },
  storage: { databaseBytes: 102400, documentsBytes: 4096, documents: 2, tables: [{ name: "users", bytes: 32768, rows: 10 }] },
  unpricedModels: [],
  costItems: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "Cloud VM",
      category: "hosting",
      amount: 10,
      currency: "USD",
      usdEquivalent: 10,
      period: "monthly",
      startsOn: "2026-09-01",
      endsOn: null,
      notes: null,
      createdAt: "2026-09-01T00:00:00Z",
      updatedAt: "2026-09-01T00:00:00Z",
    },
  ],
};

const aiFixture: AiReport = {
  window: { days: 30, timezone: "Asia/Tashkent", from: "2026-08-31T19:00:00Z", to: "2026-09-30T08:00:00Z" },
  summary: {
    calls: 22,
    failures: 1,
    failureRate: 0.045,
    inputTokens: 2200,
    cachedInputTokens: 400,
    visibleOutputTokens: 350,
    thinkingTokens: 100,
    outputTokens: 450,
    unknownUsage: 0,
    estimatedCostUsd: 0.15,
    avgLatencyMs: 500,
    p50LatencyMs: 420,
    p95LatencyMs: 900,
  },
  byTaskModel: [
    {
      task: "vacancy_extract",
      provider: "gemini",
      model: "gemini-2.5-flash",
      calls: 22,
      failures: 1,
      failureRate: 0.045,
      inputTokens: 2200,
      cachedInputTokens: 400,
      visibleOutputTokens: 350,
      thinkingTokens: 100,
      outputTokens: 450,
      unknownUsage: 0,
      estimatedCostUsd: 0.15,
      p50LatencyMs: 420,
      p95LatencyMs: 900,
      maxLatencyMs: 1200,
    },
  ],
  dailyCost: [{ date: "2026-09-30", ingestionUsd: 0.1, candidateUsd: 0.05, evaluationUsd: 0, totalUsd: 0.15, calls: 22, failures: 1 }],
  errorKinds: [{ kind: "timeout", count: 1 }],
  reasons: [{ reason: "ingestion", calls: 22, failures: 1, estimatedCostUsd: 0.15 }],
  versions: [{ version: "v2", task: "vacancy_extract", calls: 22, failures: 1 }],
  unpricedModels: [],
};

const growthFixture: GrowthReport = {
  window: { days: 30, timezone: "Asia/Tashkent", from: "2026-08-31T19:00:00Z", to: "2026-09-30T08:00:00Z" },
  collectionStartedAt: "2026-09-01T00:00:00Z",
  funnel: [
    { step: "registered", count: 10 },
    { step: "uploaded_cv", count: 8 },
  ],
  signupMethods: [{ name: "email", count: 10 }],
  loginMethods: [{ name: "email", count: 12 }],
  activeSeries: [{ date: "2026-09-30", dau: 5, wau: 10, mau: 15 }],
  stickiness: 0.333,
  retention: [{ cohortWeek: "2026-09-07", size: 6, weeks: [100, 50] }],
  locales: [{ name: "uz", count: 7 }],
  readiness: { total: 10, onboarded: 8, discoveryReady: 7, paused: 1 },
  devices: {
    sessions: 20,
    os: [{ name: "Android", count: 12 }],
    browser: [{ name: "Chrome", count: 15 }],
    methods: [{ name: "email", count: 20 }],
    miniAppShare: 0.1,
  },
  heatmap: Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 1)),
  entryPages: [{ name: "jobs", count: 20 }],
  visit: { sessions: 20, bounceRate: 0.25, pagesPerVisit: 3.2, medianDurationSec: 95, signedInShare: 0.7 },
  featureEvents: [{ name: "match_saved", count: 14 }],
};

const marketplaceFixture: MarketplaceReport = {
  window: { days: 30, timezone: "Asia/Tashkent", from: "2026-08-31T19:00:00Z", to: "2026-09-30T08:00:00Z" },
  vacancies: {
    newDaily: [{ date: "2026-09-30", hh: 5, telegram: 7, manual: 1, total: 13 }],
    activeByMarket: [{ name: "uz", count: 40 }],
    activeByStatus: [{ name: "active", count: 40 }],
    topCities: [{ name: "Tashkent", count: 35 }],
    workFormats: [{ name: "remote", count: 15 }],
    schedules: [{ name: "full_time", count: 32 }],
    salaryDisclosedPct: 0.5,
    currencies: [{ name: "USD", count: 12 }],
    languages: [{ name: "ru", count: 22 }],
    extractedBy: [{ name: "llm", count: 40 }],
    scamFlagged: 1,
    expiredInPeriod: 3,
    merged: 2,
  },
  pipeline: { statuses: [{ name: "extracted", count: 40 }], reasons: [{ name: "budget", count: 1 }] },
  matches: {
    total: 44,
    levels: [{ name: "strong", count: 12 }],
    decisions: [{ name: "saved", count: 9 }],
    skipReasons: [{ name: "salary", count: 2 }],
    alertsSent: 15,
  },
  applications: {
    total: 12,
    byChannel: [{ channel: "email", status: "submitted", count: 9 }],
    origin: [{ name: "assistant", count: 10 }],
    failed: 1,
    unconfirmed: 1,
    medianHoursToSubmit: 1.2,
    outcomes: [{ name: "interview", count: 2 }],
  },
  interviews: {
    total: 2,
    statuses: [{ name: "scheduled", count: 2 }],
    outcomes: [{ name: "pending", count: 2 }],
    formats: [{ name: "online", count: 2 }],
  },
  offers: 1,
};

const systemFixture: SystemReport = {
  generatedAt: "2026-09-30T08:00:00Z",
  runtime: {
    version: "0.1.0",
    deploymentId: null,
    node: "v22.0.0",
    uptimeSec: 3600,
    rssBytes: 1000000,
    heapUsedBytes: 500000,
    roles: ["api"],
    workerIdleMinutes: 10,
  },
  config: {
    aiProvider: "gemini",
    aiEnabled: true,
    activeAiProvider: "gemini",
    mainModel: "gemini-2.5-flash",
    fastModel: "gemini-2.5-flash-lite",
    budgetEnforced: true,
    smsProvider: "eskiz",
    smsPriced: false,
    gmailConfigured: true,
    hhConfigured: true,
    telegramMode: "off",
    metricsEnabled: true,
    assessmentMode: "llm",
    timezone: "Asia/Tashkent",
  },
  database: { bytes: 102400, version: "PostgreSQL 16", connections: { total: 5, active: 1 } },
  queue: [{ queue: "vacancy-extract", created: 1, retry: 0, active: 0, failed24h: 1, oldestWaitingSec: 12 }],
  catalogue: [{ state: "ready", count: 7 }],
  httpSince: "2026-09-30T00:00:00Z",
  http: [{ route: "GET /health", count: 100, errors4xx: 0, errors5xx: 0, p50Ms: 3, p95Ms: 8 }],
  security: { authFailures24h: 0, loginFailed24h: 0, activeSessions: 4, newSessions24h: 2, smsSent24h: 3 },
};

const auditFixture: AuditReport = {
  items: [
    {
      id: "33333333-3333-4333-8333-333333333333",
      at: "2026-09-30T07:00:00Z",
      adminName: "Owner",
      type: "admin.user_viewed",
      entityType: "user",
      entityId: USER_ID,
      details: {},
    },
  ],
  total: 1,
  page: 1,
  pageSize: 25,
};

const directoryFixture: DirectoryReport = {
  items: [
    {
      id: USER_ID,
      email: "a@example.com",
      displayName: "Candidate A",
      telegramUsername: "cand_a",
      locale: "uz",
      role: "candidate",
      onboardingStep: "done",
      paused: false,
      createdAt: "2026-09-01T00:00:00Z",
      lastSeenAt: "2026-09-30T07:00:00Z",
      tokens: 1100,
      costUsd: 0.05,
      applications: 2,
      matches: 6,
      methods: { email: true, telegram: true, google: false, phone: true },
    },
  ],
  total: 1,
  page: 1,
  pageSize: 25,
};

const userDetailFixture: UserDetailReport = {
  account: {
    id: USER_ID,
    displayName: "Candidate A",
    email: "a@example.com",
    telegramUsername: "cand_a",
    phoneMasked: "+998 90 *** ** 12",
    locale: "uz",
    role: "candidate",
    onboardingStep: "done",
    discoveryReady: true,
    paused: false,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-30T07:00:00Z",
    lastSeenAt: "2026-09-30T07:00:00Z",
    methods: { password: true, telegram: true, google: false, phone: true },
  },
  sessions: [],
  connections: [],
  preferences: null,
  profile: {
    factsByKindStatus: [{ kind: "skill", status: "confirmed", count: 4 }],
    documents: { total: 1, processed: 1, failed: 0, uploaded: 0, processing: 0, bytes: 2048 },
    answersCount: 1,
  },
  matches: { total: 6, byDecision: [], byLevel: [] },
  applications: { total: 2, byStatus: [], byChannel: [] },
  interviews: { total: 0, byStatus: [], byOutcome: [] },
  ai: {
    lifetime: { calls: 5, failures: 0, inputTokens: 900, outputTokens: 200, estimatedCostUsd: 0.05 },
    last30d: { calls: 5, failures: 0, inputTokens: 900, outputTokens: 200, estimatedCostUsd: 0.05 },
    byTask: [],
    budgetToday: { day: "2026-09-30", chargedUsd: 0.02, reservedUsd: 0, limitUsd: 0.5 },
  },
  pageViews90d: [],
  recentEvents: [],
};

const sourcesFixture: SourcesReport = {
  items: [
    {
      id: "44444444-4444-4444-8444-444444444444",
      kind: "telegram_channel",
      market: "uz",
      handle: "@uz_jobs",
      title: "UZ Jobs",
      tags: [],
      enabled: true,
      lastCheckedAt: "2026-09-30T07:00:00Z",
      lastSuccessAt: "2026-09-30T07:00:00Z",
      lastError: null,
      consecutiveFailures: 0,
      itemsCollected: 120,
    },
  ],
};

const listingsFixture: ListingsReport = {
  items: [
    {
      id: "55555555-5555-4555-8555-555555555555",
      url: null,
      status: "failed",
      error: "timeout",
      attempts: 1,
      processingReason: null,
      retryAfter: null,
      collectedAt: "2026-09-30T07:00:00Z",
      source: "@uz_jobs",
      preview: "Backend Developer",
    },
  ],
};

const channelsFixture: ChannelsReport = {
  items: [
    {
      channel: "email",
      consecutiveFailures: 1,
      degradedUntil: null,
      lastError: null,
      lastFailureAt: null,
      lastSuccessAt: "2026-09-30T06:00:00Z",
    },
  ],
};

const clients: QueryClient[] = [];
afterEach(() => {
  clients.forEach((c) => c.clear());
  clients.length = 0;
  vi.unstubAllGlobals();
});

function stubAdminFetch() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes("/api/v1/admin/cost-items")) return Response.json({ items: costsFixture.costItems });
    if (url.includes("/api/v1/admin/costs")) return Response.json(costsFixture);
    if (url.includes("/api/v1/admin/ai")) return Response.json(aiFixture);
    if (url.includes("/api/v1/admin/growth")) return Response.json(growthFixture);
    if (url.includes("/api/v1/admin/marketplace")) return Response.json(marketplaceFixture);
    if (url.includes("/api/v1/admin/system")) return Response.json(systemFixture);
    if (url.includes("/api/v1/admin/audit")) return Response.json(auditFixture);
    if (url.includes("/api/v1/admin/directory")) return Response.json(directoryFixture);
    if (url.includes("/api/v1/admin/users/")) return Response.json(userDetailFixture);
    if (url.includes("/api/v1/admin/sources")) return Response.json(sourcesFixture);
    if (url.includes("/api/v1/admin/listings")) return Response.json(listingsFixture);
    if (url.includes("/api/v1/admin/channels")) return Response.json(channelsFixture);
    return Response.json(analyticsFixture);
  });
}

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">{ui}</I18nProvider>
    </QueryClientProvider>,
  );
}

describe("admin tabs render smoke tests", () => {
  it("renders OverviewTab with needs-attention callout and CTA buttons", () => {
    const onNavigate = vi.fn();
    renderWithProviders(
      <OverviewTab
        data={analyticsFixture}
        costs={costsFixture}
        sources={sourcesFixture}
        system={systemFixture}
        onNavigateTab={onNavigate}
      />,
    );
    expect(screen.getByText("Needs attention")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Operations" })).toBeInTheDocument();
  });

  it("renders CostsTab with SMS unpriced label and cost item table", async () => {
    stubAdminFetch();
    renderWithProviders(<CostsTab days={30} timezone="Asia/Tashkent" />);
    await waitFor(() => expect(screen.getAllByText("Price not configured").length).toBeGreaterThan(0));
    expect(screen.getByText("Cloud VM")).toBeInTheDocument();
  });

  it("renders AiTab with token breakdown", async () => {
    stubAdminFetch();
    renderWithProviders(<AiTab data={analyticsFixture} days={30} />);
    await waitFor(() => expect(screen.getAllByText("Token breakdown & latency").length).toBeGreaterThan(0), { timeout: 3000 });
  });

  it("renders GrowthTab with cohort funnel", async () => {
    stubAdminFetch();
    renderWithProviders(<GrowthTab days={30} timezone="Asia/Tashkent" />);
    expect(await screen.findByRole("heading", { name: "Period registration cohort funnel" }, { timeout: 3000 })).toBeInTheDocument();
  });

  it("renders TrafficTab with hourly heatmap", async () => {
    stubAdminFetch();
    renderWithProviders(<TrafficTab data={analyticsFixture} days={30} />);
    expect(await screen.findByRole("heading", { name: "Hourly traffic heatmap" }, { timeout: 3000 })).toBeInTheDocument();
  });

  it("renders MarketplaceTab with pipeline metrics", async () => {
    stubAdminFetch();
    renderWithProviders(<MarketplaceTab days={30} timezone="Asia/Tashkent" />);
    expect(await screen.findByRole("heading", { name: "Listing ingestion pipeline" }, { timeout: 3000 })).toBeInTheDocument();
  });

  it("renders PeopleTab and opens masked UserDetailDrawer", async () => {
    stubAdminFetch();
    renderWithProviders(<PeopleTab timezone="Asia/Tashkent" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Candidate A" })).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Candidate A" }));
    await waitFor(() => expect(screen.getByText("+998 90 *** ** 12")).toBeInTheDocument());
  });

  it("renders OperationsTab with failed listings", async () => {
    stubAdminFetch();
    renderWithProviders(<OperationsTab data={analyticsFixture} system={systemFixture} />);
    await waitFor(() => expect(screen.getByText("Backend Developer")).toBeInTheDocument(), { timeout: 3000 });
  });

  it("renders SystemTab with audit rows", async () => {
    stubAdminFetch();
    renderWithProviders(<SystemTab timezone="Asia/Tashkent" />);
    expect(await screen.findByText("admin.user_viewed", {}, { timeout: 3000 })).toBeInTheDocument();
  });
});
