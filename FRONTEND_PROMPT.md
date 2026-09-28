Build the frontend for this project in `frontend/` (a separate app; it talks to the backend only over the HTTP API).

Read first: `CLAUDE.md`, `PROGRESS.md`, `backend/README.md` (API conventions, sign-in routes, Extending) and `track_design.md`. The design direction is **D09 — Morning stack**: `dashboard-concepts/D09-*.png`. Designs are approximate — keep their structure, feel, colours and typography (Unbounded + Onest, lime = the assistant, apricot = time, dark green = the candidate, no border lines, card stacks for one-at-a-time tasks), not their pixel details or sample text. Extend the style to screens without a design. Keep it calm: less is more.

Stack (use unless you find a strong reason not to): React + TypeScript + Vite, TanStack Router and Query, a typed API client generated from the backend's OpenAPI (`/docs/json`), Tailwind with the D09 colours as design tokens, Vitest + Playwright. One responsive, mobile-first app that also runs as the Telegram Mini App (sign in with `initData`, Telegram theme, back button).

Rules:
- Four languages from the start: Uzbek Latin (default), Uzbek Cyrillic, Russian, English. The API returns codes (match notes, lock reasons, suggestions, notification kinds); translate them in the frontend.
- Auth uses the httpOnly session cookie: `credentials: "include"`, `X-Requested-With: fetch` on every non-GET request, never store tokens. `GET /api/v1/auth/config` says which sign-in methods are on (Telegram, Google, phone).
- Every screen has loading, empty, error and offline states; accessible (keyboard, contrast, scaled text); nothing is sent without the candidate's approval unless their assistant level allows it.
- Before each commit: typecheck, lint and tests pass. Commit in small steps; update `PROGRESS.md` and `PLAN.md` as screens are finished.

Build in this order, checking each against the running backend (`cd backend && pnpm dev`):
1. Foundation: project, design tokens, layout with the top bar (assistant status + Pause, language, avatar), i18n, API client.
2. Landing page, then sign up / log in: Telegram (QR + "Open Telegram" with polling), Google, phone + SMS code, "Can't get in?".
3. Onboarding: language → CV (file, photo, or questions) → check what I found → what to look for → how much I do (+ connect Gmail) → you're set.
4. Today, Jobs (feed with reasons and gaps), Job detail.
5. Review and send (tailored CV, message, what changed, answers, undo window), Applications (tracker, follow-ups, offers).
6. Interviews (schedule, .ics, prep, practice), Profile (facts, CV review, saved answers), Assistant settings (levels per channel, Autopilot, limits, test mode), Account settings (sign-in methods, devices, connections, notifications, export, delete), notification inbox.
7. Telegram Mini App polish and an end-to-end Playwright run of the main journey.
