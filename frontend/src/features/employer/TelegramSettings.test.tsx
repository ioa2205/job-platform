import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { TelegramSettings } from "./TelegramSettings";

// Keep the real query/mutation behavior; replace only HTTP at the boundary.
vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});
afterEach(() => vi.unstubAllGlobals());

type Reply = { status: number; body: unknown };
const PATH = "/api/v1/employer/companies/c1/me/notifications";
const settings = (notify = "instant", briefTime = "09:00", briefDays = "weekdays") => ({ settings: { notify, briefTime, briefDays } });

/** Answers each "METHOD path" from its own queue, and records what the page sent. */
function api(replies: Record<string, Reply[]>) {
  const sent: Array<{ route: string; body: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
      const request = input as Request;
      const route = `${request.method} ${new URL(request.url).pathname}`;
      const text = request.method === "GET" ? "" : await request.text();
      sent.push({ route, body: text ? JSON.parse(text) : null });
      const next = replies[route]?.shift();
      if (!next) throw new Error(`unexpected ${route}`);
      return Response.json(next.body, { status: next.status });
    }),
  );
  return sent;
}

function mount(telegramLinked = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const root = createRootRoute();
  const page = createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <TelegramSettings company={{ id: "c1", name: "Oila Market" }} telegramLinked={telegramLinked} />,
  });
  const account = createRoute({ getParentRoute: () => root, path: "settings/account", component: () => <p>Account page</p> });
  const router = createRouter({ routeTree: root.addChildren([page, account]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nContext>,
  );
  return userEvent.setup();
}

/** Each member's Telegram settings on the hiring inbox page (HIRING_PLAN.md H5 frontend 1). */
describe("what a member hears in Telegram", () => {
  it("shows the saved choice and saves a new one with the brief's hour and days", async () => {
    const sent = api({
      [`GET ${PATH}`]: [{ status: 200, body: settings() }],
      [`PUT ${PATH}`]: [{ status: 200, body: settings("brief", "08:00", "daily") }],
    });
    const user = mount();
    expect(await screen.findByRole("radio", { name: /Every new applicant/ })).toBeChecked();
    expect(screen.getByText("What you hear in Telegram about Oila Market. Everything also stays here in the inbox.")).toBeInTheDocument();
    expect(screen.queryByText(/isn’t connected yet/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /Only the morning brief/ }));
    await user.selectOptions(screen.getByLabelText("Brief time"), "08:00");
    await user.selectOptions(screen.getByLabelText("Days"), "daily");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ route: `PUT ${PATH}`, body: { notify: "brief", briefTime: "08:00", briefDays: "daily" } });
  });

  it("offers whole hours only and turns the brief fields off with Nothing in Telegram", async () => {
    api({ [`GET ${PATH}`]: [{ status: 200, body: settings() }] });
    const user = mount();
    const time = await screen.findByLabelText("Brief time");
    const hours = [...time.querySelectorAll("option")].map((o) => o.value);
    expect(hours).toHaveLength(24);
    expect(hours.every((h) => /^\d\d:00$/.test(h))).toBe(true);
    await user.click(screen.getByRole("radio", { name: /Nothing in Telegram/ }));
    expect(time).toBeDisabled();
    expect(screen.getByLabelText("Days")).toBeDisabled();
  });

  it("asks to connect Telegram when it isn't linked, and says when saving failed", async () => {
    api({
      [`GET ${PATH}`]: [{ status: 200, body: settings("off") }],
      [`PUT ${PATH}`]: [{ status: 500, body: { error: { code: "internal", message: "x" } } }],
    });
    const user = mount(false);
    expect(await screen.findByRole("link", { name: "Connect it" })).toHaveAttribute("href", "/settings/account");
    await user.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Saved.")).not.toBeInTheDocument();
  });

  it("shows an error, not a form, when the settings can't be loaded", async () => {
    api({ [`GET ${PATH}`]: [{ status: 404, body: { error: { code: "not_found", message: "Not found" } } }] });
    mount();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });
});
