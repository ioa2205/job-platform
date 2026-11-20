import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import type { CandidateOffer } from "@/features/employer/interviewing";
import type { CandidateInvite } from "@/features/employer/invites";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { EmployerOfferCard } from "./EmployerOfferCard";
import { InviteCard } from "./InviteCard";

// Keep the real mutation behavior; replace only HTTP at the boundary.
vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});
afterEach(() => vi.unstubAllGlobals());

/** Answers each request with `reply(route, body)`, and records the routes and bodies sent. */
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

function mount(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </I18nContext>,
  );
  return userEvent.setup();
}

const DAY = 86_400_000;
const soon = (days: number) => new Date(Date.now() + days * DAY).toISOString();

/** The candidate's invitation with three offered times (HIRING_PLAN.md H7, candidate part). */
describe("picking one of the offered times", () => {
  const slots = [1, 2, 3].map((d) => ({ startsAt: soon(d), durationMinutes: 45 }));
  const invite = {
    id: "i1",
    applicationId: "a1",
    company: "Oila",
    status: "proposed",
    startsAt: slots[0]!.startsAt,
    durationMinutes: 45,
    format: "online",
    meetingUrl: null,
    location: null,
    note: null,
    interviewId: null,
    slots,
    chosenSlot: null,
  } as unknown as CandidateInvite;

  it("lists every time; Accept waits for a pick and sends the time they picked", async () => {
    const sent = api((_, body) => ({
      invite: { ...invite, status: "accepted", chosenSlot: (body as { slotIndex: number }).slotIndex, startsAt: slots[1]!.startsAt },
    }));
    const user = mount(<InviteCard invite={invite} />);
    expect(screen.getByText("Choose a time")).toBeInTheDocument();
    const times = screen.getAllByRole("button", { pressed: false });
    expect(times).toHaveLength(3);
    const accept = screen.getByRole("button", { name: "Accept" });
    expect(accept).toBeDisabled();
    await user.click(times[1]!);
    expect(times[1]).toHaveAttribute("aria-pressed", "true");
    await user.click(accept);
    expect(await screen.findByText(/^Interview accepted. It is in your Interviews/)).toBeInTheDocument();
    expect(sent).toEqual([{ route: "POST /api/v1/applications/a1/invites/i1/accept", body: { slotIndex: 1 } }]);
  });

  it("says none of these times suit them in one tap, as a decline for the time", async () => {
    const sent = api(() => ({ invite: { ...invite, status: "declined", declineReason: "time" } }));
    const user = mount(<InviteCard invite={invite} />);
    await user.click(screen.getByRole("button", { name: "None of these times" }));
    await screen.findByText("You said you can’t come. Oila was told.");
    expect(sent).toEqual([{ route: "POST /api/v1/applications/a1/invites/i1/decline", body: { reason: "time" } }]);
  });
});

/** The offer card on the application and on Today (HIRING_PLAN.md H7, candidate part). */
describe("an employer's offer", () => {
  const offer = {
    id: "o1",
    applicationId: "a1",
    vacancyId: "v1",
    title: "Cook",
    company: "Oila",
    amount: 9_000_000,
    currency: "UZS",
    period: "month",
    gross: null,
    startDate: null,
    answerBy: soon(5).slice(0, 10),
    note: "Welcome aboard",
    status: "sent",
    respondedAt: null,
    createdAt: soon(-1),
  } as CandidateOffer;

  it("shows the pay, the answer-by date and the note, and says declining withdraws the application", () => {
    api(() => ({}));
    mount(<EmployerOfferCard offer={offer} />);
    expect(screen.getByRole("heading", { name: "Oila offers you the job" })).toBeInTheDocument();
    expect(screen.getByText("9M UZS a month")).toBeInTheDocument();
    expect(screen.getByText(/^Answer by /)).toBeInTheDocument();
    expect(screen.getByText("Welcome aboard")).toBeInTheDocument();
    expect(screen.getByText(/Declining withdraws your application/)).toBeInTheDocument();
  });

  it("sends Let's talk, then still offers Accept and Decline", async () => {
    const sent = api((_, body) => ({
      offer: { ...offer, status: (body as { answer: string }).answer === "discuss" ? "discuss" : "accepted" },
    }));
    const user = mount(<EmployerOfferCard offer={offer} />);
    await user.click(screen.getByRole("button", { name: "Let’s talk" }));
    expect(await screen.findByText(/You asked to talk/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Let’s talk" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(sent[0]).toEqual({ route: "POST /api/v1/applications/a1/offers/o1/answer", body: { answer: "discuss" } });
  });

  it("asks once before declining, and Back sends nothing", async () => {
    const sent = api(() => ({ offer: { ...offer, status: "declined" } }));
    const user = mount(<EmployerOfferCard offer={offer} />);
    await user.click(screen.getByRole("button", { name: "Decline" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(sent).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Decline" }));
    await user.click(screen.getByRole("button", { name: "Decline and withdraw" }));
    expect(await screen.findByText("You declined this offer.")).toBeInTheDocument();
    expect(sent).toEqual([{ route: "POST /api/v1/applications/a1/offers/o1/answer", body: { answer: "decline" } }]);
  });
});
