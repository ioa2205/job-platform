import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { SecondStepGate } from "./SecondStepGate";

// Keep the real query/mutation behavior; replace only HTTP at the boundary.
vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});
afterEach(() => vi.unstubAllGlobals());

type Reply = { status: number; body: unknown };

/** Answers each "METHOD path" from its own queue, and records what the page sent. */
function api(replies: Record<string, Reply[]>) {
  const sent: Array<{ route: string; body: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
      const request = input as Request;
      const route = `${request.method} ${new URL(request.url).pathname}`;
      sent.push({ route, body: request.method === "GET" ? null : await request.json() });
      const next = replies[route]?.shift();
      if (!next) throw new Error(`unexpected ${route}`);
      return Response.json(next.body, { status: next.status });
    }),
  );
  return sent;
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>
        <SecondStepGate>
          <p>Admin console</p>
        </SecondStepGate>
      </QueryClientProvider>
    </I18nContext>,
  );
  return userEvent.setup();
}

const STATUS = "GET /api/v1/auth/second-step";
const VERIFY = "POST /api/v1/auth/second-step/verify";
const status = (enabled: boolean, verified: boolean): Reply => ({ status: 200, body: { required: true, enabled, verified } });

describe("admin second step", () => {
  it("opens the console after the code from the app, and clears a wrong one", async () => {
    const sent = api({
      [STATUS]: [status(true, false), status(true, true)],
      [VERIFY]: [
        { status: 400, body: { error: { code: "invalid_code", message: "wrong" } } },
        { status: 200, body: { backupCodesLeft: null } },
      ],
    });
    const u = mount();
    const code = await screen.findByLabelText("6-digit code from the app");
    expect(screen.queryByText("Admin console")).not.toBeInTheDocument();

    await u.type(code, "111111"); // sent on the sixth digit
    expect(await screen.findByRole("alert")).toHaveTextContent("That code isn’t right.");
    expect(code).toHaveValue("");

    await u.type(code, "222222");
    expect(await screen.findByText("Admin console")).toBeInTheDocument();
    expect(sent.filter((s) => s.route === VERIFY).map((s) => s.body)).toEqual([{ code: "111111" }, { code: "222222" }]);
  });

  it("takes a backup code and says how many are left", async () => {
    const sent = api({
      [STATUS]: [status(true, false), status(true, true)],
      [VERIFY]: [{ status: 200, body: { backupCodesLeft: 2 } }],
    });
    const u = mount();
    await u.click(await screen.findByRole("button", { name: "Use a backup code instead" }));
    const input = screen.getByLabelText("Backup code");
    expect(input).toHaveFocus();
    await u.type(input, " abcd-efgh ");
    await u.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Backup codes left: 2.");
    expect(sent.at(-1)!.body).toEqual({ code: "abcd-efgh" });
    await u.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Admin console")).toBeInTheDocument();
  });

  it("shows the console straight away when no second step is needed", async () => {
    api({ [STATUS]: [{ status: 200, body: { required: false, enabled: false, verified: false } }] });
    mount();
    expect(await screen.findByText("Admin console")).toBeInTheDocument();
  });
});
