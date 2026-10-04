# Frontend build prompts (steps 4–7)

Steps 1–3 of `FRONTEND_PROMPT.md` are built. These files let another coding agent build the rest in the same style, one step per session.

| File | Step | Commit it ends with |
| --- | --- | --- |
| `00-shared-rules.md` | Read before every step: rules, code patterns, D09 design, languages, checks | none (reference) |
| `04-today-jobs-job-detail.md` | Today, Jobs, Job detail (+ one small backend addition) | Frontend step 4 |
| `05-review-send-applications.md` | Review and send, Applications (+ one backend schema fix) | Frontend step 5 |
| `06a-interviews-profile.md` | Interviews, Profile, CV, saved answers, preferences, weekly report | Frontend step 6a |
| `06b-assistant-account-inbox.md` | Assistant settings, Account settings, notification inbox | Frontend step 6b |
| `07-telegram-mini-app-e2e.md` | Telegram Mini App, the main journey end to end | Frontend step 7 |

## How to run a step

1. Start a **new session** for each step, in the repo root, with the backend's database running.
2. Paste this, changing the step file:

   > Build the next frontend step of this repo. Read `prompts/frontend/00-shared-rules.md`, then follow `prompts/frontend/04-today-jobs-job-detail.md` exactly. Work on your own until the step is committed. Ask me only for things only the owner can provide. When you finish, reply with: what you built, what you left out and why, the checks you ran with their results, and the commit hash.

3. If the agent can't open image files, attach the PNGs listed under "Designs" at the top of the step file.
4. Before starting the next step, look at the result in the browser (`cd frontend && pnpm dev`) at desktop and phone width, and read the commit's PROGRESS.md entry.

## What these prompts don't cover (owner items)

- Final product name (the app uses `VITE_APP_NAME`, "ish" for now), the support Telegram handle, privacy and terms texts, pricing and payments.
- The Safety and privacy page (design `D09-L03`) and the Pricing page (`D09-L05`) are not in these steps.
- A dark theme for the Telegram Mini App, and signed download links for files inside the Mini App (step 7 records both as open items).
- Checks in the real Telegram app on iOS and Android (step 7 lists what to check).
