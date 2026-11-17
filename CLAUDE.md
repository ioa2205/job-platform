# Job_platform — notes for AI agents and new developers

Candidate job-search assistant for Uzbekistan. Read these first, in order:

1. [PROGRESS.md](PROGRESS.md) — what is built, what is next, what needs the owner.
2. [PLAN.md](PLAN.md) — product plan, principles and milestones (M0–M6).
3. [backend/README.md](backend/README.md) — how the backend is organized.

## Standing rules from the owner

- **Frontend may start** (owner, 28 Sep 2026: designs are sufficient). The direction is **D09 — Morning stack** (`track_design.md`, `dashboard-concepts/D09-*.png`). Designs are approximate — follow their structure, feel and palette, not pixel details, and extend the style to screens that have no design. Kickoff instructions: [FRONTEND_PROMPT.md](FRONTEND_PROMPT.md).
- Frontend and backend are **separate apps** (`frontend/`, `backend/`), each with its own dependencies, talking only over the HTTP API.
- AI must stay **provider-neutral** (Anthropic, OpenAI, Gemini, custom OpenAI-compatible). Never call a provider SDK outside `backend/src/ai/providers/`.
- AI models: **Gemini Flash models only, never Pro** (owner, 28 Sep 2026) — for production, evaluation labeling and experiments. Need more quality? Raise the Flash thinking level.
- **Hybrid Telegram extraction** (`backend/src/modules/vacancies/`): Tier 1 (`deterministic.ts`) filters non-job posts (seekers, ads, rubrics, mentorship/partner posts) and parses recurring channel templates (`@UstozShogird`, `@click_jobs`, `@toshkent_ish`) plus key-value posts with 0 LLM calls (`processingReason = "rules"`). Tier 2 (`extract.ts`) runs only when deterministic parsing returns `null` (unstructured prose, multi-role posts, image-only listings) using `tier: "fast"` (`gemini-3.1-flash-lite`) with structured output (`ExtractionSchema`).
- **Feed search state persistence** (`frontend/src/features/jobs/search.ts`, `backend/src/modules/feed/routes.ts`): Active `/jobs` queries and filters persist across `/jobs/$vacancyId` detail navigation and Back actions (URL search params when active + `sessionStorage` last-search fallback), and `/api/v1/feed?tab=new` omits the profile shortlist constraint whenever search or filter parameters are present.
- Web first; a mobile app may come later, and PLAN.md → Later expansion must stay possible: keep the API versioned (`/api/v1`) and client-neutral.
- Quality bar: professional and secure, as if built by a large company. Tests, types, lint and docs are part of "done".
- Ask the owner only for things only they can provide (keys, accounts, product decisions).

## Working agreement

- Before pushing or opening a pull request: `pnpm check` (typecheck + lint + tests) must pass once in each app you changed (`backend`, `frontend`); run `pnpm format`. While working, run only the tests for what you touched. Do not repeat a full check that already passed unless the code changed since (owner, 17 Nov 2026: repeated full runs cost minutes and rarely find anything).
- After meaningful work: update PROGRESS.md (status, next steps, log) and tick PLAN.md checkboxes only when the result exists and was verified.
- Commit in small, described steps. Git identity is the owner's; add the co-author trailer.
- Schema changes: edit `backend/src/db/schema.ts`, then `pnpm db:generate --name=<change>` and commit the migration.
