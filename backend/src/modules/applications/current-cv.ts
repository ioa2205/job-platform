import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db/client.js";
import { applications, users, vacancies, type ApplicationMaterials } from "../../db/schema.js";
import { enqueue } from "../../jobs/queue.js";
import { recordEvent } from "../events/service.js";
import { buildMaterials, currentProfileRevision } from "./materials.js";
import { ApplicationError } from "./service.js";

type Refresh = NonNullable<ApplicationMaterials["currentCv"]>;

async function save(applicationId: string, refresh: Refresh, expectedRequestId: string) {
  const [updated] = await db
    .update(applications)
    .set({
      materials: sql`jsonb_set(${applications.materials}, '{currentCv}', ${JSON.stringify(refresh)}::jsonb)`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(applications.id, applicationId),
        sql`${applications.materials}->'currentCv'->>'requestId' = ${expectedRequestId}`,
        sql`${applications.materials}->'currentCv'->>'status' = 'preparing'`,
      ),
    )
    .returning();
  return updated;
}

/** Explicit, queued export for a past application. Never changes status, approval, sent CV or evidence. */
export async function requestCurrentCv(userId: string, applicationId: string) {
  const revision = await currentProfileRevision(userId);
  const refresh: Refresh = {
    requestId: randomUUID(),
    profileRevision: revision,
    status: "preparing",
    requestedAt: new Date().toISOString(),
  };
  const result = await db.transaction(async (tx) => {
    const [app] = await tx
      .select()
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)))
      .for("update");
    if (!app) throw new ApplicationError("not_found", "Application not found", 404);
    if (!app.materials || ["preparing", "approved", "sending"].includes(app.status))
      throw new ApplicationError("not_editable", "Wait until this application is ready before updating its CV.");
    const previous = app.materials.currentCv;
    if (
      previous?.profileRevision === revision &&
      (previous.status === "ready" || (previous.status === "preparing" && Date.parse(previous.requestedAt) > Date.now() - 15 * 60_000))
    )
      return { app, queued: false };
    const [updated] = await tx
      .update(applications)
      .set({
        materials: sql`jsonb_set(${applications.materials}, '{currentCv}', ${JSON.stringify(refresh)}::jsonb)`,
        updatedAt: new Date(),
      })
      .where(eq(applications.id, app.id))
      .returning();
    return { app: updated!, queued: true };
  });
  if (!result.queued) return result.app;
  try {
    await enqueue("prepare-current-cv", { applicationId, requestId: refresh.requestId });
  } catch (error) {
    await failCurrentCv(applicationId, refresh.requestId);
    throw error;
  }
  await recordEvent({
    userId,
    actor: "candidate",
    type: "application.current_cv_requested",
    entityType: "application",
    entityId: applicationId,
  });
  return result.app;
}

export async function failCurrentCv(applicationId: string, requestId: string, code = "generation_failed") {
  const app = await db.query.applications.findFirst({ where: eq(applications.id, applicationId) });
  const refresh = app?.materials?.currentCv;
  if (refresh?.requestId === requestId && refresh.status === "preparing")
    await save(applicationId, { ...refresh, status: "failed", error: code }, requestId);
}

export async function prepareCurrentCv(applicationId: string, requestId: string) {
  const app = await db.query.applications.findFirst({ where: eq(applications.id, applicationId) });
  const refresh = app?.materials?.currentCv;
  if (!app || !refresh || refresh.requestId !== requestId || refresh.status !== "preparing") return;
  if (refresh.profileRevision !== (await currentProfileRevision(app.userId))) {
    await failCurrentCv(applicationId, requestId, "profile_changed");
    return;
  }
  const [user, vacancy] = await Promise.all([
    db.query.users.findFirst({ where: eq(users.id, app.userId) }),
    db.query.vacancies.findFirst({ where: eq(vacancies.id, app.vacancyId) }),
  ]);
  if (!user || !vacancy) return;
  const result = await buildMaterials({
    userId: app.userId,
    candidate: { name: user.displayName, locale: user.locale },
    vacancy,
    channel: app.channel,
    lang: app.language,
  });
  if (
    result.materials.profileRevision !== refresh.profileRevision ||
    refresh.profileRevision !== (await currentProfileRevision(app.userId))
  ) {
    await failCurrentCv(applicationId, requestId, "profile_changed");
    return;
  }
  await save(applicationId, { ...refresh, status: "ready", cv: result.materials.cv, completedAt: new Date().toISOString() }, requestId);
}
