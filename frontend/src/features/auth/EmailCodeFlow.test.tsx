import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { EmailCodeFlow } from "./EmailCodeFlow";

// Keep the real query/mutation behavior; replace only HTTP at the boundary.
vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});
afterEach(() => vi.unstubAllGlobals());

type Reply = { status: number; body: unknown };
const user = { id: "u1", email: "owner@example.com", onboardingStep: "done", role: "candidate", companies: [] };

/** Answers each API path from its own queue, and records what the page sent. */
function api(replies: Record<string, Reply[]>) {
  const sent: Array<{ path: string; body: unknown }> = [];
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
    const request = input as Request;
    const path = new URL(request.url).pathname;
    sent.push({ path, body: await request.json() });
    const next = replies[path]?.shift();
    if (!next) throw new Error(`unexpected ${path}`);
    return Response.json(next.body, { status: next.status });
  });
  vi.stubGlobal("fetch", fetch);
  return sent;
}

async function mount(purpose: "signup" | "reset") {
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: "/", component: () => <EmailCodeFlow purpose={purpose} back="/login" /> });
  const after = createRoute({ getParentRoute: () => root, path: "$", component: () => <p>Signed in</p> });
  const router = createRouter({ routeTree: root.addChildren([page, after]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nContext>,
  );
  const u = userEvent.setup();
  await u.type(await screen.findByLabelText("Email"), "owner@example.com");
  await u.click(screen.getByRole("button", { name: "Send code" }));
  await screen.findByRole("heading", { name: "Check your email" });
  return u;
}

const started: Reply = { status: 202, body: { resendAfterSeconds: 60, expiresInSeconds: 600 } };

describe("email codes", () => {
  it("clears a wrong code, then tells the owner which ways in were removed", async () => {
    const sent = api({
      "/api/v1/auth/email/start": [started],
      "/api/v1/auth/email/reset": [
        { status: 400, body: { error: { code: "invalid_code", message: "The code is wrong" } } },
        { status: 200, body: { user, unlinked: ["telegram", "google"] } },
      ],
    });
    const u = await mount("reset");
    expect(screen.getByText(/We sent 6 digits to/)).toHaveTextContent("owner@example.com");

    const code = screen.getByLabelText("Code from the email");
    await u.type(code, "111111");
    await u.type(screen.getByLabelText("New password"), "Morning-reset-test-58!");
    await u.click(screen.getByRole("button", { name: "Save and log in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code isn’t right or has expired.");
    expect(code).toHaveValue("");

    await u.type(code, "222222");
    await u.click(screen.getByRole("button", { name: "Save and log in" }));
    expect(await screen.findByRole("status")).toHaveTextContent("we removed Telegram and Google from this account");
    expect(sent.map((s) => s.path)).toEqual(["/api/v1/auth/email/start", "/api/v1/auth/email/reset", "/api/v1/auth/email/reset"]);
    expect(sent[0]!.body).toEqual({ email: "owner@example.com", purpose: "reset", locale: "en" });
    expect(sent[2]!.body).toEqual({ email: "owner@example.com", code: "222222", password: "Morning-reset-test-58!" });

    await u.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Signed in")).toBeInTheDocument();
  });

  it("asks for the whole code before sending anything", async () => {
    const sent = api({ "/api/v1/auth/email/start": [started] });
    const u = await mount("signup");
    await u.type(screen.getByLabelText("Code from the email"), "123");
    await u.type(screen.getByLabelText("Create a password"), "Morning-signup-test-42!");
    await u.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter all 6 digits from the email.");
    expect(sent).toHaveLength(1);
  });
});
