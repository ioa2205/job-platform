import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import { I18nProvider, type Locale } from "@/i18n";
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
    companiesPending: 0,
    postingsPending: 0,
    reportsOpen: 0,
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
  reasons: [{ reason: "unstructured_fallback", calls: 22, failures: 1, estimatedCostUsd: 0.15 }],
  versions: [{ version: "v2", task: "vacancy_extract", calls: 22, failures: 1 }],
  unpricedModels: [],
  employerReviews: {
    calls: 3,
    failures: 0,
    estimatedCostUsd: 0.004,
    reviews: 3,
    flagged: 0,
    waitingAllowance: 0,
    reported: 1,
    reportedPer100: 33.3,
  },
  employer: {
    byTask: [{ task: "employer_applicant_review", calls: 3, failures: 0, estimatedCostUsd: 0.004 }],
    byCompany: [{ companyId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Oila Market", calls: 3, failures: 0, estimatedCostUsd: 0.004 }],
    drafts: { made: 2, kept: 1, discarded: 1, open: 0 },
  },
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
  featureEvents: [{ name: "match.save", count: 14 }],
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
    salaryDisclosedPct: 65.2, // a percentage, as the API sends it (not a fraction)
    currencies: [{ name: "USD", count: 12 }],
    languages: [{ name: "ru", count: 22 }],
    extractedBy: [{ name: "gemini:gemini-2.5-flash", count: 40 }],
    scamFlagged: 1,
    expiredInPeriod: 3,
    merged: 2,
  },
  pipeline: { statuses: [{ name: "extracted", count: 40 }], reasons: [{ name: "budget_exceeded", count: 1 }] },
  matches: {
    total: 44,
    levels: [{ name: "strong", count: 12 }],
    decisions: [{ name: "save", count: 9 }],
    skipReasons: [{ name: "salary", count: 2 }],
    alertsSent: 15,
  },
  applications: {
    total: 12,
    byChannel: [{ channel: "email", status: "submitted", count: 9 }],
    origin: [{ name: "autopilot", count: 10 }],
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
    assessmentMode: "shadow",
    timezone: "Asia/Tashkent",
  },
  database: { bytes: 102400, version: "PostgreSQL 16", connections: { total: 5, active: 1 } },
  queue: [{ queue: "collect-due-sources", created: 1, retry: 0, active: 0, failed24h: 1, oldestWaitingSec: 12 }],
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
    status: "active",
    suspendedReason: null,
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

function stubAdminFetch(overrides?: {
  growth?: Partial<GrowthReport>;
  marketplace?: Partial<MarketplaceReport>;
  system?: Partial<SystemReport>;
  audit?: AuditReport;
  detail?: UserDetailReport;
}) {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes("/api/v1/admin/cost-items")) return Response.json({ items: costsFixture.costItems });
    if (url.includes("/api/v1/admin/costs")) return Response.json(costsFixture);
    if (url.includes("/api/v1/admin/ai")) return Response.json(aiFixture);
    if (url.includes("/api/v1/admin/growth")) return Response.json({ ...growthFixture, ...overrides?.growth });
    if (url.includes("/api/v1/admin/marketplace")) return Response.json({ ...marketplaceFixture, ...overrides?.marketplace });
    if (url.includes("/api/v1/admin/system")) return Response.json({ ...systemFixture, ...overrides?.system });
    if (url.includes("/api/v1/admin/audit")) return Response.json(overrides?.audit ?? auditFixture);
    if (url.includes("/api/v1/admin/directory")) return Response.json(directoryFixture);
    if (url.includes("/api/v1/admin/users/")) return Response.json(overrides?.detail ?? userDetailFixture);
    if (url.includes("/api/v1/admin/sources")) return Response.json(sourcesFixture);
    if (url.includes("/api/v1/admin/listings")) return Response.json(listingsFixture);
    if (url.includes("/api/v1/admin/channels")) return Response.json(channelsFixture);
    return Response.json(analyticsFixture);
  });
}

function renderWithProviders(ui: React.ReactElement, locale: Locale = "en") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale={locale}>{ui}</I18nProvider>
    </QueryClientProvider>,
  );
}

describe("admin tabs render smoke tests", () => {
  it("renders OverviewTab with needs-attention items that each open their tab", () => {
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
    const attention = screen.getByRole("region", { name: "Needs attention" });
    const items = within(attention).getAllByRole("button");
    expect(items.length).toBeGreaterThan(0);
    // No fixed shortcuts that show whether or not something needs them.
    expect(screen.queryByRole("button", { name: "Open Operations" })).not.toBeInTheDocument();
    items[0]!.click();
    expect(onNavigate).toHaveBeenCalledTimes(1);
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
    // The token split and latency sit under the daily token chart, not in a second row of cards.
    expect(await screen.findByText("Thinking tokens", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(await screen.findByText("Latency percentiles", {}, { timeout: 3000 })).toBeInTheDocument();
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
    expect(screen.getByText("65.2%")).toBeInTheDocument();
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
    expect(await screen.findByText("Viewed user details", {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it("translates feature events, page categories, and pipeline statuses/reasons in uz-Latn without raw codes", async () => {
    stubAdminFetch({
      growth: {
        featureEvents: [
          { name: "candidate.plan_opened", count: 12 },
          { name: "match.skip", count: 5 },
        ],
      },
      marketplace: {
        ...marketplaceFixture,
        vacancies: {
          ...marketplaceFixture.vacancies,
          topCities: [{ name: "Tashkent", count: 35 }],
          extractedBy: [{ name: "heuristic", count: 10 }],
        },
        pipeline: {
          statuses: [
            { name: "extracted", count: 19501 },
            { name: "not_vacancy", count: 480 },
            { name: "failed", count: 8 },
            { name: "new", count: 1 },
          ],
          reasons: [
            { name: "structured_source", count: 17802 },
            { name: "ai_extracted", count: 379 },
            { name: "explicit_seeker", count: 297 },
            { name: "cache_hit", count: 135 },
            { name: "rules", count: 16 },
            { name: "quality_review", count: 6 },
          ],
        },
      },
    });

    const trafficAnalytics: Analytics = {
      ...analyticsFixture,
      pages: [
        { name: "onboarding", count: 14 },
        { name: "applications", count: 9 },
        { name: "interviews", count: 4 },
      ],
    };

    const { unmount } = renderWithProviders(<TrafficTab data={trafficAnalytics} days={30} />, "uz-Latn");
    expect(await screen.findByText("Harakatlar rejasi ochildi", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText("Mos ish o‘tkazib yuborildi")).toBeInTheDocument();
    expect(screen.getByText("Dastlabki sozlash")).toBeInTheDocument();
    expect(screen.getByText("Arizalar")).toBeInTheDocument();
    expect(screen.getByText("Suhbatlar")).toBeInTheDocument();
    expect(screen.getByText("Soni")).toBeInTheDocument();
    expect(screen.queryByText("candidate.plan_opened")).not.toBeInTheDocument();
    expect(screen.queryByText("match.skip")).not.toBeInTheDocument();
    unmount();

    renderWithProviders(<MarketplaceTab days={30} timezone="Asia/Tashkent" />, "uz-Latn");
    expect(await screen.findByText("Qayta ishlash natijalari", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText("Ajratib olingan")).toBeInTheDocument();
    expect(screen.getByText("Vakansiya emas")).toBeInTheDocument();
    expect(screen.getByText("Tuzilgan manba (HH.uz)")).toBeInTheDocument();
    expect(screen.getByText("SI orqali o‘qilgan")).toBeInTheDocument();
    expect(screen.getByText("Toshkent")).toBeInTheDocument();
    expect(screen.getAllByText("Qoidalar asosida")).toHaveLength(2);
    expect(screen.queryByText("structured_source")).not.toBeInTheDocument();
    expect(screen.queryByText("not_vacancy")).not.toBeInTheDocument();
  });

  it("translates queues, candidate-first exclusions, and audit details in ru and uz-Cyrl", async () => {
    stubAdminFetch({
      audit: {
        items: [
          {
            id: "66666666-6666-4666-8666-666666666666",
            at: "2026-09-30T07:00:00Z",
            adminName: "Owner",
            type: "admin.source_added",
            entityType: "source",
            entityId: USER_ID,
            details: { handle: "@jobs", enabled: true },
          },
        ],
        total: 1,
        page: 1,
        pageSize: 25,
      },
    });

    const opsAnalytics: Analytics = {
      ...analyticsFixture,
      candidateFirst: {
        events: [{ name: "candidate.plan_opened", count: 3 }],
        confidence: [],
        exclusions: [{ name: "literal_exclusion", count: 2 }],
        cache: { candidateHits: 0, vacancyHits: 0, misses: 0 },
        matchingPlanningAiCalls: 0,
      },
    };
    const opsSystem: SystemReport = {
      ...systemFixture,
      queue: [{ queue: "collect-due-sources", created: 1, retry: 0, active: 0, failed24h: 0, oldestWaitingSec: 45 }],
    };

    const { unmount } = renderWithProviders(<OperationsTab data={opsAnalytics} system={opsSystem} />, "ru");
    expect(await screen.findByText("Содержит исключённое слово", {}, { timeout: 3000 })).toBeInTheDocument();
    // Feature events are listed once, on Traffic (covered in uz-Latn below).
    expect(screen.queryByText("Открыт план действий")).not.toBeInTheDocument();
    expect(screen.getByText("Сбор источников")).toBeInTheDocument();
    expect(screen.getByText("Готово")).toBeInTheDocument();
    expect(screen.queryByText(/\{word\}/)).not.toBeInTheDocument();
    unmount();

    renderWithProviders(<SystemTab timezone="Asia/Tashkent" />, "uz-Cyrl");
    expect(await screen.findByText("Вакансия манбаси қўшилди", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText("Манба · 11111111")).toBeInTheDocument();
    expect(screen.getByText("Ҳолати: Ҳа")).toBeInTheDocument();
    expect(screen.queryByText("admin.source_added")).not.toBeInTheDocument();
  });
});
