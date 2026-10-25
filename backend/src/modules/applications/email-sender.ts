/**
 * Email applications sent from the candidate's own Gmail, so the message appears in their Sent folder and
 * replies come to them. Results are reported honestly: sent (with Gmail's message id), failed, or unconfirmed
 * when Gmail may have accepted it (timeout or server error) — never retried automatically in that case.
 */
import { isSingleEmail, buildMime } from "../../lib/mime.js";
import { gmailSend, googleConfigured } from "../connections/google.js";
import { googleAccess, mailboxStatus, markNeedsReconnect, touchConnection } from "../connections/service.js";
import type { ChannelSender } from "./senders.js";

export const gmailSender: ChannelSender = {
  channel: "email",

  async available(userId) {
    if (!googleConfigured()) return { ok: false, reason: "coming_later" };
    return (await mailboxStatus(userId)) === "active" ? { ok: true } : { ok: false, reason: "connect_mailbox" };
  },

  async send(app, ctx) {
    const materials = app.materials;
    if (!materials) return { ok: false, code: "not_prepared", message: "No materials to send", channelFault: false };
    if (!isSingleEmail(app.target))
      return { ok: false, code: "invalid_recipient", message: "The recipient address is invalid", channelFault: false };
    const access = await googleAccess(app.userId);
    if (!access) return { ok: false, code: "mailbox_disconnected", message: "Reconnect Gmail to send", channelFault: false };

    const mime = buildMime({
      fromName: materials.cv.fullName ?? ctx.user.displayName,
      from: access.email,
      to: app.target,
      subject: materials.message.subject ?? ctx.vacancy.title,
      text: materials.message.body,
      attachments: [{ filename: ctx.cvFilename, contentType: "application/pdf", data: ctx.cvPdf }],
    });
    const result = await gmailSend(access.token, mime);
    if (result.ok) {
      await touchConnection(app.userId, "google");
      return { ok: true, evidence: { kind: "email_sent", details: `gmail:${result.id}` } };
    }
    if (result.status === 401) {
      await markNeedsReconnect(app.userId, "google");
      return { ok: false, code: "mailbox_disconnected", message: "Gmail refused the connection", channelFault: false };
    }
    if (result.status === 403 || result.status === 429) {
      // The candidate's own sending limit or a missing permission: not a problem with the channel as a whole.
      return { ok: false, code: "mailbox_limit", message: `Gmail refused: ${result.reason}`, channelFault: false };
    }
    if (result.ambiguous) {
      return {
        ok: false,
        code: "gmail_uncertain",
        message: `Gmail did not confirm: ${result.reason}`,
        unconfirmed: true,
        channelFault: true,
      };
    }
    return { ok: false, code: "gmail_error", message: `Gmail refused: ${result.reason}`, channelFault: result.status === null };
  },
};
