/**
 * Seeds the claim browser test (EMPLOYER_ADMIN_PLAN.md M8) in the employer harness database only: the account with
 * this email signs in with Telegram as `handle`, and a Telegram channel post by `company` naming "@handle" is collected
 * through the real pipeline and matched to the candidates who already exist. Prints the collected vacancy's id.
 *
 *   NODE_ENV=test AI_PROVIDER=none DATABASE_URL=postgres://…@localhost:5433/jobassistant_employer_e2e \
 *   pnpm exec tsx src/scripts/employer-claim-seed.ts <email> <handle> <title> <company>
 */
import { randomInt, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { config } from "../config.js";
import { db, sqlClient } from "../db/client.js";
import { listings, sources, users } from "../db/schema.js";
import { toVacancy } from "../modules/employers/posting-content.js";
import { matchVacancy } from "../modules/matching/service.js";
import { upsertVacancy } from "../modules/vacancies/pipeline.js";

const NAME = "jobassistant_employer_e2e";
const url = new URL(config.DATABASE_URL);
if (config.NODE_ENV !== "test" || !["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== `/${NAME}`)
  throw new Error(`Requires NODE_ENV=test and the local ${NAME} database`);

const [email, handle, title, company] = process.argv.slice(2).map((a) => a.trim());
if (!email || !handle || !/^[a-z][a-z0-9_]{3,31}$/i.test(handle) || !title || !company) {
  console.error("Usage: employer-claim-seed.ts <email> <telegram handle> <title> <company>");
  process.exit(1);
}

try {
  const [user] = await db
    .update(users)
    .set({ telegramId: randomInt(1, 2 ** 47), telegramUsername: handle })
    .where(eq(users.email, email.toLowerCase()))
    .returning({ id: users.id });
  if (!user) throw new Error("No account with that email");

  const [source] = await db
    .insert(sources)
    .values({ kind: "telegram_channel", handle: `e2e_${randomUUID().slice(0, 8)}` })
    .returning();
  const built = toVacancy(
    {
      title,
      description:
        "Oila Market do‘konlar tarmog‘iga tajribali buxgalter kerak. Birlamchi hujjatlar, 1C da hisob yuritish va oylik hisobotlar.",
      responsibilities: ["1C da hisob yuritish"],
      requirements: ["2 yil tajriba", "1C va Excel"],
      skills: ["1C", "Excel"],
      salaryMin: 7_000_000,
      salaryMax: 9_000_000,
      salaryCurrency: "UZS",
      salaryPeriod: "month",
      city: "Toshkent",
      workFormat: "office",
    },
    "unused",
    company,
  );
  const rawText = `${built.rawText}\nMurojaat: @${handle}`;
  const [listing] = await db.insert(listings).values({ sourceId: source!.id, externalId: randomUUID(), rawText }).returning();
  const { id } = await upsertVacancy(
    { ...built.vacancy, applyMethods: [{ type: "telegram", value: `@${handle}` }] },
    { postedAt: new Date(), rawText, extractedBy: "heuristic", listingId: listing!.id },
  );
  await matchVacancy(id);
  console.log(id);
} finally {
  await sqlClient.end();
}
