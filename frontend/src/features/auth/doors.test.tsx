import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { authConfigQueryOptions } from "@/features/session/queries";
import { AuthLayout } from "./AuthLayout";
import { MethodButtons } from "./parts";
import { forgetEmployerNext, isEmployerPath, peekNext, rememberEmployerNext, rememberNext } from "./session";

/** The two doors (LAUNCH_PLAN.md L4): the same accounts, with employer words and a hiring destination. */

beforeEach(() => window.sessionStorage.clear());

const allMethods = {
  telegramEnabled: true,
  googleEnabled: true,
  phoneEnabled: false,
  emailEnabled: true,
  employerEnabled: true,
  employerPublic: true,
};

async function mount(node: ReactNode) {
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: "/", component: () => <>{node}</> });
  const router = createRouter({ routeTree: root.addChildren([page]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  const client = new QueryClient();
  client.setQueryData(authConfigQueryOptions.queryKey, allMethods as never);
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nContext>,
  );
  await screen.findAllByRole("link");
}

describe("where sign-in leads", () => {
  it("knows a hiring destination", () => {
    expect(isEmployerPath("/employer")).toBe(true);
    expect(isEmployerPath("/employer/join?token=abc")).toBe(true);
    expect(isEmployerPath("/employers")).toBe(false);
    expect(isEmployerPath("/employerx")).toBe(false);
    expect(isEmployerPath("/jobs")).toBe(false);
    expect(isEmployerPath(null)).toBe(false);
  });

  it("keeps an invite link when an employer moves between log-in and sign-up", () => {
    rememberNext("/employer/join?token=abc");
    rememberEmployerNext(undefined, "/employer/start");
    expect(peekNext()).toBe("/employer/join?token=abc");
  });

  it("starts an employer from creating a company, not from a job seeker's last page", () => {
    rememberNext("/jobs/12");
    rememberEmployerNext(undefined, "/employer/start");
    expect(peekNext()).toBe("/employer/start");
    rememberEmployerNext("/employer/vacancies", "/employer/start");
    expect(peekNext()).toBe("/employer/vacancies");
  });

  it("does not carry a job seeker into hiring through the job seeker door", () => {
    rememberNext("/employer/start");
    forgetEmployerNext();
    expect(peekNext()).toBeNull();
    rememberNext("/jobs/12");
    forgetEmployerNext();
    expect(peekNext()).toBe("/jobs/12");
  });
});

describe("sign-in methods", () => {
  const names = () => screen.getAllByRole("link").map((link) => link.textContent);

  it("puts Telegram first for job seekers", async () => {
    await mount(<MethodButtons mode="signup" phone={null} />);
    expect(names()).toEqual(["Continue with Telegram", "Continue with Google", expect.stringMatching(/email/i)]);
  });

  it("puts Google and email first for employers, who mostly work at a computer", async () => {
    await mount(<MethodButtons mode="signup" audience="employer" phone={null} />);
    expect(names()).toEqual(["Continue with Google", expect.stringMatching(/email/i), "Continue with Telegram"]);
  });
});

describe("the night panel", () => {
  it("speaks to employers at the employer door", async () => {
    await mount(
      <AuthLayout panel="signup" foot="consent" audience="employer">
        <a href="/x">Form</a>
      </AuthLayout>,
    );
    expect(screen.getByText("For employers · free during the pilot")).toBeInTheDocument();
  });
});
