import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import type { Application, Match, VacancyDetail } from "@/api/types";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { ApplyFlow } from "./ApplyFlow";

// Keep the real query/mutation behavior; replace only HTTP at the boundary.
vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});
afterEach(() => vi.unstubAllGlobals());
const stamp = "2026-09-29T08:00:00Z";
const vacancy: VacancyDetail = {
  id: "vacancy",
  title: "Designer",
  company: "Meridian",
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  salaryPeriod: null,
  salaryNegotiable: false,
  salaryText: null,
  salaryGross: null,
  city: null,
  workFormat: null,
  schedule: null,
  flags: [{ code: "payment_request", severity: "danger" }],
  status: "active",
  firstSeenAt: stamp,
  lastCheckedAt: stamp,
  lastSeenAt: stamp,
  locationText: null,
  experienceYearsMin: null,
  requirements: [],
  responsibilities: [],
  benefits: [],
  skills: [],
  languagesRequired: [],
  applyMethods: [],
  employer: null,
  companyCard: null,
  deadline: null,
  postLanguage: "en",
  description: "Vacancy",
  extractedBy: null,
  sources: [{ url: "https://example.uz/vacancy", sourceTitle: null, kind: "hh", postedAt: stamp }],
  questions: [],
  translations: {},
};
const match: Match = {
  id: "match",
  score: 75,
  assessment: null,
  level: "strong",
  reasons: [],
  gaps: [],
  unknowns: [],
  excludedBy: null,
  decision: "none",
  skipReason: null,
  decidedAt: null,
  createdAt: stamp,
};
const application: Application = {
  id: "application",
  vacancyId: vacancy.id,
  matchId: match.id,
  channel: "email",
  target: "hr@example.uz",
  status: "prepared",
  language: "en",
  materials: null,
  check: null,
  generatedBy: null,
  evidence: null,
  error: null,
  origin: "candidate",
  sendAt: null,
  submittedAt: null,
  statusChangedAt: stamp,
  createdAt: stamp,
  instructions: { channel: "email", target: "hr@example.uz", link: null },
  allowedStatuses: ["withdrawn"],
};
const refused = (code: string) => Response.json({ error: { code, message: "Never show this backend message" } }, { status: 409 });

async function mount() {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } } });
  const root = createRootRoute({
    component: () => (
      <ApplyFlow vacancy={vacancy} match={match}>
        {(busy) => <button disabled={busy}>Save</button>}
      </ApplyFlow>
    ),
  });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/"] }) });
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nContext>,
  );
  return { user: userEvent.setup(), button: await screen.findByRole("button", { name: "Apply" }) };
}
describe("application guardrails", () => {
  it("passes the candidate's language choice before any materials are generated", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
        bodies.push(await (input as Request).json());
        return Response.json({ application: { ...application, language: "ru" }, created: true }, { status: 202 });
      }),
    );
    const { user, button } = await mount();
    await user.selectOptions(screen.getByRole("combobox", { name: "CV & message language" }), "ru");
    await user.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent("Your application is ready to review.");
    expect(bodies).toEqual([{ language: "ru" }]);
  });
  it("does not retry a repeat-employer refusal until confirmed and restores focus on cancel", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(refused("recent_application_to_employer"));
    vi.stubGlobal("fetch", fetch);
    const { user, button } = await mount();
    await user.click(button);
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("You applied to Meridian recently.");
    expect(fetch).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("requires both explicit confirmations when refusals arrive in sequence", async () => {
    const bodies: unknown[] = [];
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
      const request = input as Request;
      bodies.push(await request.json());
      if (bodies.length === 1) return refused("recent_application_to_employer");
      if (bodies.length === 2) return refused("likely_scam");
      return Response.json({ application, created: true }, { status: 202 });
    });
    vi.stubGlobal("fetch", fetch);
    const { user, button } = await mount();
    await user.click(button);
    await user.click(await screen.findByRole("button", { name: "Apply again" }));
    const dialog = await screen.findByRole("alertdialog");
    await waitFor(() => expect(dialog).toHaveTextContent("This vacancy shows signs of a scam."));
    expect(dialog).toHaveTextContent("Asks you to pay");
    expect(dialog).toHaveTextContent("Never pay an employer or share card details.");
    expect(bodies).toEqual([{}, { confirmRepeat: true }]);
    await user.click(screen.getByRole("button", { name: "I understand, apply" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Your application is ready to review.");
    expect(bodies).toEqual([{}, { confirmRepeat: true }, { confirmRepeat: true, confirmRisk: true }]);
  });
  it.each([
    ["blocked_company", "This company is on your “Never” list.", "Edit the list"],
    ["no_apply_method", "The post doesn’t say how to apply.", "Open the original post"],
  ])("explains %s beside the action without retrying", async (code, message, link) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(refused(code));
    vi.stubGlobal("fetch", fetch);
    const { user, button } = await mount();
    await user.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("link", { name: new RegExp(link) })).toBeInTheDocument();
    expect(screen.queryByText("Never show this backend message")).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
