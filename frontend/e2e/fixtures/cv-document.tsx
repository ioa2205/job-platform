import { createRoot } from "react-dom/client";
import { CvDocument } from "@/features/applications/CvDocument";
import { I18nProvider } from "@/i18n";
import type { TailoredCv } from "@/api/types";

const cv: TailoredCv = {
  fullName: "Aziza Karimova",
  headline: "Software engineer",
  location: "Tashkent, Uzbekistan",
  contacts: [
    { type: "email", value: "aziza.career@example.com" },
    { type: "phone", value: "+998 90 123 45 67" },
    { type: "linkedin", value: "https://www.linkedin.com/in/aziza-karimova/" },
    { type: "github", value: "github.com/aziza" },
    { type: "github", value: "https://github.com/aziza/community-planner?tab=readme#setup" },
    { type: "website", label: "Selected work", value: "https://portfolio.example.com/projects/community-planner?source=cv#demo" },
  ],
  summary: {
    text: "Software engineer building accessible tools and reliable services. Experienced in taking a product from an initial idea to a working service, with a focus on clear interfaces and useful outcomes.",
    factIds: ["summary"],
  },
  experience: [
    {
      factId: "experience",
      title: "Software engineer",
      company: "Meridian",
      period: "2023-02 – present",
      location: "Tashkent, Uzbekistan",
      bullets: [
        { text: "Built a planning tool used by 24 colleagues across three teams.", factIds: ["experience"] },
        { text: "Improved onboarding and made the most common workflows accessible by keyboard.", factIds: ["experience"] },
      ],
    },
    {
      factId: "earlier",
      title: "Инженер программного обеспечения",
      company: "Команда образовательных продуктов",
      period: "2021-06 – 2023-01",
      location: "Ташкент",
      bullets: [
        { text: "Разрабатывала инструменты для преподавателей и помогала команде улучшать учебный процесс.", factIds: ["earlier"] },
      ],
    },
  ],
  education: [
    {
      text: "BSc in Engineering, University",
      title: "BSc in Engineering",
      institution: "University",
      period: "2017 – 2021",
      details: ["Graduated with honours"],
      factIds: ["education"],
    },
  ],
  projects: [
    {
      factId: "project",
      title: "Community planner",
      company: null,
      period: null,
      url: "https://github.com/aziza/community-planner?tab=readme#setup",
      bullets: [{ text: "Built a shared calendar to help local volunteers coordinate their work.", factIds: ["project"] }],
    },
  ],
  skills: [
    { category: "Programming", text: "TypeScript, Python, SQL", factIds: ["skill"] },
    { category: "Tools", text: "React, PostgreSQL, Docker, Git", factIds: ["tools"] },
  ],
  languages: [{ text: "Ўзбек тили (она тили), English (C1), Russian (B2)", factIds: ["language"] }],
  certificates: [{ text: "Software development certificate (2023)", factIds: ["certificate"] }],
};

createRoot(document.getElementById("root")!).render(
  <I18nProvider initialLocale="en">
    <CvDocument cv={cv} language="en" />
  </I18nProvider>,
);
