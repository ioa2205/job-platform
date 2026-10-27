import { describe, expect, it } from "vitest";
import { profileRevision } from "../src/modules/applications/profile-revision.js";

const fact = {
  id: "one",
  kind: "project",
  text: "Community planner",
  data: { title: "Planner", url: "https://example.com/planner" },
  sortOrder: 1,
  documentId: null,
};
describe("CV content revision", () => {
  it("is stable across database row and JSON object key order", () => {
    const other = { ...fact, id: "two", kind: "skill", text: "TypeScript" };
    expect(profileRevision({ name: "Aziza", facts: [fact, other] })).toBe(
      profileRevision({ name: "Aziza", facts: [other, { ...fact, data: { url: fact.data.url, title: fact.data.title } }] }),
    );
  });
  it("changes for identity, confirmed text, structured details, removals and presentation order", () => {
    const original = profileRevision({ name: "Aziza", facts: [fact] });
    for (const candidate of [
      { name: "Aziza Karimova", facts: [fact] },
      { name: "Aziza", facts: [{ ...fact, text: "New project" }] },
      { name: "Aziza", facts: [{ ...fact, data: { ...fact.data, url: "https://example.com/current" } }] },
      { name: "Aziza", facts: [{ ...fact, sortOrder: 3 }] },
      { name: "Aziza", facts: [] },
    ])
      expect(profileRevision(candidate)).not.toBe(original);
  });
});
