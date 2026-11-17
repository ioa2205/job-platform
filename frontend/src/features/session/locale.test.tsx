import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import type { User } from "@/api/types";
import { hasPendingSync, I18nProvider, rememberLocale, useI18n, type Locale } from "@/i18n";
import { useChangeLocale, useLocaleSync } from "./locale";
import { sessionKeys, useMe } from "./queries";

vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});

const user: User = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "locale@example.com",
  phone: null,
  displayName: "Aziza",
  avatarUrl: null,
  locale: "en",
  role: "candidate",
  paused: false,
  onboardingStep: "done",
  discoveryReady: true,
  telegram: { linked: false, username: null },
  google: { linked: false },
  hasPassword: true,
  homeWorkspace: "candidate",
  companies: [],
  createdAt: "2026-10-25T00:00:00Z",
};

function Controls() {
  const me = useMe().data;
  useLocaleSync(me);
  const { locale } = useI18n();
  const change = useChangeLocale();
  return (
    <>
      <output aria-label="Current language">{locale}</output>
      {(["en", "ru", "uz-Latn", "uz-Cyrl"] as const).map((option) => (
        <button key={option} onClick={() => change(option)}>
          {option}
        </button>
      ))}
    </>
  );
}

const clients: QueryClient[] = [];
afterEach(() => {
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vi.unstubAllGlobals();
});

function mount(me: User | null = user, locale: Locale = "en") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  clients.push(client);
  client.setQueryData(sessionKeys.me, me);
  const requests: Array<{ request: Request; respond: (response: Response) => void }> = [];
  vi.stubGlobal("fetch", (request: Request) => new Promise<Response>((respond) => requests.push({ request, respond })));
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale={locale}>
        <Controls />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return {
    client,
    requests,
    click: (next: Locale) => userEvent.click(screen.getByRole("button", { name: next })),
    language: () => screen.getByRole("status", { name: "Current language" }),
    respond: async (index: number, locale: User["locale"], status = 200) => {
      await act(async () =>
        requests[index]!.respond(
          Response.json(status === 200 ? { user: { ...user, locale } } : { error: { code: "internal" } }, { status }),
        ),
      );
    },
  };
}

describe("interface language synchronization", () => {
  it("keeps a new language visible while the account save is still pending", async () => {
    const view = mount();
    await view.click("uz-Latn");
    expect(view.language()).toHaveTextContent("uz-Latn");
    expect(hasPendingSync()).toBe(true);
    await waitFor(() => expect(view.requests).toHaveLength(1));
    expect(await view.requests[0]!.request.clone().json()).toEqual({ locale: "uz" });
    expect(view.requests[0]!.request.headers.get("X-Requested-With")).toBe("fetch");
    await view.respond(0, "uz");
    await waitFor(() => expect(hasPendingSync()).toBe(false));
    expect(view.language()).toHaveTextContent("uz-Latn");
  });

  it("serializes rapid choices and keeps the latest choice through earlier responses", async () => {
    const view = mount();
    await view.click("ru");
    await view.click("uz-Cyrl");
    await view.click("en");
    expect(view.language()).toHaveTextContent("en");
    expect(view.requests).toHaveLength(1);
    await view.respond(0, "ru");
    await waitFor(() => expect(view.requests).toHaveLength(2));
    expect(view.language()).toHaveTextContent("en");
    expect(hasPendingSync()).toBe(true);
    await view.respond(1, "uz");
    await waitFor(() => expect(view.requests).toHaveLength(3));
    expect(view.language()).toHaveTextContent("en");
    await view.respond(2, "en");
    await waitFor(() => expect(hasPendingSync()).toBe(false));
    expect(view.client.getQueryData<User>(sessionKeys.me)?.locale).toBe("en");
  });

  it("keeps a failed choice on this device without a retry loop or rollback", async () => {
    const view = mount();
    await view.click("ru");
    await waitFor(() => expect(view.requests).toHaveLength(1));
    await view.respond(0, "ru", 503);
    await waitFor(() => expect(view.client.isMutating()).toBe(0));
    expect(view.language()).toHaveTextContent("ru");
    expect(hasPendingSync()).toBe(true);
    expect(view.requests).toHaveLength(1);
    expect(view.client.getQueryData<User>(sessionKeys.me)?.locale).toBe("en");
  });

  it("saves a signed-out choice after sign-in", async () => {
    const view = mount(null);
    await view.click("uz-Cyrl");
    expect(view.language()).toHaveTextContent("uz-Cyrl");
    expect(view.requests).toHaveLength(0);
    await act(async () => {
      view.client.setQueryData(sessionKeys.me, user);
    });
    await waitFor(() => expect(view.requests).toHaveLength(1));
    await view.respond(0, "uz");
    await waitFor(() => expect(hasPendingSync()).toBe(false));
    expect(view.language()).toHaveTextContent("uz-Cyrl");
  });

  it("keeps the device's Uzbek script without an unnecessary account write", async () => {
    const view = mount({ ...user, locale: "uz" }, "uz-Latn");
    await view.click("uz-Cyrl");
    expect(view.language()).toHaveTextContent("uz-Cyrl");
    expect(view.requests).toHaveLength(0);
    expect(hasPendingSync()).toBe(false);
  });

  it("loads the account language when there is no pending device choice", () => {
    const view = mount({ ...user, locale: "ru" });
    expect(view.language()).toHaveTextContent("ru");
    expect(view.requests).toHaveLength(0);
  });

  it("resumes an unsaved device choice after a reload", async () => {
    rememberLocale("uz-Cyrl", { pendingSync: true });
    const view = mount(user, "uz-Cyrl");
    await waitFor(() => expect(view.requests).toHaveLength(1));
    await view.respond(0, "uz");
    await waitFor(() => expect(hasPendingSync()).toBe(false));
    expect(view.language()).toHaveTextContent("uz-Cyrl");
  });

  it("does not restore a signed-out user when an old save finishes", async () => {
    const view = mount();
    await view.click("ru");
    await waitFor(() => expect(view.requests).toHaveLength(1));
    await act(async () => {
      view.client.setQueryData(sessionKeys.me, null);
    });
    await view.respond(0, "ru");
    await waitFor(() => expect(view.client.isMutating()).toBe(0));
    expect(view.client.getQueryData(sessionKeys.me)).toBeNull();
  });

  it("does not undo other account edits when a slow locale response arrives", async () => {
    const view = mount();
    await view.click("ru");
    await waitFor(() => expect(view.requests).toHaveLength(1));
    await act(async () => {
      view.client.setQueryData(sessionKeys.me, { ...user, displayName: "Updated name", paused: true });
    });
    await view.respond(0, "ru");
    await waitFor(() => expect(view.client.isMutating()).toBe(0));
    expect(view.client.getQueryData<User>(sessionKeys.me)).toMatchObject({ displayName: "Updated name", paused: true, locale: "ru" });
  });

  it("does not let an older failed save replace the newest device choice", async () => {
    const view = mount();
    await view.click("ru");
    await view.click("uz-Cyrl");
    await view.respond(0, "ru", 503);
    await waitFor(() => expect(view.requests).toHaveLength(2));
    expect(view.language()).toHaveTextContent("uz-Cyrl");
    expect(window.localStorage.getItem("ui.locale")).toBe("uz-Cyrl");
    await view.respond(1, "uz");
    await waitFor(() => expect(hasPendingSync()).toBe(false));
    expect(view.language()).toHaveTextContent("uz-Cyrl");
  });
});
