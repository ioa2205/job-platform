# Progress and handoff

Last updated: 27 September 2026

This file is the engineering tracker. [PLAN.md](PLAN.md) is the product plan (milestones M0–M6); this file says what is built, how to verify it, and what to do next. Update both after every meaningful change, and commit with a clear message; `git log` is the detailed history.

## Status at a glance

| Area | State |
| --- | --- |
| Backend foundation (config, database, migrations, jobs, security) | Done, tested |
| M1 backend: accounts, CV reading, preferences, collection, extraction, duplicates, scam flags, matching, feed, bot, admin | Done, tested (see gaps below) |
| AI providers: Anthropic, OpenAI, Gemini, custom OpenAI-compatible | Built and typechecked; **not yet run against a live API** (no keys yet) |
| HeadHunter (hh.uz) collection | Built; **not verified** — HH API needs an app token (anonymous access returns 403) |
| Frontend (web app + Telegram Mini App) | **Not started on purpose** — the owner is finishing designs. Do not start it until they say so. |
| M2 backend: applications, fact-checked tailored CV and message, CV PDF, saved answers, Apply in web and Telegram | Done, tested (AI wording verified with a fake provider only) |
| Email sending from the candidate's mailbox (M2) | Not started — needs Google/Microsoft app registration |
| M3–M6 | Not started |

Verification on 27 Sep 2026: 91 automated tests pass; typecheck, lint, format and `pnpm audit` are clean; the production build was started and exercised over HTTP (secure `__Host-` cookie, HSTS/CSP headers, CSRF block, PDF CV upload read by the worker into correct facts); 123 real posts from 7 live Telegram channels became 74 vacancies with rule-based extraction (80% with salary, 85% with city, duplicates merged, 1 scam hidden).

## Needs the owner

These block full use. Everything else continues without them.

1. **AI provider key** — any one of `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, or a custom OpenAI-compatible endpoint (`CUSTOM_AI_BASE_URL` + `AI_MODEL`). Without it the system runs on rule-based extraction, which works but is noticeably weaker (titles, multi-vacancy posts, image-only posts, scanned CVs).
2. **Telegram bot** — create one with @BotFather; set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME`.
3. **HeadHunter API app** — register at https://dev.hh.ru and set `HH_APP_TOKEN` and `HH_USER_AGENT` (with a contact email of your choice).
4. **Decisions from PLAN.md → Open decisions** — especially the first candidate group, and whether a cheaper model should be used for high-volume extraction (`AI_MODEL_FAST`).
5. **Legal review** of personal-data storage location (PLAN.md M0) before real candidates' data is stored in production.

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

## Known gaps and next steps (backend, in order)

1. **Run with a real AI key** and review extraction quality on live posts; tune prompts. Build the evaluation set (PLAN.md M0: 30+ CVs, 200+ vacancies) and a script that scores extraction and matching against it.
2. **Email sending** from the candidate's Gmail/Outlook (OAuth; needs Google/Microsoft app registration — owner). Then automatic submission for email with `email_sent` evidence.
3. **M2 remaining backend**: CV quality review and suggestions; "what changed" diff between base and tailored CV; answering a form's own questions (with the browser assistant).
4. **M3 backend**: application levels per channel, Autopilot rules, undo window, daily summary, channel health fallback, test mode.
5. **M4 backend**: tracker states beyond decisions, follow-up drafts, interview prep, weekly report, skill-gap summary.
6. Hardening still open: email verification (needs an email provider), S3-compatible storage adapter, Telegram webhook mode for production (polling today), metrics endpoint for monitoring, load test.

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

## Log

| Date | What happened |
| --- | --- |
| 27 Sep 2026 | Plan restructured; backend foundation, M1 backend, security hardening, CI and docs built. Frontend deferred until designs are ready. |
| 27 Sep 2026 | Self-review fixes (rate-limit keying, replay window, duplicate rules). M2 backend: applications, fact-checked materials, CV PDF, saved answers, Apply in web and Telegram. |
