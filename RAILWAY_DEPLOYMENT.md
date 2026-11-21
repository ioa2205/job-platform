# Railway deployment

Deployed to the **Job Platform** project on September 30, 2026.

- [Web app](https://frontend-production-af1a.up.railway.app)
- [Backend readiness](https://backend-production-4ff5.up.railway.app/health/ready)
- [Railway project](https://railway.com/project/714fe3b5-29e7-4073-be29-ed298f5b99c4)
- [Private GitHub repository](https://github.com/ioa2205/job-platform)

## Cold-wake recovery — active and verified on 1 November 2026

The recovery release is merged through [PR #10](https://github.com/ioa2205/job-platform/pull/10) as `8a6ae6e6dd64ebc16ba80319a293f8ed0c859c4d` at **20:25:01 Asia/Tashkent**. Backend `e256f0cb-653a-4099-8f9f-a968ebd2c565` and frontend `39401654-1408-42b2-9f9d-9240d4757489` deployed successfully. **Production `WORKER_IDLE_MINUTES=1` is active**, with the existing webhook, roles, database settings, secrets and storage preserved. Both bot commands and notification senders close idle Telegram connections; request-only database probes return a bounded retryable 503 if wake is still in progress, without losing sessions or replaying user actions.

Actual Railway control-plane observation showed **backend, Postgres and frontend all SLEEPING at 15:38:07 UTC / 20:38:07 Asia/Tashkent**. No application probes were sent during the quiet wait. The first cold visit passed **200 / six jobs / 5,342 ms**, API duration 1,673.0 ms, with no retry; readiness/frontend returned 200 and private profile returned 401 anonymously. Services correctly became online after that visit and can sleep again after their next quiet interval. Required backend **336 tests / 41 files**, frontend **134 / 22**, types/lint, both builds and formatting passed. Real stopped/restarted local PostgreSQL also preserved a saved session, wrote once, used no AI and recovered a cold mode-0 migration. GitHub Actions failed at startup with zero jobs, not a CI pass. [Actual results and limits](output/serverless-wake-verification-2026-11-01.md), [production receipt](output/serverless-wake-production-2026-11-01.json).

To restore continuous collection and scheduling when resources allow, set backend **`WORKER_IDLE_MINUTES=0` and redeploy**. No migration, code removal or stored-data change is needed. Serverless flags can remain enabled; continuous worker traffic keeps the combined service active.

## Original idle activation and rollback — 1 November 2026

Code merged through [PR #9](https://github.com/ioa2205/job-platform/pull/9) as `2aebab2126f31512418910cb86d48fe1ffe4e7e3` at **12:39:38 Asia/Tashkent**. Initial deployment `ec7694a1-f2b1-4c39-bcbc-ae5cf14b36b3` successfully ran mode `1`, but the live cold-database request returned HTTP 500 / connection ETIMEDOUT after frontend/Postgres slept. At that stage, **`WORKER_IDLE_MINUTES=0` was restored**, using successful deployment `128e6009-c3fb-4057-85e2-0b2d6dd56c27`. Its final readiness/jobs/private-profile checks passed **200 / 200 (six jobs) / 401**. Serverless flags, secrets, roles and storage were preserved. Local backend check passed **324 tests / 38 files**, types/lint/build/style, seven API targets and the disposable idle/session/queue/PDF/rollback scenario. This historical safe fallback explains the owner's later Online screenshot; the recovery above supersedes its activation blocker. [Original results](output/serverless-idle-verification-2026-10-28.md), [original rollback receipt](output/serverless-idle-production-2026-11-01.json).

A successful signed-in API request, including one using an existing saved session, or an accepted Telegram message resumes workers asynchronously; public landing reads do not start collection. After one minute without that activity, consumers stop taking jobs, in-flight work drains, queue connections/scheduling stop, and idle application DB connections close after five seconds. Railway then decides actual sleep after approximately 5–10 minutes without outbound packets; network activity can extend that interval. [Railway's current Serverless contract](https://docs.railway.com/deployments/serverless).

Re-enablement was held until safe cold-database/session recovery and actual backend sleep could be verified; PR #10 above completes that work. The original single TCP snapshot did not establish the remaining activity's cause; subsequent flow logs identified Telegram keep-alive packets. Scheduled work still pauses while mode `1` is dormant and may be late after resume. PostgreSQL/storage remain separate costs. **Disable the mode with backend `WORKER_IDLE_MINUTES=0` and redeploy**; the original rollback was deployed successfully, and cold mode-0 migration recovery is now tested too. No code removal or migration is required.

## Real-job landing release — 27 October 2026

[PR #8](https://github.com/ioa2205/job-platform/pull/8) merged as `525b83d13e75d9720111c540823bfeb02884a704` at **21:43:32 Asia/Tashkent**. Both automatic deployments succeeded: frontend `be87da48-547e-445b-bdcc-52482a8a29d3` and backend `e8b77c05-e477-4a22-9698-bdb2da20688f`. [Production receipt](output/landing-production-2026-10-27.json) records anonymous health/readiness 200, a 200 public summary response with six jobs posted today and no provider/private fields, and expected 401 responses for existing feed/profile routes. The public request took 1,100 ms end to end, with API `Server-Timing` 481.9 ms; this is one observation, not a performance guarantee. The deployment uses its own catalogue; local preview jobs/corrections, credentials, hosting settings, SQL schema and existing matching/sending behavior are unchanged. Required local checks passed 308 backend and 132 frontend tests, types/lint, both builds and ten distinct updated browser cases across executed runs. [Verification record](output/landing-live-jobs-verification-2026-10-27.md) retains actual limits; authenticated production CV/application and physical-device flows were not rerun.

## Profile tools release — 27 October 2026

[PR #7](https://github.com/ioa2205/job-platform/pull/7) merged as `9f2d71fa31395ec8fc431b77864c624395536371` at 18:02:58 Asia/Tashkent. The frontend's automatic deployment `1bc44c73-7825-465b-a38b-2c6664599689` succeeded; Railway correctly skipped backend deployment because its watched paths were unchanged. Public frontend health returned 200 (request `sL4Eb02oRICN_Puc0-QtfA`). [Verification and delivery record](output/cv-download-access-verification-2026-10-27.md) includes the local 132 frontend tests, required 304 backend tests, six focused browsers, frontend build and visual QA. Authenticated production/physical-device checks were not rerun. Hosting settings, secrets and backend/PDF behavior are unchanged.

## Current CV release — 27 October 2026

[PR #6](https://github.com/ioa2205/job-platform/pull/6) merged as `f88b7c6a171802f9de10c136f0c7cb6cb87e1b89` at 16:38:30 Asia/Tashkent. Both automatic deployments succeeded: backend `06a0b428-5ff6-4475-8b64-b1f5cd29032a` and frontend `5a3483ca-8dc4-46c9-b53d-6556a3580c65`. Hosting settings, secrets and deployment configuration were not changed.

Anonymous checks returned 200 for frontend health, proxied backend readiness and the new Classic font asset (380,132 bytes); the new private CV-refresh route returned the expected 401. [Production receipt](output/current-cv-production-2026-10-27.json) records request IDs and exact checks. Authenticated production CV generation/downloads and live AI wording remain unverified. Required local checks passed 304 backend tests, 132 frontend tests, six focused browser workflows and both builds. These additive JSON fields require no SQL migration. A root-documents-only follow-up records delivery and leaves the deployed app tree unchanged.

## Services

The frontend builds the Vite app and serves it with Nginx on port 8080. `/api/`, `/telegram/webhook`, and `/health/ready` are forwarded to `http://backend.railway.internal:4000`. Nginx uses the container's DNS resolver and refreshes the backend address. The browser uses the frontend origin for API calls, session cookies, and OAuth callbacks.

The backend runs the API, workers, and Telegram bot on port 4000, with `HOST=::` for Railway private networking. Its Railway pre-deploy command applies migrations and seeds sources. PostgreSQL is a separate service with its own persistent volume. The backend has a volume mounted at `/app/uploads` for encrypted CVs and photos; its entrypoint prepares that directory and runs Node as the unprivileged `node` user.

This deployment starts with a new Railway database. Existing local accounts, uploads, and Gmail connections are not copied.

## Configuration

Backend production settings:

```dotenv
NODE_ENV=production
PROCESS_ROLES=api,worker,bot
PORT=4000
HOST=::
DATABASE_URL=${{Postgres.DATABASE_URL}}
AUTO_MIGRATE=false
COOKIE_SECURE=true
TRUST_PROXY_HOPS=3
PROXY_SHARED_SECRET=<same value as the frontend service>
UPLOAD_DIR=/app/uploads
WEB_APP_URL=https://frontend-production-af1a.up.railway.app
CORS_ORIGINS=https://frontend-production-af1a.up.railway.app
GOOGLE_REDIRECT_URL=https://frontend-production-af1a.up.railway.app/api/v1/connections/google/callback
GOOGLE_LOGIN_REDIRECT_URL=https://frontend-production-af1a.up.railway.app/api/v1/auth/google/callback
TELEGRAM_WEBHOOK_URL=https://frontend-production-af1a.up.railway.app/telegram/webhook
```

`DATA_ENCRYPTION_KEY` and `TELEGRAM_WEBHOOK_SECRET` are generated for Railway and stored only in its backend variables. `PROXY_SHARED_SECRET` (48 random characters) is set on **both** the frontend and backend services with the same value: Nginx adds it to every proxied request as `X-Proxy-Secret`, and the backend then refuses `/api/*` and `/telegram/webhook` requests without it, so the public backend domain only serves health checks. Requests reach the backend through two Railway proxies plus Nginx, hence `TRUST_PROXY_HOPS=3` (it must only be raised together with the secret). First-time setup order: set it on the frontend, wait for that deploy, then set it (and `TRUST_PROXY_HOPS=3`) on the backend. Rotating it means API calls are refused between the two redeploys (about a minute), so do it at a quiet time. To turn the check off, remove it from the backend first and set `TRUST_PROXY_HOPS=2`. Keep the encryption key stable across deploys: changing it makes existing encrypted files and connected-account tokens unreadable.

`EMPLOYER_SIDE` is not set in production, so it stays `off`: the hiring workspace (EMPLOYER_ADMIN_PLAN.md) is unreachable there. To try it in production first, set `EMPLOYER_SIDE=admins` (LAUNCH_PLAN.md L1): admin accounts get the whole hiring side, everyone else still sees nothing, and vacancies posted meanwhile are shown to admin accounts only. Set `on` to open it to everyone. Turning it back off hides it again without touching stored companies. Four related settings have safe defaults and need no change: `EMPLOYER_REVIEW_UNVERIFIED=true` (postings from companies that are not verified wait for an admin), `EMPLOYER_MAX_ACTIVE_UNVERIFIED=3` and `EMPLOYER_MAX_ACTIVE_VERIFIED=20` (live postings per company), and `EMPLOYER_SNAPSHOT_RETENTION_DAYS=180` (how long applicants' CVs stay with the employer after a posting closes; part of the pending legal review). Hiring H0 adds four more, also with safe defaults: `EMPLOYER_AI=on` (`off` stops every employer AI call; features fall back to working without it), `AI_EMPLOYER_DAILY_USD=5` (all employer AI per day), `AI_COMPANY_DAILY_USD=1` (one company per day; an admin can change a company's cap through `/api/v1/admin/employers/:id/limits`) and `EMPLOYER_ADDED_PER_DAY=50` (CVs a company may add per day, used from H6). Hiring H3 adds `EMPLOYER_REVIEW_TIER=main` (the model tier for applicant summaries and checklists; `fast` once `pnpm eval:applicant-review` shows similar agreement).

Email codes (LAUNCH_PLAN.md L2–L3) are off until mail is configured: `/auth/config` then reports `emailEnabled: false`, the sign-up page offers no email button and registering with an email works without a code. To turn them on with Gmail, turn on 2-Step Verification for the Google account, create an App Password (Google account → Security → App passwords), and set on the backend service: `MAIL_PROVIDER=smtp`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER` and `MAIL_FROM` = that Gmail address, `SMTP_PASSWORD` = the App Password (16 letters, no spaces). The service refuses to start in production with `MAIL_PROVIDER=log` or with any of these missing. Once it is on, registering without a code is refused. Gmail sends about 500 messages a day; a transactional service with its own domain uses the same variables. To turn email codes off again, set `MAIL_PROVIDER=none`.

`TELEGRAM_JOBS_CHANNEL` (EMPLOYER_ADMIN_PLAN.md M7) is not set either, so the bot posts nothing to any channel. To open a channel of verified employers' vacancies, create a public Telegram channel, add the bot as an admin allowed to post, edit and delete messages, and set `TELEGRAM_JOBS_CHANNEL` on the backend service to its `@handle` (or its `-100…` id). It works only with `EMPLOYER_SIDE=on` (never with `admins`), and the message's Apply button needs an https `WEB_APP_URL`. Clearing the variable stops new posts; messages already sent stay until their postings close or are taken down.

With the owner's approval, existing Gemini, Google OAuth, Telegram, and HeadHunter credentials are copied from the local backend configuration into Railway's backend variables. They are not bundled into the frontend. SMS remains off because no SMS provider is configured.

The frontend has `PORT=8080`, `API_UPSTREAM=http://backend.railway.internal:4000`, `VITE_APP_NAME=ISH`, and `VITE_SUPPORT_TELEGRAM=ish_support`. `NGINX_ENTRYPOINT_WORKER_PROCESSES_AUTOTUNE=1` limits Nginx workers to the container's CPU allocation. Its production API URL is empty to use the same origin. The support username is a placeholder and should be replaced with the real support account.

## Opening the employer side — production checklist (LAUNCH_PLAN.md L5)

Do these in order. Each step can be undone by setting the variable back; stored companies, postings and applications are never deleted by a flag.

**1. Before the preview (backend service variables)**

- [ ] Email codes on: `MAIL_PROVIDER=smtp` with the Gmail App Password (see Configuration above). Check: `/api/v1/auth/config` shows `"emailEnabled": true`, and a sign-up on the live site receives the code.
- [ ] `ADMIN_SECOND_STEP` left unset (on). Every admin opens `/admin` once and sets up the authenticator app; keep the backup codes away from the computer.
- [ ] Leave as they are: `EMPLOYER_REVIEW_UNVERIFIED=true`, `EMPLOYER_MAX_ACTIVE_UNVERIFIED=3`, `EMPLOYER_MAX_ACTIVE_VERIFIED=20`, `EMPLOYER_SNAPSHOT_RETENTION_DAYS=180`, `EMPLOYER_AI=on`, `AI_EMPLOYER_DAILY_USD=5`, `AI_COMPANY_DAILY_USD=1`, `EMPLOYER_ADDED_PER_DAY=50`, `EMPLOYER_REVIEW_TIER=main`.
- [ ] Frontend `VITE_SUPPORT_TELEGRAM` is the real support account (it is shown on employer pages and errors), not the placeholder. It is a build variable: redeploy the frontend after changing it.
- [ ] Terms and privacy texts cover employers (company data, applicants' CVs kept for the retention period) — owner and legal review.

**2. Owner preview: `EMPLOYER_SIDE=admins`**

- [ ] Set it on the backend service and wait for the deploy. Signed out and as a normal account, `/employers` and `/employers/signup` still lead to the job seeker pages, and `/api/v1/public/reach` answers 404.
- [ ] As an admin: `/employers` → "Post a vacancy" → create a test company → ask for verification → skip or wait → post a vacancy → it waits in Admin · Employers (unverified) → verify the company in Admin · Employers → the vacancy goes live for admin accounts only.
- [ ] From a second admin account (or the same one in job search): apply to the vacancy, then answer and invite from the hiring workspace.
- [ ] The posting's share link (`/v/…`) opens for admin accounts only during the preview, and the card says so; it works for everyone once the side is `on`. The public home page does not change in this step: signed-in accounts are taken to their workspace instead, and signed-out visitors see the employer parts only with `on`. To see the employers page as an admin, open `/employers` directly.
- [ ] Remove the test company's posting when done (Admin · Employers → suspend, or close the posting).

**3. One friendly company**

- [ ] With `admins` only admin accounts see the hiring side, and admin rights open everyone's data: never make the company an admin. Either let them drive the owner's preview account while sitting together, or switch to `on` at a quiet time for the trial and back to `admins` if something is wrong.
- [ ] Watch: sign-up through `/employers/signup`, the three setup steps, the first posting, verification. Write down every place they hesitate.

**4. Open to everyone: `EMPLOYER_SIDE=on`**

- [ ] Set it after the fixes from step 3 are deployed. Check signed out: the header switch, the "Hiring?" band, `/employers`, `/employers/signup`; `/api/v1/public/reach` answers 200 (counts stay hidden until 100 profiles / 50 vacancies this week).
- [ ] Optional: `TELEGRAM_JOBS_CHANNEL` for verified companies' vacancies (see Configuration above).
- [ ] Optional: `STIR_LOOKUP_URL` on the backend (HIRING_PLAN.md H13): the tax registry's lookup page with `{stir}` where the number goes, https only. Admin → Employers then links each verification request to the registry; the server never opens it.

**Rollback**

- Set `EMPLOYER_SIDE=off` (or `admins`) on the backend service. Every employer API route answers 404 again and the employer pages lead back to the job seeker pages, public vacancy links and the jobs channel stop (both need `on`); nothing stored is deleted, and setting `on` again restores it. Vacancies already published stay in job seekers' feeds until they close; take one down in Admin · Employers to hide it at once.
- Email trouble: `MAIL_PROVIDER=none` turns email codes off (registration without a code works again) until the cause is fixed.

**First week: what to watch in `/admin`**

- Overview: new accounts per day and the employer share; anything that drops to zero after the switch.
- Employers: companies waiting for verification (answer within a working day; check the STIR in the official registry before verifying) and postings waiting for review.
- Safety: vacancy reports and suspended accounts; take down first, ask questions after.
- AI costs: the post-parsing calls per day (one AI call per pasted post at most).
- Railway logs of the backend: `mail` errors (Gmail limit about 500 a day), 5xx on `/api/v1/employer/*`.

## Google changes required

In the Google Cloud project that owns the current `GOOGLE_CLIENT_ID`:

1. Open [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients), select the Web application client, and add these **Authorized redirect URIs** exactly:

   ```text
   https://frontend-production-af1a.up.railway.app/api/v1/connections/google/callback
   https://frontend-production-af1a.up.railway.app/api/v1/auth/google/callback
   ```

   The first is for connecting Gmail to an existing platform account. The second is for Google sign-in. Keep localhost redirects if you still use local development. Do not substitute the separate backend domain: the Gmail callback must receive the session cookie issued on the frontend origin. Authorized JavaScript origins are not used by this server-side redirect flow.

2. [Enable Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) in that same project.
3. Under [Data Access](https://console.cloud.google.com/auth/scopes), declare `openid`, `userinfo.email`, and `https://www.googleapis.com/auth/gmail.send`. Google sign-in separately requests `userinfo.profile`.
4. Open [Audience](https://console.cloud.google.com/auth/audience). Personal Gmail accounts require **External** audience. While the publishing status is **Testing**, add the exact Gmail address being connected to **Test users**. Adding only the platform account's email is insufficient if the sending mailbox is different.
5. Reconnect Gmail from the deployed app's Settings → Account. The consent flow asks the user to choose the sending account. Currently there is one connected Google mailbox per platform profile; connecting another replaces that profile's previous Google mailbox.

Testing supports up to 100 listed test users. Gmail authorizations and refresh tokens issued in Testing expire after seven days, so users must reconnect. This restriction does not apply to a flow requesting only basic Google identity scopes; successful Google sign-in does not establish Gmail sending permission.

For new Gmail accounts to connect without adding each as a tester, change the audience publishing status to **In production** and complete verification of the sensitive `gmail.send` scope. Publishing alone can still show an unverified-app warning and leave the lifetime OAuth user cap in place. `gmail.send` permits sending mail, not inbox reading, and is classified as sensitive rather than restricted. A new user authorizes their own mailbox; the developer does not create new OAuth credentials for each user. Workspace administrators or account security policies can still block authorization.

Public verification also needs branding, a homepage, privacy policy, terms, and a domain you own and can verify. Set up an owned custom domain before applying for public verification; Railway's generated URL is suitable for this initial tester deployment. The current `/privacy` and `/terms` pages only say the documents are being prepared: replace them with actual policies, including accurate Gmail access and storage disclosures, before submitting for verification.

Official references: [Google Audience rules](https://support.google.com/cloud/answer/15549945), [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes), [Branding and verified domains](https://support.google.com/cloud/answer/15549049), [OAuth redirect matching](https://developers.google.com/identity/protocols/oauth2/web-server).

## Telegram changes

The production backend registers the HTTPS webhook automatically. In [BotFather](https://t.me/BotFather), set the bot's menu/Mini App URL to the deployed frontend URL. If using Telegram's website Login Widget, set its domain there as well. The local `backend/.env` now uses `PROCESS_ROLES=api` while the same bot token is used in production, so the local process does not poll or overwrite the production webhook. Railway runs workers and the Telegram bot.

## Deploy changes

Latest verified app release: [PR #5](https://github.com/ioa2205/job-platform/pull/5), merge `bbe44df05fb648804e6bc3554050eb38e35e4791` on 26 October 2026, adds nonblocking Jobs and additive migration 0019. Backend deployment `ddac842b-e683-4f10-b274-f36663b2971e` and frontend `787bedc1-23a0-4281-b934-183a27e9de93` both reported success. Frontend health, proxied DB readiness and direct backend readiness returned 200; the new private refresh route returned the expected anonymous 401. Required local backend check passed 290 tests, frontend 132, and eight real-API browser cases passed across executed runs. Exact [verification](output/nonblocking-feed-verification-2026-10-26.md) and [public production receipt](output/nonblocking-feed-production-2026-10-26.json) separate those checks from unmeasured authenticated production latency. Existing pre-deploy migration/seed settings, provider configuration and volumes are unchanged.

The services now deploy automatically from the private `ioa2205/job-platform` repository's `main` branch. Backend changes under `/backend/**` deploy the backend; frontend changes under `/frontend/**` deploy the frontend. Each service has its own root directory. Root documentation changes alone do not redeploy. GitHub Actions waiting is disabled because account billing currently prevents those jobs from starting; run the documented checks before pushing.

For an emergency CLI upload, run from this repository root so the archive includes each configured app directory:

```powershell
railway link --project 714fe3b5-29e7-4073-be29-ed298f5b99c4 --environment production
railway up --service backend --detach
railway up --service frontend --detach
railway service status --all
```

Each app has a Dockerfile. Deployment settings are saved directly on the Railway services: the backend pre-deploy command is `node dist/db/release.js`, which applies migrations and seeds sources in sequence; the backend health check is `/health/ready`, and the frontend health check is `/health`. Both have a 120-second health-check timeout and an `ON_FAILURE` restart policy with five retries. Railway's API rejects the deprecated `railway.toml`/`railway.json` configuration path, so those files are not used.

The original CLI deployment uploaded each app as the archive root. GitHub deployments now use `/backend` and `/frontend` respectively, with automatically detected Dockerfiles. Preserve the saved migration and health-check settings. The backend pre-deploy step must succeed before its new version starts.

Keep the PostgreSQL and upload volumes, protect the encryption key, and configure volume backups in Railway. Only one backend replica is configured because uploads use a local persistent volume.

## Verification

Both production builds passed. All eight focused Gmail connection tests passed. Live checks verified the app routes, database readiness, registration, password login, secure session cookies, authenticated API requests, Gmail consent URL and callback session handling, CSRF rejection, and encrypted photo upload/read. Temporary test accounts and uploaded photos were deleted after the checks.

Real Google mailbox authorization is still dependent on the Google Cloud settings above. The deployment checks do not grant Gmail permission or send email.

## Admin analytics

The admin dashboard is at `/admin`. Access is controlled by the backend `users.role`, and the owner is `ioa22052005@gmail.com`. Role changes use the audited command `railway ssh --service backend -- node dist/scripts/admin-grant.js <email>` (append `--revoke` to remove access).

Admin second step (LAUNCH_PLAN.md L3, `ADMIN_SECOND_STEP`, on by default; leave it unset): after this release every admin, the owner included, is asked on the next visit to `/admin` to set up an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and the like), and then for a 6-digit code once per sign-in. Keep the 10 backup codes shown at setup away from the computer. If the phone and the backup codes are both lost, run `railway ssh --service backend -- node dist/scripts/admin-second-step-reset.js <email>`: it removes the app and signs the account out everywhere, and the next visit sets it up again.

Migration `0013_even_gambit` adds minimal traffic records, a collection-start marker and an AI usage index. The existing daily maintenance job removes raw page views older than 90 days. No new environment variables or third-party analytics credentials are needed. The reporting timezone is the existing `TIMEZONE`, defaulting to Asia/Tashkent.

See [ADMIN_PLAN.md](ADMIN_PLAN.md) for scope, metric definitions and verification. Historical visitor data is unavailable before the migration; historical registrations and AI usage use the existing database records. AI cost remains an estimate based on the code's pricing table.

## AI cost controls

The cost release adds migrations `0014_mighty_expediter` and `0015_brief_jamie_braddock`. They add the budget ledger, extraction cache, usage attribution, listing deferral fields and matching index; existing accounts and job records remain intact.

Backend variables for this release:

```dotenv
AI_PROVIDER=gemini
AI_MODEL=gemini-3.8-flash
AI_MODEL_FAST=gemini-3.1-flash-lite
AI_BUDGET_ENFORCED=true
AI_INGESTION_DAILY_USD=2
AI_CANDIDATE_DAILY_USD=5
AI_USER_DAILY_USD=0.5
AI_EVALUATION_DAILY_USD=2
AI_EMPLOYER_DAILY_USD=5
AI_COMPANY_DAILY_USD=1
EMPLOYER_REVIEW_TIER=main
VACANCY_MAX_AGE_DAYS=30
VACANCY_EXTRACTION_CACHE=true
```

All allowances reset at midnight UTC (05:00 Asia/Tashkent). The `/admin` AI usage tab distinguishes estimated provider usage from charged/reserved allowance and separates shared ingestion from candidate actions. Cache and source attribution begin at this release. Historical rows lack source IDs and separate thinking-token counts. The daily ledger starts on activation rather than back-charging earlier calls.

Deploy backend first so migrations/API are present before deploying the frontend. Set variables using `railway variable set --service backend --skip-deploys`, then upload the backend. To revert model routing while retaining cost protection, set `AI_MODEL_FAST=gemini-3.8-flash` and redeploy. `VACANCY_EXTRACTION_CACHE=false` disables extraction reuse if diagnosis requires it. Deferred old imports remain reviewable through the admin listing retry API, whose explicit retry bypasses the age gate. Do not delete the budget or cache tables to roll back a model change.

See [AI_COST_PLAN.md](AI_COST_PLAN.md) for evaluation evidence, safeguards and remaining roadmap items.

### Release verification — October 1, 2026

Backend deployment `f6198566-6b02-4e71-bdc3-51ac3e5cd987` succeeded. Production has all 16 migrations, extractor version `vacancy-v4-lite-2026-09-30`, Flash-Lite as the fast model, 3.8 Flash as the main model, and budget enforcement enabled. Aggregate checks found the same three accounts, with the catalogue growing from 1,444 to 1,489 vacancies and from 1,347 to 1,394 source posts. The owner retains admin access.

Frontend deployment `4ea51198-aa7a-48ab-824d-58c6d9ff4d6f` succeeded. Live checks returned HTTP 200 for frontend health, backend readiness through the frontend proxy, and the admin page; anonymous access to admin analytics returned HTTP 401. The served `admin-DTNRqllC.js` bundle contains the new spending controls and source-yield dashboard.

A synthetic production evaluation issued exactly one Flash-Lite request (500 input and 388 output tokens), then reused the persistent extraction cache. Its allowance settled to 707 microdollars with no outstanding reservation. No jobs were published or messages sent; the temporary cache entry was removed, while the evaluation usage and budget accounting were retained.

Local verification passed 210 backend tests, 21 frontend unit tests, six desktop/mobile browser tests, production builds, type checks and focused lint checks. The multilingual 22-case extraction gate and a separate image extraction check also passed. Human-reviewed real-world accuracy and steady-state production savings remain to be measured.

### CV release verification — October 4, 2026

Created the private `ioa2205/job-platform` repository and pushed `main`. Commit `f8579b8` contains the CV redesign; `69d04da` separately captures the existing production application and deployment configuration.

Backend deployment `577ae8df-473d-47b0-b588-8a059bfb0f95` and frontend deployment `80294aab-8113-4ad9-b7b1-0dbee278f263` succeeded. Live checks returned HTTP 200 for frontend health, proxied backend readiness, the CV route and the Noto Sans font. A read-only export check inside the deployed backend produced a one-page PDF and confirmed extractable profile addresses and exact clickable project URLs including queries and fragments; no accounts were created or messages sent.

The release uses the existing Railway CLI upload workflow above. GitHub is the source repository; Railway GitHub autodeploy is not connected. The first GitHub Actions run did not start because GitHub reported failed account payments or a spending limit. Resolve the account billing issue before relying on CI results. Local database-backed tests were omitted at the owner's request; do not start Docker or the local backend for this release.

### CV release — October 6, 2026

The new CV template uses the original PDF's Inter fonts and black text, compact header labels and clickable project titles. PDF/DOCX import retains anchor labels; older confirmed project destinations can be recovered from the user's original document. All export/attachment paths use the same layout and recovery logic.

Application creation and regeneration accept an optional `language` (`auto`, `en`, `ru`, `uz`, `uz_cyrl`). Automatic prioritizes an explicit CV-language instruction over vacancy language, with source-CV/account-language fallbacks. The candidate's explicit choice overrides Automatic. Generation uses the main model and translates every CV section; incomplete output is retried or shown as a failed preparation rather than silently replaced with untranslated text. Existing saved prose needs regeneration to benefit from the complete translation.

A read-only check inside the existing production service confirmed Gemini main model `gemini-3.8-flash` and fast extraction model `gemini-3.1-flash-lite`. No local backend or Docker was started. Isolated CV/materials tests, both builds/type checks/lint and desktop/phone CV browser checks pass; all reference-content PDF pages were visually inspected.

At the start of this release, both service sources were CLI uploads and Railway's GitHub repository listing did not include the newly created private `ioa2205/job-platform` repository. Connection and deployment verification will be recorded below after release.

The owner enabled repository access. Both services are connected to `ioa2205/job-platform`, branch `main`, with their app root/watch paths. Backend deployment `277f337c-03ae-4a24-8ac9-03b6f2de1354` and frontend deployment `d37cbf1d-5d11-4729-b471-f874c81854f3` successfully built commit `2ed4a6a` from GitHub; metadata confirms the repository, branch, commit, Dockerfiles and preserved health/migration/volume settings. Both GitHub deployment triggers have `checkSuites=false`.

Live checks returned HTTP 200 for frontend health, backend readiness directly and through the frontend proxy, the CV route and the new Inter font. One owner-authorized diagnostic used `gemini:gemini-3.8-flash` and selected Russian from an explicit CV-language instruction in an English vacancy. No application was saved or sent. This exposed translated soft skills and an education acronym being falsely rejected, plus an English headline. The follow-up fix recognizes supported equivalents and validates coverage after claim checking within the existing retry/budget flow. Replaying the paid response locally retained all 31 skills and both education entries without another AI request. The prompt and validation now require translated headlines. Isolated tests cover the fix and rejection of invented claims.

Pushing final implementation commit `baf243e` automatically triggered backend deployment `8965c4d1-9a85-4f6f-8eb1-50e7faa70747` and frontend deployment `b118cbae-8f0d-49f2-92a9-304e50021191`. Both succeeded, with health checks passing. This verifies the complete push-to-production path. The final backend build, type check, lint and 27 isolated CV/materials tests pass; no local backend or Docker was started.

## Candidate First + Next — 25 October 2026

The owner approved commit/push and main merge to view the result. Backend `7525acb`, frontend `fb20173` and acceptance docs `94db9d4` were delivered in [PR #1](https://github.com/ioa2205/job-platform/pull/1). Remote main was verified at implementation merge `2e460b5a9429a21504185a95b5edbb2a7996600e`.

GitHub subsequently reported both Railway contexts **success**: backend `2d29ea01-46f8-402e-a2da-f3c04498c2ec`, frontend `e0550aa7-cc65-4da7-8f51-fd6227b1d70e`. This confirms successful automatic deployment for both services at implementation merge 2e460b5. It does not establish live provider or physical-device verification. Local Railway CLI authorization has expired; no manual deployment/variable changes were attempted. The approved assessment default remains shadow. Root documentation-only follow-up records Git delivery without changing service code.

Local acceptance evidence is in [the verification record](output/candidate-first-next-verification-2026-10-25.md): required backend 263 tests, frontend 112, offline 81, eight real API/PostgreSQL browser journeys and actual upgrade/performance artifacts. Those checks were reused as requested; no redundant rerun is claimed. Live services, physical devices, owner/legal facts, human relevance and actual production data remain outside that verification.
