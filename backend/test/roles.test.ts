import { describe, expect, it } from "vitest";
import { canonicalRole } from "../src/lib/roles.js";

describe("multilingual role normalization", () => {
  it("matches equivalent titles across Uzbek scripts, Russian and English", () => {
    for (const title of ["Accountant", "Buxgalter", "Бухгалтер", "Ҳисобчи"]) expect(canonicalRole(title)).toBe("accountant");
    for (const title of ["Менеджер по продажам", "Sotuv bo'yicha menejer", "Sales manager"])
      expect(canonicalRole(title)).toBe("sales manager");
  });
  it("keeps specialty and seniority words and does not match substrings", () => {
    expect(canonicalRole("Senior backend dasturchi")).toBe("senior backend developer");
    expect(canonicalRole("Bosh buxgalter")).toBe("bosh accountant");
    expect(canonicalRole("Product manager")).not.toBe(canonicalRole("Project manager"));
    expect(canonicalRole("Salesforce developer")).toBe("salesforce developer");
  });
});
