# Backend

API, background workers and Telegram bot for the Candidate Job Assistant. Node.js 24, TypeScript, Fastify, PostgreSQL.

## Quick start

```bash
docker compose up -d            # from the repository root: PostgreSQL on :5433
cd backend
cp .env.example .env            # fill in the keys you have; everything is optional in development
pnpm install
pnpm dev                        # http://localhost:4000, API reference at /docs
```

`pnpm dev` runs the API, the workers and (if `TELEGRAM_BOT_TOKEN` is set) the bot in one process, applies migrations and seeds the verified Telegram channels.

| Script                                | Purpose                                                                     |
| ------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev`                            | Run everything with reload                                                  |
| `pnpm check`                          | Typecheck, lint and tests — run before every commit                         |
| `pnpm test`                           | Tests (needs the Postgres container; uses the `jobassistant_test` database) |
| `pnpm format`                         | Format with Prettier                                                        |
| `pnpm build` / `pnpm start`           | Production build and start                                                  |
| `pnpm db:generate --name=x`           | Create a migration after editing `src/db/schema.ts`                         |
| `pnpm db:migrate` / `pnpm db:seed`    | Apply migrations / seed sources                                             |
| `pnpm collect:once`                   | Collect all sources now and process them inline                             |
| `pnpm admin:grant <email> [--revoke]` | Give or remove the admin role                                               |
| `pnpm secrets:generate`               | Print a new `DATA_ENCRYPTION_KEY`                                           |

## How it fits together

```
Telegram bot ─────────┐
Web app / Mini App ───┼──► Fastify API (/api/v1) ──► PostgreSQL (app tables + pgboss job schema)
Native app (later) ───┘         │                         ▲
                                └─ enqueue ───────────────┤
                                                          │
                                      Workers ────────────┘
  collect-source → process-listing → match-vacancy → notify-match · autopilot-match
  prepare-application → send-application (after the undo window)
  process-document (CV) · match-user · send-digests · follow-ups · interview-reminders · weekly-reports · expire-vacancies
```

One image serves every role; `PROCESS_ROLES` (`api`, `worker`, `bot`) chooses what a process runs.

### Visitor-driven Serverless mode

`WORKER_IDLE_MINUTES=1` opts a combined `api,worker` process into the owner's cost-saving mode. Workers wait at boot, resume asynchronously after a successful authenticated API response or an accepted Telegram webhook, and pause after one minute without that activity. Public job summaries, anonymous analytics, health checks, failed requests and unknown routes never start collection or AI work. Passive requests only arm cleanup for any producer-only queue left by a failed operation. Anonymous traffic does not extend an already-active background window.

On pause, every application queue consumer stops fetching, work already in progress finishes, and the pg-boss scheduler/pool closes. Queued child jobs remain in PostgreSQL. Producers already sending finish before queue closure; later producers reconnect after closure. The application database pool releases idle connections after five seconds and reconnects lazily. Resume checks due sources and pending catalogue refreshes using existing limits, backoff and singleton protection. Matching/planning and job preservation are unchanged; there are no extra landing-page model calls, dependencies or schema migrations.

Idle-mode bot commands and notifications close their Telegram HTTP connections after active calls finish; the SDK's default persistent keep-alive traffic otherwise prevents Railway inactivity. Before API authentication/handlers or a valid Telegram webhook, concurrent cold requests share a bounded, request-only `SELECT 1` connection probe. It retries transient connection errors for four seconds, with one-second attempt timeouts and a four-second success cache; it never replays a user action or polls in the background. A database still starting returns **503 / `database_waking` / `Retry-After: 1`**, preserving saved session cookies. Public jobs retry that response once after one second. Startup migrations use the same probe before running writes in either mode, so a rollback can recover a sleeping database too.

Railway still controls actual service sleep: its [Serverless documentation](https://docs.railway.com/deployments/serverless) currently describes approximately **5–10 minutes without outbound packets**, after our idle cleanup and active work finish. Incoming traffic wakes a sleeping service; expect a slower first request. External probes or other network activity can keep it awake. Serverless must be enabled on the backend and applied by a deployment; enabling our idle option alone does not suspend a container.

This mode deliberately trades freshness and unattended automation for lower idle usage. Collection, notifications, matching and scheduled sends stop while dormant; queued actions may run late and missed recurring notification windows are not guaranteed to replay. Anonymous visitors see stored jobs, which may age out of the seven-day landing selection until a signed-in visit resumes collection. The database and persistent storage are separate services/costs. A bot must use push webhooks; startup rejects idle mode with long polling or without colocated API/workers. `WORKER_IDLE_MINUTES=0` preserves the existing always-on behavior and is the default/rollback setting.

Actual local checks, live activation status and rollback details: [wake-recovery verification](../output/serverless-wake-verification-2026-11-01.md), [original implementation and rollback](../output/serverless-idle-verification-2026-10-28.md).

### Vacancy pipeline

1. **Collect** (`modules/sources`): each enabled source is checked every `COLLECT_INTERVAL_MINUTES` (HeadHunter every 15); failing sources back off exponentially. New posts become `listings`.
2. **Extract** (`modules/vacancies/deterministic.ts`, `modules/vacancies/extract.ts`): a deterministic first pass (`deterministicExtract`) filters out non-job posts (job seekers, course/channel ads, mentorship/partner posts, rubrics) and parses structured Telegram templates (`@UstozShogird`, `@click_jobs`, `@toshkent_ish`) and key-value posts without AI (`processingReason = "rules"`). Only unstructured, multi-job, or image-dependent posts fall back to Tier 2 (`tier: "fast"`, `gemini-3.1-flash-lite` structured output). Without AI, `heuristicExtract` provides a best-effort local fallback. HeadHunter vacancies are mapped from HH's structured fields without AI. Salaries, cities and skills are normalized for Uzbek (Latin/Cyrillic), Russian and English.
3. **Store** (`modules/vacancies/pipeline.ts`): exact fingerprint or trigram similarity with a shared employer/contact merges duplicates (same market and city only); scam rules add flags; likely scams are hidden.
4. **Match** (`modules/matching`): deal-breakers filter first, then a 0–100 score with reasons, gaps and unknowns stored as codes (rendered per language by each client).
5. **Notify** (`modules/notifications`): strong new matches are sent instantly; the rest arrive in the daily digest with a summary of what was sent automatically.

### Applying (M2–M3)

`prepared` → (candidate taps Send, or Autopilot) → `approved` with `sendAt` = now + undo window → worker → `sending` → `submitted` (with evidence) · `submission_unconfirmed` · `failed`. Assisted channels (Telegram recruiter, forms, phone) stay at `prepared` until the candidate marks them sent. `sending` is written before the channel is called, so a crash can never cause a second send. Test mode records `test_recorded` instead of sending. Level per channel and its locks: `modules/assistant`; senders: `modules/applications/senders.ts` (email via Gmail today).

Application creation and regeneration accept `language: auto | en | ru | uz | uz_cyrl`. Automatic prioritizes an explicit employer CV-language instruction, then the job language, source CV and account locale; a candidate's explicit choice wins. CV writing uses the main tier (`gemini-3.8-flash` in production). Every section is translated, while original employers, institutions, dates and exact URLs are copied locally. Coverage is checked both before and after claim checking, so valid translations cannot silently lose education or skills. Incomplete output is retried once within the normal AI budget, then reported as a preparation failure. Existing saved applications need regeneration for new wording.

The single-column A4 PDF and browser preview share bundled Inter fonts and a black/white layout. Header contacts are compact, project titles carry their exact confirmed URLs, and unassociated repositories appear under Additional links. Original PDF/DOCX anchor labels restore older confirmed project destinations without guessing. `pnpm test:cv` verifies generation, claim checking and PDFs without a database or running API.

### Current CV downloads and profile changes

`GET /profile/cv.pdf?template=ats|modern|classic` exports current **confirmed profile facts**, including accepted changes from a newer CV. ATS remains the default application attachment; Modern adds a left-aligned green identity block, and Classic uses bundled DejaVu Serif and spacious navy headings. All are A4 with selectable text, exact safe link destinations and the same content/pagination rules. No export or template choice calls AI. Browser previews use the corresponding fonts and styles. Generate fictional visual-QA PDFs with `pnpm exec tsx src/scripts/preview-cv-designs.ts` (ignored `output/pdf/cv-designs/`).

Prepared materials now carry a deterministic `profileRevision` in their existing JSON. Confirmed text, structured details, contact changes and display-name changes invalidate a snapshot; unreviewed uploads, matching preferences and unrelated timestamps do not. Opening Apply again refreshes an outdated unedited draft. Edited drafts require the existing replacement confirmation. Approval and the final send worker refuse outdated materials; an edit during the undo window returns the application to review without sending. Legacy drafts without a revision also need regeneration. Current prepared downloads refuse stale data. The Telegram bot directs outdated kits to the application review. A different vacancy at a previous employer still requires repeat-employer confirmation and prepares from current facts.

`POST /applications/:id/refresh-cv` explicitly queues `prepare-current-cv` for an existing application. The normal provider-neutral writer and claim checks build a **separate** `materials.currentCv`; status, original CV/message and submission evidence remain unchanged. Account-scoped row locking coalesces repeated requests; request tokens fence superseded jobs, failures are retryable, and profile changes during generation require another refresh. The application detail reports `profileChanged` and `currentCvChanged`. `GET /applications/:id/cv.pdf?version=current&template=classic` downloads the ready current revision; omitted `version` or `version=original` retains the saved application snapshot. Both PDF routes validate the three template IDs, require authentication, and send `private, no-store`. Refresh requires CSRF and is limited to 20 requests/hour. There is no automatic resend and no SQL migration for these additive JSON fields. Matching/planning and incomplete-job preservation are unchanged.

Regression coverage: `test/current-cv.test.ts` checks accepted CV imports, pending/rejected facts, all designs, stale and legacy drafts, manual wording, final send guards, past-application history, repeat employers, privacy/CSRF, duplicate refreshes, failed retries and superseded jobs. `test/cv-pdf.test.ts` checks links, Unicode, dense multi-page geometry and heading breaks across all three designs.

### Modules

| Path                        | Responsibility                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `src/config.ts`             | Environment parsing and production safety checks                                          |
| `src/db`                    | Schema, migrations, seed                                                                  |
| `src/http`                  | Server, security (sessions, bearer tokens, CSRF), error format, `/metrics`                |
| `src/ai`                    | Provider-neutral AI (`generateObject`), adapters, prices                                  |
| `src/modules/auth`          | Accounts, sessions; sign-in by password, Telegram, Google, phone + SMS; export, deletion  |
| `src/modules/profile`       | CV reading, facts, preferences, saved answers, CV review                                  |
| `src/modules/sources`       | Telegram and HeadHunter collectors                                                        |
| `src/modules/vacancies`     | Extraction, duplicates, candidate-added vacancies                                         |
| `src/modules/matching`      | Scoring (pure) and profile building                                                       |
| `src/modules/feed`          | Feed, vacancy details, decisions, history                                                 |
| `src/modules/applications`  | Applications, materials, CV PDF, what changed, sending pipeline, senders                  |
| `src/modules/assistant`     | Levels per channel, Autopilot, limits, test mode, channel health                          |
| `src/modules/connections`   | Connected accounts (Gmail) and Google OAuth                                               |
| `src/modules/tracking`      | Follow-ups, check-ins, offers                                                             |
| `src/modules/interviews`    | Interviews, calendar files, reminders, preparation and practice                           |
| `src/modules/insights`      | Today, weekly report, skill gaps, offer comparison                                        |
| `src/modules/notifications` | What to tell the candidate (`types.ts`), in-app inbox, delivery channels (Telegram today) |
| `src/modules/admin`         | Internal view: overview, sources, failed listings, users, AI usage, channels, employers   |
| `src/modules/employers`     | Hiring workspace (behind `EMPLOYER_SIDE`): companies, membership, invites, postings       |
| `src/bot`                   | Telegram bot                                                                              |
| `src/jobs`                  | Queue and worker registration                                                             |
| `src/lib`                   | Text, salary, geo, skills, scam and always-ask rules, HTTP, storage, crypto, MIME, SMS    |
| `src/i18n.ts`               | Bot and notification texts (uz, ru, en)                                                   |

## API conventions

- JSON over HTTPS under `/api/v1`; every route declares Zod schemas (validation + OpenAPI). Browse `/docs` in development; the OpenAPI JSON is at `/docs/json` for generating a typed client.
- Errors: `{ "error": { "code": "...", "message": "...", "details"?: ... }, "requestId": "..." }`. `code` is stable; `message` is for people.
- Authentication (browsers): an httpOnly session cookie set by any sign-in route. Call with `credentials: "include"`. `GET /api/v1/auth/config` says which methods are available (Telegram, Google, phone).
- Sign-in routes: `POST /auth/register` and `/login` (email + password), `/auth/telegram` (Mini App `initData` or Login Widget), `/auth/telegram/start` + `/poll` (Confirm in Telegram, QR code), `/auth/phone/start` + `/verify` (SMS code), `GET /auth/google/start` (navigate, not fetch; returns to the web app's `/auth/callback?provider=google&status=ok|error`), `/auth/magic` (link from the bot).
- **Every non-GET request must send `X-Requested-With: fetch`** (CSRF protection); requests from origins outside `CORS_ORIGINS` are refused.
- Codes, not sentences: match notes (`reasons`, `gaps`, `unknowns`, `excludedBy`), weekly suggestions, offer points, CV review items, lock reasons and always-ask reasons are `{ code, params }` or plain codes; clients translate them (see `src/i18n.ts` for the bot's wording).

### Public landing showcase

`GET /api/v1/public/jobs` is anonymous and returns at most six explicit job summaries chosen from the 120 most recent eligible public records. The showcase uses the past **seven days**, prefers informative titles/pay/location and a mix of employers/roles, and rejects visibly corrupted thousandfold pay ranges. Missing company/location/pay remains eligible; these display choices never delete jobs or change candidate matching. It only uses active Uzbekistan jobs within the configured collection age, with unexpired dates and enabled HeadHunter/Telegram provenance. Ownership, historical/mixed manual sources, any person-added listing, and the existing scam-hide threshold all fail closed. Provider identifiers, internal display scores, recruiter contacts, descriptions, raw listings, user data and matching results are absent from the projection. Responses use a public 30-second cache policy and a 60/minute per-visitor rate limit. This read does no collection, matching, background dispatch or AI work. Existing authenticated feed/detail endpoints remain private; no schema migration is required. `test/public-jobs.test.ts` covers the public boundary, historical provenance, bounded selection, unknown metadata and side-effect-free reads.

## Hiring workspace (employer side)

Built in milestones from [EMPLOYER_ADMIN_PLAN.md](../EMPLOYER_ADMIN_PLAN.md); M1 (companies, team members and invites), M2 (verification and suspension by an admin) and M3 (vacancy postings and their review) are in place. Everything sits behind **`EMPLOYER_SIDE`** (`off` | `on`, default `off`). While it is off, every `/api/v1/employer/*` route answers 404 (`not_found`, before authentication), `GET /auth/config` returns `employerEnabled: false`, the user object reports `homeWorkspace: "candidate"` and no companies, and `/start hire` in the bot behaves like a plain `/start`. Admins need nothing extra.

- **Accounts.** Employers are ordinary users. Being an employer is **membership of a company** (`company_members`, role `owner` or `recruiter`), not `users.role`, so one account can hire and look for work. `users.homeWorkspace` (`candidate` | `employer`, null = candidate) decides where the web app lands after sign-in. Hiring-only accounts never finish candidate onboarding, so matching, alerts and digests skip them (`activeCandidates()`).
- **Access.** `modules/employers/access.ts`: `requireEmployerSide` (the flag) and `companyAccess(request, companyId, { write, owner })`, which loads the company by id **and** the caller's membership in one query. Not a member → 404; `write` on a suspended company → 403 `company_suspended`; `owner` for a recruiter → 403 `owner_only`.
- **Routes** (`/api/v1/employer`, CSRF on every write): `GET/POST /companies` (at most 3 companies per account, 5 created per day), `GET/PATCH /companies/:companyId` (owners edit the profile: name, kind, industry, size, city through `canonicalCity`, about ≤ 1000, https-only website, Telegram handle stored as `@name`, Uzbek phone stored as `+998…`), `GET /companies/:companyId/members` (user id, display name, role and join date only), `PATCH|DELETE /companies/:companyId/members/:userId` (owners; anyone may leave; a company always keeps an owner: 409 `last_owner`), `POST /companies/:companyId/invites` (owners; returns `{ url, expiresAt }` for `${WEB_APP_URL}/employer/join?code=…`; at most 10 unused per company: 409 `invite_limit`), `POST /invites/accept` (10 an hour; wrong, used and expired all give 400 `invalid_code`), `PUT /workspace`.
- **Invites** are `randomToken(24)` stored as SHA-256, single use, 7 days. Removing or demoting an owner deletes the unused links they created, and accepting a link requires its creator to still be an owner.
- **Users.** Every response that returns the signed-in user (`/auth/me`, sign-in, profile and photo changes) carries `homeWorkspace` and `companies: [{ id, name, role, verification, suspended }]`; memberships are loaded per response through `accountOut`, never in the session lookup. `DELETE /auth/me` refuses with 409 `company_owner` while the account is the only owner of a company with other members, and deletes companies whose only member it was. The account export includes `companies`.
- **History.** `company.created`, `company.updated` (field names only), `company.member_added`, `company.member_removed`, `company.member_role_changed` and `company.invite_created` are recorded with `actor: "employer"`, ids and codes only.
- **Bot.** `/start hire` replies with one message and a button opening `${WEB_APP_URL}/employer/start`.
- **Schema.** Migration `0021_employer_companies`: `users.home_workspace`, `companies`, `company_members`, `company_invites`. M2 needed no migration: its columns were created with `companies`.
- **Verification (M2).** `POST /companies/:companyId/verification` `{ legalName, stir, proof }` (owners; STIR is 9 digits, spaces and dashes removed) stores the request and sets `pending`. Allowed from `unverified` and `rejected` (409 `invalid_transition` otherwise), at most 3 per company in 30 days (429 `rate_limited`, counted from `company.verification_requested` events inside a locked transaction that also re-checks suspension). Changing `name`, `kind`, `website`, `telegram` or `phone` of a verified or pending company sets it back to `unverified` (`company.verification_reset`). The company response carries `verificationRequest` (without the requester), `verifiedAt`, `reviewReason` and `suspendedReason`.
- **Admin · Employers (M2, `modules/admin/employers.ts`).** Inside `adminRoutes` (admins only, `no-store`, available whatever the flag says): `GET /admin/companies?verification=&suspended=&q=&page=` (25 per page; pending oldest first; rows carry members count, live postings (0 until M3), `duplicateStir` and the request), `GET /admin/companies/:id` (profile, members with masked phone and Telegram username, posting and submission counts (empty until M3/M5), the last 20 admin and employer events with the admin's note; records `admin.company_viewed`), `POST /admin/companies/:id/verification` `{ decision: verified | rejected | unverified, reason?, note? }` (refusal reasons `not_found_in_registry`, `cannot_confirm_representative`, `details_mismatch`, `outside_scope`, `other`; 400 `reason_required`; `verified` from unverified, pending or rejected, `rejected` from pending, `unverified` from verified) and `POST /admin/companies/:id/suspension` `{ suspended, reason? }` (reasons `fraud`, `misleading_vacancies`, `abuse`, `impersonation`, `other`). Audit events `admin.company_verification` and `admin.company_suspension`; `reason`, `decision`, `verification` and `suspended` are whitelisted audit details. `/admin/analytics` reports `current.companiesPending`.
- **Notifications (M2).** `employer_company_reviewed` (to every owner after a decision) and `admin_review_needed { queue: company | posting | report }` (to every admin, at most one per queue per hour through `modules/admin/review-alerts.ts`). Both are rendered for Telegram with an Open button and belong to `WORKSPACE_KINDS`, which bypass the candidate pause like `ESSENTIAL_KINDS`.

- **Postings (M3, `modules/employers/posting-*.ts`, `publish.ts`).** A `postings` row is the employer's editable record (status `draft | pending_review | published | paused | closed | rejected`, `content` jsonb validated by `PostingContentSchema`). Publishing writes a normal `vacancies` row with `companyId`, `extractedBy: "employer"` and apply methods built from the posting (`platform` first, then up to two phone or Telegram contacts) through the same `vacancyValues()` the collection pipeline uses; the vacancy expires at the deadline or after 30 days. Routes under `/companies/:companyId/postings`: `POST /parse` (10 an hour; channel templates by rules, otherwise at most one AI call; `content: null` when it is not a vacancy, with no AI, or on any AI error), list, create (50 drafts), get, `PATCH`, `DELETE` (drafts), `POST /publish`, `/resume`, `/pause`, `/close { reason }`, `/extend` (30 more days; reopens one that expired in the last 14). Responses carry `checks` (what candidates will notice) and `missing` (what blocks publishing). Publishing checks, in order: the transition, suspension, required fields (422 `posting_incomplete` with `details.fields`), the live limit (409 `posting_limit`; `EMPLOYER_MAX_ACTIVE_UNVERIFIED` and `EMPLOYER_MAX_ACTIVE_VERIFIED`, counting published plus waiting); then an unverified company (`EMPLOYER_REVIEW_UNVERIFIED`) or risky text sends it to `pending_review`, otherwise it goes live and `match-vacancy` is queued. Editing a live posting runs the checks again. `employerVacancyLive()` hides the vacancy whenever the posting is not published or the company is suspended; suspension also pauses published postings and expires their vacancies (restoring republishes nothing). The `platform` method is ignored by channel choice, readiness and the bot until applying on the platform exists (M5); applying to your own company's vacancy is 409 `own_company`. The feed's `vacancy.employer` is `{ name, verified }` for employer vacancies, and their detail page lists the employer as the source. Migration `0022_employer_postings`.
- **Moderation (M3, `modules/admin/moderation.ts`).** `GET /admin/postings?status=&page=` (oldest first, with flags, checks, `submittedAt` and the company's state and approvals so far) and `POST /admin/postings/:id/review { decision: approve | reject, reason?, version }`; `version` must equal the `submittedAt` that was read (409 `posting_changed`). Refusal reasons: `asks_for_money`, `not_a_job`, `misleading`, `outside_scope`, `duplicate`, `incomplete`, `other`. Every member hears `employer_posting_reviewed`; `/admin/analytics` reports `current.postingsPending`, and the Employers directory counts live postings.
- **Daily job.** `employer-maintenance` (09:00 Tashkent, and on wake) closes postings past their expiry (`closedReason: expired`) and sends `employer_posting_expiring` three days before.

`test/employer-postings.test.ts` covers M3: drafts, publish checks and limits, review and the reviewed version, every state change, maintenance, visibility in the feed, detail, public jobs and matching for every state, suspension, cross-company access, account deletion, `own_company`, a collected copy linking to the employer's vacancy, paste with rules and with a fake AI, and the Telegram texts. `test/vacancy-values.test.ts` pins the shared vacancy values.

`test/admin-employers.test.ts` covers M2: admin-only access, request validation and limits, every decision transition, refusal reasons, owner and admin notifications (in-app and a fake Telegram channel, three languages), the hourly alert cap, directory filters, search and duplicate STIR, the exact response fields and masked phones, suspension blocking every employer write, verification reset on identity edits, the pause bypass and whitelisted audit details. `test/employer-companies.test.ts` covers the flag, company CRUD and validation, limits, 404 for non-members on every route, CSRF on every write, suspension, roles, the last owner, invites (single use, expiry, wrong codes, revocation), member output, workspace switching, matching, export, deletion rules and `/start hire`.

## Extending the platform

- **A mobile app**: sign in with any route while sending `X-Client: native` and no `Origin` header; the response includes `session.token`. Send it as `Authorization: Bearer <token>` (accepted only without an `Origin` header, so web pages cannot use tokens). Push notifications: add a `DeliveryChannel` in `modules/notifications` and register it; producers do not change. Breaking API changes ship as `/api/v2` next to v1.
- **Another delivery channel** (push, email): implement `DeliveryChannel` (`modules/notifications/service.ts`), render each `Notification` kind, `registerDeliveryChannel`.
- **Another sending channel** (Outlook, HH.uz once HeadHunter approves): implement `ChannelSender` (`modules/applications/senders.ts`), raise the channel's `maxLevel` in `modules/assistant/channels.ts`.
- **Another country**: add sources with `market` (`uz`, `kz`, `kg`, `tj`) and, for HeadHunter, `settings: { hhHost, hhArea }` (for example `hh.kz` and `40`; list areas with HH's `/areas/countries`). Vacancies inherit the market and never merge across markets. Still needed per country: phone number rules (`lib/text.ts → normalizePhone`), cities (`lib/geo.ts`), currencies and exchange rates (`lib/salary.ts`), and an SMS gateway.
- **Another SMS gateway**: implement `SmsProvider` in `lib/sms.ts`.
- **Another AI provider**: add an adapter in `src/ai/providers` and a case in `createProvider`.

## AI providers

Set `AI_PROVIDER` (`auto` follows the `AI_MODEL` name, else the first configured): `anthropic`, `openai`, `gemini`, `custom` (any OpenAI-compatible endpoint such as OpenRouter, DeepSeek, Groq or a local Ollama), or `none`. The owner's rule: Gemini Flash models only. `AI_MODEL` selects the main model. For Gemini, routine extraction defaults independently to `gemini-3.1-flash-lite`; `AI_MODEL_FAST` overrides it. CVs and application writing retain the main model. Complex/image vacancies go directly to the main model; multi-job or invalid/truncated Lite responses receive at most one main-model review. Unreadable results are retained for review instead of silently replacing them with rules.

All calls go through `generateObject` in `src/ai/index.ts`, which reserves a daily allowance, validates output, and records available usage even on failed responses. Defaults: `AI_INGESTION_DAILY_USD=2`, `AI_CANDIDATE_DAILY_USD=5`, `AI_USER_DAILY_USD=0.5`, `AI_EVALUATION_DAILY_USD=2`. Allowances reset at 00:00 UTC; ingestion waits automatically when exhausted. With `AI_BUDGET_ENFORCED=true`, unknown-price models need an entry in `src/ai/pricing.ts` and media requests need provider token counting. The `/admin` AI usage tab shows budgets, source attribution and reuse. See `../AI_COST_PLAN.md` for evidence and limitations.

Posts and CVs are untrusted input: prompts tell the model to ignore instructions inside them, there are no tools the model can call, and output must match a schema. Emails, phone numbers and ID numbers are removed from CV text before it leaves the server. Generated CVs, messages and interview answer points must cite confirmed facts; unsupported claims are removed.

## Google credentials

See [Google sign-in and Gmail setup](GOOGLE_OAUTH_SETUP.md) for creating this app's OAuth client, both local callback URLs, replacing credentials from another platform, and troubleshooting. Google OAuth credentials are separate from the Gemini API key.

## Testing

Tests run against a real PostgreSQL database (`jobassistant_test`, created by the compose init script). External services (Telegram, Google, Gmail, HeadHunter, Eskiz, AI providers) are faked at the HTTP or provider boundary. `test/api.test.ts` exercises security behavior (CSRF, origins, lockout, privacy between users, upload type checks, SSRF); `test/signin.test.ts` covers every sign-in method; `test/assistant.test.ts` and `test/connections.test.ts` the sending pipeline.

Candidate First + Next adds `pnpm test:offline` (no DB), `pnpm eval:matching` (seeded specification variations and unreviewed consistency replay), and `test/discovery-api.test.ts` (requires the isolated PostgreSQL test database). `pnpm test:cv` remains database-free. The actual HTTP schema can be exported without starting workers or a database using `AI_PROVIDER=none pnpm exec tsx src/scripts/export-api.ts` (in PowerShell, set `$env:AI_PROVIDER='none'` first). Frontend generation accepts `API_SPEC_FILE` pointing at that export.

See [engineering policy and rollout](eval/CANDIDATE_MATCHING.md), [batch tracker](../CANDIDATE_FIRST_NEXT_TRACKER.md) and [actual verification](../output/candidate-first-next-verification-2026-10-25.md). `CANDIDATE_ASSESSMENT_MODE=shadow` computes versioned assessments without adopting their scale for sending. `enabled` exposes assessment-based discovery with additional conservative send checks; `legacy` is the configuration rollback. Score columns remain legacy values. Migrations 0016–0018 add assessments, explicit hard conditions, private ownership, the search index, setup drafts, saved searches and daily-plan choices. Actual PostgreSQL upgrade/integration and real API browser checks now pass; normal default remains shadow pending batch review and an authorized release.

New authenticated endpoints: `/discovery/draft`, `/discovery/setup`, `/saved-searches`, `/daily-plan`, `/daily-plan/settings`, `/daily-plan/choice`. `/feed` adds Explore and validated temporary filters/sorts; `/capabilities` discloses configured channel/data-use limits without credentials. New data is included in account export and cascades with its owner. These operations never create AI requests or silently change autonomy/notification subscriptions.

Local generated-data verification scripts require `NODE_ENV=test`, `AI_PROVIDER=none` and a reserved database name on localhost/127.0.0.1. They never use the ordinary development database. Set the variables in the invoking shell (PowerShell `$env:NAME='value'`):

- `DATABASE_URL=postgres://jobassistant:jobassistant@localhost:5433/jobassistant_candidate_migrations`, then `pnpm exec tsx src/scripts/audit-candidate-migrations.ts`: upgrades actual 0016–0018 over generated pre-plan rows in a disposable DB and removes it.
- `DATABASE_URL=postgres://jobassistant:jobassistant@localhost:5433/jobassistant_candidate_benchmark`, `PROCESS_ROLES=api`, then `pnpm exec tsx src/scripts/measure-candidate-api.ts`: resets only that dedicated generated-data DB and records actual API/PostgreSQL counts/timings; no production performance claim.
- `DATABASE_URL=postgres://jobassistant:jobassistant@localhost:5433/jobassistant_candidate_e2e`, `PROCESS_ROLES=api`, `PORT=4012`, `CORS_ORIGINS=http://localhost:5175`, `WEB_APP_URL=http://localhost:5175`, then `pnpm exec tsx src/scripts/candidate-test-server.ts`: resets only that dedicated DB and serves the real API on loopback with the preparation queue consumer and no AI. Clear Google/Telegram/HH live connector variables; the harness rejects live configured connectors. No sending/collection/notification/Autopilot consumers run. Stop it after testing. Frontend command: `pnpm exec playwright test --config playwright.candidate.config.ts --workers=1`.

Historical mixed-source visibility fails closed in every mode: a public link cannot expose a private contribution, and multiple/unattributed manual owners require a source audit. Fresh public collection creates a separate public record. Queued sends/alerts recheck visibility; unknown submission outcomes still prevent blind retries. Generated audit fixtures do not establish the state of actual production data.

## Production notes

- Required: `NODE_ENV=production`, `DATA_ENCRYPTION_KEY`, `COOKIE_SECURE=true`, https `WEB_APP_URL` and `CORS_ORIGINS`. The process refuses to start otherwise (and refuses `SMS_PROVIDER=log`, http OAuth redirects, short webhook or metrics secrets).
- Serve the web app and the API on the same site (e.g. `app.example.uz` and `api.example.uz`) so the session cookie is first-party in browsers and the Telegram webview.
- Telegram in production: set `TELEGRAM_WEBHOOK_URL` and `TELEGRAM_WEBHOOK_SECRET`; the bot process registers the webhook and the API receives updates.
- Monitoring: set `METRICS_TOKEN` and scrape `/metrics` from each API process.
- Run `pnpm db:migrate` as a release step; keep `AUTO_MIGRATE=false`.
- API docs (`/docs`) are disabled in production.
- Back up the database and the upload directory; keep `DATA_ENCRYPTION_KEY` in a secret manager — without it stored CVs and connected-account tokens cannot be read.

## Profile photos

Migration `0012_gifted_sentry` adds a nullable `users.avatar` storage reference. It is applied by the normal startup migrations (`pnpm db:migrate` also works). `/auth/me` returns `avatarUrl`, never a filesystem key. The authenticated `/api/v1/auth/me/photo` endpoint accepts multipart POST, GET and DELETE. Uploads are limited to 5 MB and 40 million pixels, decoded with Sharp, oriented, cropped to a 512×512 WEBP, and stripped of metadata. Existing encrypted file storage is reused; GET is private and no-store. Replacement serializes on the user row, deletes the previous file, and cleans up a failed new write; deleting the account also removes its photo. Photos are account decoration and are not sent to the CV reader, AI or employers.

`test/photo.test.ts` covers normalization, blank names, file/pixel limits, corrupt and unsupported content, session/CSRF checks, owner-only reads, metadata removal, replacement and deletion cleanup.

## CV project links and calendar labels — 25 October 2026

CV ingestion now reuses `attachProjectLinks` for exact anchor-title and GitHub repository-name associations before saving suggestions. Explicit project destinations take precedence over recovered links; ambiguous links stay as contact facts for review. Existing confirmed imports retain the original-document recovery path through `/profile/cv-preview`. These operations read the uploaded document locally and never fetch a project website or add a provider call. Exported Uzbek CV dates use explicit Latin/Cyrillic month names to avoid generic ICU labels such as `M10`; stored dates are unchanged. No migration is needed.

## Reviewed CV profile updates

Authenticated `GET /api/v1/profile/documents/:id/changes` compares the latest processed original CV's suggestions with that account's confirmed facts. It returns a content revision, additions/updates/unchanged entries, default selections, ambiguous-match flags, retained facts and a prior apply result if present. `POST` to the same path accepts `{ revision, acceptedIds }` and applies the reviewed selection in one transaction. It preserves fact IDs for replacements, keeps manual and omitted facts unless explicitly replaced, resolves duplicate/unchecked import suggestions and queues the existing rematch operation. Prepared application JSON, preferences, saved answers and sign-in details are unchanged.

Document ownership is checked before data is returned. Old documents, changed facts or unreviewed IDs cannot be applied with a stale revision. A repeat of an already successful revision/selection returns its original result; a different selection is rejected. Processing and applying lock the account in the same order, and a late older extraction cannot replace suggestions from a newer upload. The apply receipt is optional metadata in the existing document-analysis JSON column; Drizzle generation confirms **no SQL migration**. Existing CV upload/reader and onboarding contracts remain available. Comparison and apply are local deterministic operations, with no added AI call or project-site fetching. `test/cv-update.test.ts` covers preservation, ownership, retries, stale reviews, duplicates, incomplete data, source links and extraction ordering.

## Matching responsiveness — 26 October 2026

Assessment now reuses derived signals for individual confirmed facts, tentative CV text and individual posting paragraphs through the existing bounded, versioned caches. Candidate edits change the content version; the existing account invalidation clears its derived entries. Vacancy edits change its posting keys. Evidence text, ranking, eligibility, unknown information and sending thresholds are unchanged. `matchUser` yields between vacancies after about 20 ms of scoring work so API requests can run when API and workers share a process. This is a cooperative budget, not a hard latency guarantee for an individual vacancy or overloaded host.

`Server-Timing: app;dur=…` reports time from Fastify's request start to `onSend`, without database queries or external telemetry. It includes work after dispatch, including authentication and handler queries; it excludes browser transport and time before Node dispatches the request. A small duration with slow first-byte timing does not by itself rule out event-loop delay before dispatch.

`src/scripts/measure-matching-cpu.ts` measures generated profiles against the unreviewed fixture posts with HTTP disabled. `src/scripts/measure-api-responsiveness.ts` uses only the guarded, disposable `jobassistant_candidate_benchmark` database, with 250 generated jobs and a generated profile, and measures cold/warm feed reads and timer gaps. It requires `NODE_ENV=test`, `AI_PROVIDER=none` and that exact loopback database; it never uses production data. The [investigation record](../output/performance-investigation-2026-10-26.md) and [measurements](../output/performance-investigation-2026-10-26.json) distinguish local reproduction from public production samples and inaccessible Railway diagnostics.

## Nonblocking catalogue refresh — 26 October 2026

Feed reads return stored matches while full matching runs through the existing `match-user` worker. An account with no matches may score at most 20 recent visible jobs in the request. The worker still covers every active visible job with keyset batches, including older and incomplete postings; it preserves match IDs and decisions. Each scan snapshots the newest stored visible timestamp, so an importer's clock ahead of PostgreSQL cannot hide newly stored active jobs. Discovery setup uses the same bounded seed. Matching and planning remain deterministic with no added AI calls.

Migration `0019_durable_catalogue_refresh` adds per-account requested/completed input versions, status, progress and renewable leases, plus an indexed match revision lookup. Inputs include candidate evidence/preferences/feedback, assessment/dictionary versions, mode, salary conversion configuration and the current month. Global vacancy count/last-seen timestamps do not invalidate a completed catalogue. Existing collection → `match-vacancy` processing continues to assess incoming/rechecked jobs incrementally. Profile writes invalidate local derived inputs immediately; CV processing also invalidates after saving suggestions.

`GET /api/v1/feed/refresh` returns only the current account's `{ state, revision, updatedAt }`; `POST` retries a failed refresh and requires normal session/CSRF checks. An explicit retry immediately resets a failed dispatch's throttle. Feed responses include the same optional metadata. Enqueue failure is retained in durable state; startup can reconnect after a failed queue initialization. The worker's minute recovery task redispatches queued/expired work, prioritizing requests not yet dispatched. Matching failures keep stored jobs available, and retries/lease recovery do not require a full scan inside an HTTP request.

Apply migration 0019 before updating API/worker processes. Both process roles need the new version for durable completion/recovery. Rolling code back can leave the additive table/indexes in place. No sending threshold, provider, collection schedule or host resource setting changes are required.

The final required `pnpm check` passed **290 tests / 31 files**, including ten durable-refresh regressions and the existing privacy/application/sending tests. A disposable pre-0016 upgrade audit applied all 20 migrations through 0019, preserved existing records/decisions and verified repeat migration safety. With the isolated generated-data benchmark environment described above, run `measure-api-responsiveness.ts` for the 250-job/profile workload and `measure-candidate-api.ts` for 1,000 jobs. Each reports the bounded first page separately from full background refresh. Run `measure-candidate-restart.ts` in a fresh Node process immediately after the 1,000-job script to verify stored completion survives process restart without resetting data. Pass separate output paths to retain each result. These scripts use Fastify inject, not production browser/transport timing. See [the current verification record](../output/nonblocking-feed-verification-2026-10-26.md) for actual results, corrected failures and limitations.
