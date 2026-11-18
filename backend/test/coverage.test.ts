/** What a CV mentions (EMPLOYER_ADMIN_PLAN.md M5 step 6): database-free, part of the offline suite. */
import { describe, expect, it } from "vitest";
import type { ApplicationMaterials } from "../src/db/schema.js";
import { coverageOf } from "../src/modules/employers/coverage.js";

const t = (text: string) => ({ text, factIds: [] });

function cv(parts: Partial<ApplicationMaterials["cv"]>): ApplicationMaterials["cv"] {
  return {
    fullName: "Test",
    headline: null,
    contacts: [],
    summary: null,
    experience: [],
    education: [],
    skills: [],
    languages: [],
    certificates: [],
    ...parts,
  };
}

describe("coverageOf", () => {
  it("matches Latin, Cyrillic and Russian spellings of the same skill", () => {
    const result = coverageOf(
      { skills: ["1C", "Excel", "Sales", "CRM"], languagesRequired: [] },
      cv({ skills: [t("1С"), t("Эксель")], summary: t("Опыт в продажах: продажи и работа в Bitrix24") }),
    );
    expect(result.skills.mentioned).toEqual(["1C", "Excel", "Sales", "CRM"]);
    expect(result.skills.notMentioned).toEqual([]);
  });

  it("tells C++, C# and .NET apart", () => {
    const result = coverageOf(
      { skills: ["C++", "C#", ".NET", "Go"], languagesRequired: [] },
      cv({
        experience: [{ factId: "f", title: "Developer", company: null, period: null, bullets: [t("Built services in C# on ASP.NET")] }],
      }),
    );
    expect(result.skills.mentioned).toEqual(["C#", ".NET"]);
    expect(result.skills.notMentioned).toEqual(["C++", "Go"]);
  });

  it("finds skills the dictionary does not know only as whole words", () => {
    const result = coverageOf(
      { skills: ["Figma", "SAP"], languagesRequired: [] },
      cv({ headline: "Designer (Figma)", summary: t("Sapphire jeweller") }),
    );
    expect(result.skills).toEqual({ mentioned: ["Figma"], notMentioned: ["SAP"] });
  });

  it("checks required languages against the CV's languages", () => {
    const result = coverageOf(
      { skills: [], languagesRequired: ["Russian", "English", "Korean"] },
      cv({ languages: [t("Русский язык — свободно"), t("Ingliz tili (B2)")], summary: t("Korean food lover") }),
    );
    expect(result.languages).toEqual({ mentioned: ["Russian", "English"], notMentioned: ["Korean"] });
  });

  it("says not mentioned, never a score, when the CV is silent", () => {
    const result = coverageOf({ skills: ["Excel", "Excel"], languagesRequired: ["Uzbek"] }, cv({}));
    expect(result).toEqual({ skills: { mentioned: [], notMentioned: ["Excel"] }, languages: { mentioned: [], notMentioned: ["Uzbek"] } });
  });
});
