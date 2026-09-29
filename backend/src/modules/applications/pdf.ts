/** Reference CV layout: centered identity, compact contact rows and a single readable A4 column. */
import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import type { ApplicationMaterials, CvEntry, MaterialLanguage, SourcedText } from "../../db/schema.js";
import { webLink } from "../profile/contacts.js";

const require = createRequire(import.meta.url);
const FONT_REGULAR = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf");
const FONT_BOLD = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf");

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
  },
} satisfies Record<MaterialLanguage, Record<string, string>>;

const INK = "#2D3748";
const TEXT = "#4A5568";
const MUTED = "#718096";
const BLUE = "#3182CE";
const RULE = "#E2E8F0";
const BODY = 9.5;
const GAP = 0.7;

export function cvContact(contact: ApplicationMaterials["cv"]["contacts"][number]): { text: string; href: string | null } {
  const value = contact.value.trim();
  if (contact.type === "email" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return { text: value, href: `mailto:${value}` };
  if (contact.type === "phone") return { text: value, href: /^\+?[\d\s().-]+$/.test(value) ? `tel:${value.replace(/[^+\d]/g, "")}` : null };
  if (contact.type === "telegram" && /^@?[a-z\d_]{5,32}$/i.test(value))
    return { text: `@${value.replace(/^@/, "")}`, href: `https://t.me/${value.replace(/^@/, "")}` };
  const href = webLink(value);
  const host = href ? new URL(href).hostname.replace(/^www\./, "") : "";
  return {
    text:
      contact.label ||
      (host === "linkedin.com"
        ? "LinkedIn"
        : host === "github.com"
          ? "GitHub"
          : href
            ? value.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "")
            : value),
    href,
  };
}

/** Dates are formatted for display only; the stored facts stay verbatim. */
export function cvPeriod(period: string | null | undefined, lang: MaterialLanguage): string {
  const locale = lang === "uz_cyrl" ? "uz-Cyrl" : lang;
  return (period ?? "").replace(/\b(\d{4})-(0[1-9]|1[0-2])\b/g, (_, year: string, month: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(Number(year), Number(month) - 1, 1)),
    ),
  );
}

export async function renderCvPdf(cv: ApplicationMaterials["cv"], lang: MaterialLanguage): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 24, bottom: 28, left: 32, right: 32 },
    info: { Title: cv.fullName ? `CV — ${cv.fullName}` : "CV", Author: cv.fullName ?? "" },
  });
  doc.registerFont("Regular", FONT_REGULAR).registerFont("Bold", FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const height = (text: string, size = BODY, bold = false, available = width) =>
    doc
      .font(bold ? "Bold" : "Regular")
      .fontSize(size)
      .heightOfString(text, { width: available, lineGap: GAP });
  const ensure = (needed: number) => {
    if (doc.y + Math.min(needed, bottom() - doc.page.margins.top) > bottom()) doc.addPage();
  };
  const write = (
    text: string,
    options: {
      size?: number;
      bold?: boolean;
      color?: string;
      x?: number;
      width?: number;
      align?: "left" | "center" | "right";
      href?: string | null;
    } = {},
  ) => {
    doc
      .font(options.bold ? "Bold" : "Regular")
      .fontSize(options.size ?? BODY)
      .fillColor(options.color ?? TEXT)
      .text(text, options.x ?? left, doc.y, {
        width: options.width ?? width,
        lineGap: GAP,
        align: options.align ?? "left",
        ...(options.href ? { link: options.href } : {}),
      });
  };
  const rule = (weight = 0.6) =>
    doc
      .moveTo(left, doc.y)
      .lineTo(left + width, doc.y)
      .lineWidth(weight)
      .strokeColor(RULE)
      .stroke();

  if (cv.fullName) write(cv.fullName, { size: 24, bold: true, color: INK, align: "center" });
  if (cv.headline) {
    doc.y += 2;
    write(cv.headline.toUpperCase(), { size: 11, color: BLUE, align: "center" });
  }
  doc.y += 6;
  type Contact = { text: string; href: string | null };
  const contactRows = (items: Contact[]) => {
    const rows: Contact[][] = [[]];
    let used = 0;
    doc.font("Regular").fontSize(9);
    for (const item of items.filter((item) => item.text)) {
      const size = doc.widthOfString(item.text);
      if (used && used + size + 18 > width) {
        rows.push([]);
        used = 0;
      }
      rows[rows.length - 1]!.push(item);
      used += size + (used ? 18 : 0);
    }
    for (const row of rows.filter((row) => row.length)) {
      const total = row.reduce((sum, item) => sum + doc.widthOfString(item.text), 0) + (row.length - 1) * 18;
      let x = left + Math.max(0, (width - total) / 2);
      const y = doc.y;
      let rowHeight = 0;
      for (const item of row) {
        const itemWidth = Math.min(width, doc.widthOfString(item.text) + 1);
        doc.y = y;
        write(item.text, { x, width: itemWidth, size: 9, href: item.href });
        rowHeight = Math.max(rowHeight, doc.y - y);
        x += itemWidth + 18;
      }
      doc.y = y + rowHeight + 3;
    }
  };
  contactRows([
    ...(cv.location ? [{ text: cv.location, href: null }] : []),
    ...cv.contacts.filter((c) => ["email", "phone"].includes(c.type)).map(cvContact),
  ]);
  contactRows(cv.contacts.filter((c) => !["email", "phone"].includes(c.type)).map(cvContact));
  doc.y += 5;
  rule(1.2);
  doc.y += 5;

  const section = (title: string, firstHeight = 25) => {
    ensure(30 + (firstHeight < 360 ? firstHeight : 70));
    doc.y += 8;
    write(title.toUpperCase(), { size: 11.2, bold: true, color: INK });
    doc.y += 1;
    rule();
    doc.y += 6;
  };
  const bullet = (text: string) => {
    const clean = text.replace(/^[•*-]\s+/, "");
    ensure(Math.min(height(clean, BODY, false, width - 13), 36));
    const y = doc.y;
    write("•", { x: left + 2, width: 9 });
    doc.y = y;
    write(clean, { x: left + 13, width: width - 13 });
    doc.y += 1;
  };
  const entryHeight = (entry: CvEntry) =>
    height([entry.title, entry.company].filter(Boolean).join(" | "), 10.5, true, width * 0.64) +
    height([cvPeriod(entry.period, lang), entry.location].filter(Boolean).join(" | "), 8.5, false, width * 0.34) +
    entry.bullets.reduce((sum, item) => sum + height(item.text, BODY, false, width - 13) + 1, 0) +
    9;
  const heading = (title: string, meta: string, href?: string | null) => {
    const rightWidth = meta ? Math.min(195, width * 0.38) : 0;
    const titleWidth = width - rightWidth - (meta ? 12 : 0);
    const y = doc.y;
    write(title, { bold: true, size: 10.5, color: INK, width: titleWidth, href });
    const titleBottom = doc.y;
    if (meta) {
      doc.y = y + 1;
      write(meta, { size: 8.5, color: MUTED, x: left + width - rightWidth, width: rightWidth, align: "right" });
    }
    doc.y = Math.max(titleBottom, doc.y) + 2;
  };
  const entries = (items: CvEntry[], title: string) => {
    if (!items.length) return;
    section(title, entryHeight(items[0]!));
    for (const [index, entry] of items.entries()) {
      // Keep ordinary entries together; exceptionally long entries flow by paragraph across pages.
      const needed = entryHeight(entry);
      ensure(needed < 360 ? needed : 70);
      if (index) doc.y += 6;
      heading(
        [entry.title, entry.company].filter(Boolean).join(" | "),
        [cvPeriod(entry.period, lang), entry.location].filter(Boolean).join(" | "),
        entry.url ? webLink(entry.url) : null,
      );
      for (const item of entry.bullets) bullet(item.text);
    }
  };
  const t = CV_TITLES[lang];
  if (cv.summary?.text) {
    section(t.summary, height(cv.summary.text));
    write(cv.summary.text);
  }
  entries(cv.experience, t.experience);
  if (cv.education.length) {
    const educationHeight = (item: ApplicationMaterials["cv"]["education"][number]) =>
      height(item.title ?? item.text, 10.5, true, width * 0.6) +
      (item.institution ? height(item.institution) : 0) +
      (item.details ?? []).reduce((sum, detail) => sum + height(detail, BODY, false, width - 13) + 1, 0) +
      20;
    section(t.education, educationHeight(cv.education[0]!));
    for (const [index, item] of cv.education.entries()) {
      const needed = educationHeight(item);
      ensure(needed < 360 ? needed : 70);
      if (index) doc.y += 5;
      if (item.title) {
        heading(item.title, cvPeriod(item.period, lang));
        if (item.institution) write(item.institution);
        for (const detail of item.details ?? []) bullet(detail);
      } else write(item.text);
    }
  }
  entries(cv.projects ?? [], t.projects);
  if (cv.skills.length || cv.languages.length) {
    section(t.skills);
    const groups = new Map<string, string[]>();
    for (const skill of cv.skills) groups.set(skill.category ?? "", [...(groups.get(skill.category ?? "") ?? []), skill.text]);
    for (const [category, values] of groups) {
      const line = `${category ? `${category}: ` : ""}${values.join(", ")}`;
      ensure(Math.min(height(line), 36));
      write(line);
      doc.y += 3;
    }
    if (cv.languages.length) {
      doc.y += 4;
      ensure(25);
      write(`${t.languages}: ${cv.languages.map((item) => item.text).join(" · ")}`);
    }
  }
  const bullets = (title: string, items: SourcedText[]) => {
    if (!items.length) return;
    section(title, height(items[0]!.text, BODY, false, width - 13));
    for (const item of items) bullet(item.text);
  };
  bullets(t.certificates, cv.certificates);
  bullets(t.achievements, cv.achievements ?? []);
  entries(cv.volunteering ?? [], t.volunteering);
  doc.end();
  return done;
}
