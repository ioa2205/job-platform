# Progress and handoff

Last updated: 28 September 2026

This file is the engineering tracker. [PLAN.md](PLAN.md) is the product plan (milestones M0–M6); this file says what is built, how to verify it, and what to do next. Update both after every meaningful change, and commit with a clear message; `git log` is the detailed history.

## Status at a glance

| Area | State |
| --- | --- |
| Backend foundation (config, database, migrations, jobs, security) | Done, tested |
| M1 backend: accounts, CV reading, preferences, collection, extraction, duplicates, scam flags, matching, feed, bot, admin | Done, tested (see gaps below) |
| AI providers: Anthropic, OpenAI, Gemini, custom OpenAI-compatible | **Gemini verified live** (28 Sep 2026, vacancy extraction on real posts). Anthropic, OpenAI and custom built and tested with fakes only. Owner rule: Gemini Flash models only. |
| HeadHunter (hh.uz) collection | **Done, verified live** (28 Sep 2026): token from client credentials, 799 vacancies from one day mapped from HH's structured fields, no AI cost |
| Evaluation set (M0) | Tooling done (`pnpm eval:build`, `pnpm eval:extraction`); set being built from ~210 real posts, labels **not yet reviewed** by a person |
| Mobile readiness | API versioned (`/api/v1`); sessions record method and device, with list and sign-out endpoints |
| Frontend (web app + Telegram Mini App) | **Not started on purpose** — the owner is finishing designs. Do not start it until they say so. |
| M2 backend: applications, fact-checked tailored CV and message, CV PDF, saved answers, Apply in web and Telegram | Done, tested (AI wording verified with a fake provider only) |
| Email sending from the candidate's mailbox (M2) | Not started — needs Google/Microsoft app registration |
| M3–M6 | Not started |

Verification on 28 Sep 2026: 123 automated tests pass; live Gemini extraction and live HeadHunter collection checked. Earlier (27 Sep): 91 tests; typecheck, lint, format and `pnpm audit` are clean; the production build was started and exercised over HTTP (secure `__Host-` cookie, HSTS/CSP headers, CSRF block, PDF CV upload read by the worker into correct facts); 123 real posts from 7 live Telegram channels became 74 vacancies with rule-based extraction (80% with salary, 85% with city, duplicates merged, 1 scam hidden).

## Needs the owner

These block full use. Everything else continues without them.

Done on 28 Sep 2026: Gemini key, bot token, HH client credentials, and the delegated decisions (PLAN.md → Decisions).

1. **Try the bot as a candidate**: run `pnpm dev`, open @experiment_deeplink_bot in Telegram, press Start, forward it a vacancy. No person has used it yet.
2. **Google Cloud project and OAuth consent screen** for sending email from Gmail (`gmail.send` only). Verification takes weeks, so start now. Outlook later.
3. **Legal review** before real candidates' data goes to production: database registration, consent wording, transfers to AI providers. Hosting is decided (Uzbekistan); note the March 2026 amendments to the Law on Personal Data.
4. **Name**: trademark search and domain for the working name "Kasbim"; then set `APP_NAME` if it changes.
5. **Optional**: `HH_USER_AGENT` with a contact email of your choice (HH recommends it), for example `Kasbim/1.0 (you@yourdomain)`.
6. **Budget**, and the final designs.

## How to run and verify

```bash
docker compose up -d                 # PostgreSQL on localhost:5433 (dev + test databases)
cd backend
cp .env.example .env                 # then fill in keys you have
pnpm install
pnpm dev                             # API :4000 + workers + bot (if token set); migrates and seeds automatically
pnpm collect:once                    # optional: pull the seeded Telegram channels now
open http://localhost:4000/docs      # interactive API reference (development only)
pnpm check                           # typecheck + lint + tests — must pass before every commit
```

Grant yourself admin: register through the API, then `pnpm admin:grant you@example.com`.

## What exists (backend)

Code map — see [backend/README.md](backend/README.md) for detail.

| Capability | Where | PLAN.md item |
| --- | --- | --- |
| Email/password accounts, cookie sessions, password policy, per-IP and per-account throttling | `src/modules/auth` | M1 Account and profile |
| Telegram sign-in (Mini App `initData`, Login Widget), account linking, sign-in links via bot | `src/modules/auth/telegram.ts`, `src/bot` | M1 Account and profile |
| CV upload (PDF, DOCX, JPG/PNG/WEBP, pasted text) → suggested facts → confirm/edit | `src/modules/profile` | M1 onboarding, fact bank |
| Encrypted document storage (AES-256-GCM), file type checked by content | `src/lib/storage.ts` | M5 privacy (early) |
| Preferences, deal-breakers, blocked companies, alert settings | `src/modules/profile/routes.ts` | M1 preferences |
| Telegram channel collection (public web preview), 7 verified seed channels, admin can add more | `src/modules/sources` | M1 vacancies |
| Candidate-added vacancies: text, link (SSRF-safe fetch), forwarded post, screenshot | `src/modules/vacancies/manual.ts` | M1 vacancies |
| Extraction: AI when configured, rule-based fallback; salary/city/skills normalization for uz/ru/en | `src/modules/vacancies/extract.ts`, `src/lib` | M1 vacancies |
| Duplicate merging (fingerprint + trigram similarity), expiry after 30 days or deadline | `src/modules/vacancies/pipeline.ts` | M1 vacancies |
| Scam and quality flags; likely scams hidden | `src/lib/scam.ts` | M1 vacancies |
| Matching: deal-breaker filters, 0–100 score, reasons/gaps/unknowns as codes, learning from skips | `src/modules/matching` | M1 matching |
| Feed with New/Saved/Applied/Skipped, vacancy details, decisions, history | `src/modules/feed` | M1 matching |
| Instant Telegram alerts, daily digest, Apply/Save/Skip + skip reasons in Telegram | `src/modules/notifications`, `src/bot` | M1 matching |
| Internal admin: overview, sources health, failed listings retry, user lookup, AI usage/cost | `src/modules/admin` | M1 service |
| Account export (JSON) and permanent deletion (password re-entry) | `src/modules/auth/routes.ts` | M5 privacy (early) |
| Background jobs with retries/backoff on PostgreSQL (pg-boss) | `src/jobs` | M1 service |
| Provider-neutral AI with per-call usage records | `src/ai` | M1 / cost tracking |
| CI (typecheck, lint, format, tests, build, audit), Dockerfile | `.github/workflows/backend.yml`, `backend/Dockerfile` | M0 foundation |
| Applications: one per job, validated status flow, candidate-confirmed evidence, manual tracking statuses | `src/modules/applications/service.ts` | M2, M4 (early) |
| Tailored CV + message from confirmed facts; AI cites fact IDs; claim checker removes unsupported statements, numbers, skills and tools | `src/modules/applications/materials.ts` | M2 materials |
| CV PDF (uz, uz-Cyrillic, ru, en) | `src/modules/applications/pdf.ts` | M2 materials |
| Saved answers with common questions | `src/modules/profile/answers.ts` | M2 materials |
| Apply in Telegram: message, CV file, recruiter button, "I sent it" | `src/bot/bot.ts` | M2 applying |
| HeadHunter: application token (requested once, stored encrypted, replaced once if revoked), structured mapping, 15-minute collection | `src/modules/sources/hh.ts`, `hh-auth.ts`, `src/lib/credentials.ts` | M1 vacancies |
| Evaluation set and scoring (field accuracy per language, cost, latency, release gate) | `src/eval`, `src/scripts/eval-*.ts`, `eval/README.md` | M0 evaluation set |
| Model prices and cost estimates (admin AI usage) | `src/ai/pricing.ts` | M5 cost tracking (early) |
| Signed-in devices: list, sign out one, sign out others | `src/modules/auth` (`/api/v1/auth/me/sessions`) | M5 privacy (early) |

## Known gaps and next steps (backend, in order)

1. **Finish the evaluation set and choose the extraction model.** `pnpm eval:build --per-channel 30` resumes where it stopped. Review cases (eval/README.md), then compare `pnpm eval:extraction` for `gemini-3.8-flash` and `gemini-3.1-flash-lite`. A 20-post comparison on 28 Sep 2026 found 3.1 Flash-Lite equal on vacancy split, titles, salaries and contacts at about half the cost ($0.0019 vs $0.0041 per post; 3.8 Flash doubles in price on 1 Jan 2027). If the set confirms it, set `AI_MODEL_FAST=gemini-3.1-flash-lite` in `.env` (it is `gemini-3.8-flash` today). Still to add: 30+ anonymized CVs and expected matches.
2. **Live checks with Gemini still missing**: image-only vacancy posts, CV reading (PDF, photo), tailored application materials, and the bot with a real person.
3. **Expansion groundwork not yet built** (owner asked that "Later expansion" and a mobile app stay possible): split notifications into "who and what" and delivery channels, so push and email can join Telegram (`src/modules/notifications/telegram.ts` mixes both today); a country or market field on sources and vacancies, with HH host and area per source (Uzbekistan = area 97; check others with `/areas/countries`); currencies beyond UZS/USD/EUR/RUB; token sign-in for a native app (issue tokens only to requests without an Origin header). Document each in backend/README.md → Extending.
4. **Matching across languages**: HH key skills are mostly in Russian ("Навыки переговоров") and do not match skills written in Uzbek or English.
5. **Email sending** from the candidate's Gmail/Outlook (OAuth; needs Google/Microsoft app registration — owner). Then automatic submission for email with `email_sent` evidence.
6. **M2 remaining backend**: CV quality review and suggestions; "what changed" diff between base and tailored CV; answering a form's own questions (with the browser assistant).
7. **M3 backend**: application levels per channel, Autopilot rules, undo window, daily summary, channel health fallback, test mode.
8. **M4 backend**: tracker states beyond decisions, follow-up drafts, interview prep, weekly report, skill-gap summary.
9. Hardening still open: email verification (needs an email provider), S3-compatible storage adapter, Telegram webhook mode for production (polling today), metrics endpoint for monitoring, load test.

Rule-based extraction limitations worth knowing: titles can be long or odd for free-form posts; digest posts that list many vacancies become one record; image-only posts are skipped. An AI provider fixes all three.

## Decisions made during the build

| Date | Decision | Why |
| --- | --- | --- |
| 27 Sep 2026 | Frontend and backend are separate apps with separate dependencies | Owner's instruction |
| 27 Sep 2026 | TypeScript, Fastify, PostgreSQL + Drizzle, pg-boss (jobs on Postgres, no Redis) | One language; fewer moving parts for a small team |
| 27 Sep 2026 | AI is provider-neutral (Anthropic, OpenAI, Gemini, custom), chosen by config; default model is the provider's flagship | Owner's instruction; cost decisions stay with the owner |
| 27 Sep 2026 | Cookie sessions (httpOnly, SameSite=Lax, `__Host-` in prod) + CSRF header, not tokens in browser storage | Resistant to XSS token theft; requires frontend and API on the same site in production |
| 27 Sep 2026 | Admin role only via `pnpm admin:grant` on the server | No self-service path to admin rights |
| 27 Sep 2026 | TypeScript pinned to 6.0 | typescript-eslint does not support TS 7 yet |
| 27 Sep 2026 | Telegram channels read through public web preview, not a user account | No account-ban risk; only public channels |
| 27 Sep 2026 | Generated materials keep job titles, employers and dates verbatim from facts; AI only rewrites descriptions and must cite facts | Prevents title inflation and invented experience |
| 27 Sep 2026 | Duplicate vacancies need ≥ 0.8 title similarity plus a shared employer or contact | Employers post several roles with one HR contact; a missed merge is cheaper than a hidden job |
| 28 Sep 2026 | The same role in different cities is a different job | Live hh.uz data: chains post one role per city; merging hid openings |
| 28 Sep 2026 | HH vacancies mapped from structured fields, not AI | More accurate (real salary period, experience, skills) and free; ~800 new vacancies a day |
| 28 Sep 2026 | HH application token requested once and stored encrypted, not kept in .env | HH revokes the previous token on every request; one HH app per environment |
| 28 Sep 2026 | Contacts from the model must appear in the post; a channel's own handle is never a recruiter | Live posts: the channel signature was offered as the contact, and IDs in links became phone numbers |
| 28 Sep 2026 | Scam rules match only scam phrasing; crypto and forex warn instead of hiding | Live hh.uz data: pay rates ("ставка"), payroll duties and "free training" were hidden as scams |
| 28 Sep 2026 | API versioned under /api/v1 | A mobile app is planned; installed apps cannot all update at once |
| 28 Sep 2026 | Gemini Flash models only; provider chosen by model name in auto mode | Owner's rule; a stray OPENAI_API_KEY in the environment had taken over |

## Log

| Date | What happened |
| --- | --- |
| 27 Sep 2026 | Plan restructured; backend foundation, M1 backend, security hardening, CI and docs built. Frontend deferred until designs are ready. |
| 27 Sep 2026 | Self-review fixes (rate-limit keying, replay window, duplicate rules). M2 backend: applications, fact-checked materials, CV PDF, saved answers, Apply in web and Telegram. |
| 28 Sep 2026 | Owner added Gemini, bot and HH credentials and delegated decisions. Gemini verified live; contact, city, scam and duplicate fixes from live data; HeadHunter connected (799 live vacancies); API v1 and signed-in devices; evaluation tooling; decisions recorded in PLAN.md. 123 tests pass. |
