import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createTranslator } from "@/i18n";
import { I18nContext } from "@/i18n/context";
import type { SubmissionRow } from "./submissions";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
const { BulkRejectDialog } = await import("./BulkAnswer");

const row = (id: string, stage: SubmissionRow["stage"], postingId = "p1") => ({ id, stage, postingId }) as SubmissionRow;

function mount(rows: SubmissionRow[], onConfirm = vi.fn()) {
  render(
    <I18nContext value={{ ...createTranslator("en"), setLocale: () => {} }}>
      <QueryClientProvider client={new QueryClient()}>
        <BulkRejectDialog open onOpenChange={() => {}} rows={rows} busy={false} error={null} onConfirm={onConfirm} />
      </QueryClientProvider>
    </I18nContext>,
  );
  return onConfirm;
}

/** The bulk Not a fit dialog (HIRING_PLAN.md H4 frontend 1). */
describe("telling many people at once", () => {
  it("says how many will be told, with the reason, and that it can't be undone", () => {
    const onConfirm = mount([row("a", "viewed"), row("b", "shortlisted")]);
    expect(screen.getByText("2 people will be told: position filled. This can’t be undone.")).toBeInTheDocument();
    expect(screen.queryByText(/haven’t been opened/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("We couldn’t reach them"));
    fireEvent.click(screen.getByRole("button", { name: "Tell them" }));
    expect(onConfirm).toHaveBeenCalledWith("unreachable");
  });

  it("warns about people nobody opened and offers to review just them first", () => {
    mount([row("a", "new"), row("b", "viewed"), row("c", "new")]);
    expect(screen.getByText("2 of them haven’t been opened yet. The checklist can miss things.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review them first" }));
    expect(navigate).toHaveBeenCalledWith({
      to: "/employer/vacancies/$postingId/review",
      params: { postingId: "p1" },
      search: { only: "a,c" },
    });
  });

  it("counts people the employer added apart: we don't tell them", () => {
    mount([row("a", "viewed"), { ...row("b", "viewed"), source: "added" }, { ...row("c", "shortlisted"), source: "added" }]);
    expect(
      screen.getByText("1 person will be told: position filled. This can’t be undone. 2 people you added: tell them yourself."),
    ).toBeInTheDocument();
  });

  it("offers no review shortcut when the unopened people are spread over several vacancies", () => {
    mount([row("a", "new", "p1"), row("b", "new", "p2")]);
    expect(screen.getByText(/2 of them haven’t been opened yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Review them first" })).not.toBeInTheDocument();
  });
});
