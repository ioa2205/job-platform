import { normalize } from "./text.js";

/** Conservative role translations. Keep seniority, specialty and all unmatched words. */
const ROLES: Record<string, string[]> = {
  accountant: ["buxgalter", "бухгалтер", "ҳисобчи", "hisobchi"],
  "sales manager": ["sotuv menejeri", "sotuv bo'yicha menejer", "менеджер по продажам", "менеджер продаж", "сотув менежери"],
  "office manager": ["ofis menejeri", "офис менеджер", "офис-менеджер"],
  "customer support": ["qo'llab quvvatlash mutaxassisi", "специалист поддержки", "служба поддержки"],
  "call center operator": ["call markaz operatori", "колл центр оператор", "оператор колл центра", "оператор call центра"],
  "software developer": ["dasturchi", "дастурчи", "программист", "software engineer"],
  "frontend developer": ["frontend dasturchi", "фронтенд разработчик", "frontend разработчик", "front end developer"],
  "backend developer": ["backend dasturchi", "бэкенд разработчик", "backend разработчик", "back end developer"],
  "full stack developer": ["fullstack dasturchi", "fullstack developer", "fullstack разработчик", "фулстек разработчик"],
  "data analyst": ["ma'lumotlar tahlilchisi", "аналитик данных", "маълумотлар таҳлилчиси"],
  "graphic designer": ["grafik dizayner", "графический дизайнер", "график дизайнер"],
  marketer: ["marketolog", "маркетолог"],
  recruiter: ["rekruter", "рекрутер"],
  "project manager": ["loyiha menejeri", "менеджер проектов", "лойиҳа менежери"],
  "product manager": ["mahsulot menejeri", "продакт менеджер", "менеджер продукта"],
  "qa engineer": ["test muhandisi", "тестировщик", "инженер по тестированию", "software tester"],
};
const entries = Object.entries(ROLES)
  .flatMap(([role, aliases]) => [role, ...aliases].map((alias) => ({ alias: normalize(alias), role })))
  .sort((a, b) => b.alias.length - a.alias.length);

export function canonicalRole(title: string): string {
  let value = ` ${normalize(title)} `;
  // Long phrases first; placeholders prevent a second replacement inside a canonical role.
  const replacements: string[] = [];
  for (const { alias, role } of entries) {
    const needle = ` ${alias} `;
    if (value.includes(needle)) {
      const marker = `ROLE${replacements.length}TOKEN`;
      value = value.replaceAll(needle, ` ${marker} `);
      replacements.push(role);
    }
  }
  replacements.forEach((role, i) => {
    value = value.replaceAll(`ROLE${i}TOKEN`, role);
  });
  return value.trim();
}
