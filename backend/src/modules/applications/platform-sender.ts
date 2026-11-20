/**
 * The "platform" channel (EMPLOYER_ADMIN_PLAN.md 4.3 and M5 step 4): an application to a vacancy an employer posted
 * here is delivered by inserting a row in `submissions`, the employer's inbox, inside one transaction.
 *
 * - The posting must be published and its company present and not suspended, checked inside that transaction while
 *   the posting row is locked, so a pause, close or suspension at the same moment cannot let one through.
 * - The submission holds an immutable snapshot of exactly what was sent (section 4.4). The CV PDF is not stored:
 *   employers download it rendered from the snapshot.
 * - Every question the posting asks at that moment needs an answer (HIRING_PLAN.md H9); the snapshot keeps them.
 * - The insert is unique per application, so a repeated job can never deliver twice.
 * - Only available while EMPLOYER_SIDE is on (`senderFor` in senders.ts).
 */
import { and, eq } from "drizzle-orm";
import { db } from "../../db/client.js";
import { companies, postings, submissions, vacancies } from "../../db/schema.js";
import { queueReviewAtDelivery } from "../employers/assistant/review.js";
import { contactKeys } from "../employers/added.js";
import { coverageOf } from "../employers/coverage.js";
import { announceAtDelivery } from "../employers/applicant-cards.js";
import { snapshotAnswers } from "../employers/questions.js";
import type { ChannelSender } from "./senders.js";

export const platformEvidence = (submissionId: string) => ({ kind: "platform" as const, details: `submission:${submissionId}` });

export const platformSender: ChannelSender = {
  channel: "platform",

  async available() {
    return { ok: true };
  },

  async send(app) {
    const materials = app.materials;
    if (!materials) return { ok: false, code: "not_prepared", message: "No materials to send", channelFault: false };

    const delivered = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ vacancy: vacancies, company: companies, posting: postings })
        .from(postings)
        .innerJoin(vacancies, eq(vacancies.id, postings.vacancyId))
        .innerJoin(companies, eq(companies.id, postings.companyId))
        .where(and(eq(postings.vacancyId, app.vacancyId), eq(vacancies.companyId, postings.companyId)))
        .limit(1)
        .for("share", { of: postings });
      if (!row || row.company.suspendedAt || row.posting.status !== "published" || row.vacancy.status !== "active") return null;
      // HIRING_PLAN.md H9: an answer to every question the posting asks now, read under the same lock.
      const answers = snapshotAnswers(row.posting.content.questions ?? [], materials.questions);
      if (!answers) return "answers_missing" as const;

      const [created] = await tx
        .insert(submissions)
        .values({
          applicationId: app.id,
          vacancyId: row.vacancy.id,
          companyId: row.company.id,
          postingId: row.posting.id,
          candidateUserId: app.userId,
          snapshot: {
            fullName: materials.cv.fullName,
            headline: materials.cv.headline,
            language: app.language,
            cv: materials.cv,
            message: materials.message,
            coverage: coverageOf(row.vacancy, materials.cv),
            ...(answers.length ? { answers } : {}),
          },
          // H6: "seen before" within this company, from the contacts the candidate sent.
          contactKeys: contactKeys(materials.cv.contacts),
        })
        .onConflictDoNothing({ target: submissions.applicationId })
        .returning({ id: submissions.id });
      if (created) return { id: created.id, fresh: true, row };
      const [existing] = await tx.select({ id: submissions.id }).from(submissions).where(eq(submissions.applicationId, app.id)).limit(1);
      return { id: existing!.id, fresh: false, row };
    });

    if (!delivered) {
      return { ok: false, code: "vacancy_closed", message: "The vacancy is no longer accepting applications", channelFault: false };
    }
    if (delivered === "answers_missing") {
      return { ok: false, code: "answers_missing", message: "An employer's question has no answer", channelFault: false };
    }
    if (delivered.fresh) {
      // The summary and checklist (HIRING_PLAN.md H3), after the transaction; it never fails the delivery.
      await queueReviewAtDelivery(delivered.id);
      // Telling the employer (H5: the card waits up to 180 s for the review) never undoes a delivery; it never throws.
      await announceAtDelivery(delivered.id);
    }
    return { ok: true, evidence: platformEvidence(delivered.id) };
  },
};
