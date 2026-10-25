import { describe, expect, it } from "vitest";
import type { Fact } from "@/api/types";
import { profilePortfolio, profileSummary, projectOf, reviewAction, sourceLabel } from "./profile";

const fact = (kind: Fact["kind"], text: string, data: Record<string, unknown> = {}, status: Fact["status"] = "confirmed") =>
  ({ kind, text, data, status, source: "candidate", createdAt: "2026-09-29T00:00:00Z" }) as Fact;
describe("profile helpers", () => {
  it("places exact project links with the work while preserving personal and ambiguous contacts", () => {
    const portfolio = profilePortfolio([
      fact("project", "Community Planner", { title: "Community Planner", description: "Built a planning tool", start: "2026-10" }),
      fact("contact", "https://github.com/aziza/community-planner", { value: "https://github.com/aziza/community-planner" }),
      fact("contact", "https://github.com/aziza", { value: "https://github.com/aziza" }),
      fact("contact", "https://github.com/aziza/another", { value: "https://github.com/aziza/another", label: "GitHub" }),
      fact("contact", "https://github.com/aziza/community-planner-demo", { label: "Community Planner" }, "suggested"),
      fact("project", "Unconfirmed work", {}, "suggested"),
    ]);
    expect(portfolio.projects).toHaveLength(1);
    expect(portfolio.projects[0]).toMatchObject({
      title: "Community Planner",
      description: "Built a planning tool",
      url: "https://github.com/aziza/community-planner",
      period: "2026-10",
    });
    expect(portfolio.contactFacts).toHaveLength(3);
    expect(portfolio.contactFacts.map((entry) => entry.text)).toContain("https://github.com/aziza/another");
  });
  it("keeps explicit project destinations, edited text and confirmed source recovery", () => {
    const project = {
      ...fact("project", "New title\nEdited description", {
        title: "Stale title",
        description: "Stale description",
        textOnly: true,
        url: "https://work.example.com/build?ref=cv#demo",
      }),
      id: "p1",
    };
    expect(projectOf(project)).toMatchObject({ title: "New title", description: "Edited description" });
    expect(profilePortfolio([project, fact("contact", "https://wrong.example.com", { label: "New title" })]).projects[0]!.url).toBe(
      "https://work.example.com/build?ref=cv#demo",
    );
    expect(
      profilePortfolio([{ ...project, data: {} }], [{ factId: "p1", url: "https://work.example.com/original" }]).projects[0]!.url,
    ).toBe("https://work.example.com/original");
    expect(
      profilePortfolio([{ ...project, data: {} }], [{ factId: "someone-else", url: "https://wrong.example.com" }]).projects[0]!.url,
    ).toBeNull();
  });
  it("leaves conflicting or unsafe destinations unassigned", () => {
    const portfolio = profilePortfolio([
      fact("project", "Planner"),
      fact("contact", "https://one.example.com", { label: "Planner" }),
      fact("contact", "https://two.example.com", { label: "Planner" }),
      fact("contact", "javascript:alert(1)", { label: "Planner" }),
    ]);
    expect(portfolio.projects[0]!.url).toBeNull();
    expect(portfolio.contactFacts).toHaveLength(3);
  });
  it("summarizes only confirmed facts", () => {
    expect(
      profileSummary(
        [
          fact("headline", "Designer"),
          fact("summary", "", { totalYears: 4 }),
          fact("location", "Tashkent", { city: "Tashkent" }),
          fact("headline", "Ignore", {}, "suggested"),
        ],
        (n) => `${n} years`,
      ),
    ).toBe("Designer · 4 years · Tashkent");
  });
  it("identifies provenance and review actions", () => {
    expect(sourceLabel(fact("skill", "Figma"))).toEqual({ source: "candidate", at: "2026-09-29T00:00:00Z" });
    expect(reviewAction({ code: "experience_dates_missing", severity: "important", factId: "a" })).toBe("edit");
    expect(reviewAction({ code: "add_summary", severity: "suggestion" })).toBe("add");
    expect(reviewAction({ code: "confirm_suggested_facts", severity: "important" })).toBe("confirm");
  });
});
