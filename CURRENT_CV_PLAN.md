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
- [ ] Update required docs, commit the tested batch, push, merge, and verify remote main includes the previous fixes.

## Verification and resume point

Implementation is on `codex/current-cv-downloads` from main `a655859`. Existing unrelated Jobs test status, logs, preview, output and prompt files are preserved. Docker-backed tests are authorized. No new shutdown requested.

Initial backend typecheck and frontend typecheck passed. First focused PostgreSQL/PDF run passed 11 tests in two files (49.30 seconds); additional accepted-CV and three-design stress cases were subsequently added and await the full check. Three fictional PDF samples were rendered with Poppler and visually inspected: one readable page per design, Cyrillic names and project links preserved.

All four focused fake-API browser journeys now pass across English/Uzbek Cyrillic and desktop/360px emulated phone (desktop English 30.5s, phone English 31.3s, phone Cyrillic 22.8s, desktop Cyrillic 23.8s). Desktop and phone screenshots inspected. Initial lint caught two new test configs missing from TypeScript, a render-time clock read and an exported component constant; corrected without disabling lint. An initial browser run exposed thumbnail/input pointer overlap; corrected with a full-card native radio target and keyboard focus styling. It was stopped after the first known failure instead of repeating the same timeout.

Full suites reached worker startup without completion and were interrupted; no pass is claimed for those runs. Required checks use bundled Node 24.22.1 instead of system Node 24.11.0. The first completed frontend run passed types/lint and 131/132 tests; only the intentionally unchanged ATS acronym needed adding to the existing technical-name translation list. The final full frontend check is running.

Both real-API/PostgreSQL desktop/phone journeys passed (32.8/25.5 seconds; 1.2 minutes total), including real downloads for all profile designs, a separately updated tailored CV and unchanged sent history. The first desktop attempt failed only on an incorrect new cleanup assertion (200 instead of the existing 204 account-deletion contract), corrected before the passing rerun. The harness uses generated data with external AI/sending disabled. Next: obtain final full backend/frontend results, finish production builds, record results/limits, stop the owned harness, and deliver only task files. Interrupted/unrun checks remain incomplete until an actual successful exit.

Final verification is complete: backend `pnpm check` **304 tests / 33 files**, 158.24 s; frontend check **132 tests / 21 files**, 117.57 s; both production builds passed. The initial full backend run had 303/304 passing because its new Modern section-order test assumed uppercase headings; case normalization plus explicit section-presence assertions corrected that test before the successful final run. Drizzle confirmed no SQL schema change/migration. The owned harness is stopped and port 4012 closed. [Verification record](output/current-cv-verification-2026-10-27.md) includes actual failures and limits. All unblocked engineering work is complete. Next: stage only the task manifests under ignored `tmp/pdfs/current-cv/`, commit with co-author trailers, push `codex/current-cv-downloads`, merge the PR to main, verify previous/new commits on remote, and record the delivery receipt. No further approval question is required by the owner's request.
