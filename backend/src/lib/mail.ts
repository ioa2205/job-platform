/**
 * Email to people: sign-up and password-reset codes (LAUNCH_PLAN.md L2). Provider-neutral like SMS: SMTP today (works
 * with Gmail and any transactional service that speaks SMTP); another service is a new MailProvider. "log" is for
 * development and refused in production. Tests replace the provider with `setMailProvider`.
 *
 * Never log a message body or an address outside development: they hold one-time codes and contacts.
 */
import nodemailer from "nodemailer";
import { config } from "../config.js";
import { logger } from "../logger.js";

export type MailMessage = { to: string; subject: string; text: string; html: string };

export interface MailProvider {
  readonly name: string;
  /** Throws MailError when the message could not be handed over. */
  send(message: MailMessage): Promise<void>;
}

export class MailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailError";
  }
}

let smtpTransport: nodemailer.Transporter | null = null;

const smtp: MailProvider = {
  name: "smtp",
  async send(message) {
    smtpTransport ??= nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      requireTLS: !config.SMTP_SECURE,
      auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 20_000,
    });
    try {
      await smtpTransport.sendMail({
        from: { name: config.APP_NAME, address: config.MAIL_FROM },
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
    } catch (err) {
      // The server's answer, never the message (it holds a code), and without addresses the answer may quote.
      const reason = err instanceof Error ? err.message.replace(/[^\s<>"'@]+@[^\s<>"'@]+/g, "[address]").slice(0, 200) : "unknown";
      throw new MailError(`SMTP refused the message: ${reason}`);
    }
  },
};

const log: MailProvider = {
  name: "log",
  async send(message) {
    logger.warn({ to: message.to, subject: message.subject, text: message.text }, "Email (development only, not sent)");
  },
};

let override: MailProvider | null | undefined;

/** For tests. */
export function setMailProvider(p: MailProvider | null | undefined): void {
  override = p;
}

export function mailProvider(): MailProvider | null {
  if (override !== undefined) return override;
  if (config.MAIL_PROVIDER === "smtp" && config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASSWORD && config.MAIL_FROM) return smtp;
  if (config.MAIL_PROVIDER === "log" && config.NODE_ENV !== "production") return log;
  return null;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A plain, readable message: a heading, paragraphs and an optional large code. Same words in text and HTML. */
export function composeMail(input: { to: string; subject: string; paragraphs: string[]; code?: string; footer: string }): MailMessage {
  const text = [...input.paragraphs, ...(input.code ? [input.code] : []), "", input.footer].join("\n\n");
  const p = (s: string) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1d2420">${escape(s)}</p>`;
  const code = input.code
    ? `<p style="margin:24px 0;font-size:32px;font-weight:600;letter-spacing:6px;color:#1d2420">${escape(input.code)}</p>`
    : "";
  const html = `<!doctype html><html><body style="margin:0;background:#f1f3ee;padding:24px;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px">
<p style="margin:0 0 24px;font-size:20px;font-weight:700;color:#1d2420">${escape(config.APP_NAME)}</p>
${input.paragraphs.map(p).join("\n")}
${code}
<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#6b736e">${escape(input.footer)}</p>
</div></body></html>`;
  return { to: input.to, subject: input.subject, text, html };
}
