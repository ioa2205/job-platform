import { describe, expect, it } from "vitest";
import type { Fact } from "@/api/types";
import { contactDrafts, contactProblem, webLink } from "./contacts";
import { contactDisplay, periodDisplay } from "@/features/applications/cv";

describe("professional contacts", () => {
  it("makes optional fields discoverable and preserves imported and extra links", () => {
    const facts: Fact[] = [
      {
        id: "linkedin",
        source: "cv",
        createdAt: "2026-09-30T00:00:00Z",
        kind: "contact",
        status: "suggested",
        text: "https://linkedin.com/in/aziza",
        data: { type: "link", value: "https://linkedin.com/in/aziza" },
      },
      {
        id: "work",
        source: "cv",
        createdAt: "2026-09-30T00:00:00Z",
        kind: "contact",
        status: "confirmed",
        text: "https://work.example.com",
        data: { label: "Selected work" },
      },
      {
        id: "old",
        source: "cv",
        createdAt: "2026-09-30T00:00:00Z",
        kind: "contact",
        status: "rejected",
        text: "old@example.com",
        data: { type: "email" },
      },
    ];
    const drafts = contactDrafts(facts);
    expect(drafts.map((item) => item.type)).toEqual(["email", "phone", "linkedin", "github", "website"]);
    expect(drafts[0]?.value).toBe("");
    expect(drafts[2]?.id).toBe("linkedin");
    expect(drafts[4]?.label).toBe("Selected work");
  });
  it("accepts addresses without https and rejects unsafe URLs and wrong platforms", () => {
    expect(webLink("github.com/aziza")).toBe("https://github.com/aziza");
    expect(contactProblem({ type: "linkedin", value: "github.com/aziza" })).toBe("invalidLink");
    expect(contactProblem({ type: "github", value: "" })).toBeNull();
    expect(contactProblem({ type: "email", value: "bad" })).toBe("invalidEmail");
    expect(contactProblem({ type: "phone", value: "phone" })).toBe("invalidPhone");
    for (const value of ["javascript:alert(1)", "https://user:secret@example.com", "data:text/html,hello"])
      expect(webLink(value)).toBeNull();
  });
  it("displays exact destinations with real link targets and localized date ranges", () => {
    expect(contactDisplay({ type: "link", value: "https://github.com/aziza" })).toEqual({
      text: "github.com/aziza",
      href: "https://github.com/aziza",
    });
    expect(contactDisplay({ type: "website", value: "https://work.example.com", label: "My work" }).text).toBe("My work: work.example.com");
    expect(contactDisplay({ type: "other", value: "javascript:alert(1)" }).href).toBeNull();
    expect(periodDisplay("2024-03 – present", "en")).toBe("Mar 2024 – present");
    expect(periodDisplay(null, "ru")).toBe("");
  });
  it("keeps repository paths and query strings, without making malformed contacts clickable", () => {
    expect(contactDisplay({ type: "github", value: "https://github.com/Aziza/Planner?tab=readme#setup", label: "GitHub" })).toEqual({
      text: "github.com/Aziza/Planner?tab=readme#setup",
      href: "https://github.com/Aziza/Planner?tab=readme#setup",
    });
    for (const contact of [
      { type: "email", value: "https://example.com" },
      { type: "phone", value: "123" },
      { type: "linkedin", value: "https://linkedin.com.example.com/person" },
      { type: "website", value: "https://example.com\\path" },
    ])
      expect(contactDisplay(contact).href).toBeNull();
  });
});
