/**
 * Removes an admin's authenticator app (lost phone and backup codes) and ends every session of the account; the next
 * visit to the admin console sets it up again. Run on the server: `pnpm admin:second-step-reset user@example.com`.
 */
import { eq } from "drizzle-orm";
import { db, sqlClient } from "../db/client.js";
import { users } from "../db/schema.js";
import { resetSecondStep } from "../modules/auth/second-step.js";

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error("Usage: pnpm admin:second-step-reset <email>");
  process.exit(1);
}
const user = await db.query.users.findFirst({ where: eq(users.email, email), columns: { id: true } });
if (!user) {
  console.error(`No account with email ${email}`);
  process.exitCode = 1;
} else {
  await resetSecondStep(user.id);
  console.log(`${email}: authenticator app removed and signed out everywhere. It is set up again at the next sign-in.`);
}
await sqlClient.end();
