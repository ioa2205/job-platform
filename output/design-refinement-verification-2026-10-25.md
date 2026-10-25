# Jobs, Profile and calendar display — 25 October 2026

The owner requested fixes after production review and explicitly authorized commit, push and merge to main after checks. Work started from `8255f5a00f2fc5e7a999a044e69cd61800a4107c` on `codex/jobs-profile-refinement`. Existing unrelated Jobs test content, strategy review, implementation prompt and standalone preview are excluded from this batch.

Jobs loads the existing feed with detailed filters collapsed. Search, quick toggles, active filter removal, URL persistence and keyboard controls remain available without box borders; mobile tabs occupy one scrolling row. Profile places projects before work history and groups project descriptions/dates/URLs together. Exact CV anchor/repository associations and the existing confirmed-source recovery path avoid guessing associations; unassigned links remain available. Matching/planning has no added AI requests. Project websites are not crawled or summarized. Uzbek month/day names are explicit in both scripts throughout the UI, with matching month names in CV PDFs; stored dates are unchanged.

## Automated checks

| Command | Actual result |
| --- | --- |
| `cd backend; pnpm check` | Passed typecheck, lint and **265 tests / 27 files**. Uses the existing isolated local PostgreSQL test database; no Docker command was run. |
| `cd backend; pnpm test:cv` | Passed **29 tests / 3 files**, including exact/ambiguous repository association, explicit URL preservation, PDFs and Uzbek CV dates. |
| `cd frontend; pnpm check --maxWorkers=1` | Passed typecheck, lint and **120 tests / 19 files**, including all four catalogs and all 12 calendar months. |
| `cd frontend; pnpm exec vite build` | Passed, **502 modules**. Reuses the passing frontend typecheck instead of running it again through the build wrapper. |
| Both apps: `pnpm format` | Completed. Unrelated backend formatting changes were restored from exact pre-format copies; the original Jobs spec was preserved. |
| `git diff --check` | Passed before staging. |
| `cd frontend; pnpm exec playwright test e2e/design-refinement.spec.ts --project=desktop --grep 'in en$' --workers=1` | **1 passed** after the form-label fixes. |
| `cd frontend; pnpm exec playwright test e2e/design-refinement.spec.ts e2e/candidate-keyboard.spec.ts --grep-invert 'in en$' --workers=1` | **4 passed**: Cyrillic design and keyboard journeys on desktop and phone. |
| `cd frontend; pnpm exec playwright test e2e/design-refinement.spec.ts --project=phone --grep 'in en$' --workers=1` | **1 passed**. Six unique focused cases passed across these three commands. |

Focused browser cases use an isolated fake API, not a running production API or AI provider. They cover default jobs without opening filters; keyboard opening/applying/resetting filters; individual filter removal and reload; project link placement; safe URL validation; project editing and persistence; calendar labels; comparison/saved-search keyboard flow; and 320/360 px overflow. English/Cyrillic desktop and phone screenshots were visually inspected.

Initial browser checks exposed an unstable Filters accessible name when the count appeared and ambiguous search labels; those were corrected. A project-description test also exposed a wrapping label whose text included the textarea value: it now has a separate explicit label. The first frontend unit run was interrupted after a punctuation-sensitive timezone assertion failed; the assertion now checks the actual localized weekday/month/date without assuming an Intl separator. The final full frontend check passed. No failed or interrupted run is counted as passing.

The focused final cases are recorded separately from the initial failed runs; the complete historical browser suite, authenticated production journeys, actual Telegram clients and live external provider/website analysis are not claimed here. No schema migration or deployment-setting/assessment-mode change is required.

## Authorized delivery

The owner requested commit, push and merge after these checks, using a feature branch and an ordinary pull request to main. The commit/PR history and its deployment statuses are the source for actual delivery; this pre-commit test record does not assert an unperformed push or deployment. Existing main-branch Railway automation handles deployment. No production variables or flags are changed manually.
