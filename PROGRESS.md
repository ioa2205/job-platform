# Progress and handoff

Last updated: 26 October 2026 (language and matching responsiveness)

This file is the engineering tracker. [PLAN.md](PLAN.md) is the product plan (milestones M0–M6); this file says what is built, how to verify it, and what to do next. Update both after every meaningful change, and commit with a clear message; `git log` is the detailed history.

## Status at a glance

The slowness investigation reproduced a code bottleneck: individual confirmed CV facts, tentative CV text and posting paragraphs were re-analyzed repeatedly for every assessed job. In the guarded local real-API benchmark, 250 generated jobs and a generated profile took **33,702.5 ms** on the first feed read and blocked a timer for **33,189.8 ms**. Bounded versioned signal reuse and cooperative yielding reduced those measurements to **1,816.6 ms** and **181.3 ms** respectively, keeping all 250 jobs; warm reads remained about 62 ms. Full assessment output hashes match before/after in two separate 250-job cases, and the zero-network evaluation passed 240 specification variations and all 140 unreviewed source records. The API now provides a non-sensitive `Server-Timing` duration. Final backend typecheck/lint and **278 tests / 29 files** passed; the backend production build passed. Frontend checks remain the verified language batch: 130 tests, four focused browser cases and a production build. Matching/planning add no AI calls, unknown information remains discoverable, and no schema, scoring rule or production resource setting changes. Public backend latency varied between roughly 0.5 and 16 seconds; healthy control requests and the code reproduction narrow the diagnosis, but the exact cause of each production pause remains unconfirmed because Railway CLI/dashboard access and production resource/request logs are unavailable. Actual checks, measured improvements, limitations and the precise operational resume point are in [the performance investigation record](output/performance-investigation-2026-10-26.md).

Language choices now render immediately while the account preference saves in the background. The old synchronization could restore the server's previous locale before that save completed; a held-response regression reproduced it. Device choices now stay pending until the final ordered write succeeds, rapid choices preserve the latest language, failed saves retain the local choice without a retry loop, and old responses cannot restore a signed-out account or undo unrelated account edits. The desktop trigger is a non-shrinking, single-line pill with a dropdown arrow; phone choices stay in the account menu. Both focused browser journeys passed across all four languages and 1024/1280/1440 px desktop plus 320/360/390 px phone layouts. Full required checks and limits are recorded in [the language verification record](output/language-responsiveness-verification-2026-10-26.md). Wider production latency is a separate investigation; initial public measurements show approximately 0.6 s for the frontend versus 7–16 s for backend endpoints, including a liveness route with no database query. That observation does not establish a CPU, memory, network or hosting root cause.

Profile now has a visible **Update CV** action and a dedicated `/profile/update-cv` flow: upload a PDF/DOCX/image or paste CV text, resume reading/review after reload, compare current details with proposed updates (including project links, dates and other structured details), and apply selected changes together. Reconciliation is deterministic and conservative: unchanged imports do not duplicate confirmed entries, existing IDs survive replacements, manually entered details are unchecked by default, and omitted/unknown confirmed information stays available. A version check, per-account transaction lock, latest-document guard and repeat-safe apply protect concurrent edits and uploads. Existing prepared applications, preferences and saved answers remain intact. The CV preview links into this flow instead of burying a second upload form below the document. Four-language D09 styling remains in use. No SQL migration or extra AI call for comparison/apply is required. Final backend check passed **273 tests / 28 files**, frontend check passed **120 tests**, all **4 focused desktop/phone browser journeys** passed, and final frontend types/lint/build passed. Earlier intermittent missing-match fixture failures, focused reruns and limits are documented in [the CV-update verification record](output/cv-update-verification-2026-10-25.md); matching/scoring source is unchanged. Delivery uses the owner's existing commit/push/PR-to-main workflow.

The owner requested a design follow-up after reviewing production: Jobs now puts the existing feed ahead of optional filters, with a borderless search bar, quick toggles, removable active filters and an expandable detailed form. Profile puts identity, introduction and projects first, with project descriptions and exact links together, a structured project editor, and contacts/languages/documents in a secondary column. CV imports reuse deterministic exact-title/repository associations; older confirmed links can be recovered through the existing CV preview endpoint. Unmatched links remain available, and no external project website is fetched or summarized. Shared display formatting supplies Uzbek month/day names in both scripts across the UI and exported CV dates instead of relying on incomplete WebView ICU data. Matching and planning make no additional AI calls. The owner authorized committing, pushing and merging this follow-up after checks. Backend check passed 265 tests; frontend check passed 120 tests; the Vite production build passed. Focused desktop/phone acceptance and the precise delivery record are in [the design verification record](output/design-refinement-verification-2026-10-25.md).

Candidate First + Next: the implementation now includes a separate deterministic assessment, multilingual role/skill/activity signals, reliable hard-rule handling, Explore, private manual-source ownership, versioned persistence, four-language evidence explanations, optional-CV setup and account drafts, temporary server filters, comparison, saved searches, and a deterministic Today plan with persisted budgets/timezone/snooze/dismiss. Legacy numerical sending thresholds remain separate. Existing analytics now includes bounded feature events and aggregate assessment/cache/cost observations; public channel/privacy/support claims were corrected.

All 18 engineering checkpoints are implemented and their feasible automated acceptance is complete; the batch is `ready_for_review`. The user returned with Docker available and lifted the initial database deferral. Required backend `pnpm check` passed **263 tests / 27 files**, the offline suite passed **81 tests**, and both builds passed. Frontend check passed **112 unit tests**. Eight **real API/PostgreSQL** browser journeys passed across all four languages on desktop/360px phone; earlier fake-API runs passed 12 candidate cases plus 2 keyboard cases. Actual migrations 0016–0018 passed a generated pre-0016 upgrade audit. Tests found and fixed historical mixed-source privacy and send-time Autopilot-floor bugs; production validation remains strict.

Progress and the precise approval/commit resume point are in [CANDIDATE_FIRST_NEXT_TRACKER.md](CANDIDATE_FIRST_NEXT_TRACKER.md); [verification record](output/candidate-first-next-verification-2026-10-25.md) contains commands, failures/fixes and limitations. [API measurements](output/candidate-first-next-api-performance-2026-10-25.json) on 1,000 generated rows recorded first feed 2320.9 ms/25 DB statements and warm 42.4 ms/6; Fastify inject excludes browser/transport latency and is not a production benchmark. [Offline evaluation](output/candidate-first-next-evaluation-2026-10-25.json) passed 240 variations and 140 unreviewed source records with zero AI/network calls. [Migration audit](output/candidate-first-next-migrations-2026-10-25.json) used a disposable DB, not production data. Policy/rollback instructions are in [backend/eval/CANDIDATE_MATCHING.md](backend/eval/CANDIDATE_MATCHING.md).

No engineering blocker remains from the executed checks. Human relevance review is deferred; live services, physical Telegram devices, operator/support/legal/retention/residency facts, production legacy-data inspection and production-scale performance remain unverified. Normal runtime stays `CANDIDATE_ASSESSMENT_MODE=shadow` pending review and an authorized release. The user explicitly approved commit, push and merge to main on 25 October 2026. Git delivery is complete: backend `7525acb`, frontend `fb20173` and documentation `94db9d4` were pushed; [PR #1](https://github.com/ioa2205/job-platform/pull/1) merged as `2e460b5a9429a21504185a95b5edbb2a7996600e`, verified on remote main. Railway started both deployments; both subsequently reported success in GitHub. This root-documentation follow-up records delivery only. Main is the repository-documented autodeploy branch; deployment settings and shadow default are unchanged. Preserve baseline preview/output/prompt work and the initial Jobs test content. The previous one-time shutdown was scheduled at the prior handoff; the resumed run had no active countdown and no new shutdown was requested. Owned test helpers are stopped.

| Area | State |
| --- | --- |
| Backend foundation (config, database, migrations, jobs, security, metrics) | Done, tested |
| M1 backend: accounts, CV reading, preferences, collection, extraction, duplicates, scam flags, matching, feed, bot, admin | Done, tested |
| Sign-in: email + password, Telegram (Mini App, Login Widget, Confirm in Telegram with QR), Google, phone + SMS code | Done, tested with fakes. Google needs the owner's Google app; SMS needs an Eskiz account |
| AI providers: Anthropic, OpenAI, Gemini, custom OpenAI-compatible | **Gemini verified live** (vacancy extraction). Others tested with fakes. Owner rule: Gemini Flash only |
| HeadHunter (hh.uz) collection | **Done, verified live** (799 vacancies from one day, no AI cost) |
| M2 backend: applications, fact-checked tailored CV and message, CV PDF, saved answers, CV review, what changed | Done, tested; owner-authorized Gemini 3.8 Flash diagnostic on 6 Oct exposed translation claim-check false positives, fixed and replayed locally |
| M3 backend: level per channel, Send on approval with undo window, Autopilot (unlocks after 5 reviews), daily limits, test mode, channel health, pause | Done, tested |
| Email sending from the candidate's Gmail (M2/M3) | Done, tested against a fake Google. **Needs the owner's Google app** to go live |
| M4 backend: tracker states, follow-ups and check-ins, interviews (.ics, reminders, prep, practice), offers comparison, weekly report, skill gaps, Today summary | Done, tested |
| Notifications: in-app inbox + delivery channels (Telegram today; push/email can be added) | Done, tested |
| Expansion readiness: API v1, native-app bearer tokens, markets (countries) on sources and vacancies, pluggable senders, SMS and delivery channels | Done (see backend/README.md → Extending) |
| Evaluation set (M0) | Tooling done; 140 anonymized posts labeled by Gemini Flash, **not reviewed** by a person; CVs and matches not started |
| Frontend (web app + Telegram Mini App) | **Frontend steps 1–7 done** (foundation; landing and sign-in; onboarding; Today, Jobs and Job detail; review, send and Applications tracker; Interviews, Profile and Your week; Assistant and Account settings, notification inbox; Telegram Mini App integration and the main journey). Real Telegram owner checks remain below. See [frontend/README.md](frontend/README.md) |
| M5 payments, M6 launch | Not started (payments need Click/Payme merchant accounts) |

Verification on 28 Sep 2026: backend 171 automated tests pass (typecheck, lint and format clean); live Gemini extraction and live HeadHunter collection checked earlier the same day. Frontend: 34 unit tests and the end-to-end runs (landing page; signed-in journey with sign-out and log back in, desktop and phone; on 29 Sep the whole onboarding on desktop, with the live Gemini CV reader) pass; typecheck, lint, format and build clean; no horizontal overflow at 320 px.

Step 4 verification on 29 Sep 2026: backend `pnpm check` (171 tests), frontend `pnpm check` (54 tests, including four application guardrail cases), production build and the desktop Jobs end-to-end spec pass. Both apps formatted; six English screenshots checked at 1440×900 and 390×844 with no horizontal page overflow.

Step 5 verification on 29 Sep 2026: backend `pnpm check` (171 tests), frontend `pnpm check` (60 tests), and the desktop Applications end-to-end spec pass. Both apps formatted. Review and detail layouts were checked at 1440×900 and 390×844 with no horizontal page overflow.

Step 6a verification on 29 Sep 2026: frontend `pnpm check` (64 tests) and `pnpm format` pass; the desktop Interviews/Profile and onboarding regression end-to-end specs pass. Interview and Profile layouts were checked at 1440×900 and 390×844 with no horizontal page overflow.

Step 6b verification on 29 Sep 2026: frontend `pnpm check` (69 tests), `pnpm format`, production build, and all seven desktop end-to-end specs pass on the production preview with one worker. Assistant settings, Account, and inbox layouts were checked at 1440×900 and 390×844, plus 360 px overflow checks. A parallel run against the development server caused local server contention; the sequential production-preview run passed.

Step 7 verification on 29 Sep 2026: backend `pnpm check` (171 tests, no backend changes), frontend `pnpm check` (102 tests), `pnpm format` and the production build pass. The main journey passes on desktop and phone; the signed Mini App launch passes against the real API with a Telegram script stub. The final full Playwright run passes all 17 tests, with no skips. Phone checks at 390 × 844 and 360 × 844 cover keyboard focus, footer overlap, offline cached data, page overflow and long Latin/Cyrillic content. Fixed wrapping download notes, keyboard access to Jobs filters and channel choices, overlapping send controls, and the Interviews heading hierarchy. No real Telegram client was opened; its manual checks are below.

## Profile and Account improvements — 30 September 2026

- Shared personal-details editor in Profile and Account: editable name, photo preview/upload/replacement/removal, header avatar, visible success and retryable errors. JPG/PNG/WEBP, 5 MB; images remain private account decoration and never enter application materials.
- Backend photo endpoint and additive avatar migration; Sharp decodes, orients, crops to 512×512 and strips metadata. Files reuse encryption at rest; authenticated reads are no-store; replacement/removal/account deletion clean up stored photos.
- Languages are always discoverable, with add/edit/remove and proficiency. Work experience now includes editable responsibilities/results, preserving imported descriptions and legacy bullets. About you supports a headline, summary, location, education, certificates, achievements and contact details; empty sections guide the candidate. Edited location text also updates its structured city value.
- Preferences retain and edit salary periods (fixing the previous forced monthly overwrite), expose minimum alert match score, enforce list/amount limits, show saved/unsaved status and allow draft discard. Save sits above mobile tabs. Navigation links preferences, Assistant and Account. All four languages use the existing D09 components and tokens.
- Verification: backend typecheck/lint and all 177 tests pass; frontend typecheck/lint, all 103 unit tests (one worker), and production build pass. Four new real-API browser tests pass on desktop and phone, covering persisted edits, image upload/removal, languages, salary periods, alert scores, discard and 360/390 px overflow. All 21 browser cases passed across the full run and targeted reruns. The initial desktop application load hit Chrome ERR_NETWORK_CHANGED; its rerun passed. Jobs selectors were made specific to the actual vacancy id and named heading link after colliding with a similarly named vacancy and a second Review link; both device reruns passed. The final personal-details and onboarding runs pass on both devices. Unit tests use `pnpm test --maxWorkers=1` on this 8 GB development machine because the default concurrent workers exhausted available memory. Screenshots inspected at desktop and 360/390 px; real Telegram client checks remain with the owner.

## CV layout and professional contacts — 30 September 2026

- Every generated PDF now follows the owner's `Axmadxonov_ATS_CV.html` reference: a centered identity and contact block, single A4 column, dark section headings, subtle rules, compact bullets, and dates aligned opposite roles. Profile downloads, application downloads, Telegram attachments and email attachments all use the same renderer. The shared browser preview follows the same document style; the surrounding interface retains D09. DejaVu Sans is embedded and self-hosted for Latin/Cyrillic support.
- Profile and onboarding explicitly ask for employer email, phone, LinkedIn, GitHub, portfolio/website and additional labelled links. All are optional. One authenticated transaction saves contacts, preserves their fact IDs and removes omitted entries; sign-in details are unaffected. Validation rejects unsafe URLs and mismatched professional-profile hosts. Onboarding prevents advancing with unsaved contact edits.
- `/profile/cv-preview` and `/profile/cv.pdf` build a base CV from confirmed facts without an AI call. Projects, volunteering, separate achievements, education details and skill groups survive import, assembly, preview and export. PDF/DOCX hyperlink targets are read even when the visible text is only “LinkedIn” or “GitHub”. Text edits to imported facts take precedence over old structured values.
- Existing prepared applications retain their content snapshot; regenerate them to include newly edited facts or contacts. Downloading them uses the new layout immediately. No data migration is required; the expanded materials shape accepts older saved CVs.
- Verification: backend typecheck, lint and all 183 tests; frontend typecheck, lint, all 106 unit tests (one worker), and production build pass. Four real-API browser cases pass across desktop and phone, covering contact validation, persistence/removal, onboarding save guards, preview and PDF download. Checks include cross-account isolation, private exports, clickable links surviving re-import, long Cyrillic pagination and 360/390 px overflow. Both pages of a PDF made from the owner's reference content and the desktop/phone previews were visually inspected. Private sample PDFs and render scratch files are git-ignored. Live AI extraction and real Telegram webview checks remain outside this verification.

## CV export refinement — 4 October 2026

- Refined the shared CV preview and PDF around the supplied ATS reference: centered identity, restrained blue links, lighter company text, readable Noto Sans, clear section rules and consistent A4 spacing. The font is bundled with its SIL Open Font License and copied into backend production builds; Latin and Uzbek/Russian Cyrillic stay selectable and extractable.
- Profile and project links now show their actual destinations, including account/repository paths, queries and fragments, rather than only generic platform labels. PDF annotations preserve exact targets; malformed contacts and mismatched professional-profile hosts remain plain text. Email and phone targets are normalized without guessing accounts.
- Pagination measures heading columns by their maximum height and keeps ordinary entries, section headings and short certification lists together. Long addresses wrap inside the page margins. Existing application snapshots retain their saved facts and receive the updated layout on download; regenerate to incorporate edited profile details.
- Verification: frontend unit suite passed (108 tests before the final additional link regression; all 4 contact tests pass afterward), desktop and phone CV browser cases passed including 320/360/390 px overflow checks, backend CV export tests passed (3 cases) without a database, both production builds and type checks passed. Reference PDF pages and browser screenshots were visually inspected. Database-backed backend tests were not run at the owner's request; do not start Docker or the backend for this work.
- Created and pushed the private `ioa2205/job-platform` repository; the CV update and existing production code are separate commits. Both Railway services deployed successfully, and a read-only production PDF check confirmed exact links and font availability. GitHub Actions startup is blocked by account billing/spending limits; Railway still deploys via CLI uploads. See [RAILWAY_DEPLOYMENT.md](RAILWAY_DEPLOYMENT.md) for deployment IDs and verification.

## CV design, project anchors and language — 6 October 2026

- Compared all three pages of the owner's original and tailored PDFs. The document now uses the original's Inter font family, embedded in PDF and self-hosted in previews, with black text, grayscale rules, compact personal contact labels and blue project-title links. Project URLs no longer appear under headings or flood the contact block. Exact destinations, including queries and fragments, remain in PDF annotations and browser hrefs.
- PDF and Word import now retain visible anchor labels. Project links are attached by exact titles locally, and older imports recover anchors from the candidate's original document only when the destination is already confirmed. Unknown repository associations are preserved in an additional-links section rather than guessed. Downloads, previews, Telegram attachments and email attachments use the same behavior.
- Candidates can choose English, Russian, Uzbek Latin/Cyrillic or Automatic before generation, and change that choice when regenerating an application. Automatic prioritizes an explicit CV-language instruction, then the vacancy language, then the source CV, then the account locale. Proficiency requirements alone do not change the CV language. Existing application languages stay unchanged unless the candidate chooses another language or Automatic when regenerating.
- Gemini's main tier handles CV generation (production verified as `gemini-3.8-flash`; Flash Lite remains for routine vacancy extraction). Generation now translates all CV sections and labels, retains source employers/dates/URLs, rejects incomplete responses and obvious untranslated prose, and no longer silently produces a mixed-language template after an AI error. Every populated work/project/volunteering entry must retain supported translated content.
- Verification: backend build, type checks, lint and 25 isolated CV/materials tests without a database; frontend build, type checks, lint, the 109-test unit run plus the updated five-case ApplyFlow run; desktop and phone CV browser checks, including 320/360/390 px overflow. All three reference-content PDF pages and both browser screenshots were inspected. No local backend or Docker was started. Production release and GitHub connection results are recorded in [RAILWAY_DEPLOYMENT.md](RAILWAY_DEPLOYMENT.md).

- Production follow-up on 6 Oct: Railway access was granted to the private `ioa2205/job-platform` repository. Both services now have GitHub `main` triggers, separate `/backend` and `/frontend` roots and matching watch paths; both built commit `2ed4a6a` successfully from GitHub. CI waiting is off because GitHub account billing currently blocks Actions. Existing health checks, migration command and persistent storage were preserved.
- One explicitly authorized production diagnostic returned `gemini:gemini-3.8-flash` and chose Russian from the employer's CV instruction despite an English vacancy. It exposed valid translated soft skills/education being removed and an untranslated English headline. Added multilingual soft-skill aliases, cited ODE/ОДУ equivalence, a headline guard and coverage checks after claim checking inside the paid-output retry. Local replay preserved all 31 skills and both education entries with no additional AI call; 27 isolated tests pass. The final model prompt explicitly translates the headline. All three diagnostic PDF pages were inspected.

## Needs the owner

These block full use. Everything else continues without them.

1. **Google Cloud OAuth client** ("Web application"): set `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` and add both redirect URIs from `.env.example`. "Sign in with Google" works as soon as the consent screen is published (name + email only). Sending from Gmail (`gmail.send`) needs Google's verification, which takes weeks — start now. Outlook later.
2. **Eskiz.uz account** for SMS codes (`SMS_PROVIDER=eskiz`, `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`), and submit the text in `SMS_CODE_TEMPLATE` for moderation. Until then, phone sign-in is hidden (`/auth/config` → `phoneEnabled: false`).
3. **Try the bot as a candidate**: run `pnpm dev`, open @experiment_deeplink_bot, press Start, forward it a vacancy. No person has used it yet.
4. **Legal review** before real candidates' data goes to production: database registration, consent wording, transfers to AI providers. Hosting is decided (Uzbekistan).
5. **Name**: the owner wants a new name (short, local, international, available); the app uses "ish" as a placeholder (`VITE_APP_NAME` in the frontend, `APP_NAME` and `SMS_CODE_TEMPLATE` in the backend). Checked 28 Sep 2026: `kasbim.uz` is already registered, as are the .uz domains for tong, qadam, hunar, imkon, omad, tanla, sahar, joyla, ishla. Free then: **Erta** ("early"; uz/kz/kg) — erta.uz, @erta, ertajob.com; **Qadamla** ("take the step") — .uz/.com/.app/.io and @qadamla; **Tongda** ("at dawn") — tongda.uz, @tongda. A formal trademark search is still needed.
6. **Support contact** in Telegram (the designs mention @ish_support; set it with `VITE_SUPPORT_TELEGRAM`), and **budget**.
   - **Privacy policy and terms of use** texts: `/privacy` and `/terms` exist and say the documents are being prepared; sign-up links to them. Part of the legal review (item 4).
   - **Pricing**: the landing page leaves out "How much does it cost?" until a price is decided.
7. **Payments** (M5, after the pilot): Click and Payme merchant accounts; Telegram Stars inside Telegram.
8. **Real Telegram check**: automated checks use a stub of Telegram’s script; no real Telegram client was opened. Open the bot’s menu button on iOS and Android, sign in, check the native back button (including a directly opened inner page), top/bottom safe areas and phone keyboard, external links and download notes, then connect Gmail in the browser and return to confirm its status refreshes.
9. **Should the Mini App follow Telegram's dark theme? D09 is light only today.**

## How to run and verify

```bash
docker compose up -d                 # PostgreSQL on localhost:5433 (dev + test databases)
cd backend
cp .env.example .env                 # then fill in keys you have
pnpm install
pnpm dev                             # API :4000 + workers + bot (if token set); migrates and seeds automatically
pnpm collect:once                    # optional: pull the seeded sources now
open http://localhost:4000/docs      # interactive API reference (development only)
pnpm check                           # typecheck + lint + tests — must pass before every commit
```

Grant yourself admin: register through the API, then `pnpm admin:grant you@example.com`. For phone sign-in in development set `SMS_PROVIDER=log` (codes appear in the server log).

## What exists (frontend)

| Capability | Where |
| --- | --- |
| Vite + React 19 + TypeScript app, TanStack Router (file routes, typed links) and Query | `frontend/src/app`, `frontend/src/routes` |
| D09 design tokens (only D09 colours exist), Unbounded + Onest self-hosted with Cyrillic | `frontend/src/styles/index.css` |
| Typed API client generated from `/docs/json`; CSRF header; cookie session; ApiError with codes | `frontend/src/api` |
| Four languages (uz-Latn default, uz-Cyrl, ru, en): typed keys and parameters, plurals, API-code translation, language saved to the account | `frontend/src/i18n`, `frontend/src/features/session/locale.ts` |
| Signed-in shell: top bar (assistant status + Pause, language, avatar menu with sign-out), phone tab bar ("Quiet tabs"), skip link, offline banner, live region | `frontend/src/features/layout`, `frontend/src/features/assistant` |
| Loading, empty, error and offline states | `frontend/src/components/States.tsx` |
| Landing page (D09 L01/L02 with L04 motion): night hero with a live vacancy counter and dot field, scroll-driven "day with ish" (clock rolls, night turns to morning), cycling greetings, a level track to try, questions, the morning message typing in; all motion off under reduced motion | `frontend/src/features/landing` |
| Onboarding (D09 O01–O06): language (switches at once), CV by file, phone photo or questions (with a reading animation and status polling; QR to continue on a phone), "Is this right?" (edit jobs, remove/add skills and languages, answer what the CV lacked, confirm), "What should I look for?" (filled from confirmed facts, current employer suggested for "never apply to"), starting level + optional Gmail, "You're set" with the first run's numbers and shortlist stack, morning time. Unfinished accounts start there; "Finish later" leaves a banner in the app | `frontend/src/features/onboarding`, `frontend/src/routes/onboarding` |
| Sign up / log in (D09 A01–A05): Telegram QR + "Open Telegram" with polling, Google, phone + SMS code, email + password (with a Telegram recovery link), "Can't get in?", Google return page, one-time link page, return to the page that asked for sign-in | `frontend/src/features/auth`, `frontend/src/routes/_auth` |
| Tests: unit (Vitest), end-to-end (Playwright, desktop and phone) | `frontend/src/**/*.test.ts`, `frontend/e2e` |
| Today: local greeting, prepared/top-match stack, confirmed withdrawal or skip, pause/resume, attention notes, next interview and seven-day numbers. Jobs: four tabs, pagination, reasons/gaps, preferences, overnight exclusions and manual vacancy entry. Job detail: original post, salary basis, assistant assessment, warning signs, Apply/Save/Skip, explicit repeat/scam confirmations and bounded preparation polling | `frontend/src/features/today`, `frontend/src/features/jobs`, `frontend/src/routes/_app` |
| Review and send: editable message, read-only tailored CV, fact changes and saved answers, personal questions, manual channel handover, Send on approval with countdown and Undo. Applications: honest statuses, evidence, manual updates, follow-up drafts and sending, offer details and comparisons, grouped tracker and funnel | `frontend/src/features/applications`, `frontend/src/routes/_app/applications*.tsx` |
| Interviews: date and application linking, calendar download, brief and practice with feedback, outcomes. Profile: confirmed and suggested facts, CV replacement and review, saved answers, preferences and skill gaps. Applications: weekly report and suggestions | `frontend/src/features/interviews`, `frontend/src/features/profile`, `frontend/src/routes/_app/interviews*.tsx`, `frontend/src/routes/_app/profile*.tsx` |
| Assistant settings: levels by channel with current locks and effective level, Autopilot unlock and rules, daily/undo/repeat limits, Never list, pause and test mode. Account: sign-in methods, sessions, language and alerts, Gmail, export and deletion. Notification inbox with bell, unread count and day groups | `frontend/src/features/settings`, `frontend/src/features/notifications`, `frontend/src/routes/_app/settings*.tsx`, `frontend/src/routes/_app/notifications.tsx` |
| Telegram Mini App: hash/session detection, bounded script/auth boot, Telegram account cache replacement, light chrome, native back button, safe areas, external links, browser handoff for downloads/Gmail, limited haptics and four-language fallback notes. Real-backend journey on desktop/phone and signed Telegram launch stub | `frontend/src/features/telegram`, `frontend/e2e/journey.spec.ts`, `frontend/e2e/mini-app.spec.ts` |

## What exists (backend)

Code map — see [backend/README.md](backend/README.md) for detail.

| Capability | Where | PLAN.md item |
| --- | --- | --- |
| Email/password accounts, cookie sessions, password policy, per-IP and per-account throttling | `src/modules/auth` | M1 Account and profile |
| Telegram sign-in (Mini App, Login Widget), Confirm in Telegram (QR/link + poll), sign-in links via bot | `src/modules/auth/telegram*.ts`, `src/bot` | M1 Account and profile |
| Sign in with Google (by Google account id; never auto-linked to an existing email account) | `src/modules/auth/google-signin.ts` | M1 Account and profile |
| Phone + 6-digit SMS code (Eskiz adapter), add/remove a verified number | `src/modules/auth/phone.ts`, `src/lib/sms.ts` | M1 Account and profile |
| Signed-in devices; native-app bearer tokens | `src/modules/auth`, `src/http/security.ts` | M5 privacy, Later expansion |
| CV upload (PDF, DOCX, images, text) → suggested facts → confirm/edit; CV review | `src/modules/profile` | M1 onboarding, M2 CV review |
| Encrypted document and token storage (AES-256-GCM) | `src/lib/storage.ts`, `src/lib/credentials.ts` | M5 privacy |
| Preferences, deal-breakers, blocked companies, alert settings | `src/modules/profile/routes.ts` | M1 preferences |
| Telegram channel and HeadHunter collection; markets (countries) per source | `src/modules/sources` | M1 vacancies |
| Candidate-added vacancies: text, link, forward, screenshot | `src/modules/vacancies/manual.ts` | M1 vacancies |
| Extraction (AI or rules), duplicates, expiry, scam flags | `src/modules/vacancies`, `src/lib` | M1 vacancies |
| Matching with reasons/gaps/unknowns; skills matched across uz/ru/en | `src/modules/matching`, `src/lib/skills.ts` | M1 matching |
| Feed, vacancy details, decisions, history | `src/modules/feed` | M1 matching |
| Applications, fact-checked tailored CV and message, CV PDF, saved answers, what changed | `src/modules/applications`, `src/modules/profile/answers.ts` | M2 |
| Levels per channel, Send on approval + undo, Autopilot rules and unlock, limits, test mode, channel health | `src/modules/assistant`, `src/modules/applications/sending.ts` | M3 |
| Gmail connection and sending (evidence = Gmail message id) | `src/modules/connections`, `src/modules/applications/email-sender.ts` | M2 email, M3 automatic |
| Follow-ups, "Any reply?" check-ins, no-response after 21 days, offers | `src/modules/tracking` | M4 |
| Interviews: .ics, reminders, brief from the vacancy, likely questions with fact-backed points, practice feedback | `src/modules/interviews` | M4 interviews |
| Today summary, weekly report, skill gaps, offer comparison with market salaries | `src/modules/insights` | M4 |
| Notifications: in-app inbox, Telegram delivery, daily digest with sent summary, weekly report | `src/modules/notifications` | M1/M4 notifications |
| Internal admin: overview, sources, failed listings, users, AI usage/cost, channel health | `src/modules/admin` | M1 service |
| Account export and deletion (revokes connected accounts) | `src/modules/auth/routes.ts` | M5 privacy |
| Metrics (Prometheus), Telegram webhook mode | `src/http/metrics.ts`, `src/bot/bot.ts` | M5 production readiness |
| Evaluation set and scoring | `src/eval`, `src/scripts/eval-*.ts`, `eval/README.md` | M0 evaluation set |
| CI, Dockerfile | `.github/workflows/backend.yml`, `backend/Dockerfile` | M0 foundation |

## Next steps (in order)

1. **Frontend** — steps 1–7 are implemented. Complete the real Telegram owner checks above; automated Mini App checks use a stub, not a real client. Pricing, the final name and the support handle remain owner items. `/settings/connections` now forwards Google's Gmail return to the page that started the connection, or Account by default. The Safety and privacy page (D09 L03) is not built yet; "Safety" links go to the control section of the landing page.
   - Mini App downloads need short-lived signed links from the backend (CV PDF, calendar file, export).
   - Step 6b handoff: controls update from confirmed API responses; Gmail and Google linking need the owner's Google app for a live check, and phone linking needs Eskiz. The inbox shows all notification kinds from backend snapshots, with translated fallbacks for future kinds. Test mode and pause are independent.
   - Step 6a handoff: Interview preparation uses the real AI endpoint and may take 10–40 seconds; the browser test deliberately avoids that call. Profile fact edits and preferences now live outside onboarding. The tracker uses the first 100 applications; pagination is a future enhancement for larger histories.
   - Designs omitted where the API has no data: company logos/industry/size, sources/times on Today cards, feed-card sources, portfolio-reply claims, weekly top-three claims, and post translation. Exclusion bars count matched jobs removed by rules, not every vacancy read. Removed vacancies currently return 404 from the API. The optional stack overlap and phone sticky apply bar were omitted to keep content clear at narrow widths.
   - Backend follow-up: store the Uzbek script (Latin/Cyrillic) on the account so Telegram messages follow it; today the API has one `uz` locale and the web app remembers the script per device.
2. **Evaluation set**: review the 140 labeled posts (`backend/eval/README.md`), run `pnpm eval:extraction` for `gemini-3.8-flash` and `gemini-3.1-flash-lite`, and set `AI_MODEL_FAST` (Flash-Lite looked equal at half the cost on 20 posts). Add 30+ anonymized CVs and expected matches.
3. **Live checks with Gemini**: image-only vacancy posts, CV reading (PDF, photo), tailored materials, interview prep; the bot with a real person.
4. **Browser assistant** (Chrome/Edge extension) for HH.uz, Google Forms and company forms — M2's remaining channel; answers a form's own questions from saved answers.
5. **After the owner's accounts arrive**: verify Google sign-in and Gmail sending live; Eskiz SMS live.
6. **M5**: payments (Click, Payme, Telegram Stars), help content, cost alerts, S3-compatible storage if hosting needs it, load test, backups restore test.

Rule-based extraction limitations worth knowing: titles can be long or odd for free-form posts; digest posts that list many vacancies become one record; image-only posts are skipped. An AI provider fixes all three.

## Decisions made during the build

| Date | Decision | Why |
| --- | --- | --- |
| 27 Sep 2026 | Frontend and backend are separate apps with separate dependencies | Owner's instruction |
| 27 Sep 2026 | TypeScript, Fastify, PostgreSQL + Drizzle, pg-boss (jobs on Postgres, no Redis) | One language; fewer moving parts for a small team |
| 27 Sep 2026 | AI is provider-neutral, chosen by config | Owner's instruction |
| 27 Sep 2026 | Cookie sessions (httpOnly, SameSite=Lax, `__Host-` in prod) + CSRF header, not tokens in browser storage | Resistant to XSS token theft; requires frontend and API on the same site in production |
| 27 Sep 2026 | Admin role only via `pnpm admin:grant` on the server | No self-service path to admin rights |
| 27 Sep 2026 | TypeScript pinned to 6.0 | typescript-eslint does not support TS 7 yet |
| 27 Sep 2026 | Telegram channels read through public web preview, not a user account | No account-ban risk; only public channels |
| 27 Sep 2026 | Generated materials keep titles, employers and dates verbatim; AI only rewrites descriptions and must cite facts | Prevents invented experience |
| 27 Sep 2026 | Duplicates need ≥ 0.8 title similarity plus a shared employer or contact | A missed merge is cheaper than a hidden job |
| 28 Sep 2026 | The same role in different cities is a different job | Live hh.uz data |
| 28 Sep 2026 | HH vacancies mapped from structured fields, not AI; HH token requested once and stored encrypted | Accuracy, cost; HH revokes old tokens |
| 28 Sep 2026 | Contacts from the model must appear in the post; a channel's own handle is never a recruiter | Live posts |
| 28 Sep 2026 | Scam rules match only scam phrasing; crypto and forex warn instead of hiding | Live hh.uz false positives |
| 28 Sep 2026 | API versioned under /api/v1 | A mobile app is planned |
| 28 Sep 2026 | Gemini Flash models only; provider chosen by model name in auto mode | Owner's rule |
| 28 Sep 2026 | Autopilot is level 3 on a channel; its rules hold only thresholds; unlock = 5 reviewed applications | One source of truth; PLAN.md levels |
| 28 Sep 2026 | "sending" is recorded before calling a channel; a half-finished send becomes "submission unconfirmed", never a second send; Gmail timeouts and 5xx count as unconfirmed | PLAN.md: no duplicate submissions |
| 28 Sep 2026 | Channels without a sender (Telegram recruiter, HH.uz, forms, phone) are capped at Prepare, with the reason shown | PLAN.md channel table; Decisions 2 |
| 28 Sep 2026 | A failing channel drops to Prepare for an hour after 5 consecutive failures; affected candidates are told | PLAN.md guardrails |
| 28 Sep 2026 | Notifications split into "what" (types) and delivery channels; paused candidates still get essential ones (failures, reminders) | Push/email later without rewrites |
| 28 Sep 2026 | Google sign-in matches by Google account id and never links an existing email account automatically | Email/password accounts are unverified; auto-linking allows pre-registration takeover |
| 28 Sep 2026 | Phone sign-in via SMS codes (Eskiz), hashed, 5 min, 5 attempts, 1/min and 5/hour per number | Candidates without Telegram; recovery when Telegram is lost |
| 28 Sep 2026 | Native apps get bearer tokens only when they send `X-Client: native` without an Origin header | Web pages can never obtain tokens |
| 28 Sep 2026 | Interview briefs use only the vacancy (no guessing about companies); answer points must cite confirmed facts | Honesty; no invented claims |
| 28 Sep 2026 | Calendar via .ics download, not calendar API access | Works everywhere; no extra permission |
| 28 Sep 2026 | Markets (countries) on sources and vacancies; no merging across markets | Later expansion to KZ, KG, TJ |
| 28 Sep 2026 | Frontend: React + Vite + TanStack Router/Query, Tailwind v4 with D09 tokens only, Radix primitives, openapi-fetch client generated from the API | FRONTEND_PROMPT.md stack; typed end to end; accessible primitives |
| 28 Sep 2026 | Own typed i18n (no library): English catalog is the contract, Intl for plurals and numbers, Uzbek Cyrillic written by hand | Small, compile-time checked keys and parameters; transliteration gets loanwords wrong |
| 28 Sep 2026 | Uzbek script remembered per device; English device language falls back to Uzbek Latin | The API has one `uz` locale; English device settings are common in Uzbekistan without meaning English |
| 28 Sep 2026 | Pause is not optimistic; Pause works even if assistant settings fail to load | Safety control: show "paused" only when true |
| 28 Sep 2026 | Phone navigation: floating tab bar, icons with the current place labelled ("Quiet tabs", Superdesign) | Long Russian and Uzbek labels never truncate at 320 px |
| 28 Sep 2026 | Product name "ish" is a placeholder in one variable | Owner will rename later |
| 28 Sep 2026 | Landing "Start in Telegram" opens the bot directly (it creates the account and offers the Mini App); "use it on the web" goes to sign-up | One tap for the Telegram-first majority; the web path stays one step away |
| 28 Sep 2026 | The phone number waiting for its SMS code lives in memory only (not the URL or storage); the return path after sign-in is checked to be an in-app path | Personal data out of history and logs; no open redirects |
| 28 Sep 2026 | Email + password sign-in kept, reached from "Can't get in?" (not offered at sign-up) | The API supports it and some accounts use it; the designs lead with Telegram and phone |

## Log

| Date | What happened |
| --- | --- |
| 30 Sep 2026 | Replaced CV export and preview styling using the owner's HTML reference. Added explicit LinkedIn/GitHub/portfolio and employer contact editing in Profile and onboarding, a base-CV preview/download, preserved document hyperlinks and richer CV sections. Backend 183 tests, frontend 106 tests, production build and four desktop/phone CV browser cases pass. |
| 30 Sep 2026 | Profile and Account editing: names, private photos, languages/proficiency, responsibilities/results and typed facts. Salary-period preservation, alert thresholds, save/discard feedback and shared Settings navigation in four languages. Additive avatar migration, secure image processing and API/browser regression coverage. |
| 29 Sep 2026 | Frontend step 7: Telegram Mini App sign-in before rendering, bounded script/auth loading, account cache replacement, native back navigation, light chrome and safe areas, external links, browser handoffs for downloads/Gmail, and limited haptics. Added four-language fallback notes and real-backend journey/Telegram-stub tests; all 17 desktop/phone end-to-end tests pass. Phone keyboard, offline and narrow-layout fixes verified. Backend unchanged. Real iOS/Android checks, dark-theme choice, signed downloads, Safety L03 and owner launch decisions remain. |
| 29 Sep 2026 | Frontend step 6b: channel levels and Autopilot rules/limits with confirmation and server-confirmed state; Account sign-in methods, sessions, messages, Gmail, data export and deletion; notification bell and inbox. Four language catalogs, pure helper tests and desktop settings browser test added. |
| 29 Sep 2026 | Frontend step 6a: interview scheduling, calendar links, brief and practice; Profile fact editing, CV replacement/review, preferences, saved answers and skill gaps; weekly report in Applications. Four language catalogs updated. Frontend checks and both desktop end-to-end specs passed. |
| 29 Sep 2026 | Frontend step 5: review and send, scheduled undo, evidence and failure states, manual sending guidance, follow-ups, offers and grouped Applications tracker in four languages. Added the list response schema and regenerated types; backend and frontend checks passed (171 and 60 tests), and the desktop review → edit → send → reply journey passed. |
| 29 Sep 2026 | Frontend step 4: Today, Jobs and Job detail in four languages; server-confirmed decisions, application guardrails, bounded polling and manual vacancy entry. Added `/today` overnight exclusion counts with a backend test and regenerated the API schema. Verified the desktop save → detail → apply → Today journey and six English layouts at 1440/390 px with no page overflow. |
| 27 Sep 2026 | Plan restructured; backend foundation, M1 backend, security hardening, CI and docs built. |
| 27 Sep 2026 | M2 backend: applications, fact-checked materials, CV PDF, saved answers, Apply in web and Telegram. |
| 28 Sep 2026 | Owner added Gemini, bot and HH credentials and delegated decisions. Gemini verified live; HeadHunter connected; API v1 and signed-in devices; evaluation tooling; decisions recorded in PLAN.md. |
| 28 Sep 2026 | Backend completed for the designed screens: M3 (levels, Send on approval + undo, Autopilot, limits, test mode, channel health), Gmail connection and sending, notifications inbox and delivery channels, M4 (follow-ups, interviews, offers, weekly report, skill gaps, Today), sign-in with Google, phone + SMS and Confirm in Telegram, native-app tokens, CV review and what changed, markets, metrics, Telegram webhook. 171 tests pass. Frontend kickoff prompt written. |
| 28 Sep 2026 | Frontend step 1: foundation. D09 tokens, typed API client, four-language i18n, signed-in shell (top bar with assistant status and Pause, language, avatar menu; phone tab bar designed in Superdesign), states, tests (21 unit, e2e on desktop and phone). Name research: kasbim.uz is taken; shortlist Erta / Qadamla / Tongda; building on "ish" for now. |
| 28 Sep 2026 | Frontend step 2: landing page with motion (live counter, scroll-driven day story, greetings, level track, typing morning message) and sign up / log in (Telegram QR with polling, Google, phone + SMS, email, "Can't get in?", Google return, one-time link), in four languages. |
| 29 Sep 2026 | Frontend step 3: onboarding (D09 O01–O06) in four languages: language, CV by file / photo / questions, checking facts, preferences filled from the CV, starting level and Gmail, "You're set" with the first shortlist; setup banner for unfinished accounts. |
