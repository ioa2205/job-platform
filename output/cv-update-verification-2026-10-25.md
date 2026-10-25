# Profile updates from a newer CV — 25 October 2026

Started from main `9bf26e07bd282101ae6b2582fc40893f4fda7498`; work branch: `codex/profile-cv-update`. Existing Jobs test content, standalone preview, strategy review and implementation prompt are unrelated and preserved.

## Delivered behavior

Profile has a main **Update CV** action, a document shortcut and a pending-review shortcut. The base CV preview offers the same action above the document. `/profile/update-cv` accepts the existing PDF/DOCX/image upload or pasted-text route, follows processing, resumes via a private document ID in the URL and presents current/proposed details before applying a selection. Review includes exact project links, structured dates, descriptions, education details and skill categories. The four language catalogs and D09 design tokens are retained.

The new authenticated GET/POST `/api/v1/profile/documents/:id/changes` operations reconcile conservatively without AI calls. Known entries update in place; duplicates are grouped; manual replacements and ambiguous identities are unchecked by default; omitted/null values retain confirmed information. User/document ownership, latest-upload selection, content revisions, account/row locks and an apply receipt protect against stale edits, cross-account IDs and repeated submissions. A late older extraction cannot publish over a newer upload. Original files, stable fact IDs, prepared-application snapshots, saved answers, job preferences and authentication details are preserved. Existing CV parsing remains provider-neutral; no live provider or project website is called by review/apply.

## Actual checks

| Check | Actual result |
| --- | --- |
| Backend `pnpm check` | Final sequential run passed typecheck, lint and **273 tests / 28 files**. |
| `pnpm db:generate --name=cv_update_metadata` | **No schema changes, nothing to migrate.** The receipt extends the TypeScript shape of an existing JSON column. |
| OpenAPI export + frontend `pnpm api:generate` | Passed; **99 paths**; generated client and route-tree updates included. |
| Frontend `pnpm check --maxWorkers=1` | **120 tests / 19 files passed**, including all four catalogs. |
| Frontend final `pnpm typecheck`, `pnpm lint`, `pnpm exec vite build` | Passed; production build **506 modules**. |
| `pnpm exec playwright test e2e/cv-update.spec.ts --workers=1` | **4 passed**: English and Uzbek Cyrillic on desktop and phone. |
| Both app formatters; final targeted formatting; whitespace check | Completed; unrelated formatter edits restored from pre-format byte copies. |

The browser cases use real browser file controls and an isolated fake API. They verify invalid-file rejection, multipart upload with CSRF, processing/reload, proposed links, protection of manual entries, stale-review reload, selected-only apply, persisted completion, the updated profile and 320/360 px overflow. Desktop and phone screenshots were visually inspected. Backend CV-update tests use the isolated PostgreSQL test database and include real local text extraction; they assert no AI usage and unchanged prepared application JSON/preferences/answers.

Initial failures and limitations:

- The first targeted CV test run passed 7/8; the remaining assertion assumed an insertion order without `sortOrder`. The fixture now supplies the same order that real CV ingestion supplies.
- The first frontend check exposed a test variable shadowing the browser `document` global and a missing file-size translation argument; both test issues were corrected.
- The first browser case expected the untranslated `{mb}` placeholder; its expectation now supplies the actual 10 MB limit. The final four-case run passed.
- An early full backend run was interrupted while the reviewed structured-data preview was being completed. A later completed run passed **263/273** and failed ten existing assistant/discovery-sending cases because the generated vacancy had no stored match. The affected assistant file subsequently passed **18/18** alone; both affected files passed **23/23** together. The final sequential full run keeps clearer fixture diagnostics and its result is recorded below. These failed/interrupted checks are not counted as passes.
- No live AI-provider extraction, authenticated production journey, physical Telegram device test or complete historical browser suite was run for this feature.

## Final backend and release

The final sequential `pnpm check` passed **273/273 tests across 28 files** (235.66 seconds). Earlier missing-match failures did not reproduce in the focused 23-case run or this full run; their exact cause is not established. Clearer test-fixture diagnostics were retained. No matching/scoring production source was changed and no tests were removed or weakened to get this result.

The owner previously authorized commit/push/merge after checks; this follow-up uses the same feature-branch/PR-to-main workflow and normal Railway automation. Git/PR history and deployment statuses record actual delivery; this pre-commit verification record does not assert a future push or deployment. No production variables or assessment flags are changed manually.
