# Current CVs and download designs — 27 October 2026

Owner-authorized implementation, local verification, commit, push and merge. Preserve unrelated work. Source of progress for this batch.

## Decisions

- Profile exports use all current confirmed facts, including accepted newer-CV changes. Uploaded files and unconfirmed suggestions are not the source of truth.
- Keep the existing ATS design as the application attachment default. Add original Modern (left-aligned, restrained green accents) and Classic (serif identity, spacious navy headings) designs. All use the same content, links, Unicode fonts and pagination; no photos or invented information.
- Design guidance: [Harvard MCS resume guide](https://careerservices.fas.harvard.edu/resources/create-a-strong-resume/) recommends readable hierarchy, consistent spacing and PDF checks. These are original layouts, not copied templates or a guarantee about every ATS.
- Store a deterministic confirmed-profile revision with newly prepared materials. Outdated drafts must be refreshed and reviewed before automatic sending. Reapplying to another vacancy at an earlier employer uses current facts while retaining repeat-employer confirmation.
- Preserve the actual sent CV and evidence. A separate, explicitly requested background CV refresh lets an existing application download a new tailored CV without resending or rewriting history. Store refresh metadata in existing materials JSON; no SQL structure change is needed.
- No extra AI calls in matching/planning, profile export, design selection or freshness detection. Explicit tailored-CV refresh reuses the existing provider-neutral application writer and claim checks.

## Steps

- [x] Inspect instructions, baseline changes and profile/application/export flows.
- [x] Implement profile revisions, stale-draft safeguards and separate current-CV refresh for prior applications.
- [x] Add three PDF designs, matching browser previews and template validation.
- [x] Add four-language Profile chooser and application refresh states without changing global layout.
- [x] Verify backend, frontend, exported PDF content/layout, and desktop/phone workflows; record actual results and limitations.
- [x] Update required docs, commit the tested batch, push, merge, and verify remote main includes the previous fixes.

## Completed verification and delivery

Final backend `pnpm check` passed **304 tests / 33 files** (158.24 s); frontend check passed **132 tests / 21 files** (117.57 s). Both production builds passed. Four fake-API desktop/phone journeys passed across English and Uzbek Cyrillic, and two real-API/PostgreSQL browser journeys passed with actual downloads, current confirmed data and unchanged sent history. All three fictional PDFs were rendered and visually inspected; automated checks cover Unicode, exact links and dense pagination. Drizzle confirmed no SQL schema change/migration. The owned API harness is stopped and port 4012 is closed. [Verification record](output/current-cv-verification-2026-10-27.md) includes failures, corrections, interrupted runs and limits; no unrun check is claimed as passed.

Backend `86ac6ed`, frontend `f0e36b7` and docs `7833d9d` were pushed and merged through [PR #6](https://github.com/ioa2205/job-platform/pull/6) as `f88b7c6a171802f9de10c136f0c7cb6cb87e1b89` at **16:38:30 Asia/Tashkent**. All new commits and prior `a655859`, `bbe44df`, `1bea29f`, `669e855` are verified on remote main. Both automatic Railway deployments succeeded: backend `06a0b428-5ff6-4475-8b64-b1f5cd29032a`, frontend `5a3483ca-8dc4-46c9-b53d-6556a3580c65`. [Production receipt](output/current-cv-production-2026-10-27.json) records 200 health/readiness/font responses and the expected 401 from the private refresh route. No GitHub Actions pass is claimed; the PR had no check rollup.

No engineering blocker or feature remains for this batch. Authenticated production CV generation/downloads, live AI wording, physical Telegram clients and external ATS parsing remain unverified. Matching/planning add no AI calls; human relevance review remains deferred. Unrelated Jobs test status, logs, preview, output and prompt files remain preserved. No user apps were closed and no new shutdown was requested. The final follow-up records delivery only and leaves the deployed backend/frontend tree unchanged.
