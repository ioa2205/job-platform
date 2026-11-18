/**
 * Grants or removes the admin role. Run on the server: `pnpm admin:grant user@example.com [--revoke]`.
 * There is deliberately no API or sign-up path that grants admin rights.
 */
import { eq } from "drizzle-orm";
import { db, sqlClient } from "../db/client.js";
import { users } from "../db/schema.js";
import { recordEvent } from "../modules/events/service.js";

const email = process.argv[2]?.trim().toLowerCase();
const revoke = process.argv.includes("--revoke");
if (!email) {
  console.error("Usage: pnpm admin:grant <email> [--revoke]");
  process.exit(1);
}
const [user] = await db
  .update(users)
  .set({ role: revoke ? "candidate" : "admin" })
  .where(eq(users.email, email))
  .returning({ id: users.id });
if (!user) {
  console.error(`No account with email ${email}`);
  process.exitCode = 1;
} else {
  await recordEvent({ userId: user.id, actor: "system", type: revoke ? "admin.role_revoked" : "admin.role_granted" });
  console.log(`${email} is now ${revoke ? "a candidate" : "an admin"}`);
  if (!revoke) console.log("On the first visit to the admin console they set up an authenticator app (second step).");
}
await sqlClient.end();
