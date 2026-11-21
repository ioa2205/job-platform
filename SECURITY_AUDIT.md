# Security audit — ISH (Job_platform)

- **Date:** 16 November 2026
- **Commit reviewed:** `aba1ddf` (`main`)
- **Scope:** `backend/src` (HTTP API, auth, bot, workers, outbound HTTP, storage, AI integration), `frontend/src`, `frontend/nginx`, Dockerfiles, CI workflow, deployment notes.
- **Method:** Manual code review. One local check was run for H-1: a temporary script outside the repo called the unmodified `fetchUntrusted` against a server bound to 127.0.0.1. No project code was changed.
- **Not covered:** dependency CVEs (`pnpm audit` already runs in CI), an in-depth review of admin-only report modules, and prompt-injection testing beyond reading the prompts.
- **Fixes:** branch `security/audit-fixes`, 16 November 2026. Line numbers in the findings below refer to the reviewed commit `aba1ddf` (the code before the fixes).

## Status

| ID | Severity | Finding | Status | Fix commit | How it was verified |
|----|----------|---------|--------|------------|---------------------|
| [H-1](#h-1--high--ssrf-filter-bypass-with-ipv4-mapped-ipv6-literals) | High | SSRF filter bypass with IPv4-mapped IPv6 literals | **Fixed** | `0780a30` | The original reproduction is now blocked; 12 new address cases and 5 URL cases in `backend/test/collect.test.ts` |
| [M-1](#m-1--medium--telegram-link-codes-can-attach-a-victims-telegram-to-an-attackers-account) | Medium | Telegram link codes can attach a victim's Telegram to an attacker's account | **Fixed** | `2044d97` | `backend/test/telegram-link.test.ts` drives the real bot handlers: prompt, Confirm, "Not me", data-holding account kept |
| [M-2](#m-2--medium--per-ip-rate-limits-are-keyed-on-railway-proxies-not-visitors) | Medium | Per-IP rate limits are keyed on Railway proxies, not visitors (revised after a live check) | **Fixed and enabled in production** | `24122b1` | `backend/test/proxy.test.ts`; production Nginx image run locally; live checks after enabling (see [Production verification](#production-verification)) |
| [M-3](#m-3--medium--crafted-docx-or-pdf-uploads-can-take-down-the-whole-service) | Medium | Crafted DOCX or PDF uploads can take down the whole service | **Fixed** | `12f6d6c` | `backend/test/document-limits.test.ts` (real DOCX still read, 60 MB bomb refused, 31-page PDF refused); real Word files pass |
| [L-1](#l-1--low--sensitive-account-actions-lack-re-authentication) | Low | Sensitive account actions lack re-authentication | **Fixed** | `37d8d48` | `backend/test/account-security.test.ts` |
| [L-2](#l-2--low--telegram-bot-works-in-group-chats-and-creates-accounts-implicitly) | Low | Telegram bot works in group chats and creates accounts implicitly | **Fixed** | `2044d97` | Group-chat case in `backend/test/telegram-link.test.ts` |
| [L-3](#l-3--low--profile-fact-data-has-no-size-limit) | Low | Profile fact `data` has no size limit | **Fixed** | `d6970c2` | `backend/test/abuse-limits.test.ts`, including 50,000-level nesting answered with 400, not 500 |
| [L-4](#l-4--low--sms-code-guessing-has-no-daily-cap) | Low | SMS code guessing has no daily cap | **Fixed** | `d6970c2` | `backend/test/abuse-limits.test.ts` |
| [L-5](#l-5--low--account-enumeration-through-registration-and-phone-checks) | Low | Account enumeration through registration and phone checks | **Accepted** until email verification exists | — | Documented in `SECURITY.md` → Known limitations |
| [L-6](#l-6--low--the-web-app-is-served-without-security-headers) | Low | The web app is served without security headers | **Fixed** (CSP enforced, not report-only) | `24122b1` | Production Nginx image run locally: headers on HTML and assets, zero CSP violations across 16 signed-in and signed-out pages |
| [I-1](#informational) | Info | `SECURITY.md` out of date | **Fixed** | docs commit | — |
| [I-2](#informational) | Info | Google ID token `aud` optional | **Fixed** (`aud` and `iss` required) | `5946dae` | New claims test in `backend/test/connections.test.ts` |
| [I-3](#informational) | Info | Session lookup before rate limiting | **Fixed** (malformed tokens skip the database) | `24122b1` | `backend/test/proxy.test.ts` |
| [I-4](#informational) | Info | Sessions have no absolute lifetime | **Fixed** (90 days from sign-in) | `37d8d48` | `backend/test/account-security.test.ts` |
| [I-5](#informational) | Info | Untracked log export not ignored | **Fixed** | `5946dae` | `.gitignore` |

Full checks after the fixes: backend `pnpm check` (typecheck, lint, **372 tests / 47 files**), Prettier and build; frontend typecheck, lint, **152 unit tests**, Prettier and build. All pass.

**Behaviour changes users may notice** (all deliberate, all small):
- Linking Telegram from the web now needs one extra tap (Confirm) in the bot.
- The bot no longer answers in group chats.
- Accounts without a password must have signed in within 10 minutes to delete the account or add a first password; the web app shows a translated message if not.
- Sessions end 90 days after sign-in; the Telegram Mini App signs in again automatically.
- DOCX CVs that unpack to more than 40 MB and PDFs over 30 pages are refused as unreadable.

There are no Critical findings. The codebase is in good shape overall. See [What is already solid](#what-is-already-solid).

---

## H-1 · High · SSRF filter bypass with IPv4-mapped IPv6 literals

**Status: fixed in `0780a30`.** `isPublicAddress` now uses `net.BlockList` with the ranges proposed below; the original reproduction is refused.

**Where**
- `backend/src/lib/http.ts:92-100`: in the IPv6 branch, `isPublicAddress` only recognises the dotted form `::ffff:a.b.c.d` (regex on line 95).
- `backend/src/lib/http.ts:137`: `assertPublicUrl` is the only check applied when the host is an IP literal.
- Reachable from:
  - `backend/src/modules/feed/routes.ts:397` (`POST /api/v1/vacancies/manual`, any signed-in user)
  - `backend/src/bot/bot.ts:402` (any Telegram user who messages the bot, since an account is created automatically)

  Both go through `backend/src/modules/vacancies/manual.ts:39`.

**Risk**
The URL parser rewrites `http://[::ffff:127.0.0.1]/` to the hostname `::ffff:7f00:1`. The regex on line 95 does not match that hex form, so the address counts as public. The host is an IP literal, so Node connects directly and never calls the `safeLookup` DNS hook (line 108). Nothing else catches it.

As a result, the server will fetch any IPv4 address on ports 80 and 443. That includes:
- loopback
- RFC 1918 private networks (`[::ffff:a00:1]` = 10.0.0.1)
- link-local and cloud metadata (`[::ffff:a9fe:a9fe]` = 169.254.169.254)

Redirect hops pass through the same check, so a public URL that returns a 302 to a mapped literal also gets through. The fetched text is stored in `listings.raw_text` and sent to the AI extractor, and parts of it can come back to the attacker as vacancy fields. Even when nothing is extracted, the response shows whether the request succeeded.

The existing test at `backend/test/collect.test.ts:252` only checks the dotted form, which is never what the URL parser produces.

**Evidence**
Local run against the unmodified module:

```text
http://127.0.0.1/              -> BLOCKED  "Links to private networks are not allowed"
http://[::ffff:127.0.0.1]/     -> FETCHED  200 "INTERNAL-ONLY-SECRET"   (server bound to 127.0.0.1 only)
```

**Suggested fix (non-breaking)**
Replace the hand-written range matching with Node's built-in `net.BlockList`. It recognises IPv4-mapped IPv6 in every notation, and public addresses (including mapped public ones such as `::ffff:808:808`) are still allowed. This was checked on Node 24.

```ts
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [base, bits] of BLOCKED_V4) blocked.addSubnet(base, bits, "ipv4");
for (const [base, bits] of [
  ["::", 96], // unspecified, loopback and deprecated IPv4-compatible addresses
  ["64:ff9b::", 96], // NAT64
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64], // discard
  ["2001:db8::", 32], // documentation
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(base, bits, "ipv6");
}

export function isPublicAddress(ip: string): boolean {
  const version = isIP(ip);
  if (!version) return false;
  return !blocked.check(ip, version === 6 ? "ipv6" : "ipv4");
}
```

Add these test cases to `collect.test.ts`:
- **Should be blocked:** `::ffff:7f00:1`, `::ffff:a9fe:a9fe`, `::ffff:a00:1`, `::7f00:1`, `64:ff9b::a9fe:a9fe`, and `fetchUntrusted("http://[::ffff:127.0.0.1]/")` rejecting with "Links to private networks are not allowed".
- **Should stay allowed:** `::ffff:808:808`.

After the fix, update `SECURITY.md:32` if needed.

---

## M-1 · Medium · Telegram link codes can attach a victim's Telegram to an attacker's account

**Status: fixed in `2044d97`.** The bot names the profile and links only on Confirm; "Not me" uses the code up; a Telegram account holding any sign-in method, profile data, documents, applications, answers, preferences, interviews or connected mailboxes is never replaced.

**Where**
- `backend/src/modules/auth/routes.ts:326-337`: `POST /auth/me/telegram-link` issues `t.me/<bot>?start=link_<code>`, valid for 15 minutes.
- `backend/src/bot/bot.ts:186-195`: the bot consumes the code and links immediately, without asking for confirmation.
- `backend/src/modules/auth/service.ts:320-332`: `linkTelegram` deletes the Telegram user's existing account if `hasData` is false (lines 323-325).

**Risk**
Whoever presses Start on a link code has their Telegram attached to the account that created the code. An attacker can generate a code on their own web account and send the link to a target, for example "open this to get job alerts".

If the target's Telegram account has no email and no profile facts, the target's account is deleted and their Telegram is linked to the attacker's account. That condition holds for anyone who just started the bot or is partway through onboarding. From then on:
- The target's bot and Mini App sessions sign into the attacker's account.
- The CV, contact details and preferences the target enters are visible to the attacker on the web.

The `hasData` check also ignores uploaded documents, a phone number, Google sign-in, preferences, applications and a connected Gmail. An account that holds any of these can still be silently deleted.

The "Confirm in Telegram" sign-in (`login_` payload, `bot.ts:196-208`) already asks for confirmation; linking does not.

**Suggested fix (non-breaking: legitimate users gain one tap)**
1. When the bot receives `link_<code>`, look the code up without consuming it. Reply with a prompt that names the web account (display name and a masked email such as `a***@gmail.com`) and offers Confirm and "Not me" buttons, using callback data `lk:<code>:ok` (35 bytes, within Telegram's 64-byte limit). Consume the code and call `linkTelegram` only on Confirm.
2. In `linkTelegram`, only delete the other account when it holds nothing: no email, phone, `googleSub`, `passwordHash`, documents, preferences, applications or connected accounts. Otherwise refuse with `telegram_in_use`, as happens today.
3. Add a test: a link code from user A, used by a Telegram user who owns an account with only a document, must not delete that account.

---

## M-2 · Medium · Per-IP rate limits are keyed on Railway proxies, not visitors

> **Revised during fixing.** The first version of this finding said the client IP could be spoofed through the backend's public domain. A live check showed that is **not** possible: Railway ignores a client-supplied `X-Forwarded-For`. The check found a different problem with the same setting, described here.

**Where**
- `backend/src/http/server.ts:53`: `trustProxy: (_addr, hop) => hop < TRUST_PROXY_HOPS`
- `backend/src/http/server.ts:87-88`: the rate limiter keys anonymous requests on `request.ip`
- `RAILWAY_DEPLOYMENT.md:60`: `TRUST_PROXY_HOPS=2`
- The backend also has a public domain, `backend-production-4ff5.up.railway.app`, that serves the whole API.

**Evidence (production, 16 November 2026)**
The rate limiter reports `x-ratelimit-remaining` for the key it used:

| Path | Requests | `x-ratelimit-remaining` | Meaning |
|------|----------|-------------------------|---------|
| Backend domain, spoofed `X-Forwarded-For` `.7`, `.7`, `.8`, none | 4 | 299, 298, 297, 296 | One stable key: spoofing has no effect |
| Frontend domain (via Nginx), spoofed `.7`, `.7`, `.9`, `.5` | 4 | 299, 299, 299, 298 | The key changes between requests from the same visitor |

**Risk**
Through the frontend, a request passes two Railway proxies and Nginx before reaching the backend. With `TRUST_PROXY_HOPS=2`, the backend stops one hop short and uses a Railway proxy's address as the "client" IP. So every per-IP limit is shared by everyone whose traffic goes through the same Railway proxy, and one visitor's traffic is spread over several buckets:
- Abuse protection is weaker than configured: anonymous limits, `/auth/login`, `/auth/register`, `/auth/phone/start`, `/auth/recover`.
- Unrelated visitors can be throttled together, for example at the strict sign-in limit of 30 per minute.

Raising the count to 3 on its own would be unsafe, because direct requests to the backend's public domain pass one proxy fewer, and the backend would then trust a header the client wrote.

**Fix (commit `24122b1`)**
- Nginx now adds `X-Proxy-Secret: $PROXY_SHARED_SECRET` to every proxied request; a value sent by the client is overwritten. The Docker image defaults it to empty, so the config always renders.
- When the backend has the same `PROXY_SHARED_SECRET`, it refuses `/api/*` and `/telegram/webhook` requests without it (`403 direct_access`). The check uses the matched route, so percent-encoded paths cannot slip past it, and compares in constant time. Health checks stay open on the backend domain.
- Only the proxy path can reach the API, so `TRUST_PROXY_HOPS=3` is now safe and correct.
- With the variable unset (local development, tests), behaviour is unchanged.

**Deployment** (`RAILWAY_DEPLOYMENT.md`): set `PROXY_SHARED_SECRET` on the frontend, wait for its deploy, then set the same value plus `TRUST_PROXY_HOPS=3` on the backend.

**Verified locally** with the production Nginx image in front of the API:
- through Nginx: 200;
- direct to the API: 403 `direct_access`;
- `/health/live` direct: 200;
- a forged `X-Proxy-Secret` from the client is replaced;
- an Nginx started without the variable still serves the app.

---

## M-3 · Medium · Crafted DOCX or PDF uploads can take down the whole service

**Status: fixed in `12f6d6c`.** New `backend/src/lib/zip-limits.ts` inflates every DOCX entry with a hard cap (40 MB total, 1,000 entries) before mammoth runs; PDFs over 30 pages are refused. Both end as `unreadable` without retries. Worker-thread isolation was not added: the pre-checks remove the known bomb paths, and the remaining PDF parser risk is noted below.

**Where**
- `backend/src/modules/profile/cv.ts:101-125`: PDF parsing with unpdf (pdf.js) walks every page and annotation.
- `backend/src/modules/profile/cv.ts:132-133`: DOCX parsing with mammoth inflates the archive in memory, twice (`extractRawText` and `convertToHtml`).
- `backend/src/modules/profile/routes.ts:276-303`: upload route, up to `MAX_UPLOAD_MB` (10 MB) and 10 uploads per hour per account.
- `backend/src/jobs/queue.ts:42`: `process-document` retries up to 3 times.

**Risk**
A DOCX is a ZIP archive. A 10 MB file can contain a `word/document.xml` that inflates to gigabytes, and mammoth/JSZip decompress it fully into memory. A PDF can declare thousands of pages or deeply nested objects, and the loop over `pdf.numPages` processes all of them.

Production runs the API, workers and bot in one process (`PROCESS_ROLES=api,worker,bot`, `RAILWAY_DEPLOYMENT.md:54`), so running out of memory takes down the whole service. The job also stays queued and is retried after its 600-second expiry, so a single upload can crash the service several times. Accounts are free, and each account can upload 10 files an hour.

This was not reproduced, because confirming it means crashing a process. The finding is based on how these libraries handle input.

**Suggested fix (non-breaking: real CVs are far below these limits)**
- **DOCX:** before calling mammoth, read the ZIP central directory without extracting anything (`yauzl`, or a ~40-line parser). Reject the file if:
  - the total uncompressed size is over about 50 MB,
  - any entry's compression ratio is over 100:1, or
  - there are more than 1,000 entries.
- **PDF:** reject `pdf.numPages > 50` ("too long for a CV") before extracting text.
- **Isolation:** run `readDocument` in a `worker_threads` Worker with `resourceLimits: { maxOldGenerationSizeMb: 256 }` and a timeout of about 30 seconds. A malicious file then only kills that thread, and the document is marked `failed`.
- **Retries:** treat parse failures as permanent. Mark the document failed instead of throwing, so pg-boss does not retry.

---

## L-1 · Low · Sensitive account actions lack re-authentication

**Status: fixed in `37d8d48`.** Passwordless accounts need a sign-in within 10 minutes to delete the account or add a first password (`403 reauth_required`, translated in all four web app languages); wrong re-entered passwords count toward the 10-per-15-minutes lockout.

**Where**
- `backend/src/modules/auth/service.ts:238`: `confirmPassword` returns early for accounts without a password.
- `backend/src/modules/auth/service.ts:245`: `changePassword` sets a first password without any proof of identity.
- `backend/src/modules/auth/routes.ts:237-250`: `POST /me/password`.
- `backend/src/modules/auth/routes.ts:401-429`: `DELETE /me`.

**Risk**
With only a stolen or left-open session, an attacker can:
- Delete a Telegram, phone or Google account permanently (`DELETE /auth/me` needs only `confirm: "DELETE"`).
- Add a password to a Google-created account, which has an email. The attacker keeps access after the owner clicks "Sign out other devices", because they can sign in again with that password.
- Guess the current password of a password account. Re-entry attempts are not counted; only the per-user route limit applies (30 per minute, about 43,000 per day).

**Suggested fix (non-breaking: only these rare actions gain a step)**
- For accounts without a password, require a recent sign-in for `DELETE /me` and for setting a first password. For example, require the current session's `createdAt` to be within 10 minutes and otherwise return `reauth_required`; the web app already has every sign-in flow. Alternatively, send a confirmation through the bot, as the login flow does.
- Record failed re-entries in `auth_failures` under `sha256("reauth:" + userId)` and stop after 10 in 15 minutes, as `login` does.
- When a first password is set, notify the user through Telegram if it is linked.

---

## L-2 · Low · Telegram bot works in group chats and creates accounts implicitly

**Status: fixed in `2044d97`.** The bot ignores every chat that is not private, and prunes its per-user check map.

**Where**
- `backend/src/bot/bot.ts:58-67`: `account()` creates an account for any sender.
- `backend/src/bot/bot.ts:402`: every text or photo message is treated as a vacancy to check.
- `backend/src/bot/bot.ts:48-56`: the `recentChecks` map is never pruned.

**Risk**
If the bot is added to a group:
- every member who writes in the group gets an account,
- every message triggers vacancy extraction, which can call the AI (up to 15 per member per 10 minutes, charged to the shared ingestion budget), and
- match cards are posted into the group.

Separately, `recentChecks` keeps one entry for every Telegram user ever seen, so memory grows slowly.

**Suggested fix (non-breaking for one-to-one use)**
- Register handlers with `bot.chatType("private")`, or return `null` from `account()` when `ctx.chat?.type !== "private"`.
- Disable group joining in BotFather (`/setjoingroups` → Disable).
- In `allowCheck`, delete map entries whose timestamp list becomes empty.

---

## L-3 · Low · Profile fact `data` has no size limit

**Status: fixed in `d6970c2`.** `data` is limited to 16 KB and 6 nesting levels (the largest real entry in the local database is 540 bytes); the depth check is iterative and runs first.

**Where**
`backend/src/modules/profile/routes.ts:382` (`POST /profile/facts`) and `:415` (`PATCH /profile/facts/:id`). Both accept `z.record(z.string(), z.unknown())`.

**Risk**
Each request can store close to 1 MB of arbitrary JSON (the body limit), and an account can have up to 300 facts. That is about 300 MB per free account. The data is loaded again every time the matching and CV code builds a profile, which multiplies memory and CPU cost.

**Suggested fix (non-breaking)**
Add `.refine((d) => JSON.stringify(d).length <= 16_384, "Entry is too large")` and a depth limit. Before choosing the number, check what real data looks like with `select max(pg_column_size(data)) from facts`.

---

## L-4 · Low · SMS code guessing has no daily cap

**Status: fixed in `d6970c2`.** At most 10 codes and 15 wrong codes per number per 24 hours. Owner notification on reaching the cap was not added.

**Where**
`backend/src/modules/auth/phone.ts:21-22, 67, 137`

**Risk**
The limits are 5 codes per hour per number and 5 attempts per code, which allows 25 guesses per hour and about 600 per day. Against a single number, that is a 0.06% chance of success per day, or about 1.8% per month for a patient attacker. Each code also costs an SMS. SMS is currently disabled in production (`RAILWAY_DEPLOYMENT.md:71`), so this applies only once it is enabled.

**Suggested fix (non-breaking)**
- Cap codes at about 10 per number per 24 hours.
- After about 15 failed codes in 24 hours, suspend phone sign-in for that number for a day.
- Notify the account owner through Telegram when the cap is reached.

---

## L-5 · Low · Account enumeration through registration and phone checks

**Status: accepted** until email verification exists (recorded in `SECURITY.md`).

**Where**
- `backend/src/modules/auth/service.ts:193`: register returns `409 email_taken`.
- `backend/src/modules/auth/phone.ts:53-56`: `/auth/me/phone/start` returns `phone_in_use`.
- `backend/src/modules/auth/google-signin.ts:95-97`: `account_exists`.

**Risk**
Sign-in hides whether an account exists, but registration and phone verification reveal it, within the existing rate limits (and see M-2). This is a known trade-off while email addresses are unverified (`SECURITY.md` → Known limitations).

**Suggested fix**
Accept this for now. When email verification ships, make registration answer identically for new and existing emails ("check your inbox"). Keep the per-IP limits; with M-2 fixed they now apply per visitor.

---

## L-6 · Low · The web app is served without security headers

**Status: fixed in `24122b1`, with the CSP enforced rather than report-only.** The production Nginx image was run locally; 16 signed-in and signed-out pages showed no CSP violations. The headers live in `frontend/nginx/security-headers.conf`.

**Where**
- `frontend/nginx/default.conf.template:39-47`
- `frontend/src/features/telegram/boot.ts:13-14`: this comment says the host CSP must restrict `script-src`, but no CSP is set.

**Risk**
The JSON API sets strict headers through helmet, but the HTML app itself is served by nginx with none of the following:
- `Content-Security-Policy`
- `frame-ancestors` / `X-Frame-Options`
- `X-Content-Type-Options`
- `Referrer-Policy`
- `Strict-Transport-Security`

Framing a signed-in user is largely blocked already: the session cookie is `SameSite=Lax`, so it is not sent inside a cross-site iframe. The main loss is that a CSP would limit the damage from any future XSS bug; none was found.

**Suggested fix (non-breaking with a report-only rollout)**
1. Put the headers in an include file (for example `/etc/nginx/snippets/security-headers.conf`) and `include` it inside `location /` and `location /assets/`. In nginx, `add_header` in a location block replaces the server-level headers, and both locations already set `Cache-Control`. Do not add these headers to `/api/`, which gets its own from helmet.

   ```nginx
   add_header Content-Security-Policy-Report-Only "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'self' https://web.telegram.org https://*.telegram.org; base-uri 'self'; form-action 'self'; object-src 'none'" always;
   add_header X-Content-Type-Options "nosniff" always;
   add_header Referrer-Policy "strict-origin-when-cross-origin" always;
   add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
   add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
   ```

2. `frame-ancestors` includes Telegram's web client so the Mini App keeps working on web.telegram.org. Run with `-Report-Only` for a while, fix any reported violations, then switch to `Content-Security-Policy`.

---

## Informational

- **I-1 · `SECURITY.md` is out of date.** *Fixed: SECURITY.md now describes the current controls.*
  - Line 15 says Telegram sign-in data may be up to 24 hours old; the code (`backend/src/modules/auth/telegram.ts:17`) allows 1 hour, which is stricter.
  - Line 32 describes the SSRF protection as complete; see H-1.

  Update both after the fixes.
- **I-2 · Google ID token audience check is optional.** *Fixed in `5946dae`: `aud` and `iss` are required.* `backend/src/modules/connections/google.ts:131` only compares `aud` when it is present. The token comes straight from Google's token endpoint over TLS, so this is acceptable. Making `aud === GOOGLE_CLIENT_ID` and `iss ∈ {accounts.google.com, https://accounts.google.com}` mandatory costs nothing and is safer if the code is ever reused.
- **I-3 · The session lookup runs before rate limiting.** *Fixed in `24122b1`: only 43-character base64url tokens reach the database. A separate per-IP limiter on `onRequest` was not added.* `backend/src/http/security.ts:58-64` queries the database in `onRequest` for any request that has a cookie. The rate limiter runs later, in `preHandler` (`server.ts:87`), so a flood of requests with random cookies costs one query each even after they are throttled.
  - Skip the lookup unless the token matches `/^[\w-]{43}$/`.
  - Consider a coarse per-IP limiter on `onRequest`.
- **I-4 · Sessions have no absolute lifetime.** *Fixed in `37d8d48`: sessions end 90 days after sign-in.* `backend/src/modules/auth/service.ts:159-163` extends the expiry on every use, so a session used daily never expires. Consider an absolute cap, for example 90 days from `createdAt`.
- **I-5 · Untracked files in the repository root.** *Fixed in `5946dae`: both are in `.gitignore`.* `logs.1792988221368.json` is a Railway production log export. It contains project and service IDs and request paths; no secrets or personal data were found. `standalone-preview/` contains a zip. Neither is committed, but neither is in `.gitignore` either. Add `logs.*.json` and `standalone-preview/` to `.gitignore` to prevent an accidental commit.

---

## What is already solid

These areas were reviewed and no issues were found:

- **Sessions:** 256-bit random tokens with only a SHA-256 hash stored; `httpOnly`, `Secure`, `__Host-` cookies in production; other sessions revoked on password change; tokens handed out only to native clients (`X-Client: native` without `Origin`, which CORS blocks browsers from sending).
- **CSRF / CORS:** a custom header plus an `Origin` allowlist on every unsafe method; an exact CORS allowlist with credentials; `Origin: null` is rejected.
- **Object-level access control:** every candidate route scopes reads and writes by `userId`. This covers applications, interviews, follow-ups, facts, documents, saved searches, sessions, connections and answers. Bot callbacks re-check ownership (`ownedMatch`, `getApplication`). Vacancies that candidates add stay private to them (`modules/vacancies/visibility.ts`), and the public `/public/jobs` endpoint returns only an explicit set of non-personal fields.
- **Admin:** `requireAdmin` is applied at plugin level, so it covers every sub-route; the admin role can only be granted from the CLI.
- **Injection:** Drizzle parameterises all queries. `sql.raw` and `unsafe` appear only in local scripts, with internal names. Email headers are stripped of line breaks (`lib/mime.ts`). Telegram HTML output is escaped. The ICS export escapes text fields.
- **OAuth:** PKCE with a server-derived verifier, and state in a `__Host-` httpOnly cookie. The Gmail connect state is bound to the signed-in user. Google sign-in never merges accounts by email.
- **Telegram auth:** HMAC verified with constant-time comparison and a 1-hour freshness window. The webhook is protected by its secret token (required to be 32+ characters in production).
- **Files:** types are detected from content; files are encrypted with AES-256-GCM using a random IV; the storage-key regex prevents path traversal; photos are re-encoded with a pixel limit.
- **Frontend:** no `dangerouslySetInnerHTML`. React 19 blocks `javascript:` URLs, and vacancy and CV links are additionally restricted to http(s). Post-login redirects only go to paths inside the app. No tokens are kept in browser storage, and magic-link codes are removed from the address bar before use.
- **Operations:** logs drop query strings and redact credentials. The container runs as `node`. Production refuses to start with unsafe settings. CI runs typecheck, lint, tests and `pnpm audit --audit-level high`.

## Production verification

16 November 2026, after [ioa2205/job-platform#12](https://github.com/ioa2205/job-platform/pull/12) was merged (`79fd99a`) and Railway deployed both services:
1. **Code deploy:** backend and frontend deployments succeeded. The web app's HTML carries the CSP, HSTS and `nosniff` headers. The API answers through the web app (`/auth/config` 200, `/public/jobs` 200), and private routes still return 401 anonymously.
2. **Enabling M-2:** a 48-character `PROXY_SHARED_SECRET` was set on the frontend first, then, after that deploy succeeded, on the backend together with `TRUST_PROXY_HOPS=3`. The two values were confirmed identical by hash; the value was never printed or stored in the repository.
3. **Results:**

   | Check | Result |
   |-------|--------|
   | API through the web app address | 200 |
   | Health through the web app address | 200 |
   | Private route, signed out | 401 |
   | Backend domain `/api/v1/auth/config`, direct | 403 `direct_access` |
   | Backend domain with a guessed `X-Proxy-Secret` | 403 |
   | Backend domain `/telegram/webhook`, direct | 403 |
   | Backend domain `/health/ready` | 200 |
   | Rate-limit key across 5 requests via the web app, three without and two with different spoofed `X-Forwarded-For` values | `x-ratelimit-remaining` 296 → 295 → 294 → 293 → 292: one stable per-visitor key, spoofing ignored |
   | Telegram `getWebhookInfo` | URL is the web app's `/telegram/webhook`, 0 pending updates, no delivery error |

Not checked in production: a real Telegram message to the bot after the change (no message arrived during the check), signed-in user flows, and the Telegram Mini App on a phone.

## Residual risk after the fixes

- **PDF parsing** still runs in the API/worker process. The page cap stops page-count bombs, but a crafted PDF with huge compressed content streams could still use a lot of memory. If that is ever seen, move `readDocument` into a `worker_threads` Worker with `resourceLimits`.
- **Account enumeration** through registration (L-5) remains until email verification exists.
- **M-2** relies on `PROXY_SHARED_SECRET` staying set, with the same value, on both Railway services, and `TRUST_PROXY_HOPS=3` on the backend (all set on 16 November 2026). If the secret is ever removed from the backend, set `TRUST_PROXY_HOPS=2` back.

## Employer side

Added after the audit (`EMPLOYER_ADMIN_PLAN.md`). The findings above are unchanged; this lists the new trust boundaries so a later review knows where to look.

| Boundary | Control | Since |
| --- | --- | --- |
| The whole hiring workspace | `EMPLOYER_SIDE` (default `off`): every `/api/v1/employer/*` route answers like an unknown route (404) before authentication, `/auth/config` reports `employerEnabled: false`, `/auth/me` reports no companies, and the web app hides every entry point. Off in production. | M1 |
| Company data | Reachable only by members. Every company route looks the company up by id **and** the caller's membership in one query; not-yours and does-not-exist return the same 404. | M1 |
| Roles inside a company | Owners edit the profile and manage the team; recruiters cannot (`owner_only`). A company always keeps an owner (row lock on the company during membership changes). Suspended companies refuse every change (`company_suspended`); members may still leave. | M1 |
| Invite links | 24 random bytes, stored as SHA-256 only, single use, 7 days, at most 10 unused per company, 10 accept attempts per hour. Wrong, used and expired codes give one answer. A link stops working when its creator is removed or demoted, and accepting needs its creator to still be an owner. | M1 |
| Account deletion and company ownership | The only owner of a company with other members cannot delete the account (409 `company_owner`). The check is repeated inside the deletion transaction while holding the companies' row locks, which joining, leaving and role changes also take, so nobody can join or leave in between. | M1 |
| Colleagues' personal data | Member lists return user id, display name, role and join date only: never email, phone or Telegram. | M1 |
| Employer-typed text | Validated on the server (lengths, https-only website without credentials, Telegram handle and Uzbek phone formats) and rendered as text. History rows hold ids and field names, never the values. | M1 |
| Verification | Owners ask with legal name, 9-digit STIR and free-text proof (≤ 500), only while unverified or refused, at most 3 times per company in 30 days (counted from history inside a locked transaction that also re-checks suspension). Only an admin sets `verified`. Changing the name, kind, website, Telegram or phone of a verified or pending company sets it back to unverified, so the mark never covers unchecked details. | M2 |
| Admin Employers API | `/api/v1/admin/companies*` inherits `requireAdmin`, CSRF and `no-store`; candidates and employers get 403. Decisions and suspension are allowed only from the documented states, checked in the same `UPDATE`. Member contacts are shown masked (phone) or as the Telegram username; the requester's id stays out of every response. Opening a company is audited (`admin.company_viewed`). | M2 |
| Audit details | Admin company events store codes and booleans (`decision`, `verification`, `reason`, `suspended`), which the audit log whitelists. The admin's free-text note is visible only in that company's admin history, never in the audit log. | M2 |
| Alerts | `admin_review_needed` goes to admins at most once per queue per hour (advisory lock plus a `system` event), so a burst of requests cannot flood Telegram. Workspace and admin notifications bypass the candidate pause and carry no candidate data. | M2 |
| Posting visibility | `employerVacancyLive()` is part of `visibleVacancy()` and `publicVacancy()`: a vacancy with a `companyId` exists for candidates and anonymous requests only while its posting is `published` and the company is not suspended. The public landing page lists employer vacancies only from verified, active companies. Tested for every non-live state. | M3 |
| Posting review | Unverified companies' postings (`first_check`) and postings with scam signs in any visible field (`risk_flags`) wait for an admin. Publishing locks the company and posting rows and re-checks suspension, required fields and the live limit (3 unverified, 20 verified; published plus waiting). An approval must name the `submittedAt` it was read at; anything newer is 409 `posting_changed`, so an edit made during review is never approved unseen. | M3 |
| Posting content | Validated by a Zod schema (lengths, list sizes, deadline within 60 days, phone and Telegram formats) and rendered as text everywhere (web, admin, Telegram). Employers never set `applyMethods` directly; they are built from the posting. A collected copy of an employer's vacancy only links to it and never overwrites it. | M3 |
| Admin moderation API | `/api/v1/admin/postings*` inherits `requireAdmin`, CSRF and `no-store`. Decisions are allowed only on `pending_review`; refusals take a reason code. Audit details are codes only. | M3 |
| Paste to fill | `POST …/postings/parse` is limited to 10 an hour per user, tries the rules first (0 AI calls) and makes at most one AI call, recorded in `ai_usage` with the employer's user id (since H0 also with the company id, in the `employer` budget scope). Errors are logged without the text. | M3 |
| Vacancy reports | `POST /vacancies/:id/report` only for vacancies the caller can see; one per account and vacancy, 10 a day per account (counted under a per-account advisory lock). Admin views group reports by vacancy and never include reporter ids or contacts; the reporter's event stores the reason code without the vacancy id. The only automatic action is raising the scam score after three different accounts report `asks_for_money`, which "Keep" undoes. | M4 |
| Takedown | `POST /admin/vacancies/:id/status` and report resolution set `vacancies.status = removed`, which the feed, detail, applications, Autopilot and the send worker all refuse. An employer's publish, resume, edit and extend refuse a removed vacancy (409 `vacancy_removed`), and the daily employer job leaves it alone, so only an admin can restore it. The admin's reason is stored as an internal note, not in the audit log. | M4 |
| Account suspension | `users.status`: `createSession` (every sign-in method) throws `account_suspended`, mapped to 403 everywhere including the global error handler and a Google redirect code; `userForSession` ignores suspended accounts, so cookies and bearer tokens stop at once; suspending also deletes sessions and unused sign-in links. Admins cannot be suspended. Suspended accounts are skipped by matching, notifications, Autopilot and the send worker. | M4 |
| Applicant snapshots | `submissions` holds what the candidate sent, copied at delivery; employer routes (`/employer/companies/:companyId/submissions*`, `…/postings/:id/submissions*`, `…/overview`) read only it, with membership and company id in the same query (404 otherwise). Response schemas strip everything else (tested: no account id, email, fact ids, matches, checks). Withdrawal clears the snapshot, account deletion cascades, retention purge after the posting closed. | M5 |
| Platform delivery | The `platform` sender is available only while `EMPLOYER_SIDE` is on, inserts the submission in one transaction under a share lock on the posting, refuses closed postings and suspended companies, and is idempotent per application (unique key), including crash recovery. Employer stage changes reach the candidate only through `syncCandidateStatus`, which never overrides a status the transition table does not allow. | M5 |
| Interview invitations | Employer invite and cancel routes check membership and find the applicant by id and company id together; candidate accept and decline find the invitation only through the caller's own application (404 otherwise). Meeting links are https only, with no credentials, whitespace or control characters, and the `.ics` builder strips control characters, so no employer text can add a calendar property. Accepting runs under a row lock and returns the same interview when repeated. Responses list fields explicitly: the employer gets no interview id or candidate data beyond the snapshot, the candidate no member id. | M6 |
| Public vacancy page (M7) | `GET /api/v1/public/vacancies/:id` is the only anonymous employer read: an allow-listed response (no phone, extra contacts or apply methods), only for active, feed-visible vacancies of unsuspended companies (collected, paused, removed or suspended: 404; closed: 410), rate-limited, cacheable for 60 seconds, and excluded from the activity hook so anonymous traffic cannot wake collection. |
| Company card (M7) | Computed server-side: `verified` only from the admin decision, `replyDays` only from at least 5 answered applications in 90 days; employer text rendered as text, website links https only, Telegram links only for a valid handle. |
| Jobs channel (M7) | Off unless `TELEGRAM_JOBS_CHANNEL` is set. Posts only verified, unsuspended companies' live postings, HTML-escapes employer text, claims `channelMessageId` before sending so a posting is sent at most once, and withdraws (delete or neutral edit) in one atomic statement on takedown, suspension or lost verification, also covering a send still in flight. The channel is refused as a collection source, so its posts never return as collected vacancies. |
| Claims (M8) | Claim and claimable routes check membership (write access to claim) and require a verified, unsuspended company. Proof is read from members' Telegram usernames (only with a `telegramId`) and verified phones, and the contact must be in every linked post's text (`provenByEveryPost`): the commit security review found that merged contacts let a rival's channel copy claim or hijack a vacancy (high and medium), fixed with tests. Not provable is 404; the claim and the vacancy update run in one transaction with row locks and the live-vacancy limit; collected copies cannot overwrite a claimed vacancy. Admin unclaim restores a stored snapshot and keeps a takedown. Audit details hold only `claimProof` and ids. |
| Employer AI budget (H0) | Every employer AI call runs in the `employer` scope and reserves, all or nothing and before the provider is called, the global `AI_EMPLOYER_DAILY_USD` and `company:<id>` at the company's cap (`AI_COMPANY_DAILY_USD` or an admin override). It never touches the person's candidate allowance. A call without a company throws. `EMPLOYER_AI=off`, no provider or a cap of 0 answer "unavailable" without a provider call. Failures are logged with the task, the company id and the error kind only. | H0 |
| Company limits (H0) | `limitsFor` is the one source of live-vacancy, AI and added-CV limits. Overrides change only through `PATCH /api/v1/admin/employers/:id/limits` (inherits `requireAdmin`, CSRF and `no-store`; strict ranges; row lock), audited as `company.limits_changed` with the field names and new values, which the audit log whitelists. | H0 |
| Blind input and evidence (H0) | `assistant/blind.ts` gives the AI an applicant's CV without the name (with Uzbek and Russian endings), contacts, links, handles, ID numbers, age, birth date, marital status or nationality, and with the place reduced to the city; it reports codes only. `assistant/evidence.ts` checks every quote against the CV text after folding case, whitespace, apostrophes, dashes, invisible characters and accents (at least 4 characters). `assistant/injection.ts` detects instructions addressed to AI tools in uz (Latin and Cyrillic), ru and en, including ones split by invisible characters. Known gap: a name written in another script than the CV's name field is not removed. | H0 |
| Notes after removal (H0) | Withdrawal and the retention purge clear `submissions.internal_notes` with the snapshot; the notes route updates only while the snapshot exists, in the same statement, and answers 409 `applicant_removed` otherwise. The migration cleared notes already left on withdrawn or purged rows. | H0 |
| Vacancy opens and counts (H1) | `recordView` and `recordLinkOpen` run on the server after the page decided to answer (200 only for links), skip members and admins in the same statement, and never fail the page or log who. Employer counts are grouped queries filtered by the company id; responses carry numbers only, with `suggestedTo` through `coarse(n, 10)`. Another company's posting is 404. Views go with the account and 90 days after closing; link counts after 400 days. |
| Writing from notes (H2) | `POST …/postings/draft` checks membership (write) before reading the body, limits 20 an hour per company, sniffs photo content (JPEG/PNG/WEBP only, 5 MB, 2 files) and never stores photos or logs notes. Code verifies every fact's quote against the notes or transcript, drops unsupported numbers and exclusionary wording, and validates the result through the posting schema; the notes are kept only as the draft's `sourceText`. |
| Suggested lines and the check (H2) | Publishing refuses open suggested lines (422). `/assist` is draft-only and row-locked; assist writes never change `updatedAt`, so an approval still matches the version the admin read. The check needs write access, is limited per company, caches one model call per content hash, and rejects model suggestions that point at another field or add numbers or exclusionary wording. Model messages are rendered as text. |
| Fit check (H3) | `review-applicant` builds the prompt from `blindText` of the snapshot only and the posting's checklist; `injection.ts` flags a CV before any call (band `check`, no model call). `checkReview` drops invented line ids, turns answers without a quote found in the CV or message (`findQuote`, placeholders rejected) into `not_shown`, lowers short dated experience to `partly`, and caps summary length; output is rendered as text and the quote is highlighted with a DOM Range, never inserted as HTML. Every call runs in the company's employer scope; over the allowance the row waits (`waiting_allowance`) for the 00:10 UTC retry. Override and report routes check membership (write access for checks; reading is enough to report), answer 404 for another company or an unknown line and 409 `applicant_removed`; events carry `companyId`, `itemId`, verdict or prompt version and model only. Rows are deleted with the snapshot. The admin AI tab shows counts only. | H3 |
| Answering everyone (H4) | `POST …/submissions/bulk` validates 1–100 uuids, checks write access, loads rows with `companyId` in the same query and returns `not_found` for anything else, `final` for final rows; `refuseOverCompanyLimit` counts `employer.bulk_answered` per company (30/h). `POST …/close` and `close-preview` check membership and the posting's company; only waiting stages change; invites are cancelled through `cancelInvite`. The message route checks the submission's company, counts `employer.message_drafted` (60/h), sends the model no CV or message text, rejects drafts with invented numbers or links, stores nothing and logs codes only. Review mode's `only` parameter accepts at most 100 well-formed ids and only narrows the server's own queue. | H4 |
| Hiring from Telegram (H5) | A new trust boundary: callback data (`ha:<action>:<submissionId>`, `hp:…`, `hv:…`) is untrusted input. Each tap resolves the Telegram user, then `telegramMember` checks `EMPLOYER_SIDE`, membership with a deciding role and suspension, and the submission is loaded with the company id; failures answer "Open the app to do this". Stage changes reuse `changeStage` (final stages stay final, a repeated tap answers "Already …"). Cards carry the title, the name as written, the summary and the must-have count, never contacts, files or the message; card ids are stored per submission (at most 30) and withdrawn cards are edited without the name. `notice_sent_at` is claimed in one `UPDATE`, so a card goes out once. Member settings (`GET`/`PUT …/me/notifications`) touch only the caller's own row; `off` stops every workspace message in Telegram. Forwarded text and voice notes are read back from the member's own message, never stored for the follow-up; drafts reuse the web's draft limit and per-company hourly quotas, voice notes are capped at 120 s and sent only to a provider with `supportsAudio`. Logs hold ids and codes only. | H5 |
| Applicants the employer adds (H6) | A new trust boundary: added CVs. `POST …/applicants` needs `requireUser`, the flag, `companyAccess` with write access and a deciding role, the CSRF header, `confirm=true` and a posting of the company that is live or paused (one query by id and company id); multipart limits (10 files, 10 MB) and content sniffing refuse anything but PDF, DOCX, JPEG, PNG and WebP; `addedPerDay` is counted under a per-company advisory lock in the same transaction; files are encrypted at rest and a failed insert removes what was stored. `read-added-cv` replaces contacts with placeholders before any model call and finds them by code; DOCX and PDF parsing reuses the limits from M-3. The original is served only for added rows of the caller's company, as an attachment with `private, no-store`; `DELETE` works only for added rows. A check constraint keeps added rows free of `application_id` and `candidate_user_id`, so the candidate paths cannot reach them; invites answer `409 not_platform`. `contact_keys` are HMACs with the server secret, compared only within one company, cleared with the snapshot. The bot re-checks the member on every tap and reads the file back from the replied message; nothing is stored between taps. Logs and events hold ids, counts and codes only; admin sees counts. | H6 |
| Interviews and offers (H7) | New routes `…/interviews`, `…/interviews/:inviteId/calendar.ics`, `…/submissions/:id/{interviewing,kit,offers}`, `…/invites/:inviteId/{outcome,feedback}`, `…/offers/:offerId/withdraw` need `requireUser`, the flag, `companyAccess` (writes: write access and a deciding role) and the CSRF header, and look rows up by id and `companyId` together; anything else is 404 (added to the cross-company and response-shape tests: no `candidateUserId`, account email, profile or match data). The candidate's `POST /applications/:id/offers/:offerId/answer` checks the application's owner. Limits: 30 kits an hour per company. Kits use only the review's open lines and filter personal topics; feedback, kits and offer notes go with the snapshot. Telegram `io:` callbacks are untrusted: regex-checked, `telegramMember` on every tap. The `.ics` writer escapes CR, LF and other control characters (an injection found and fixed in review, with a test). Logs carry ids and kinds only. |
| Screening questions (H9) | `PostingQuestionsSchema` bounds the questions (3, fixed keys, 3–200 characters, no NUL, unique) and `visibleText` adds custom words to the scam rules; `PUT /applications/:id/answers` uses `getApplication` (the caller's own), works only while prepared, validates ids against the posting's current questions and is rate limited. `refuseMissingAnswers` (approve, schedule), `sendApplication` and `platform-sender`'s `snapshotAnswers` (in the delivery transaction) each refuse a missing answer. Employer rows and the applicant page read `snapshot.answers` only; the shape test still forbids saved answers and the word `answers` in employer responses. The `answer` filter is a strict regex and a parameterised jsonb query. |
| Reach and diagnostics (H10) | `posting-insight-routes.ts`: `companyAccess` plus `findPosting(company.id, postingId)` on every route; reach is two coarse numbers (`coarse`, floor 10, `REACH_MIN_PROFILES`), cached per content hash, `takeCompanyQuota("reach", 30)` only on a computation, a 3-second deadline. Translations: zod-bounded text without NUL, line counts equal to the original's (`translation_mismatch`), `riskOf` refusal (`translation_flagged`), a `FOR UPDATE` save that compares the original's hash (`posting_changed`); candidates get only hash-current entries (`candidateTranslations`). Past applicants: one parameterised query (`eligible`) re-run at invite time with the ids, `distinct on` the person, opt-outs, the global flag, the 14-day and per-vacancy limits, a per-person `pg_advisory_xact_lock` and the unique `(posting_id, user_id)` index; responses carry the submission id, never `candidateUserId` (shape test); `takeCompanyQuota("invite-past", 10)`. `/invitations/*` routes act on the caller's rows only. |
| Sharing, brand and trust (H11) | New trust boundaries: share HTML and public company pages. `share.ts`: `escapeHtmlAttr` on every value (XSS samples in `hiring-brand.test.ts`: a title closing `</title>` with a script and an attribute break, a company name with quotes and tags), generic tags for the flag off or `admins`, unknown, closed, hidden and unverified, `noindex` and no link open; nginx's `$preview_bot` map and the two locations are checked by reading the file (`brand.test.ts`) and were run in the production nginx image (crawlers proxied, browsers get the app). `public-company.ts`: `publicCompanyBySlug` (strict slug pattern, verified and unsuspended in the query, `routeNotFound` while not open), `liveVacancies` through `publicVacancy` and the danger and scam filters; the shape test lists the exact keys and forbids phones, ids and storage keys. `brand-images.ts`: multipart 5 MB (`image_too_large`), `sharp` decode or `invalid_image` (an SVG with `onload` is refused), WebP re-encode without metadata, a row lock for the six-photo limit; member and admin previews `private, no-store`. `company-channel.ts`: `not_verified`, `telegram_not_linked`, `channel_not_found`, `not_a_channel`, `bot_not_admin`, `bot_cannot_post`, `not_channel_admin` in that order, tested with a fake transport; posting claims `companyChannelPost` before sending, a failure releases it and records `post_failed`, close edits (`edit_failed`), takedown and suspension withdraw. `telegram-post.ts`: `postProblems` (links, handles, numbers not in the facts) and the template fallback, `refuseOverCompanyLimit` (30/h). Slug changes and image removals are audited with `slug` and `image` only. Not verified live: a real Telegram preview and a real channel (owner checks). |
| Team (H12) | Authorization widened from two roles to three. `access.ts`: `roles` is required on every `companyAccess` call (no default); `ALL_ROLES` only on reads an interviewer needs (company, members, logo and photos, own settings, applicants, interviews, kit, feedback, notes). `team.ts`: `interviewerSees` in SQL for lists, counts, the calendar, `.ics` and one applicant (404 otherwise); `redactForInterviewer` drops `contacts` and replaces contact patterns in every text; offers hidden; `markViewed` only for deciders. Member ids in bodies are checked against `company_members` (`not_a_member`, `not_a_decider`, `mention_not_allowed`). Notes: 2,000 characters, NUL refused, the submission row locked while the CV is checked so none outlives a withdrawal, deleted at withdrawal and the purge; events keep ids and counts only; `employer_mention` carries no body. Tests: the route × role matrix, cross-company 404s and the response-shape check in `employer-submissions.test.ts`, `hiring-team.test.ts` | Addressed |
| Admin safety and operations (H13) | Admin-only (`requireAdmin`, no-store, CSRF on writes). `health.ts` and `signals.ts` are SQL counts; `company_signals.data` is `Record<string, number>`; the list joins only the company name and the posting title. `verification-help.ts`: `domainLabel` and `handleLabel` parse strings (no fetch; a test spies on `fetch`), `registryUrl` only from the configured https template; the AI check is a button (30/hour), in the company's employer allowance, with the request inside one `JSON.stringify` value (an automated review flagged the first draft's text delimiter, which the request could close; fixed before merge). The audit keeps codes (`signal`, `outcome`), never the dismiss note. Tests: `hiring-admin.test.ts` | Addressed |
| Pay hint and pre-check (H2) | The pay hint returns only aggregates (at least 8 salaries) and leaves out the asking company's own vacancies. The moderation pre-check runs from a queue under the company's allowance and adds nothing when it is used up; dismissed items still reach the admin. |
