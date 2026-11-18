# Security

## Reporting a vulnerability

Please report security issues privately to the project owner rather than in a public issue. Include steps to reproduce and the impact you expect. We aim to acknowledge reports within three working days.

## How the service protects candidates

This summarizes the current backend controls. Keep it accurate when behavior changes.

**Accounts and sessions**
- Passwords: scrypt hashing with per-password salt; at least 10 characters; common passwords and passwords containing the email name are refused.
- Sign-in throttling per IP and per account (by a hash of the email, applied to unknown emails the same way so it reveals nothing). Identical responses and timing for wrong passwords and unknown accounts.
- Sessions are random 256-bit tokens in an `httpOnly`, `SameSite=Lax` cookie (`__Host-` prefixed and `Secure` in production). Only a SHA-256 hash is stored. Changing the password revokes all other sessions. A session slides with use but ends 90 days after sign-in.
- Telegram sign-in data (Mini App and Login Widget) is verified with the bot token's HMAC and must be less than 1 hour old.
- Linking Telegram from a `t.me/...?start=link_…` link asks for confirmation in the bot and names the profile; an existing Telegram account is only replaced when it holds nothing the candidate could lose. The bot only works in private chats.
- SMS codes: 6 digits, 5 minutes, 5 attempts per code; per number at most 5 codes an hour, 10 a day and 15 wrong codes a day.
- Admin rights can only be granted from the server command line.
- An admin can suspend an account (never an admin's) with a reason code. Suspending deletes every session and unused sign-in link, and every sign-in method (password, Telegram, Google, phone, sign-in links, bearer tokens) refuses it with `account_suspended`: all of them start their session in one function, and the session lookup also ignores suspended accounts. A suspended account is not matched, notified or sent for; sends waiting in the undo window return to review, and the bot answers it with one short message a day.
- Deleting an account requires re-entering the password; accounts without one must have signed in within the last 10 minutes, which also applies to adding a first password. Wrong re-entered passwords count toward the sign-in lockout.

**Requests**
- CSRF: state-changing requests need a custom header (forcing a CORS preflight) and an allowed `Origin`.
- CORS allowlist, security headers (strict CSP for the JSON API, HSTS in production, `nosniff`, frame denial), global and per-route rate limits, 1 MB JSON body limit.
- The web app's Nginx sends a CSP (own origin plus the telegram.org Mini App script; framing only by Telegram's web clients), `nosniff`, `Referrer-Policy`, HSTS and `Permissions-Policy`.
- In production the API answers only requests that came through the frontend's Nginx (shared `PROXY_SHARED_SECRET` header), so the client IP used for rate limits comes from a known proxy chain (`TRUST_PROXY_HOPS`). Health checks stay open.
- All input validated by schemas; errors never expose internals (unknown errors return a generic message with a request ID).

**Data**
- Uploaded documents are encrypted at rest with AES-256-GCM (random IV per file); file types are identified by content, not name; size-limited. DOCX files are unpacked with a hard 40 MB cap before parsing (decompression bombs) and PDFs over 30 pages are refused. Profile entry details are limited to 16 KB.
- Emails, phone numbers and ID-like numbers are removed from CV text before it is sent to an AI provider.
- Logs redact cookies, authorization headers, passwords and tokens.
- Candidates can export all their data and permanently delete their account.
- Each candidate can only read and change their own data (tested).
- Candidates can report a vacancy they can see (one report per vacancy, 10 a day). Admins see reports grouped by vacancy with the reasons and the reporters' words, never who reported; the reporter's own history records the reason code without the vacancy. Three different accounts reporting "asks for money" hide the vacancy from matching until an admin decides; nothing else is automatic.
- Admins can remove any vacancy (collected or posted by an employer) with an internal reason that stays out of the audit log; a removed vacancy answers 404 and cannot be applied to, and scheduled sends to it are cancelled. An employer cannot republish a removed vacancy; only an admin restores it, and only while the employer's posting is live.

**Employers (hiring workspace)**
- The hiring workspace is behind `EMPLOYER_SIDE` (default `off`). While it is off, every `/api/v1/employer/*` route answers 404 before authentication and clients show no employer entry point. With `admins` (owner preview) only admin accounts pass; everyone else, signed in or not, gets the same 404, and company vacancies are visible to admin accounts only and never public. `GET /auth/config` is `Cache-Control: private, no-cache` because its `employerEnabled` depends on the viewer.
- Being an employer is membership of a company (`owner` or `recruiter`), not an account role, so it grants nothing outside that company. Company routes check membership in the same query as the company id; a company the caller does not belong to is indistinguishable from one that does not exist (404).
- Only owners change the profile or the team; a company always keeps at least one owner. Suspended companies accept no changes.
- Verification is set only by an admin after checking the STIR and that the account represents the company. Owners may ask at most 3 times in 30 days. Changing the company's name, kind, website, Telegram or phone sets a verified or pending company back to unverified.
- Admins can suspend a company with a reason code; every change by its members is then refused (`company_suspended`). Every admin decision is recorded in the audit log with codes only; internal notes stay out of it. Admin views show members' phones masked.
- Invite links are single use, expire after 7 days, are stored only as SHA-256 hashes, are rate-limited when accepted, and stop working when the owner who made them is removed or demoted.
- Colleagues see each other's display name and role only, never email, phone or Telegram.
- Deleting an account is refused while it is the only owner of a company that has other members; a company whose only member deletes their account is deleted with it, and so are its vacancies. The account export includes the person's companies.
- Vacancy postings: a candidate or anonymous visitor can reach an employer's vacancy only while its posting is published and the company is not suspended; drafts, paused, waiting, refused and closed postings answer 404. Every posting from an unverified company, and any posting whose text shows warning signs (payments, card details, documents to hand over), waits for a person before candidates see it. An admin approves the exact version they read; a later edit sends it back to the queue. Editing a live posting runs the same checks again. Suspending a company pauses its postings and takes its vacancies out of the feed. Pasted posts are read with at most one AI call, logged with the employer's user id; the pasted text is never logged.

- Applications on the platform (M5): an employer receives an immutable snapshot of exactly what the candidate sent for that vacancy (name, headline, the tailored CV and message, and which of the vacancy's skills and languages the CV mentions, never a score). Employer endpoints read only that snapshot and the company's own postings: never the candidate's account (id, email, photo), facts, documents, answers, preferences, matches or other applications; response schemas list every field and fact references are stripped. Every inbox route checks membership and looks the applicant up by id and company id together; another company's applicant is 404. Withdrawing an application removes the snapshot at once (the employer keeps only a "withdrew" row), deleting the account deletes the row, and snapshots are purged `EMPLOYER_SNAPSHOT_RETENTION_DAYS` (default 180) after the posting closed, was refused or stayed paused, pending the legal review. CV downloads are `private, no-store` and recorded; the CSV export is limited to 10 an hour and formula-safe. Delivery happens in one transaction with a unique row per application, so it can never double, and refuses a posting that is no longer live or a suspended company. Employer notifications in Telegram never carry the candidate's name; the employer's private notes never reach the candidate or the logs.
- Interview invitations (M6): an employer can invite only its own applicants (membership and company id in the same query, 404 otherwise), only while the outcome is open, with a time from one hour to 60 days ahead. The meeting link must be https with no credentials, spaces or control characters (URL parsing would silently drop a line break, which could otherwise inject a property into the candidate's calendar file; the calendar builder strips them too); the note and place are plain text, rendered as text. A candidate answers only invitations on their own applications (404 otherwise). Accepting creates the candidate's interview in one transaction under a row lock, so a repeated or concurrent call never makes a second one. The employer sees the invitation and the answer (with the reason code), never the candidate's interview row, its brief or practice; the candidate never sees which member sent it. The employer's only write to the candidate's interviews is setting the one created from its invitation to cancelled.
- Trust and reach (M7): `GET /public/vacancies/:id` is anonymous and returns only an allow-listed set of fields for an active, feed-visible vacancy posted by a company that is not suspended: never the phone, extra contacts or apply methods; 60 requests a minute; it never wakes collection or matching. The company card shows "verified" only for an admin-verified company and the reply time only from at least 5 answered applications; links are https or a valid Telegram handle, opened with `noopener noreferrer nofollow`. The optional jobs channel (`TELEGRAM_JOBS_CHANNEL`, empty by default) posts only verified, unsuspended companies' live postings, escapes every employer text, sends each posting at most once (atomic claim) and withdraws the message on takedown, suspension or lost verification so a "verified" post cannot outlive either; the channel can never be added as a collection source.
- Claiming collected vacancies (M8): only a verified, unsuspended company can claim, and only with proof checked on the server at claim time: a member's Telegram username (from a Telegram sign-in, never typed by the employer) or verified phone, present in the text of every post the vacancy was collected from, so contacts merged from someone else's post prove nothing. Email is never proof. Anything not provable is 404, the same as a vacancy that does not exist. The claim runs under row locks with the live-vacancy limit; admins can undo it exactly (a stored snapshot), and both are in the audit log with codes only (`claimProof`), never the post or the contact.

**Outbound requests and AI**
- Links submitted by users are fetched with SSRF protection: only http/https on standard ports, no credentials in URLs, and every address (IP literals in any notation, including IPv4-mapped IPv6 such as `[::ffff:7f00:1]`, and every connection's resolved address) is checked against private, loopback, link-local, NAT64 and other reserved ranges, including after redirects (closing DNS rebinding).
- Posts and CVs are treated as untrusted input to AI models: no tool access, schema-constrained output, prompts instruct the model to ignore embedded instructions.

**Supply chain and operations**
- CI runs typecheck, lint, tests and `pnpm audit` (high severity fails the build). Lockfile installs only.
- The container runs as a non-root user. Production refuses to start without an encryption key, secure cookies and https origins.

## Known limitations

- Email addresses are not verified yet (no email provider). Recovery works through a linked Telegram account. Until verification exists, registration reveals whether an email already has an account (rate-limited); see SECURITY_AUDIT.md L-5.
- Documents are stored on the local disk; an S3-compatible adapter is planned.
- Personal-data law review (storage location in Uzbekistan, cross-border processing by AI providers) is pending — see PLAN.md M0.
