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

| Script | Purpose |
| --- | --- |
| `pnpm dev` | Run everything with reload |
| `pnpm check` | Typecheck, lint and tests — run before every commit |
| `pnpm test` | Tests (needs the Postgres container; uses the `jobassistant_test` database) |
| `pnpm format` | Format with Prettier |
| `pnpm build` / `pnpm start` | Production build and start |
| `pnpm db:generate --name=x` | Create a migration after editing `src/db/schema.ts` |
| `pnpm db:migrate` / `pnpm db:seed` | Apply migrations / seed sources |
| `pnpm collect:once` | Collect all sources now and process them inline |
| `pnpm admin:grant <email> [--revoke]` | Give or remove the admin role |
| `pnpm secrets:generate` | Print a new `DATA_ENCRYPTION_KEY` |

## How it fits together

```
Telegram bot ─────────┐
Web app / Mini App ───┼──► Fastify API ──► PostgreSQL (app tables + pgboss job schema)
                      │         │               ▲
                      │         └─ enqueue ─────┤
                      │                         │
                      └──────────── Workers ────┘
                                    collect-source → process-listing → match-vacancy → notify-match
                                    process-document (CV) · match-user · send-digests · expire-vacancies
```

One image serves every role; `PROCESS_ROLES` (`api`, `worker`, `bot`) chooses what a process runs.

### Vacancy pipeline

1. **Collect** (`modules/sources`): each enabled source is checked every `COLLECT_INTERVAL_MINUTES`; failing sources back off exponentially. New posts become `listings`.
2. **Extract** (`modules/vacancies/extract.ts`): the AI provider returns structured vacancies (or says the post is a job-seeker post or an ad). Without AI, rule-based extraction runs. Salaries, cities and skills are normalized for Uzbek (Latin/Cyrillic), Russian and English.
3. **Store** (`modules/vacancies/pipeline.ts`): exact fingerprint or trigram similarity with a shared employer/contact merges duplicates; scam rules add flags; likely scams are hidden.
4. **Match** (`modules/matching`): deal-breakers filter first, then a 0–100 score with reasons, gaps and unknowns stored as codes (rendered per language by each client).
5. **Notify** (`modules/notifications`): strong new matches go to Telegram instantly; the rest arrive in the daily digest.

### Modules

| Path | Responsibility |
| --- | --- |
| `src/config.ts` | Environment parsing and production safety checks |
| `src/db` | Schema, migrations, seed |
| `src/http` | Server, security (sessions, CSRF), error format |
| `src/ai` | Provider-neutral AI (`generateObject`) and adapters |
| `src/modules/auth` | Accounts, sessions, Telegram verification, export and deletion |
| `src/modules/profile` | CV reading, facts, preferences |
| `src/modules/sources` | Telegram and HeadHunter collectors |
| `src/modules/vacancies` | Extraction, duplicates, candidate-added vacancies |
| `src/modules/matching` | Scoring (pure) and profile building |
| `src/modules/feed` | Feed, vacancy details, decisions, history |
| `src/modules/notifications` | Telegram alerts and digests |
| `src/modules/admin` | Internal view |
| `src/bot` | Telegram bot |
| `src/jobs` | Queue and worker registration |
| `src/lib` | Text, salary, geo, skills, scam rules, HTTP, storage, crypto |
| `src/i18n.ts` | Bot and notification texts (uz, ru, en) |

## API conventions

- JSON over HTTPS; every route declares Zod schemas (validation + OpenAPI). Browse `/docs` in development.
- Errors: `{ "error": { "code": "...", "message": "...", "details"?: ... }, "requestId": "..." }`. `code` is stable; `message` is for people.
- Authentication: session cookie set by `/api/v1/auth/register`, `/login`, `/telegram` or `/magic`. Browser clients call with `credentials: "include"`.
- **Every non-GET request must send `X-Requested-With: fetch`** (CSRF protection); requests from origins outside `CORS_ORIGINS` are refused.
- Match notes (`reasons`, `gaps`, `unknowns`, `excludedBy`) are `{ code, params }`; clients translate codes (see `src/i18n.ts` for the list).

## AI providers

Set `AI_PROVIDER` (`auto` follows the `AI_MODEL` name, else the first configured): `anthropic`, `openai`, `gemini`, `custom` (any OpenAI-compatible endpoint such as OpenRouter, DeepSeek, Groq or a local Ollama), or `none`. `AI_MODEL` overrides the default model; `AI_MODEL_FAST` sets a separate model for high-volume extraction. All calls go through `generateObject` in `src/ai/index.ts`, which validates output against a Zod schema, retries once on invalid output, and records usage in `ai_usage` (see `/api/v1/admin/ai-usage`, with cost estimates from `src/ai/pricing.ts`).

Posts and CVs are untrusted input: prompts tell the model to ignore instructions inside them, there are no tools the model can call, and output must match a schema. Emails, phone numbers and ID numbers are removed from CV text before it leaves the server.

## Testing

Tests run against a real PostgreSQL database (`jobassistant_test`, created by the compose init script). `test/api.test.ts` exercises the HTTP API end to end, including security behavior (CSRF, origins, lockout, privacy between users, upload type checks, SSRF). Pure logic (salary parsing, extraction rules, matching, scam flags) has fast unit tests.

## Production notes

- Required: `NODE_ENV=production`, `DATA_ENCRYPTION_KEY`, `COOKIE_SECURE=true`, https `WEB_APP_URL` and `CORS_ORIGINS`. The process refuses to start otherwise.
- Serve the web app and the API on the same site (e.g. `app.example.uz` and `api.example.uz`) so the session cookie is first-party in browsers and the Telegram webview.
- Run `pnpm db:migrate` as a release step; keep `AUTO_MIGRATE=false`.
- API docs (`/docs`) are disabled in production.
- Back up the database and the upload directory; keep `DATA_ENCRYPTION_KEY` in a secret manager — without it stored CVs cannot be read.
