/**
 * Local browser harness for applications on the platform (EMPLOYER_ADMIN_PLAN.md M5): the real API on a dedicated,
 * emptied database with EMPLOYER_SIDE=on and the queue consumers the journey needs (matching a published vacancy,
 * preparing an application without AI, and sending it after the undo window). Postings go live without review so the
 * browser test needs no admin. Nothing leaves the machine: external HTTP is disabled and live connectors are refused.
 *
 * Run (PowerShell: set each variable with $env:NAME='value' first):
 *   NODE_ENV=test AI_PROVIDER=none PROCESS_ROLES=api PORT=4013 \
 *   DATABASE_URL=postgres://jobassistant:jobassistant@localhost:5433/jobassistant_employer_e2e \
 *   CORS_ORIGINS=http://localhost:5176 WEB_APP_URL=http://localhost:5176 pnpm exec tsx src/scripts/employer-test-server.ts
 * then, in frontend: pnpm exec playwright test --config playwright.employer.config.ts --workers=1
 *
 * A second harness beside a running one takes its own database (`.../jobassistant_employer_e2e_<suffix>`) and another
 * PORT, so the two never take each other's queued jobs.
 *
 * EMPLOYER_E2E_FAKE_AI=1 also installs an in-process fake model for writing with the assistant (HIRING_PLAN.md H2):
 * it answers the vacancy draft and check with fixed data (`e2e/employer-writing.spec.ts`), reads applicants by plain
 * word matching (`e2e/employer-review.spec.ts`, HIRING_PLAN.md H3), returns a candidate's CV unchanged as their
 * application materials (so applications still prepare with a model installed) and refuses anything else. No real
 * provider is ever called.
 *
 * EMPLOYER_E2E_UNDO_SECONDS=N (harness only) sends approved applications N seconds after approval instead of after the
 * candidate's undo window (at least 1 minute for real users, unchanged), so specs that need several applicants don't
 * wait minutes each (`e2e/employer-answering.spec.ts`, HIRING_PLAN.md H4). Product code is not changed by it.
 *
 * With the fake model, published vacancies are also translated (`translate-posting`, H10): each text is marked "RU: " or
 * "UZ: ", so `e2e/employer-reach.spec.ts` can tell the translation apart.
 *
 * EMPLOYER_E2E_DIAGNOSTICS=1 (harness only) runs the daily diagnostics every 2 seconds as if four days had passed
 * (`refreshDiagnostics` with a later clock; nothing is backdated), so `e2e/employer-reach.spec.ts` can show the cards.
 *
 * EMPLOYER_E2E_WEEKLY_REPORTS=1 (harness only) makes this week's report, once, for each company that has marked
 * someone hired, with the same code as the Monday job (`reportCompany`), so `e2e/employer-day.spec.ts` (HIRING_PLAN.md
 * H8) can open a report without waiting for Monday 10:00.
 */
import postgres from "postgres";
import { sql } from "drizzle-orm";
import { config } from "../config.js";
import { db, sqlClient } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { buildServer } from "../http/server.js";
import { setAiProvider, type AiProvider } from "../ai/index.js";
import { enqueue, getQueue, stopQueue } from "../jobs/queue.js";
import { sendApplication } from "../modules/applications/sending.js";
import { prepareApplication } from "../modules/applications/service.js";
import { reviewSubmission } from "../modules/employers/assistant/review.js";
import { translatePosting } from "../modules/employers/translation.js";
import { readAddedSubmission } from "../modules/employers/added.js";
import { localDay } from "../modules/employers/activity.js";
import { localMonday, reportCompany } from "../modules/employers/reports.js";
import { refreshDiagnostics } from "../modules/employers/diagnostics.js";
import { matchVacancy } from "../modules/matching/service.js";

const BASE = "jobassistant_employer_e2e";
const url = new URL(config.DATABASE_URL);
// The dedicated database, or one beside it (`jobassistant_employer_e2e_<suffix>`) so a second harness never shares the
// first one's queue: a job taken by the other process would run with that process's settings.
const NAME = url.pathname.slice(1);
if (
  config.NODE_ENV !== "test" ||
  config.AI_PROVIDER !== "none" ||
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  !new RegExp(`^${BASE}(_[a-z0-9]{1,20})?$`).test(NAME)
)
  throw new Error(`Requires NODE_ENV=test, AI_PROVIDER=none and the local ${BASE} database (or ${BASE}_<suffix>)`);
if (config.GOOGLE_CLIENT_ID || config.TELEGRAM_BOT_TOKEN || config.HH_APP_TOKEN || config.PROCESS_ROLES !== "api")
  throw new Error("Browser harness requires API-only roles and no live connector credentials");

const adminUrl = new URL(url);
adminUrl.pathname = "/jobassistant";
const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });
try {
  if (!(await admin`select 1 from pg_database where datname = ${NAME}`).length) await admin.unsafe(`create database "${NAME}"`);
} finally {
  await admin.end();
}
await runMigrations();
// A dedicated generated-data database, never the dev or production one.
await db.execute(sql`truncate users, sources, vacancies, companies, auth_failures, channel_health restart identity cascade`);

config.EMPLOYER_SIDE = "on";
config.EMPLOYER_REVIEW_UNVERIFIED = false;
if (process.env.EMPLOYER_E2E_FAKE_AI === "1") {
  setAiProvider(writingFake());
  // The fake costs nothing and has no price, which the budget would refuse; usage rows are still written.
  config.AI_BUDGET_ENFORCED = false;
}
globalThis.fetch = async () => {
  throw new Error("External HTTP is disabled in the employer browser harness");
};

const app = await buildServer();
const queue = await getQueue();
const one = { localConcurrency: 1, batchSize: 1 };
await queue.work<{ vacancyId: string }>("match-vacancy", one, async (jobs) => {
  for (const job of jobs) await matchVacancy(job.data.vacancyId);
});
await queue.work<{ applicationId: string }>("prepare-application", one, async (jobs) => {
  for (const job of jobs) await prepareApplication(job.data.applicationId);
});
await queue.work<{ applicationId: string }>("send-application", { ...one, pollingIntervalSeconds: 2 }, async (jobs) => {
  for (const job of jobs) await sendApplication(job.data.applicationId);
});
await queue.work<{ submissionId: string }>("review-applicant", { ...one, pollingIntervalSeconds: 1 }, async (jobs) => {
  for (const job of jobs) await reviewSubmission(job.data.submissionId, { lastAttempt: true });
});
await queue.work<{ submissionId: string }>("read-added-cv", { ...one, pollingIntervalSeconds: 1 }, async (jobs) => {
  for (const job of jobs) await readAddedSubmission(job.data.submissionId, { lastAttempt: true });
});
await queue.work<{ postingId: string }>("translate-posting", { ...one, pollingIntervalSeconds: 1 }, async (jobs) => {
  for (const job of jobs) await translatePosting(job.data.postingId);
});
const undoSeconds = Number.parseInt(process.env.EMPLOYER_E2E_UNDO_SECONDS ?? "", 10);
if (Number.isInteger(undoSeconds) && undoSeconds >= 0) {
  // Brings the send time of approved applications forward to N seconds after approval and queues the send; the
  // original job then finds the application sent and skips it.
  const shorten = async () => {
    const due = await db.execute<{ id: string }>(sql`
      update applications set send_at = now()
      where status = 'approved' and send_at > now() and status_changed_at <= now() - make_interval(secs => ${undoSeconds})
      returning id`);
    for (const row of due) await enqueue("send-application", { applicationId: row.id });
  };
  setInterval(() => void shorten().catch((error: unknown) => console.error("undo shortcut failed", error)), 1000).unref();
}
if (process.env.EMPLOYER_E2E_WEEKLY_REPORTS === "1") {
  const report = async () => {
    const week = localDay(localMonday(new Date()));
    const due = await db.execute<{ id: string; name: string }>(sql`
      select c.id, c.name from companies c
      where exists (select 1 from submissions s where s.company_id = c.id and s.stage = 'hired')
        and not exists (select 1 from employer_reports r where r.company_id = c.id and r.week = ${week})`);
    for (const company of due) await reportCompany(company, week);
  };
  setInterval(() => void report().catch((error: unknown) => console.error("weekly report shortcut failed", error)), 2000).unref();
}
if (process.env.EMPLOYER_E2E_DIAGNOSTICS === "1") {
  // The daily diagnostics as if four days had passed, with the same code as the daily job (`refreshDiagnostics`).
  const diagnoseSoon = () => refreshDiagnostics(new Date(Date.now() + 4 * 86_400_000));
  setInterval(() => void diagnoseSoon().catch((error: unknown) => console.error("diagnostics shortcut failed", error)), 2000).unref();
}
await app.listen({ port: config.PORT, host: "127.0.0.1" });
console.log(`Employer test API ready at http://127.0.0.1:${config.PORT}; local generated database, AI and external HTTP disabled`);

const stop = async () => {
  await app.close();
  await stopQueue();
  await sqlClient.end();
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());

/** The fake model for `e2e/employer-writing.spec.ts`: real facts with their words, an invented benefit, proposals. */
function writingFake(): AiProvider {
  const fact = <T>(value: T, source: string) => ({ value, source });
  const answers: Record<string, unknown> = {
    vacancy_draft: {
      transcript: null,
      title: "Kassir",
      description: "Chilonzordagi do'konimizga xushmuomala kassir kerak. Ish smenali, jamoa do'stona va ish joyi qulay.",
      responsibilities: [{ text: "Mijozlarga xizmat ko'rsatish", source: null }],
      mustHaves: [{ text: "Kassa apparati bilan ishlash", source: null }],
      niceToHaves: [],
      skills: [],
      languagesRequired: [],
      facts: {
        salaryMin: fact(5_000_000, "oyiga 5-6 mln"),
        salaryMax: fact(6_000_000, "oyiga 5-6 mln"),
        salaryCurrency: fact("UZS", "so'm"),
        salaryPeriod: fact("month", "oyiga"),
        salaryNegotiable: null,
        schedule: fact("shift", "2/2 smena"),
        workFormat: null,
        city: fact("Toshkent", "Chilonzordagi"),
        address: null,
        experienceYearsMin: null,
        benefits: [{ text: "Bepul tushlik", source: "bepul tushlik" }],
        contacts: [{ type: "phone", value: "+998901234567", source: "Tel 90 123 45 67" }],
      },
      leftOut: ["faqat ayollar"],
    },
    vacancy_check: {
      suggestions: [
        {
          code: "duty_vague",
          field: "responsibilities",
          index: 0,
          message: "Say what the cashier does at the till.",
          replacement: "Kassada mijozlarga xizmat ko'rsatish va to'lovlarni qabul qilish",
        },
      ],
    },
  };
  return {
    name: "custom",
    supportsImages: false,
    supportsPdf: false,
    modelFor: () => "fake",
    async generateObject(req) {
      const text = req.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
      const answer =
        req.schemaName === "applicant_review"
          ? reviewAnswer(text)
          : req.schemaName === "application_materials"
            ? materialsAnswer(text)
            : req.schemaName === "cv_read"
              ? cvReadAnswer(text)
              : req.schemaName === "vacancy_translation"
                ? translationAnswer(text, req.system ?? "")
                : answers[req.schemaName];
      if (!answer) throw new Error(`The writing fake has no answer for ${req.schemaName}`);
      return { data: req.schema.parse(answer), model: "fake", usage: { inputTokens: 100, outputTokens: 100 } };
    },
  };
}

/**
 * The translation fake (HIRING_PLAN.md H10): every text marked with the target language, lists kept the same length, so
 * `e2e/employer-reach.spec.ts` can tell the translation from the original.
 */
function translationAnswer(prompt: string, system: string) {
  const json = prompt.split("<vacancy>\n")[1]?.split("\n</vacancy>")[0] ?? "{}";
  const v = JSON.parse(json) as {
    title: string;
    description: string;
    responsibilities: string[];
    requirements: string[];
    benefits: string[];
  };
  const mark = system.includes("Russian") ? "RU" : "UZ";
  const tr = (s: string) => `${mark}: ${s}`;
  return {
    title: tr(v.title),
    description: v.description ? tr(v.description) : "",
    responsibilities: v.responsibilities.map(tr),
    requirements: v.requirements.map(tr),
    benefits: v.benefits.map(tr),
  };
}

/**
 * The applicant review fake: a line "shows" when one of its words (4+ letters) is in the CV, quoted with the CV's own
 * spelling; otherwise "not in the CV". Personal qualities are left to the interview. Deterministic, no real model.
 */
function reviewAnswer(prompt: string) {
  const cv = prompt.split("<cv>\n")[1]?.split("\n</cv>")[0] ?? "";
  const lower = cv.toLowerCase();
  const lines = [...prompt.matchAll(/^([0-9a-f]{12}) \| [^|]+ \| (.+)$/gm)];
  return {
    summary: "Kassir bo'lib ishlagan. Kassa apparati va mijozlar bilan ishlash tajribasi bor.",
    items: lines.map(([, id, line]) => {
      if (/ishonchli|reliable|punctual/i.test(line!)) return { id, result: "interview", quote: null, note: null };
      const word = line!
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .find((w) => w.length >= 4 && lower.includes(w));
      if (!word) return { id, result: "not_shown", quote: null, note: null };
      const at = lower.indexOf(word);
      return { id, result: "meets", quote: cv.slice(at, at + word.length), note: null };
    }),
  };
}

/** An added CV read by the fake (H6): the first line is the name, the second the headline, the rest the summary. */
function cvReadAnswer(prompt: string) {
  const cv = prompt.split("<cv>\n")[1]?.split("\n</cv>")[0] ?? "";
  const lines = cv
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    language: "uz",
    fullName: lines[0] ?? null,
    headline: lines[1] ?? null,
    location: null,
    summary: lines.slice(2).join(" ") || null,
    experience: [],
    education: [],
    skills: [],
    languages: [],
    certificates: [],
  };
}

/** Application materials for the fake: the source CV as it is (its facts' ids kept) and a plain message. */
function materialsAnswer(prompt: string) {
  type Item = { text: string; factIds?: string[]; category?: string };
  type Entry = { factId: string; title?: string | null; location?: string | null; bullets: Item[] };
  type Education = { factIds: string[]; text: string; title?: string | null; details?: string[] };
  const source = prompt.split("<source_cv>\n")[1]?.split("\n</source_cv>")[0] ?? "{}";
  const cv = JSON.parse(source) as {
    headline?: string | null;
    location?: string | null;
    summary?: Item | null;
    experience?: Entry[];
    projects?: Entry[];
    volunteering?: Entry[];
    education?: Education[];
    skills?: Item[];
    languages?: Item[];
    certificates?: Item[];
    achievements?: Item[];
  };
  const sourced = (item: Item) => ({ text: item.text, facts: item.factIds ?? [] });
  const entries = (list: Entry[] | undefined) =>
    (list ?? []).map((e) => ({ fact: e.factId, title: e.title || "-", location: e.location ?? null, bullets: e.bullets.map(sourced) }));
  return {
    headline: cv.headline ?? null,
    summary: cv.summary ? sourced(cv.summary) : null,
    location: cv.location ?? null,
    experience: entries(cv.experience),
    projects: entries(cv.projects),
    volunteering: entries(cv.volunteering),
    education: (cv.education ?? []).map((e) => ({
      fact: e.factIds[0] ?? "",
      text: e.text,
      title: e.title ?? null,
      details: e.details ?? [],
    })),
    skills: (cv.skills ?? []).map((item) => ({ ...sourced(item), category: item.category ?? null })),
    languages: (cv.languages ?? []).map(sourced),
    certificates: (cv.certificates ?? []).map(sourced),
    achievements: (cv.achievements ?? []).map(sourced),
    message: { subject: null, body: "Assalomu alaykum! Rezyumeimni yuboryapman. Rahmat!" },
  };
}
