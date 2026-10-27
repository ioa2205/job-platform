/** Generate fictional CVs for visual PDF QA; no database, AI or network. */
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ApplicationMaterials } from "../db/schema.js";
import { renderCvPdf } from "../modules/applications/pdf.js";

const cv: ApplicationMaterials["cv"] = {
  fullName: "Aziza Ғуломова",
  headline: "Software Engineer",
  location: "Tashkent, Uzbekistan",
  contacts: [
    { type: "email", value: "aziza@example.com" },
    { type: "phone", value: "+998901234567" },
    { type: "linkedin", value: "https://linkedin.com/in/aziza-example" },
    { type: "github", value: "https://github.com/aziza-example" },
  ],
  summary: {
    text: "Software engineer building accessible interfaces and dependable services. Experienced in bringing product ideas into production and collaborating with design and operations teams.",
    factIds: ["summary"],
  },
  experience: [
    {
      factId: "work1",
      title: "Software Engineer",
      company: "Meridian Studio",
      period: "2024-02 – present",
      location: "Tashkent",
      bullets: [
        "Built an accessible customer portal with TypeScript and React.",
        "Introduced automated API checks and worked with operations to investigate service failures.",
      ].map((text) => ({ text, factIds: ["work1"] })),
    },
    {
      factId: "work2",
      title: "Frontend Developer",
      company: "Community Lab",
      period: "2022-06 – 2024-01",
      location: "Remote",
      bullets: [{ text: "Developed reusable interface components and documented their use for the product team.", factIds: ["work2"] }],
    },
  ],
  projects: [
    {
      factId: "project",
      title: "Community Planner",
      company: null,
      period: "2025-03 – 2026-02",
      url: "https://github.com/aziza-example/community-planner?ref=cv#readme",
      bullets: [
        {
          text: "Created a planning tool that helps volunteers coordinate events and keep track of responsibilities.",
          factIds: ["project"],
        },
      ],
    },
  ],
  education: [
    {
      text: "Bachelor of Software Engineering, Example University",
      title: "Bachelor of Software Engineering",
      institution: "Example University",
      period: "2018-09 – 2022-06",
      factIds: ["education"],
      details: ["Coursework in data structures, databases and human-computer interaction."],
    },
  ],
  skills: ["TypeScript", "React", "Node.js", "PostgreSQL", "Git"].map((text) => ({ text, category: "Engineering", factIds: ["skill"] })),
  languages: [{ text: "O‘zbek tili · English · Русский", factIds: ["language"] }],
  certificates: [],
};
const destination = resolve(process.argv[2] ?? "../output/pdf/cv-designs");
await mkdir(destination, { recursive: true });
for (const template of ["ats", "modern", "classic"] as const) {
  await writeFile(resolve(destination, `${template}.pdf`), await renderCvPdf(cv, "en", template));
}
console.log(`Wrote three fictional CV design samples to ${destination}`);
