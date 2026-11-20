/**
 * Applications: one per candidate per job. Status changes follow a fixed set of allowed transitions,
 * and "submitted" always carries evidence of how we know (candidate confirmation until automatic
 * channels exist). Every change is recorded in the candidate's history.
 */
import { and, eq, gt, inArray, ne } from "drizzle-orm";
import { db } from "../../db/client.js";
import {
  applications,
  companyMembers,
  listings,
  matches,
  users,
  vacancies,
  vacancyListings,
  type ApplicationChannel,
  type ApplicationMaterials,
  type ApplicationStatus,
  type ApplyMethod,
} from "../../db/schema.js";
import { normalize, hasControlChars } from "../../lib/text.js";
import { recordEvent } from "../events/service.js";
import { getSettings } from "../assistant/service.js";
import { buildMaterials, confirmedFacts, materialsAreCurrent } from "./materials.js";
import { currentQuestions } from "./questions.js";
import { selectMaterialLanguage, type LanguageChoice } from "../../lib/material-language.js";
import { visibleVacancy } from "../vacancies/visibility.js";
import { assessCandidate } from "../matching/assessment.js";
import { buildProfile } from "../matching/service.js";
import { config } from "../../config.js";
import { employerSideRunning } from "../employers/flag.js";
import { withdrawSubmission } from "../employers/submissions.js";

export type ApplicationRow = typeof applications.$inferSelect;

export class ApplicationError extends Error {
  constructor(
    readonly code:
      | "not_found"
      | "no_apply_method"
      | "likely_scam"
      | "blocked_company"
      | "recent_application_to_employer"
      | "invalid_transition"
      | "not_editable"
      | "profile_changed"
      | "candidate_clarification_required"
      | "own_company"
      // HIRING_PLAN.md H9: the employer's questions need an answer first, or the answer doesn't fit the question.
      | "answers_missing"
      | "invalid_answer",
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

/** Allowed status changes. Anything else is refused. */
export const TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  preparing: ["prepared", "failed"],
  prepared: ["preparing", "approved", "submitted", "withdrawn"],
  approved: ["prepared", "sending"],
  sending: ["submitted", "submission_unconfirmed", "failed", "test_recorded"],
  // From failed the candidate can retry, prepare again, or send it themselves.
  failed: ["preparing", "prepared", "submitted", "withdrawn"],
  submitted: ["viewed", "responded", "interview", "rejected", "no_response", "withdrawn"],
  submission_unconfirmed: ["submitted", "failed", "withdrawn"],
  test_recorded: ["prepared", "withdrawn"],
  viewed: ["responded", "interview", "rejected", "no_response", "withdrawn"],
  responded: ["interview", "offer", "rejected", "no_response", "withdrawn"],
  interview: ["interview", "offer", "rejected", "withdrawn"],
  offer: ["withdrawn"],
  rejected: [],
  no_response: ["responded", "interview", "rejected"],
  withdrawn: [],
};

/** Statuses a candidate may set by hand (tracking what the employer did). */
export const MANUAL_STATUSES = ["responded", "interview", "offer", "rejected", "no_response", "withdrawn"] as const;

const SENT_STATUSES: ApplicationStatus[] = ["submitted", "viewed", "responded", "interview", "offer", "rejected", "no_response"];
const CHANNEL_PRIORITY: ApplicationChannel[] = ["platform", "telegram", "email", "form", "hh", "url", "phone"];

export function isSafeHttpUrl(value: string): boolean {
  // URL parsing silently drops tabs and line breaks; a link containing them is refused instead.
  if (hasControlChars(value)) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** Picks how to apply: the candidate's choice if the vacancy offers it, else the most convenient channel. */
export function chooseChannel(
  methods: ApplyMethod[],
  requested?: ApplicationChannel,
): { channel: ApplicationChannel; target: string } | null {
  // Applying on the platform (EMPLOYER_ADMIN_PLAN.md 4.3) exists only while the employer side runs; otherwise the
  // posting's other contacts are used. Who can see the vacancy at all is decided by `visibleVacancy`.
  const valid = methods
    .filter((m): m is ApplyMethod & { type: ApplicationChannel } => m.type !== "platform" || employerSideRunning())
    .filter((m) => (["url", "form", "hh"].includes(m.type) ? isSafeHttpUrl(m.value) : true));
  const pick = requested ? valid.find((m) => m.type === requested) : undefined;
  if (pick) return { channel: pick.type, target: pick.value };
  for (const type of CHANNEL_PRIORITY) {
    const m = valid.find((x) => x.type === type);
    if (m) return { channel: m.type, target: m.value };
  }
  return null;
}

export type Instructions = { channel: ApplicationChannel; target: string; link: string | null };

/** Where the candidate sends the application. Links from posts are untrusted: only safe schemes are returned. */
export function instructionsFor(app: Pick<ApplicationRow, "channel" | "target" | "materials">): Instructions {
  const m = app.materials?.message;
  switch (app.channel) {
    // Delivered to the employer's inbox here; there is nothing for the candidate to open or copy.
    case "platform":
      return { channel: "platform", target: "", link: null };
    case "telegram":
      return {
        channel: app.channel,
        target: app.target,
        link: /^[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(app.target) ? `https://t.me/${app.target}` : null,
      };
    case "email": {
      const q = new URLSearchParams();
      if (m?.subject) q.set("subject", m.subject);
      if (m?.body) q.set("body", m.body.slice(0, 1800));
      const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(app.target);
      return {
        channel: app.channel,
        target: app.target,
        link: valid ? `mailto:${app.target}?${q.toString().replace(/\+/g, "%20")}` : null,
      };
    }
    case "phone":
      return { channel: app.channel, target: app.target, link: /^\+?\d{9,15}$/.test(app.target) ? `tel:${app.target}` : null };
    default:
      return { channel: app.channel, target: app.target, link: isSafeHttpUrl(app.target) ? app.target : null };
  }
}

async function sourceLink(vacancyId: string): Promise<string | null> {
  const [row] = await db
    .select({ url: listings.url })
    .from(vacancyListings)
    .innerJoin(listings, eq(listings.id, vacancyListings.listingId))
    .where(eq(vacancyListings.vacancyId, vacancyId))
    .limit(1);
  return row?.url && isSafeHttpUrl(row.url) ? row.url : null;
}

export async function getApplication(userId: string, id: string): Promise<ApplicationRow> {
  const app = await db.query.applications.findFirst({ where: and(eq(applications.id, id), eq(applications.userId, userId)) });
  if (!app) throw new ApplicationError("not_found", "Application not found", 404);
  return app;
}

export type CreateOptions = {
  channel?: ApplicationChannel;
  confirmRepeat?: boolean;
  confirmRisk?: boolean;
  origin?: "candidate" | "autopilot";
  language?: LanguageChoice;
};

/**
 * Creates the application for a match (or returns the existing one) and marks the match as Apply.
 * Guardrails: likely scams and blocked employers need explicit confirmation or are refused;
 * a second application to the same employer within the candidate's repeat window (60 days by default) needs confirmation.
 */
export async function createApplication(
  userId: string,
  matchId: string,
  opts: CreateOptions = {},
): Promise<{ application: ApplicationRow; created: boolean; refreshed?: boolean }> {
  const [row] = await db
    .select({ match: matches, vacancy: vacancies })
    .from(matches)
    .innerJoin(vacancies, eq(vacancies.id, matches.vacancyId))
    .where(and(eq(matches.id, matchId), eq(matches.userId, userId), visibleVacancy(userId)))
    .limit(1);
  if (!row) throw new ApplicationError("not_found", "Match not found", 404);
  const { match, vacancy } = row;
  if (vacancy.companyId) {
    const [member] = await db
      .select({ id: companyMembers.id })
      .from(companyMembers)
      .where(and(eq(companyMembers.companyId, vacancy.companyId), eq(companyMembers.userId, userId)))
      .limit(1);
    if (member) throw new ApplicationError("own_company", "This vacancy belongs to a company you are a member of");
  }
  if (
    vacancy.status !== "active" ||
    (vacancy.expiresAt && vacancy.expiresAt <= new Date()) ||
    (vacancy.deadline && vacancy.deadline <= new Date())
  )
    throw new ApplicationError("candidate_clarification_required", "This vacancy is no longer active");
  if (config.CANDIDATE_ASSESSMENT_MODE === "enabled") {
    const assessment = assessCandidate(await buildProfile(userId), vacancy);
    if (assessment.conflicts.some((c) => c.code !== "likely_scam"))
      throw new ApplicationError("candidate_clarification_required", "Review your mandatory conditions before preparing an application");
  }

  const existing = await db.query.applications.findFirst({
    where: and(eq(applications.userId, userId), eq(applications.vacancyId, vacancy.id)),
  });
  if (existing) {
    if (
      opts.origin !== "autopilot" &&
      ["prepared", "failed"].includes(existing.status) &&
      !existing.materials?.editedByCandidate &&
      !(await materialsAreCurrent(userId, existing.materials))
    ) {
      return { application: await regenerate(userId, existing.id, opts.language), created: false, refreshed: true };
    }
    return { application: existing, created: false };
  }

  if (match.excludedBy?.code === "blocked_company") throw new ApplicationError("blocked_company", "This employer is on your blocked list");
  if ((match.excludedBy?.code === "likely_scam" || vacancy.scamScore >= 50) && !opts.confirmRisk) {
    throw new ApplicationError("likely_scam", "This vacancy shows signs of a scam. Confirm to continue anyway.");
  }
  const repeatDays = (await getSettings(userId)).repeatEmployerDays;
  if (vacancy.company && !opts.confirmRepeat && repeatDays > 0) {
    const since = new Date(Date.now() - repeatDays * 86_400_000);
    const recent = await db
      .select({ company: vacancies.company })
      .from(applications)
      .innerJoin(vacancies, eq(vacancies.id, applications.vacancyId))
      .where(
        and(
          eq(applications.userId, userId),
          inArray(applications.status, SENT_STATUSES),
          gt(applications.submittedAt, since),
          ne(vacancies.id, vacancy.id),
        ),
      );
    const company = normalize(vacancy.company);
    if (recent.some((r) => r.company && normalize(r.company) === company)) {
      throw new ApplicationError(
        "recent_application_to_employer",
        `You applied to ${vacancy.company} in the last ${repeatDays} days. Confirm to apply again.`,
      );
    }
  }

  let target = chooseChannel(vacancy.applyMethods, opts.channel);
  if (!target) {
    const link = await sourceLink(vacancy.id);
    if (!link) throw new ApplicationError("no_apply_method", "The vacancy does not say how to apply", 422);
    target = { channel: "url", target: link };
  }
  const user = (await db.query.users.findFirst({ where: eq(users.id, userId) }))!;
  const language = selectMaterialLanguage({
    choice: opts.language,
    description: [vacancy.description, ...vacancy.requirements].join("\n"),
    postLanguage: vacancy.postLanguage,
    locale: user.locale,
    sourceText: (await confirmedFacts(userId)).map((f) => f.text).join("\n"),
  });
  const [created] = await db
    .insert(applications)
    .values({
      userId,
      vacancyId: vacancy.id,
      matchId,
      channel: target.channel,
      target: target.target,
      language,
      status: "preparing",
      origin: opts.origin ?? "candidate",
    })
    .onConflictDoNothing()
    .returning();
  if (!created) {
    // Created concurrently by another request: return that one.
    const again = await db.query.applications.findFirst({
      where: and(eq(applications.userId, userId), eq(applications.vacancyId, vacancy.id)),
    });
    return { application: again!, created: false };
  }
  if (match.decision !== "apply" && (opts.origin ?? "candidate") === "candidate") {
    await db.update(matches).set({ decision: "apply", decidedAt: new Date(), updatedAt: new Date() }).where(eq(matches.id, matchId));
  }
  await recordEvent({
    userId,
    actor: opts.origin === "autopilot" ? "assistant" : "candidate",
    type: "application.created",
    entityType: "application",
    entityId: created.id,
    data: { channel: target.channel },
  });
  return { application: created, created: true };
}

/** Generates materials. Safe to run again (e.g. "regenerate"); candidate edits are replaced. */
export async function prepareApplication(applicationId: string): Promise<ApplicationRow | null> {
  const app = await db.query.applications.findFirst({ where: eq(applications.id, applicationId) });
  if (!app || app.status !== "preparing") return app ?? null;
  const [vacancy, user] = await Promise.all([
    db.query.vacancies.findFirst({ where: eq(vacancies.id, app.vacancyId) }),
    db.query.users.findFirst({ where: eq(users.id, app.userId) }),
  ]);
  if (!vacancy || !user) return null;
  try {
    const built = await buildMaterials({
      userId: app.userId,
      candidate: { name: user.displayName, locale: user.locale },
      vacancy,
      channel: app.channel,
      lang: app.language,
    });
    const { check, generatedBy } = built;
    // H9: the employer's questions, filled in from saved answers; answers already given survive "write again".
    const { questions } = await currentQuestions(app);
    const materials = questions.length ? { ...built.materials, questions } : built.materials;
    const [updated] = await db
      .update(applications)
      .set({ materials, check, generatedBy, status: "prepared", error: null, statusChangedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(applications.id, applicationId), eq(applications.status, "preparing")))
      .returning();
    await recordEvent({
      userId: app.userId,
      actor: "assistant",
      type: "application.prepared",
      entityType: "application",
      entityId: applicationId,
      data: { generatedBy, removedClaims: check.removed.length },
    });
    return updated ?? null;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(applications)
      .set({ error: message.slice(0, 500), updatedAt: new Date() })
      .where(eq(applications.id, applicationId));
    throw err;
  }
}

export async function markPreparationFailed(applicationId: string, error: string) {
  await db
    .update(applications)
    .set({ status: "failed", error: error.slice(0, 500), statusChangedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(applications.id, applicationId), eq(applications.status, "preparing")));
}

export async function transition(
  app: ApplicationRow,
  next: ApplicationStatus,
  extra: Partial<ApplicationRow> = {},
): Promise<ApplicationRow> {
  if (!TRANSITIONS[app.status].includes(next)) {
    throw new ApplicationError("invalid_transition", `An application that is "${app.status}" cannot become "${next}"`);
  }
  const [updated] = await db
    .update(applications)
    .set({ ...extra, status: next, statusChangedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(applications.id, app.id), eq(applications.status, app.status)))
    .returning();
  if (!updated) throw new ApplicationError("invalid_transition", "The application changed meanwhile; reload and try again");
  // Withdrawing takes the CV and message back from the employer (EMPLOYER_ADMIN_PLAN.md 4.4).
  if (next === "withdrawn") await withdrawSubmission(updated.id);
  return updated;
}

export async function regenerate(userId: string, id: string, choice?: LanguageChoice): Promise<ApplicationRow> {
  const app = await getApplication(userId, id);
  let language = app.language;
  if (choice) {
    const vacancy = await db.query.vacancies.findFirst({ where: eq(vacancies.id, app.vacancyId) });
    const user = (await db.query.users.findFirst({ where: eq(users.id, userId) }))!;
    if (vacancy)
      language = selectMaterialLanguage({
        choice,
        description: [vacancy.description, ...vacancy.requirements].join("\n"),
        postLanguage: vacancy.postLanguage,
        locale: user.locale,
        sourceText: (await confirmedFacts(userId)).map((f) => f.text).join("\n"),
      });
  }
  const updated = await transition(app, "preparing", { error: null, language });
  await recordEvent({ userId, actor: "candidate", type: "application.regenerate", entityType: "application", entityId: id });
  return updated;
}

/** The candidate sent it themselves (assisted channels). Evidence says so honestly. */
export async function markSent(userId: string, id: string, via: "web" | "telegram"): Promise<ApplicationRow> {
  const app = await getApplication(userId, id);
  // Only the platform itself can say an application reached the employer's inbox.
  if (app.channel === "platform") throw new ApplicationError("invalid_transition", "This application is sent on the platform");
  const now = new Date();
  const updated = await transition(app, "submitted", {
    submittedAt: now,
    evidence: { kind: "candidate_confirmed", at: now.toISOString(), details: via },
  });
  await recordEvent({
    userId,
    actor: "candidate",
    type: "application.submitted",
    entityType: "application",
    entityId: id,
    data: { evidence: "candidate_confirmed", via },
  });
  return updated;
}

export async function setStatus(
  userId: string,
  id: string,
  next: (typeof MANUAL_STATUSES)[number],
  note?: string,
): Promise<ApplicationRow> {
  const app = await getApplication(userId, id);
  const updated = await transition(app, next);
  await recordEvent({
    userId,
    actor: "candidate",
    type: "application.status_changed",
    entityType: "application",
    entityId: id,
    data: { from: app.status, to: next, ...(note ? { note: note.slice(0, 500) } : {}) },
  });
  return updated;
}

/** Candidate edits to the prepared message or CV. Their own words are kept as written. */
export async function updateMaterials(
  userId: string,
  id: string,
  patch: { message?: ApplicationMaterials["message"]; cv?: ApplicationMaterials["cv"] },
): Promise<ApplicationRow> {
  const app = await getApplication(userId, id);
  if (app.status !== "prepared" || !app.materials) throw new ApplicationError("not_editable", "Only prepared applications can be edited");
  const materials: ApplicationMaterials = {
    ...app.materials,
    ...(patch.message ? { message: patch.message } : {}),
    ...(patch.cv ? { cv: patch.cv } : {}),
    editedByCandidate: true,
  };
  const [updated] = await db
    .update(applications)
    .set({ materials, updatedAt: new Date() })
    .where(and(eq(applications.id, id), eq(applications.status, "prepared"), eq(applications.updatedAt, app.updatedAt)))
    .returning();
  if (!updated) throw new ApplicationError("invalid_transition", "The application changed meanwhile; reload and try again");
  await recordEvent({ userId, actor: "candidate", type: "application.edited", entityType: "application", entityId: id });
  return updated!;
}
