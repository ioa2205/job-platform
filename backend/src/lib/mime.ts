/**
 * Builds an RFC 5322 / MIME email (UTF-8 text body plus attachments), as Gmail's send API expects.
 * Header values are stripped of line breaks, so text from vacancies or candidates cannot add headers.
 */
import { randomBytes } from "node:crypto";

export type MimeMessage = {
  fromName?: string | null;
  from: string;
  to: string;
  subject: string;
  text: string;
  attachments?: Array<{ filename: string; contentType: string; data: Buffer }>;
};

const EMAIL_RE = /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[^\s@<>(),;:"[\]]+$/;

export function isSingleEmail(value: string): boolean {
  return EMAIL_RE.test(value) && value.length <= 254;
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").trim();

/** RFC 2047 encoded-word when the value is not plain ASCII. */
function encodeWord(value: string): string {
  const clean = oneLine(value);
  return /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, (line) => `${line}\r\n`);

function displayAddress(name: string | null | undefined, email: string): string {
  if (!name) return email;
  const encoded = encodeWord(name);
  const quoted = encoded.startsWith("=?") ? encoded : `"${encoded.replace(/["\\]/g, "")}"`;
  return `${quoted} <${email}>`;
}

export function buildMime(m: MimeMessage, boundary = `b_${randomBytes(12).toString("hex")}`): string {
  if (!isSingleEmail(m.from) || !isSingleEmail(m.to)) throw new Error("Invalid email address");
  const headers = [
    `From: ${displayAddress(m.fromName, m.from)}`,
    `To: ${m.to}`,
    `Subject: ${encodeWord(m.subject)}`,
    "MIME-Version: 1.0",
    `Date: ${new Date().toUTCString()}`,
  ];
  const textPart = [
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(m.text.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64")),
  ].join("\r\n");
  if (!m.attachments?.length) return [...headers, textPart].join("\r\n");

  const parts = [textPart];
  for (const a of m.attachments) {
    const name = oneLine(a.filename).replace(/["\\]/g, "");
    parts.push(
      [
        `Content-Type: ${oneLine(a.contentType)}; name="${encodeWord(name)}"`,
        "Content-Transfer-Encoding: base64",
        `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        "",
        wrap76(a.data.toString("base64")),
      ].join("\r\n"),
    );
  }
  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    ...parts.map((p) => `--${boundary}\r\n${p}`),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}
