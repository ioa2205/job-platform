/**
 * Renders application materials as a clean one-column CV (A4 PDF).
 * DejaVu Sans covers Uzbek Latin (incl. ʻ), Uzbek Cyrillic and Russian.
 */
import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import type { ApplicationMaterials, MaterialLanguage } from "../../db/schema.js";

const require = createRequire(import.meta.url);
const FONT_REGULAR = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf");
const FONT_BOLD = require.resolve("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf");

const TITLES: Record<
  MaterialLanguage,
  { summary: string; experience: string; education: string; skills: string; languages: string; certificates: string }
> = {
  uz: {
    summary: "Men haqimda",
    experience: "Ish tajribasi",
    education: "Ta’lim",
    skills: "Ko‘nikmalar",
    languages: "Tillar",
    certificates: "Sertifikatlar",
  },
  uz_cyrl: {
    summary: "Мен ҳақимда",
    experience: "Иш тажрибаси",
    education: "Таълим",
    skills: "Кўникмалар",
    languages: "Тиллар",
    certificates: "Сертификатлар",
  },
  ru: {
    summary: "О себе",
    experience: "Опыт работы",
    education: "Образование",
    skills: "Навыки",
    languages: "Языки",
    certificates: "Сертификаты",
  },
  en: {
    summary: "Summary",
    experience: "Experience",
    education: "Education",
    skills: "Skills",
    languages: "Languages",
    certificates: "Certificates",
  },
};

const INK = "#1a1a1a";
const MUTED = "#5b6470";
const ACCENT = "#1f3a5f";
const RULE = "#d5dae1";

export async function renderCvPdf(cv: ApplicationMaterials["cv"], lang: MaterialLanguage): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 48, bottom: 48, left: 56, right: 56 },
    info: { Title: cv.fullName ? `CV — ${cv.fullName}` : "CV", Author: cv.fullName ?? "" },
  });
  doc.registerFont("Regular", FONT_REGULAR);
  doc.registerFont("Bold", FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const t = TITLES[lang];

  doc
    .font("Bold")
    .fontSize(20)
    .fillColor(INK)
    .text(cv.fullName ?? "", { width });
  if (cv.headline) doc.moveDown(0.15).font("Regular").fontSize(11.5).fillColor(MUTED).text(cv.headline, { width });
  if (cv.contacts.length) {
    doc
      .moveDown(0.3)
      .font("Regular")
      .fontSize(9.5)
      .fillColor(MUTED)
      .text(cv.contacts.map((c) => c.value).join("   ·   "), { width });
  }

  const section = (title: string) => {
    doc.moveDown(0.9);
    const y = doc.y;
    doc.font("Bold").fontSize(11).fillColor(ACCENT).text(title.toUpperCase(), { width, characterSpacing: 0.6 });
    doc
      .moveTo(doc.page.margins.left, doc.y + 2)
      .lineTo(doc.page.margins.left + width, doc.y + 2)
      .lineWidth(0.6)
      .strokeColor(RULE)
      .stroke();
    doc.y = Math.max(doc.y + 6, y + 18);
  };
  const bullet = (text: string) => {
    doc
      .font("Regular")
      .fontSize(10)
      .fillColor(INK)
      .text(`•  ${text}`, doc.page.margins.left + 10, doc.y, { width: width - 10, paragraphGap: 2 });
  };

  if (cv.summary) {
    section(t.summary);
    doc.font("Regular").fontSize(10).fillColor(INK).text(cv.summary.text, { width, lineGap: 1.5 });
  }
  if (cv.experience.length) {
    section(t.experience);
    cv.experience.forEach((e, i) => {
      if (i > 0) doc.moveDown(0.6);
      doc.font("Bold").fontSize(10.5).fillColor(INK).text(e.title, doc.page.margins.left, doc.y, { width });
      const meta = [e.company, e.period].filter(Boolean).join("   ·   ");
      if (meta) doc.font("Regular").fontSize(9.5).fillColor(MUTED).text(meta, { width });
      if (e.bullets.length) doc.moveDown(0.2);
      for (const b of e.bullets) bullet(b.text);
    });
  }
  if (cv.education.length) {
    section(t.education);
    for (const e of cv.education)
      doc.font("Regular").fontSize(10).fillColor(INK).text(e.text, doc.page.margins.left, doc.y, { width, paragraphGap: 3 });
  }
  if (cv.skills.length) {
    section(t.skills);
    doc
      .font("Regular")
      .fontSize(10)
      .fillColor(INK)
      .text(cv.skills.map((s) => s.text).join(", "), doc.page.margins.left, doc.y, { width, lineGap: 1.5 });
  }
  if (cv.languages.length) {
    section(t.languages);
    doc
      .font("Regular")
      .fontSize(10)
      .fillColor(INK)
      .text(cv.languages.map((l) => l.text).join("   ·   "), doc.page.margins.left, doc.y, { width });
  }
  if (cv.certificates.length) {
    section(t.certificates);
    for (const c of cv.certificates) bullet(c.text);
  }

  doc.end();
  return done;
}
