import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { InterviewingPanels } from "./InterviewingPanels";
import type { Submission } from "./submissions";

// Keep the real queries and mutations; replace only HTTP at the boundary.
vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});
afterEach(() => vi.unstubAllGlobals());

const BASE = "/api/v1/employer/companies/c1/submissions/s1";
const HOUR = 3_600_000;

function api(reply: (route: string, body: unknown) => unknown) {
  const sent: Array<{ route: string; body: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
      const request = input as Request;
      const route = `${request.method} ${new URL(request.url).pathname}`;
      const text = await request.text();
      const body = text ? (JSON.parse(text) as unknown) : null;
      sent.push({ route, body });
      return Response.json(reply(route, body), { status: 200 });
    }),
  );
  return sent;
}

const invite = {
  id: "i1",
  kind: "invite",
  status: "accepted",
  startsAt: new Date(Date.now() - HOUR).toISOString(),
  durationMinutes: 45,
  format: "online",
  meetingUrl: null,
  location: null,
  note: null,
  declineReason: null,
  slots: [{ startsAt: new Date(Date.now() - HOUR).toISOString(), durationMinutes: 45 }],
  chosenSlot: 0,
  outcome: null,
  outcomeAt: null,
};
const submission = {
  id: "s1",
  stage: "interview",
  source: "platform",
  fullName: "Dilnoza Karimova",
  cv: { summary: "" },
  invites: [invite],
  review: { items: [{ id: "m1", kind: "must", text: "1C and Excel" }] },
} as unknown as Submission;
const empty = { kit: null, feedback: [], summary: { yes: 0, maybe: 0, no: 0 }, offers: [] };

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>
        <InterviewingPanels companyId="c1" submission={submission} readOnly={false} onHired={() => {}} />
      </QueryClientProvider>
    </I18nContext>,
  );
  return userEvent.setup();
}

/** The applicant page's follow-up after an interview (HIRING_PLAN.md H7 frontend 3). */
describe("after the interview", () => {
  it("asks how it went and records the answer for this company", async () => {
    const sent = api((route) => (route.startsWith("GET") ? empty : { invite: { ...invite, outcome: "next_round" } }));
    const user = mount();
    expect(screen.getByRole("heading", { name: "How did it go?" })).toBeInTheDocument();
    expect(screen.getByText("Only your team sees this.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next round" }));
    expect(await screen.findByText("Invite them to the next round below.")).toBeInTheDocument();
    expect(sent).toContainEqual({ route: `POST ${BASE}/invites/i1/outcome`, body: { outcome: "next_round" } });
  });

  it("takes feedback per checklist line and overall, then shows it with the team's summary", async () => {
    const saved = {
      feedback: [
        {
          id: "f1",
          inviteId: "i1",
          authorName: "Malika",
          mine: true,
          ratings: { m1: "strong" },
          overall: "yes",
          notes: "Knows 1C well.",
          updatedAt: new Date().toISOString(),
        },
      ],
      summary: { yes: 1, maybe: 0, no: 0 },
    };
    const sent = api((route) => (route.startsWith("GET") ? empty : saved));
    const user = mount();
    await screen.findByRole("heading", { name: "Feedback" });
    // The overall answer is needed.
    await user.click(screen.getByRole("button", { name: "Save feedback" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Would you hire them?");
    await user.click(within(screen.getByRole("group", { name: "1C and Excel" })).getByRole("button", { name: "Strong" }));
    await user.click(screen.getByRole("button", { name: "Yes" }));
    await user.type(screen.getByLabelText("Notes"), "Knows 1C well.");
    await user.click(screen.getByRole("button", { name: "Save feedback" }));
    expect(await screen.findByText("Team: 1 yes · 0 maybe · 0 no")).toBeInTheDocument();
    expect(screen.getByText("Knows 1C well.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit my feedback" })).toBeInTheDocument();
    expect(sent).toContainEqual({
      route: `PUT ${BASE}/invites/i1/feedback`,
      body: { ratings: { m1: "strong" }, overall: "yes", notes: "Knows 1C well." },
    });
  });

  it("offers to prepare the kit and to make an offer", async () => {
    api((route) => (route.startsWith("GET") ? empty : {}));
    mount();
    expect(await screen.findByRole("button", { name: "Prepare the kit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Make an offer" })).toBeInTheDocument();
  });
});
