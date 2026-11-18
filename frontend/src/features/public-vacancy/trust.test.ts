import { describe, expect, it } from "vitest";
import { publicVacancyUrl, telegramShareUrl } from "@/features/employer/share";
import { telegramUrl, websiteUrl } from "@/features/jobs/company-links";
import { applyPath } from "./queries";

describe("company card links (EMPLOYER_ADMIN_PLAN.md M7)", () => {
  it("links only a valid @handle to Telegram", () => {
    expect(telegramUrl("@oilamarket")).toBe("https://t.me/oilamarket");
    expect(telegramUrl("oilamarket")).toBeNull();
    expect(telegramUrl("@ab")).toBeNull();
    expect(telegramUrl("@evil/../x")).toBeNull();
    expect(telegramUrl(null)).toBeNull();
  });

  it("links only https websites", () => {
    expect(websiteUrl("https://oilamarket.uz")).toBe("https://oilamarket.uz");
    expect(websiteUrl("http://oilamarket.uz")).toBeNull();
    expect(websiteUrl("javascript:alert(1)")).toBeNull();
    expect(websiteUrl("not a url")).toBeNull();
    expect(websiteUrl(null)).toBeNull();
  });
});

describe("sharing a live vacancy", () => {
  it("builds the public link on this site", () => {
    expect(publicVacancyUrl("abc", "https://ishbor.uz")).toBe("https://ishbor.uz/v/abc");
  });

  it("builds Telegram's share address with the link and text encoded", () => {
    const share = new URL(telegramShareUrl("https://ishbor.uz/v/abc", "Buxgalter — apply & more"));
    expect(share.origin + share.pathname).toBe("https://t.me/share/url");
    expect(share.searchParams.get("url")).toBe("https://ishbor.uz/v/abc");
    expect(share.searchParams.get("text")).toBe("Buxgalter — apply & more");
  });

  it("sends Apply to the candidate's own page of the vacancy", () => {
    expect(applyPath("abc")).toBe("/jobs/abc");
  });
});
