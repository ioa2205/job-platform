/**
 * HeadHunter (hh.uz) connector through the official API (https://api.hh.ru, host=hh.uz).
 * Anonymous access is refused (403) as of Sep 2026, so this needs an application token from dev.hh.ru
 * (HH_APP_TOKEN). Until then the HH source stays disabled.
 *
 * NOT YET VERIFIED against the live API — see PROGRESS.md.
 */
import { config } from "../../config.js";
import { fetchTrusted, HttpError } from "../../lib/http.js";

type HhVacancy = {
  id: string;
  name: string;
  alternate_url: string;
  published_at: string;
  employer?: { name?: string };
  area?: { name?: string };
  salary?: { from?: number | null; to?: number | null; currency?: string | null; gross?: boolean | null } | null;
  schedule?: { name?: string } | null;
  experience?: { name?: string } | null;
  snippet?: { requirement?: string | null; responsibility?: string | null } | null;
  address?: { raw?: string | null } | null;
};

export type HhItem = { id: string; url: string; text: string; postedAt: Date };

const strip = (s: string | null | undefined) => (s ?? "").replace(/<[^>]+>/g, "").trim();

/** Formats an HH vacancy as plain text so it goes through the same extraction as any other post. */
export function hhToText(v: HhVacancy): string {
  const cur = v.salary?.currency === "RUR" ? "RUB" : (v.salary?.currency ?? "");
  const salary =
    v.salary && (v.salary.from || v.salary.to)
      ? `Зарплата: ${v.salary.from ? `от ${v.salary.from} ` : ""}${v.salary.to ? `до ${v.salary.to} ` : ""}${cur}${v.salary.gross === false ? " на руки" : ""}`
      : "";
  return [
    `Вакансия: ${v.name}`,
    v.employer?.name ? `Компания: ${v.employer.name}` : "",
    salary,
    v.area?.name ? `Город: ${v.area.name}` : "",
    v.address?.raw ? `Адрес: ${v.address.raw}` : "",
    v.schedule?.name ? `График: ${v.schedule.name}` : "",
    v.experience?.name ? `Опыт: ${v.experience.name}` : "",
    v.snippet?.requirement ? `Требования:\n${strip(v.snippet.requirement)}` : "",
    v.snippet?.responsibility ? `Обязанности:\n${strip(v.snippet.responsibility)}` : "",
    `Откликнуться: ${v.alternate_url}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Vacancies published after `since` in Uzbekistan (area 97), newest first, up to `pages` × 100. */
export async function fetchHhVacancies(since: Date | null, pages = 3): Promise<HhItem[]> {
  if (!config.HH_APP_TOKEN) throw new HttpError("HH_APP_TOKEN is not set; register an app at https://dev.hh.ru");
  const items: HhItem[] = [];
  for (let page = 0; page < pages; page++) {
    const params = new URLSearchParams({
      host: config.HH_HOST,
      area: "97",
      per_page: "100",
      page: String(page),
      order_by: "publication_time",
    });
    if (since) params.set("date_from", since.toISOString().replace(/\.\d{3}Z$/, "+0000"));
    const res = await fetchTrusted(`https://api.hh.ru/vacancies?${params}`, {
      headers: {
        authorization: `Bearer ${config.HH_APP_TOKEN}`,
        "user-agent": config.HH_USER_AGENT,
        "hh-user-agent": config.HH_USER_AGENT,
      },
      timeoutMs: 20_000,
    });
    if (res.status !== 200) throw new HttpError(`HH API returned ${res.status}`, res.status);
    const body = JSON.parse(res.body.toString("utf8")) as { items: HhVacancy[]; pages: number };
    for (const v of body.items) items.push({ id: v.id, url: v.alternate_url, text: hhToText(v), postedAt: new Date(v.published_at) });
    if (page + 1 >= body.pages) break;
  }
  return items;
}
