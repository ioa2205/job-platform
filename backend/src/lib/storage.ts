/**
 * Document storage with encryption at rest (AES-256-GCM, a fresh random IV per file).
 * Files get random names under UPLOAD_DIR or in a private Vercel Blob store (STORAGE); the database stores only the key.
 * Both hold the same encrypted bytes, so callers and the format do not depend on where they are.
 */
import { del, get, put } from "@vercel/blob";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";
import { logger } from "../logger.js";

const MAGIC = Buffer.from("JAE1"); // file format marker + version

function loadKey(): Buffer {
  if (config.DATA_ENCRYPTION_KEY) {
    const key = Buffer.from(config.DATA_ENCRYPTION_KEY, "base64");
    if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
    return key;
  }
  // Development only (production refuses to start without a key, see config.ts):
  // generate a local key once so files stay readable between restarts.
  const devKeyPath = path.resolve(config.UPLOAD_DIR, ".dev-encryption-key");
  if (!existsSync(devKeyPath)) {
    mkdirSync(path.dirname(devKeyPath), { recursive: true });
    writeFileSync(devKeyPath, randomBytes(32).toString("base64"), { mode: 0o600 });
    logger.warn(`DATA_ENCRYPTION_KEY is not set; generated a development key at ${devKeyPath}`);
  }
  return Buffer.from(readFileSync(devKeyPath, "utf8").trim(), "base64");
}

let key: Buffer | null = null;
const getKey = () => (key ??= loadKey());

export function encrypt(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

export function decrypt(blob: Buffer): Buffer {
  if (!blob.subarray(0, 4).equals(MAGIC)) throw new Error("Unknown file format");
  const iv = blob.subarray(4, 16);
  const tag = blob.subarray(16, 32);
  const decipher = createDecipheriv("aes-256-gcm", getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(blob.subarray(32)), decipher.final()]);
}

/** HMAC-SHA256 of a value under the data key, for secrets derived on the server (base64url). */
export function keyedHash(label: string, value: string): string {
  return createHmac("sha256", getKey()).update(`${label}:${value}`).digest("base64url");
}

function checkKey(storageKey: string): string {
  // Keys are generated here ("<uuid>.bin"); reject anything else to rule out path traversal.
  if (!/^[0-9a-f-]{36}\.bin$/.test(storageKey)) throw new Error("Invalid storage key");
  return storageKey;
}

const resolveKey = (storageKey: string) => path.resolve(config.UPLOAD_DIR, checkKey(storageKey));
const inBlob = config.STORAGE === "vercel-blob";

export async function putFile(data: Buffer): Promise<string> {
  const storageKey = `${randomUUID()}.bin`;
  if (inBlob) {
    await put(storageKey, encrypt(data), { access: "private", addRandomSuffix: false, contentType: "application/octet-stream" });
    return storageKey;
  }
  mkdirSync(path.resolve(config.UPLOAD_DIR), { recursive: true });
  await writeFile(resolveKey(storageKey), encrypt(data), { mode: 0o600 });
  return storageKey;
}

export async function getFile(storageKey: string): Promise<Buffer> {
  if (inBlob) {
    const found = await get(checkKey(storageKey), { access: "private" });
    if (found?.statusCode !== 200) throw new Error("Stored file not found");
    return decrypt(Buffer.from(await new Response(found.stream).arrayBuffer()));
  }
  return decrypt(await readFile(resolveKey(storageKey)));
}

export async function deleteFile(storageKey: string): Promise<void> {
  if (inBlob) await del(checkKey(storageKey));
  else await rm(resolveKey(storageKey), { force: true });
}

/** Identifies the real file type from its first bytes; the name and declared type are not trusted. */
export function sniffFileType(
  data: Buffer,
):
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | null {
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  // DOCX is a ZIP that contains word/document.xml.
  if (data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && data.includes(Buffer.from("word/"))) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  return null;
}
