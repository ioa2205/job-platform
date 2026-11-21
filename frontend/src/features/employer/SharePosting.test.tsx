import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { authConfigQueryOptions } from "@/features/session/queries";
import { SharePosting } from "./SharePosting";

vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});

afterEach(() => vi.unstubAllGlobals());

/** The share card hands out a link only where it works for everyone (EMPLOYER_SIDE=on). */

function mount(employerPublic: boolean) {
  const client = new QueryClient();
  client.setQueryData(authConfigQueryOptions.queryKey, { employerEnabled: true, employerPublic } as never);
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>
        <SharePosting companyId="c1" postingId="p1" vacancyId="0b5c8d0e-0000-4000-8000-000000000001" title="Buxgalter" />
      </QueryClientProvider>
    </I18nContext>,
  );
}

describe("sharing a live vacancy", () => {
  it("offers the link and Telegram once hiring is open to everyone", () => {
    mount(true);
    expect(screen.getByText(/applications arrive here/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Share in Telegram/ })).toHaveAttribute("href", expect.stringContaining("t.me/share"));
  });

  it("says the link opens for admins only during the preview, and offers no Telegram share", () => {
    mount(false);
    expect(screen.getByText(/only admin accounts can open this link/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Share in Telegram/ })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Public link" })).toHaveValue(
      `${window.location.origin}/v/0b5c8d0e-0000-4000-8000-000000000001`,
    );
  });

  it("writes the ready Telegram post on request, short or full, and notes link previews (H11)", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (request: Request) => {
      const body = (await request.json()) as { style: string };
      asked.push(`${request.method} ${new URL(request.url).pathname} ${body.style}`);
      const text =
        body.style === "short" ? "📌 Buxgalter\n\n👉 Apply: https://x/v/1\n\n#vakansiya" : "📌 Buxgalter\n• 1C\n\n👉 Apply: https://x/v/1";
      return Response.json({ text, source: "template" });
    });
    mount(true);
    expect(screen.getByText(/Telegram and other apps show a card/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Write the post" }));
    await waitFor(() =>
      expect((screen.getByRole("textbox", { name: "Telegram post" }) as HTMLTextAreaElement).value).toContain("#vakansiya"),
    );
    expect(screen.getByText("Written from your vacancy’s facts.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Full" }));
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Telegram post" }) as HTMLTextAreaElement).value).toContain("• 1C"));
    expect(asked).toEqual([
      "POST /api/v1/employer/companies/c1/postings/p1/telegram-post short",
      "POST /api/v1/employer/companies/c1/postings/p1/telegram-post full",
    ]);
    expect(screen.getByRole("radio", { name: "Full" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getAllByRole("link", { name: /Share in Telegram/ })).toHaveLength(2);
  });
});
