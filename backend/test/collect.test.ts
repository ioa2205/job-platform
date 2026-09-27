import { describe, expect, it } from "vitest";
import { parseChannelHandle, parseChannelPage, parsePostLink } from "../src/modules/sources/telegram.js";
import { __test, mergeApplyMethods } from "../src/modules/vacancies/extract.js";
import { fetchUntrusted, isPublicAddress } from "../src/lib/http.js";
import { extractContacts } from "../src/lib/text.js";

// Synthetic page with the same structure as https://t.me/s/<channel> (no real people's data).
const message = (id: number, html: string, extra = "") => `
<div class="tgme_widget_message_wrap js-widget_message_wrap">
  <div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="testjobs/${id}">
    ${extra}
    <div class="tgme_widget_message_text js-message_text" dir="auto">${html}</div>
    <div class="tgme_widget_message_footer"><a class="tgme_widget_message_date" href="https://t.me/testjobs/${id}"><time datetime="2026-09-27T07:05:07+00:00" class="time">12:05</time></a></div>
  </div>
</div>`;

const PAGE = `<html><body>
<div class="tgme_channel_info_header_title"><span dir="auto">Test Jobs</span></div>
${message(
  101,
  `<b>Xodim kerak:</b><br/><br/><i class="emoji" style="background-image:url('x.png')"><b>🏢</b></i> Kompaniya: <b>Anor Bank</b><br/>` +
    `Lavozim: Buxgalter<br/>💰 Maosh: 6-8 mln so'm<br/>📍 Manzil: Toshkent, Chilonzor<br/>` +
    `Talablar:<br/>- 2 yil tajriba<br/>- 1C va Excel bilishi<br/>- Rus tili<br/>` +
    `📩 Rezyume: <a href="https://t.me/anor_hr" target="_blank">@anor_hr</a>, <a href="mailto:hr@anor.example">hr@anor.example</a><br/>` +
    `<a href="?q=%23vakansiya">#vakansiya</a>`,
)}
${message(
  102,
  `<b>Ish joyi kerak:</b><br/>Xodim: Test Person<br/>Texnologiya: Python<br/>Telegram: <a href="https://t.me/test_person">@test_person</a>`,
)}
${message(
  103,
  `Требуется оператор call-центра. Зарплата от 4 000 000 сум. Анкета: <a href="https://forms.gle/AbC123">заполнить</a>`,
  `<a class="tgme_widget_message_photo_wrap" style="width:800px;background-image:url('https://cdn4.telesco.pe/file/abc.jpg')"></a>`,
)}
</body></html>`;

describe("telegram channel page", () => {
  const page = parseChannelPage(PAGE, "testjobs");

  it("reads title and posts", () => {
    expect(page.title).toBe("Test Jobs");
    expect(page.posts.map((p) => p.id)).toEqual([101, 102, 103]);
    expect(page.posts[0]!.url).toBe("https://t.me/testjobs/101");
    expect(page.posts[0]!.postedAt?.toISOString()).toBe("2026-09-27T07:05:07.000Z");
  });

  it("keeps line breaks, emoji and hidden link targets", () => {
    const text = page.posts[0]!.text;
    expect(text).toContain("Maosh: 6-8 mln so'm\n");
    expect(text).toContain("🏢");
    expect(text).toContain("@anor_hr");
    expect(page.posts[2]!.text).toContain("заполнить (https://forms.gle/AbC123)");
  });

  it("collects image URLs", () => {
    expect(page.posts[2]!.imageUrls).toEqual(["https://cdn4.telesco.pe/file/abc.jpg"]);
  });

  it("parses handles and post links", () => {
    expect(parseChannelHandle("@UstozShogird")).toBe("UstozShogird");
    expect(parseChannelHandle("https://t.me/s/ishbor")).toBe("ishbor");
    expect(parseChannelHandle("bad name!")).toBeNull();
    expect(parsePostLink("https://t.me/ishbor/4521")).toEqual({ channel: "ishbor", postId: 4521 });
  });
});

describe("rule-based vacancy extraction", () => {
  const page = parseChannelPage(PAGE, "testjobs");
  const extract = (text: string) => __test.heuristicExtract({ text, images: [], url: null });

  it("extracts a structured Uzbek vacancy", () => {
    const r = extract(page.posts[0]!.text);
    expect(r.kind).toBe("vacancy");
    const v = r.vacancies[0]!;
    expect(v).toMatchObject({
      title: "Buxgalter",
      company: "Anor Bank",
      salaryMin: 6_000_000,
      salaryMax: 8_000_000,
      salaryCurrency: "UZS",
      city: "Tashkent",
      experienceYearsMin: 2,
      postLanguage: "uz_latn",
    });
    expect(v.skills).toEqual(expect.arrayContaining(["1C", "Excel"]));
    expect(v.languagesRequired).toContain("Russian");
    expect(v.requirements).toEqual(["2 yil tajriba", "1C va Excel bilishi", "Rus tili"]);
    expect(v.applyMethods).toEqual(
      expect.arrayContaining([
        { type: "telegram", value: "anor_hr" },
        { type: "email", value: "hr@anor.example" },
      ]),
    );
  });

  it("recognizes job seeker posts", () => {
    expect(extract(page.posts[1]!.text)).toMatchObject({ kind: "job_seeker", vacancies: [] });
  });

  it("extracts a Russian vacancy with a form link", () => {
    const v = extract(page.posts[2]!.text).vacancies[0]!;
    expect(v.title.toLowerCase()).toContain("оператор");
    expect(v.salaryMin).toBe(4_000_000);
    expect(v.salaryMax).toBeNull();
    expect(v.applyMethods).toContainEqual({ type: "form", value: "https://forms.gle/AbC123" });
    expect(v.postLanguage).toBe("ru");
  });

  it("ignores posts that are not vacancies", () => {
    expect(extract("Bugun ob-havo yaxshi. Hammaga omad!").kind).toBe("other");
  });

  it("merges apply methods without duplicates", () => {
    const merged = mergeApplyMethods(
      [{ type: "telegram", value: "@HR_Team" }],
      extractContacts("Yozing: @hr_team yoki https://hh.uz/vacancy/123"),
    );
    expect(merged).toEqual([
      { type: "telegram", value: "hr_team" },
      { type: "hh", value: "https://hh.uz/vacancy/123" },
    ]);
  });
});

describe("outbound link safety", () => {
  it("classifies private and public addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "192.168.0.10",
      "172.20.0.1",
      "169.254.169.254",
      "::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "0.0.0.0",
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["8.8.8.8", "185.199.108.153", "2a00:1450:4001:80b::200e"]) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it("refuses links to private networks and odd schemes", async () => {
    await expect(fetchUntrusted("http://127.0.0.1/admin")).rejects.toThrow(/private/);
    await expect(fetchUntrusted("http://169.254.169.254/latest/meta-data")).rejects.toThrow(/private/);
    await expect(fetchUntrusted("http://localhost:4000/")).rejects.toThrow();
    await expect(fetchUntrusted("file:///etc/passwd")).rejects.toThrow(/http/);
    await expect(fetchUntrusted("http://user:pass@example.com/")).rejects.toThrow(/credentials/);
  });
});
