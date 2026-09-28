/**
 * Credentials the service obtains for itself (for example the HeadHunter application token), encrypted at
 * rest with the same key as documents. Candidates' own connected accounts do not belong here.
 */
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { serviceCredentials } from "../db/schema.js";
import { decrypt, encrypt } from "./storage.js";

type Executor = Pick<typeof db, "query" | "insert" | "delete">;

export async function readCredential(name: string, tx: Executor = db): Promise<string | null> {
  const row = await tx.query.serviceCredentials.findFirst({ where: eq(serviceCredentials.name, name) });
  return row ? decrypt(Buffer.from(row.secret, "base64")).toString("utf8") : null;
}

export async function saveCredential(name: string, value: string, tx: Executor = db): Promise<void> {
  const secret = encrypt(Buffer.from(value, "utf8")).toString("base64");
  await tx
    .insert(serviceCredentials)
    .values({ name, secret })
    .onConflictDoUpdate({ target: serviceCredentials.name, set: { secret, obtainedAt: new Date() } });
}

/** Encrypts a short secret (such as an OAuth token) for storage in a text column. */
export function seal(value: string): string {
  return encrypt(Buffer.from(value, "utf8")).toString("base64");
}

export function unseal(sealed: string): string {
  return decrypt(Buffer.from(sealed, "base64")).toString("utf8");
}

export async function deleteCredential(name: string, tx: Executor = db): Promise<void> {
  await tx.delete(serviceCredentials).where(eq(serviceCredentials.name, name));
}
