import { describe, expect, it } from "vitest";
import { contactMethods } from "@/features/jobs/format";
import { amountOf, contactLooksValid, contentOf, formOf, sameContent } from "./posting-form";

describe("posting form", () => {
  it("reads typed amounts with spaces, commas and dots, and refuses anything else", () => {
    expect(amountOf("7 000 000")).toBe(7_000_000);
    expect(amountOf("7,000,000")).toBe(7_000_000);
    expect(amountOf("")).toBeNull();
    expect(amountOf("seven")).toBeNull();
    expect(amountOf("-5")).toBeNull();
  });

  it("accepts Uzbek phones and Telegram usernames only", () => {
    expect(contactLooksValid({ type: "phone", value: "+998 90 123 45 67" })).toBe(true);
    expect(contactLooksValid({ type: "phone", value: "90 123 45 67" })).toBe(true);
    expect(contactLooksValid({ type: "phone", value: "123" })).toBe(false);
    expect(contactLooksValid({ type: "telegram", value: "@hr_oila" })).toBe(true);
    expect(contactLooksValid({ type: "telegram", value: "https://t.me/hr_oila" })).toBe(true);
    expect(contactLooksValid({ type: "telegram", value: "@a" })).toBe(false);
  });

  it("turns the typed form into API content and back without losing anything", () => {
    const content = contentOf({
      ...formOf({}),
      title: "  Cashier ",
      description: "Work at the till.",
      responsibilities: ["Serve customers", "", " Count cash "],
      mustHaves: ["Cash register", ""],
      niceToHaves: ["Russian"],
      skills: "1C, Excel,",
      salaryMin: "5 000 000",
      salaryMax: "4 000 000",
      city: "Tashkent",
      workFormat: "office",
      experience: "1,5",
      deadline: "2026-12-01",
      contacts: [
        { type: "phone", value: "+998901234567" },
        { type: "telegram", value: "x" },
      ],
    });
    expect(content).toMatchObject({
      title: "Cashier",
      responsibilities: ["Serve customers", "Count cash"],
      mustHaves: ["Cash register"],
      niceToHaves: ["Russian"],
      skills: ["1C", "Excel"],
      salaryMin: 5_000_000,
      salaryMax: null, // below the minimum: dropped, not refused, so a draft still saves
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      experienceYearsMin: 1.5,
      deadline: "2026-12-01",
      extraContacts: [{ type: "phone", value: "+998901234567" }],
    });
    expect(contentOf(formOf(content))).toEqual(content);
  });

  it("states no currency without an amount, and treats reformatting as no change", () => {
    const blank = contentOf(formOf({}));
    expect(blank.salaryCurrency).toBeNull();
    expect(blank.salaryPeriod).toBeNull();
    const a = { ...formOf({}), salaryMin: "7000000" };
    expect(sameContent(a, { ...a, salaryMin: "7 000 000" })).toBe(true);
    expect(sameContent(a, { ...a, title: "x" })).toBe(false);
  });
});

describe("contact methods", () => {
  it("never offers the platform as a contact until applying on the platform opens", () => {
    const methods = [
      { type: "platform" as const, value: "" },
      { type: "telegram" as const, value: "@hr" },
    ];
    expect(contactMethods(methods).map((m) => m.type)).toEqual(["telegram"]);
  });
});
