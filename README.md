# Candidate Job Assistant

A personal job-search assistant for candidates in Uzbekistan. It collects vacancies from Telegram channels and job sites, understands them in Uzbek, Russian and English, matches them to each candidate's profile, explains the fit, and helps candidates apply with less repeated work.

| Document | What it is |
| --- | --- |
| [PLAN.md](PLAN.md) | Product plan: principles, capabilities, milestones M0–M6, open decisions |
| [PROGRESS.md](PROGRESS.md) | What is built, how to verify it, what is next, what needs the owner |
| [CANDIDATE_FIRST_NEXT_TRACKER.md](CANDIDATE_FIRST_NEXT_TRACKER.md) | Candidate First + Next completed engineering work, actual checks and approval resume point |
| [Candidate verification](output/candidate-first-next-verification-2026-10-25.md) | Completed local database/browser acceptance, measurements and remaining release/owner limits |
| [SECURITY.md](SECURITY.md) | Security model and how to report issues |
| [backend/README.md](backend/README.md) | Backend architecture, scripts and conventions |

## Repository

```
backend/    API, background workers, Telegram bot (Node.js, TypeScript, PostgreSQL)
frontend/   Web app and Telegram Mini App — in progress (see frontend/README.md)
```

The two apps are independent: separate dependencies, and they communicate only through the HTTP API documented at `/docs` (development).

## Getting started

Requirements: Node.js 24, pnpm 10, Docker.

```bash
docker compose up -d
cd backend && cp .env.example .env && pnpm install && pnpm dev
```

See [PROGRESS.md](PROGRESS.md) for the keys that unlock AI, the Telegram bot and HeadHunter.

The deployed frontend and backend, production settings, redeploy commands, and required Google OAuth changes are documented in [RAILWAY_DEPLOYMENT.md](RAILWAY_DEPLOYMENT.md).
