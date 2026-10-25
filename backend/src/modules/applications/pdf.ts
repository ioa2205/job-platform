/** Reference CV layout: centered identity, compact contact rows and a single readable A4 column. */
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import type { ApplicationMaterials, CvEntry, MaterialLanguage, SourcedText } from "../../db/schema.js";
import { contactDisplay, webLink } from "../../lib/cv-links.js";
import { cvLayout } from "../../lib/cv-layout.js";
export { contactDisplay as cvContact } from "../../lib/cv-links.js";

const FONT_REGULAR = fileURLToPath(new URL("../../assets/fonts/Inter-Regular.ttf", import.meta.url));
const FONT_BOLD = fileURLToPath(new URL("../../assets/fonts/Inter-Bold.ttf", import.meta.url));
const FONT_SEMIBOLD = fileURLToPath(new URL("../../assets/fonts/Inter-SemiBold.ttf", import.meta.url));

export const CV_TITLES = {
  en: {
    summary: "Summary",
    experience: "Experience",
    education: "Education",
    projects: "Projects",
    skills: "Skills",
    languages: "Languages",
    certificates: "Certifications",
    volunteering: "Volunteering",
    achievements: "Achievements",
    links: "Additional links",
  },
  ru: {
    summary: "О себе",
    experience: "Опыт работы",
    education: "Образование",
    projects: "Проекты",
    skills: "Навыки",
    languages: "Языки",
    certificates: "Сертификаты",
    volunteering: "Волонтёрство",
    achievements: "Достижения",
    links: "Дополнительные ссылки",
  },
  uz: {
    summary: "Men haqimda",
    experience: "Ish tajribasi",
    education: "Ta’lim",
    projects: "Loyihalar",
    skills: "Ko‘nikmalar",
    languages: "Tillar",
    certificates: "Sertifikatlar",
    volunteering: "Ko‘ngillilik",
    achievements: "Yutuqlar",
    links: "Qo‘shimcha havolalar",
  },
  uz_cyrl: {
    summary: "Мен ҳақимда",
    experience: "Иш тажрибаси",
    education: "Таълим",
    projects: "Лойиҳалар",
    skills: "Кўникмалар",
    languages: "Тиллар",
    certificates: "Сертификатлар",
    volunteering: "Кўнгиллилик",
    achievements: "Ютуқлар",
    links: "Қўшимча ҳаволалар",
  },
} satisfies Record<MaterialLanguage, Record<string, string>>;

/** Dates are formatted for display only; the stored facts stay verbatim. */
export function cvPeriod(period: string | null | undefined, lang: MaterialLanguage): string {
  const locale = lang === "uz_cyrl" ? "uz-Cyrl" : lang;
  const months =
    lang === "uz_cyrl"
      ? ["январ", "феврал", "март", "апрел", "май", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"]
      : lang === "uz"
        ? ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"]
        : null;
  return (period ?? "").replace(/\b(\d{4})-(0[1-9]|1[0-2])\b/g, (_, year: string, month: string) =>
    months
      ? `${months[Number(month) - 1]} ${year}`
      : new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
          new Date(Date.UTC(Number(year), Number(month) - 1, 1)),
        ),
  );
}

const INK = "#111111";
const TEXT = "#171717";
const MUTED = "#444444";
const BLUE = "#2563A6";
const RULE = "#D4D4D4";
const BODY = 10.5;
const GAP = 1.2;

export async function renderCvPdf(input: ApplicationMaterials["cv"], lang: MaterialLanguage): Promise<Buffer> {
  const { cv, headerContacts, additionalContacts } = cvLayout(input);
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 24, bottom: 32, left: 32, right: 32 },
    lang: lang === "uz_cyrl" ? "uz-Cyrl" : lang,
    info: { Title: cv.fullName ? `CV — ${cv.fullName}` : "CV", Author: cv.fullName ?? "" },
  });
  doc.registerFont("Regular", FONT_REGULAR).registerFont("Bold", FONT_BOLD).registerFont("Semibold", FONT_SEMIBOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const capacity = bottom() - doc.page.margins.top;
  const height = (text: string, size = BODY, bold = false, available = width) =>
    text
      ? doc
          .font(bold ? "Bold" : "Regular")
          .fontSize(size)
          .heightOfString(text, { width: available, lineGap: GAP })
      : 0;
  const ensure = (needed: number) => {
    if (doc.y > doc.page.margins.top && doc.y + Math.min(needed, capacity) > bottom()) doc.addPage();
  };
  type TextOptions = {
    size?: number;
    bold?: boolean;
    semibold?: boolean;
    color?: string;
    x?: number;
    width?: number;
    align?: "left" | "center" | "right";
    href?: string | null;
  };
  const write = (text: string, options: TextOptions = {}) => {
    if (!text) return;
    doc
      .font(options.semibold ? "Semibold" : options.bold ? "Bold" : "Regular")
      .fontSize(options.size ?? BODY)
      .fillColor(options.color ?? TEXT)
      .text(text, options.x ?? left, doc.y, {
        width: options.width ?? width,
        lineGap: GAP,
        align: options.align ?? "left",
        // Reset on EVERY run: PDFKit otherwise retains links from continued text.
        link: options.href ?? null,
      });
  };
  const richLine = (lead: string, rest: string, options: TextOptions = {}) => {
    doc
      .font(options.semibold ? "Semibold" : "Bold")
      .fontSize(options.size ?? BODY)
      .fillColor(options.color ?? INK)
      .text(lead, left, doc.y, {
        width: options.width ?? width,
        lineGap: GAP,
        continued: !!rest,
        link: options.href ?? null,
      });
    if (rest) doc.font("Regular").fillColor(TEXT).text(rest, { continued: false, link: null });
  };
  const rule = (weight = 0.6) =>
    doc
      .moveTo(left, doc.y)
      .lineTo(left + width, doc.y)
      .lineWidth(weight)
      .strokeColor(RULE)
      .stroke();

  if (cv.fullName) write(cv.fullName, { size: 24, bold: true, color: INK, align: "center" });
  if (cv.headline && cv.headline !== cv.experience[0]?.title) {
    doc.y += 2;
    write(cv.headline, { size: 10.5, color: INK, align: "center" });
  }
  doc.y += 7;
  type Contact = { text: string; href: string | null };
  const contactRows = (items: Contact[]) => {
    const rows: Contact[][] = [];
    let row: Contact[] = [];
    let used = 0;
    const gap = 16;
    const size = 10;
    const itemWidth = (item: Contact) => Math.min(width, doc.font("Regular").fontSize(size).widthOfString(item.text) + 1);
    for (const item of items.filter((item) => item.text)) {
      const measured = itemWidth(item);
      if (row.length && used + gap + measured > width) {
        rows.push(row);
        row = [];
        used = 0;
      }
      used += (row.length ? gap : 0) + measured;
      row.push(item);
    }
    if (row.length) rows.push(row);
    for (const row of rows) {
      const widths = row.map(itemWidth);
      const rowHeight = Math.max(...row.map((item, index) => height(item.text, size, false, widths[index]!)));
      ensure(rowHeight + 4);
      const y = doc.y;
      let x = left + (width - widths.reduce((sum, value) => sum + value, 0) - (row.length - 1) * gap) / 2;
      for (const [index, item] of row.entries()) {
        doc.y = y;
        write(item.text, { x, width: widths[index], size, href: item.href, color: TEXT });
        x += widths[index]! + gap;
      }
      doc.y = y + rowHeight + 4;
    }
  };
  contactRows([
    ...(cv.location ? [{ text: cv.location, href: null }] : []),
    ...headerContacts.filter((c) => ["email", "phone"].includes(c.type)).map(contactDisplay),
  ]);
  contactRows(headerContacts.filter((c) => !["email", "phone"].includes(c.type)).map(contactDisplay));
  doc.y += 6;
  rule(1);
  doc.y += 2;

  const keepHeight = (total: number, start: number) => (total <= capacity * 0.75 ? total : start);
  const section = (title: string, following: number) => {
    ensure(32 + following);
    doc.y += 10;
    write(title.toUpperCase(), { size: 12, bold: true, color: INK });
    doc.y += 2;
    rule();
    doc.y += 6;
  };
  const cleanBullet = (text: string) => text.trim().replace(/^[•*-]\s+/, "");
  const bulletHeight = (text: string) => height(cleanBullet(text), BODY, false, width - 12) + 2;
  const bullet = (text: string) => {
    const clean = cleanBullet(text);
    if (!clean) return;
    ensure(keepHeight(bulletHeight(clean), 30));
    const y = doc.y;
    write("•", { x: left + 1, width: 9 });
    doc.y = y;
    write(clean, { x: left + 12, width: width - 12 });
    doc.y += 2;
  };
  const headingLayout = (title: string, company: string | null, meta: string) => {
    const label = [title, company].filter(Boolean).join(" | ");
    const rightWidth = meta ? Math.min(width * 0.47, doc.font("Regular").fontSize(9.75).widthOfString(meta) + 2) : 0;
    const titleWidth = width - rightWidth - (meta ? 12 : 0);
    const stacked = height(label, 11.25, true, titleWidth) > 48;
    return {
      rightWidth,
      titleWidth: stacked ? width : titleWidth,
      stacked,
      height: stacked
        ? height(label, 11.25, true) + height(meta, 9.75) + 3
        : Math.max(height(label, 11.25, true, titleWidth), height(meta, 9.75, false, rightWidth)) + 3,
    };
  };
  const heading = (title: string, company: string | null, meta: string, href: string | null = null) => {
    const layout = headingLayout(title, company, meta);
    const y = doc.y;
    richLine(title, company ? ` | ${company}` : "", {
      size: 11.25,
      semibold: true,
      width: layout.titleWidth,
      href,
      color: href ? BLUE : INK,
    });
    const titleBottom = doc.y;
    if (meta) {
      if (!layout.stacked) doc.y = y + 1;
      write(meta, {
        size: 9.75,
        color: MUTED,
        x: layout.stacked ? left : left + width - layout.rightWidth,
        width: layout.stacked ? width : layout.rightWidth,
        align: layout.stacked ? "left" : "right",
      });
    }
    // A very long legacy title can flow to another page: don't restore an earlier page's y coordinate.
    doc.y = (layout.stacked ? doc.y : Math.max(titleBottom, doc.y)) + 3;
  };
  const entryMeta = (entry: CvEntry) => [cvPeriod(entry.period, lang), entry.location].filter(Boolean).join(" | ");
  const entryHeight = (entry: CvEntry) =>
    headingLayout(entry.title, entry.company, entryMeta(entry)).height +
    entry.bullets.reduce((sum, item) => sum + bulletHeight(item.text), 0);
  const entryStart = (entry: CvEntry) =>
    Math.min(headingLayout(entry.title, entry.company, entryMeta(entry)).height, 60) +
    (entry.bullets[0] ? Math.min(bulletHeight(entry.bullets[0].text), 40) : 0);
  const entries = (items: CvEntry[], title: string) => {
    if (!items.length) return;
    section(title, keepHeight(entryHeight(items[0]!), entryStart(items[0]!)));
    for (const [index, entry] of items.entries()) {
      ensure((index ? 7 : 0) + keepHeight(entryHeight(entry), entryStart(entry)));
      if (index && doc.y > doc.page.margins.top) doc.y += 7;
      const href = entry.url ? webLink(entry.url) : null;
      heading(entry.title, entry.company, entryMeta(entry), href);
      for (const item of entry.bullets) bullet(item.text);
    }
  };
  const t = CV_TITLES[lang];
  if (cv.summary?.text) {
    section(t.summary, keepHeight(height(cv.summary.text), 30));
    write(cv.summary.text);
  }
  entries(cv.experience, t.experience);
  if (cv.education.length) {
    const educationHeight = (item: ApplicationMaterials["cv"]["education"][number]) =>
      item.title
        ? headingLayout(item.title, null, cvPeriod(item.period, lang)).height +
          (item.institution ? height(item.institution) : 0) +
          (item.details ?? []).reduce((sum, detail) => sum + bulletHeight(detail), 0)
        : height(item.text);
    section(t.education, keepHeight(educationHeight(cv.education[0]!), 60));
    for (const [index, item] of cv.education.entries()) {
      ensure((index ? 7 : 0) + keepHeight(educationHeight(item), 60));
      if (index && doc.y > doc.page.margins.top) doc.y += 7;
      if (item.title) {
        heading(item.title, null, cvPeriod(item.period, lang));
        if (item.institution) write(item.institution);
        for (const detail of item.details ?? []) bullet(detail);
      } else write(item.text);
    }
  }
  entries(cv.projects ?? [], t.projects);
  if (cv.skills.length || cv.languages.length) {
    const groups = new Map<string, string[]>();
    for (const skill of cv.skills) groups.set(skill.category ?? "", [...(groups.get(skill.category ?? "") ?? []), skill.text]);
    const lines = [...groups].map(([label, values]) => ({ label, text: values.join(", ") }));
    if (cv.languages.length) lines.push({ label: t.languages, text: cv.languages.map((item) => item.text).join(", ") });
    section(t.skills, Math.min(height(lines[0]!.text), 40));
    for (const { label, text } of lines) {
      ensure(keepHeight(height(`${label}: ${text}`, BODY, true), 30));
      if (label) richLine(`${label}: `, text);
      else write(text);
      doc.y += 4;
    }
  }
  const bullets = (title: string, items: SourcedText[]) => {
    if (!items.length) return;
    const total = items.reduce((sum, item) => sum + bulletHeight(item.text), 0);
    // Short lists belong together; a final certification should not open a new page alone.
    section(title, total <= capacity / 4 ? total : keepHeight(bulletHeight(items[0]!.text), 30));
    for (const item of items) bullet(item.text);
  };
  bullets(t.certificates, cv.certificates);
  bullets(t.achievements, cv.achievements ?? []);
  entries(cv.volunteering ?? [], t.volunteering);
  if (additionalContacts.length) {
    section(t.links, 20);
    for (const contact of additionalContacts) {
      const item = contactDisplay(contact);
      ensure(height(item.text));
      write(item.text, { href: item.href, color: item.href ? BLUE : TEXT });
    }
  }
  doc.end();
  return done;
}
