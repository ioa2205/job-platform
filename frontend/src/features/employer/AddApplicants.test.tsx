import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { File as NodeFile } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "@/api/client";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import { AddApplicants } from "./AddApplicants";

// Keep the real mutation behavior; replace only HTTP at the boundary.
vi.mock("@/api/client", async (importOriginal) => {
  const original = await importOriginal<typeof ApiModule>();
  return { ...original, api: original.createApiClient({ baseUrl: "http://localhost" }) };
});
// jsdom's FormData and File can't be read by Node's Request (which openapi-fetch builds), so the files and the form here
// are Node's own: what the browser does natively.
const NodeFormData = (await new Response(new URLSearchParams("a=1")).formData()).constructor as typeof FormData;
beforeEach(() => vi.stubGlobal("FormData", NodeFormData));
afterEach(() => vi.unstubAllGlobals());

type Reply = { status: number; body: unknown };
const ADD = "POST /api/v1/employer/companies/c1/postings/p1/applicants";
const LIST = "GET /api/v1/employer/companies/c1/postings";

/** Answers each "METHOD path" from its own queue, and records the routes and the content types sent. */
function api(replies: Record<string, Reply[]>) {
  const sent: Array<{ route: string; type: string | null }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
      const request = input as Request;
      const route = `${request.method} ${new URL(request.url).pathname}`;
      sent.push({ route, type: request.headers.get("content-type") });
      const next = replies[route]?.shift();
      if (!next) throw new Error(`unexpected ${route}`);
      return Response.json(next.body, { status: next.status });
    }),
  );
  return sent;
}

function mount(postingId?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={client}>
        <AddApplicants companyId="c1" postingId={postingId} />
      </QueryClientProvider>
    </I18nContext>,
  );
  return userEvent.setup({ applyAccept: false });
}

const file = (bits: BlobPart[], name: string, type: string) => new NodeFile(bits as never, name, { type }) as unknown as File;
const pdf = (name: string, size = 2048) => file([new Uint8Array(size)], name, "application/pdf");

/** "Add applicants" (HIRING_PLAN.md H6 frontend 1). */
describe("adding applicants", () => {
  it("needs the confirmation, then sends each file on its own and shows how each went", async () => {
    const sent = api({
      [ADD]: [
        { status: 201, body: { ids: ["s1"] } },
        { status: 429, body: { error: { code: "added_limit", message: "limit" } } },
      ],
    });
    const user = mount("p1");
    await user.click(screen.getByRole("button", { name: "Add applicants" }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(within(dialog).getByLabelText("Choose files"), [pdf("aziz.pdf"), pdf("dilnoza.pdf")]);
    const add = within(dialog).getByRole("button", { name: "Add 2 applicants" });
    expect(add).toBeDisabled();
    await user.click(within(dialog).getByLabelText("These people sent me their CVs for this vacancy."));
    await user.click(add);
    expect(await within(dialog).findByText("That’s today’s limit for adding applicants. Add the rest tomorrow.")).toBeInTheDocument();
    const rows = within(dialog).getAllByRole("listitem");
    expect(within(rows[0]!).getByText("Added")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Not added")).toBeInTheDocument();
    expect(within(dialog).getByRole("status")).toHaveTextContent("1 applicant added. I’ll read the CV and check it.");
    expect(sent.filter((s) => s.route === ADD)).toHaveLength(2);
    expect(sent.find((s) => s.route === ADD)?.type).toMatch(/^multipart\/form-data/);
    // The refused file can be tried again; the added one is not sent twice.
    expect(within(dialog).getByRole("button", { name: "Add 1 applicant" })).toBeEnabled();
  });

  it("refuses unsupported and oversized files before sending anything", async () => {
    const sent = api({});
    const user = mount("p1");
    await user.click(screen.getByRole("button", { name: "Add applicants" }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(within(dialog).getByLabelText("Choose files"), [
      file(["x"], "notes.txt", "text/plain"),
      pdf("huge.pdf", 10 * 1024 * 1024 + 1),
    ]);
    expect(within(dialog).getByText("I can read PDF, Word (.docx), JPG, PNG and WEBP files.")).toBeInTheDocument();
    expect(within(dialog).getByText("This file is too large. Upload one up to 10 MB.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Add 0 applicants" })).toBeDisabled();
    expect(sent).toHaveLength(0);
  });

  it("takes at most 10 files at a time", async () => {
    api({});
    const user = mount("p1");
    await user.click(screen.getByRole("button", { name: "Add applicants" }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(
      within(dialog).getByLabelText("Choose files"),
      Array.from({ length: 12 }, (_, i) => pdf(`cv-${i}.pdf`, 100 + i)),
    );
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(10);
    expect(within(dialog).getByRole("status")).toHaveTextContent("Up to 10 files at a time. The rest were left out.");
  });

  it("on Applicants, offers only live and paused vacancies", async () => {
    const posting = (id: string, status: string, title: string) => ({ id, status, vacancyId: `v-${id}`, content: { title } });
    api({
      [LIST]: [
        {
          status: 200,
          body: { items: [posting("p1", "published", "Kassir"), posting("p2", "closed", "Old"), posting("p3", "paused", "Sotuvchi")] },
        },
      ],
    });
    const user = mount();
    await user.click(screen.getByRole("button", { name: "Add applicants" }));
    const dialog = await screen.findByRole("dialog");
    const select = await within(dialog).findByLabelText("Vacancy");
    await vi.waitFor(() => expect(within(select).getAllByRole("option")).toHaveLength(3));
    expect(within(select).getByRole("option", { name: "Kassir" })).toBeInTheDocument();
    expect(within(select).getByRole("option", { name: "Sotuvchi" })).toBeInTheDocument();
    expect(within(select).queryByRole("option", { name: "Old" })).not.toBeInTheDocument();
  });

  it("says to publish a vacancy first when none is open", async () => {
    api({ [LIST]: [{ status: 200, body: { items: [] } }] });
    const user = mount();
    await user.click(screen.getByRole("button", { name: "Add applicants" }));
    expect(await screen.findByText("People are added to a live or paused vacancy. Publish one first.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Choose files")).not.toBeInTheDocument();
  });
});
