import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { authConfigQueryOptions } from "@/features/session/queries";
import { SharePosting } from "./SharePosting";

/** The share card hands out a link only where it works for everyone (EMPLOYER_SIDE=on). */

function mount(employerPublic: boolean) {
  const client = new QueryClient();
  client.setQueryData(authConfigQueryOptions.queryKey, { employerEnabled: true, employerPublic } as never);
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>
        <SharePosting vacancyId="0b5c8d0e-0000-4000-8000-000000000001" title="Buxgalter" />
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
});
