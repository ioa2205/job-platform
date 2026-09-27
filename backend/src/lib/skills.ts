/**
 * Skill dictionary used to recognize skills in posts and CVs without AI, and to compare skills
 * written differently ("JS" / "JavaScript", "1С" / "1C", "Эксель" / "Excel").
 * Aliases are in normalized form (see text.ts → normalize).
 */
import { normalize } from "./text.js";

const SKILLS: Record<string, string[]> = {
  // Office and business
  "1C": ["1c", "1s", "1c buxgalteriya", "1s buxgalteriya"],
  Excel: ["excel", "eksel", "ms excel"],
  Word: ["ms word", "word"],
  PowerPoint: ["powerpoint", "power point"],
  "Microsoft Office": ["ms office", "microsoft office", "ofis dasturlari", "ofisnie programmi"],
  Accounting: ["buxgalteriya", "buxgalterskiy uchet", "accounting", "buxgalteriya hisobi"],
  "Tax reporting": ["soliq hisoboti", "nalogovaya otchetnost", "soliq", "nalog"],
  Sales: ["sotuv", "prodaji", "sales", "savdo"],
  "Customer service": ["mijozlar bilan ishlash", "rabota s klientami", "customer service", "call markaz", "call center", "kol tsentr"],
  "Cold calling": ["cold calling", "xolodnie zvonki", "sovuq qongiroqlar"],
  CRM: ["crm", "amocrm", "bitrix24", "bitriks24", "bitrix"],
  SMM: ["smm", "instagram marketing"],
  Marketing: ["marketing", "marketolog"],
  Copywriting: ["kopirayting", "copywriting", "kopirayter", "copywriter"],
  "Project management": ["project management", "loyiha boshqaruvi", "upravlenie proektami"],
  HR: ["hr", "recruiting", "rekruting", "podbor personala", "xodimlar tanlash"],
  Logistics: ["logistika", "logistics"],
  "Driving license": ["haydovchilik guvohnomasi", "voditelskie prava", "prava kategorii", "driving license", "prava b"],
  // Design
  Photoshop: ["photoshop", "fotoshop"],
  Illustrator: ["illustrator", "adobe illustrator"],
  Figma: ["figma"],
  CorelDRAW: ["corel", "coreldraw"],
  "Premiere Pro": ["premiere", "premiere pro"],
  "After Effects": ["after effects"],
  AutoCAD: ["autocad", "avtokad"],
  // Software
  JavaScript: ["javascript", "js", "yavaskript"],
  TypeScript: ["typescript", "ts"],
  React: ["react", "react.js", "reactjs"],
  "Vue.js": ["vue", "vue.js", "vuejs"],
  Angular: ["angular"],
  "Next.js": ["next.js", "nextjs"],
  "Node.js": ["node.js", "nodejs", "node"],
  Python: ["python", "piton"],
  Django: ["django"],
  FastAPI: ["fastapi"],
  Java: ["java"],
  Spring: ["spring", "spring boot"],
  Kotlin: ["kotlin"],
  Swift: ["swift"],
  Flutter: ["flutter"],
  Dart: ["dart"],
  "C#": ["c#"],
  ".NET": [".net", "asp.net", "dotnet"],
  "C++": ["c++"],
  Go: ["golang", "go"],
  PHP: ["php"],
  Laravel: ["laravel"],
  SQL: ["sql"],
  PostgreSQL: ["postgresql", "postgres"],
  MySQL: ["mysql"],
  MongoDB: ["mongodb", "mongo"],
  Redis: ["redis"],
  Docker: ["docker"],
  Kubernetes: ["kubernetes", "k8s"],
  Git: ["git", "github", "gitlab"],
  Linux: ["linux"],
  HTML: ["html", "html5"],
  CSS: ["css", "css3", "tailwind", "scss"],
  "REST API": ["rest api", "rest", "restful"],
  "Power BI": ["power bi", "powerbi"],
  "Data analysis": ["data analysis", "analitika dannix", "malumotlar tahlili"],
  QA: ["qa", "testirovanie", "testing", "manual testing"],
  // Languages (spoken)
  English: ["ingliz tili", "angliyskiy", "english", "ingliz"],
  Russian: ["rus tili", "russkiy", "russian"],
  Uzbek: ["ozbek tili", "uzbekskiy", "uzbek"],
  Korean: ["koreys tili", "koreyskiy", "korean"],
  Turkish: ["turk tili", "tureckiy", "turkish"],
  Chinese: ["xitoy tili", "kitayskiy", "chinese"],
};

// Short aliases ("js", "go", "ts", "hr", "qa", "word", "node", "rest", "git") only count as whole words.
const MATCHERS: Array<[RegExp, string]> = Object.entries(SKILLS).flatMap(([skill, aliases]) =>
  aliases.map((alias): [RegExp, string] => {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\#]/g, "\\$&").replace(/ /g, "\\s");
    return [new RegExp(`(^|[\\s,/(])${escaped}(?=$|[\\s,/)])`), skill];
  }),
);

export function findSkills(text: string): string[] {
  const n = ` ${normalize(text)} `;
  const found = new Set<string>();
  for (const [re, skill] of MATCHERS) if (re.test(n)) found.add(skill);
  return [...found];
}

/** Canonical name for a skill written any way; unknown skills keep their original spelling. */
export function canonicalSkill(name: string): string {
  const n = normalize(name);
  for (const [skill, aliases] of Object.entries(SKILLS)) {
    if (normalize(skill) === n || aliases.includes(n)) return skill;
  }
  return name.trim();
}

export const SPOKEN_LANGUAGES = new Set(["English", "Russian", "Uzbek", "Korean", "Turkish", "Chinese"]);
