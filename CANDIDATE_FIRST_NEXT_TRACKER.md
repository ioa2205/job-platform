# Candidate First + Next progress tracker

Updated: 25 October 2026. Plan: [CANDIDATE_FIRST_NEXT_PLAN.md](CANDIDATE_FIRST_NEXT_PLAN.md). Batch state: `pushed`; the approved implementation is merged into main. All 18 engineering checkpoints are implemented and their feasible automated acceptance checks have passed. No engineering work remains blocked on Docker/PostgreSQL. Human relevance review remains deferred. The user explicitly approved commit, push and merge to main: “Let's commit and push, and merge it to the main, so i can see the result.” This supersedes the earlier feature-branch-only restriction. The user also requested no excessive verification; reuse the passing tests and limit this step to required Git/merge checks.

The user initially deferred Docker, then returned with “docker is running, continue building.” That lifted the database deferral. Follow the actual results below; earlier statements that PostgreSQL checks were unrun are superseded by this resumed verification. App memory troubleshooting was stopped at the user's request.

| ID | Delivered checkpoint | State | Actual acceptance evidence / limits |
| --- | --- | --- | --- |
| M01 | Separate deterministic fit, confidence, eligibility and readiness | implemented | Pure scenarios: title alone stays preliminary; unsupported skills/general tools cannot prove unrelated work. |
| M02 | Multilingual roles, skills, duties, families and spelling signals | implemented | Positive/negative scenarios, 240 seeded variations and unreviewed replay; finite dictionaries, no human calibration. |
| M03 | Explicit hard rules and honest uncertainty | implemented | Comparable salary/gross-period rules, negation, legacy clarification, mandatory unknowns and send-only salary floors pass. Unknown jobs stay eligible for discovery. |
| M04 | Explore preserves otherwise eligible jobs and historical decisions | implemented | Real DB tests cover 2,003 older jobs with identical microsecond cursors, stable pages, saved decisions, private/manual isolation and legacy ambiguity. |
| M05 | Offline evaluation and zero additional matching/planning AI cost | implemented | 81 offline tests; 240 seeded variations; 140 unreviewed records / 144 vacancies; zero AI/network calls in evaluation. |
| M06 | Versioned persistence and shared rollout/sending integration | implemented | Actual migrations, enabled/shadow/legacy switching, old score preservation, conservative sending/floor/expiry/privacy gates and unknown-submission protection pass. Normal default remains shadow pending review/release. |
| M07 | Four-language evidence and next-action explanations | implemented | Real API journeys pass all four languages on desktop/360px phone; fixture tests also cover 320px and uncertain/expired details. No hiring-probability claim. |
| T01 | Accurate configured channel claims and manual handoffs | implemented | HTTP contracts, real queued template preparation and browser manual handoff pass. No live email/Telegram/HH/SMS sending was verified. |
| T02 | Factual privacy/support disclosures and readiness | implemented | Disclosure/auth/tracking/log-redaction tests and browser privacy cases pass. Operator/legal/retention/residency/device facts remain unverified. |
| N01 | Minimal optional-CV setup and account drafts | implemented | Real DB preservation and second-client draft recovery; eight real API browser journeys reach jobs with no uploaded CV and retain separate onboarding readiness. |
| N02 | Server filters/search and stable sorting/pagination | implemented | Real DB search/unknown salary/validation/page/mode tests; URL/cache invariants; actual generated API types. |
| N03 | Jobs controls, reset and recovery | implemented | Unit, keyboard and fixture error/reset checks; real API filters preserve profile preferences. |
| N04 | Two/three-job comparison | implemented | Four-language real API comparison, fixture unknown/expired/unavailable cases and narrow layouts. |
| N05 | Private editable saved searches | implemented | Real DB account isolation, create/edit/delete; browser save/reload/open; no automatic notification subscription. |
| D01 | Deterministic daily plan rules and read API | implemented | Pure urgent/empty/timezone/paused/reconciliation scenarios and real DB/context API tests. Reading plans makes no AI/sending calls. |
| D02 | Today primary actions and urgent overflow | implemented | Four-language browser journeys and pure overflow/budget rules; estimates and readiness are shown. |
| D03 | Persistent budget/timezone/choices and reconciliation | implemented | Second-client settings, account isolation, revision changes and real browser budget/dismiss/restore/reload; opening does not complete a task. |
| Q01 | Existing analytics/cost metrics and combined verification | implemented | Required backend check, real API journeys, local DB query/timing report, migration audit, zero-cost guards and rollback tests pass. Real-world outcomes remain unknown. |

## Executed verification

| Check | Actual result |
| --- | --- |
| Backend `pnpm check` | **passed: 27 files / 263 tests**, including PostgreSQL migrations and DB/API integration; typecheck and lint passed. |
| Backend `pnpm test:offline` | **passed: 7 files / 81 tests** after final policy changes. |
| Backend CV regression | Prior `pnpm test:cv`: **3 files / 27 passed**; these regressions also run in the current full backend suite. |
| Backend build | **passed**. |
| Frontend `pnpm check --maxWorkers=1` | **passed: 18 files / 112 tests**, typecheck and lint. |
| Frontend build | **passed**, 499 modules. |
| Real API Playwright, dedicated candidate config | **8/8 passed** in 3.3 minutes: four languages × desktop/360px phone. English desktop preflight also passed separately. |
| Prior fake-API Playwright | **12/12 candidate cases + 2/2 keyboard cases** passed in two separate commands; includes 320px, privacy, retry/reset and expired/unavailable comparison. |
| Migration upgrade audit | **passed** actual 0016–0018 upgrade from 0015 with generated legacy records; decisions/preferences/defaults/index preserved; disposable DB removed. |
| Evaluation | **passed** 240 variations, 140 source records / 144 vacancies, zero human reviewed, zero AI/network calls. |
| Real API benchmark | **passed** on 1,000 fixed generated vacancies; first feed 2320.9 ms / 25 DB statements; warm 42.4 ms / 6; filtered 48.7 ms / 6; plan 140.1 ms / 11 then 81.0 ms / 8. Fastify inject excludes browser/transport latency; no production performance claim. |
| Browser database cleanup/cost check | **passed**: zero AI usage rows, zero remaining test accounts, zero remaining test applications after the journeys. Owned API helper stopped. |
| API schema generation | Actual registered 98-path schema exported and frontend types generated without DB; generated schema snapshots consistent. |

See the [verification record](output/candidate-first-next-verification-2026-10-25.md) for commands, failed attempts/fixes, measurement conditions and limits. Both app formatters executed; final backend/frontend typecheck and lint passed, and final Drizzle generation reported no schema changes. Unrelated formatter-only files were restored. Final scope/link/whitespace verification confirms the unchanged baseline HEAD and no staging; no unrun check is inferred from a feature state.

## Fixes found during resumed acceptance

- Historical mixed public/manual records could leak private contributions. Visibility now requires compatible manual ownership even when a public source exists. Multi-owner or unattributed manual records are hidden from every account pending a source audit; their data/decisions are preserved. Fresh public collection creates a separate clean record. Queued sends, instant alerts and Autopilot also recheck visibility.
- An explicit Autopilot floor could be treated as a soft preference at send time. It is now a separate send-only constraint and cannot weaken a stronger hard preference or erase legacy uncertainty. Missing mandatory conditions block automatic readiness while preserving discovery.
- The first full backend check had 261 passes / one failure in an older fake-AI application fixture. Updated it for the current strict CV schema/coverage contract; retained hallucination-removal assertions and production validation. The final full check passed all 263.
- Initial new privacy/sending tests failed before fixes. A test page limit was corrected from 100 to the existing maximum 50. Migration fixture Date serialization and the generated benchmark password were corrected; the actual audit/benchmark then passed. Frontend lint found the dedicated Playwright config missing from TypeScript includes; fixed and the full frontend check passed.
- Earlier sandbox temp/loopback, Cyrillic-copy and browser response-race issues were fixed and their full checks rerun. No failed attempt is counted as passing.

## Remaining limits and approvals

No further engineering blocker is known from the executed checks. Human relevance labeling/pilots are deferred. Real Telegram iOS/Android, live sending/collection services, operator/support ownership, legal/retention/data-residency review, actual production legacy-data audit and production-scale performance are **unverified**. Generated migration fixtures are not an audit of production data. Runtime remains `CANDIDATE_ASSESSMENT_MODE=shadow`. Main merge is now authorized for the existing deployment path; service settings and runtime flags stay unchanged.

Final batch approval was **granted on 25 October 2026**, including main merge to view the result. At delivery start, fetched remote main matched the reviewed baseline `f5c6ff91b55b89723f3ce6bfe05c2645d3ff75ae`; the feature branch did not yet exist remotely. Existing passing backend/frontend/browser evidence is reused, not claimed rerun. A remaining Dockerfile fallback for the unconfirmed support username was removed to match the approved privacy/configuration behavior. No manual Railway settings changes are authorized or attempted; repository-documented main autodeploy is the intended publication path. The local Railway CLI reports expired authorization, so it cannot establish deployment success; use actual GitHub/deployment evidence and public readiness where available.

Task-owned scope: implementation source/configuration, migrations/snapshots, actual API types, tests/scripts and dedicated Playwright config, required root/app docs, this plan/tracker, and only these new output files:

- `candidate-first-next-evaluation-2026-10-25.json`
- `candidate-first-next-api-performance-2026-10-25.json`
- `candidate-first-next-migrations-2026-10-25.json`
- `candidate-first-next-verification-2026-10-25.md`

Preserve unrelated `frontend/e2e/jobs.spec.ts` (initial stat difference, no textual diff), `standalone-preview/`, pre-existing output reviews and `prompts/candidate-first-next-implementation.md`. Formatter-only changes to unrelated backend files are restored. Do not stage the entire untracked output directory.

## Precise resume point

1. Git delivery is complete: implementation commits are pushed and PR #1 is merged. No implementation/commit/merge approval remains pending.
2. Both Railway deployment contexts for implementation merge 2e460b5 subsequently reported success. This documentation-only follow-up records that platform result and does not change app code or runtime settings; live integrations/physical devices remain outside verification.
3. Keep the approved runtime shadow default and existing service settings; changes to those require their own scope. Human/owner/device/production-data limits remain unverified.

Historical shutdown: the previous one-time request was scheduled successfully for 300 seconds at the earlier handoff (2026-10-25T04:36:58+05:00); actual power-off was not observed. On this resumed run, cancellation reported no active countdown (1116). The user returned and requested continued work; no new shutdown timer was requested or scheduled.

## Verified Git delivery — 25 October 2026

- Backend commit: `7525acb` (62 files); frontend commit: `fb20173` (50 files); acceptance/approval docs: `94db9d4`. All include the required co-author trailer.
- Feature branch remote verified at `94db9d4fb59067fd0e6cc6f040353a6bc09a5e79` before merging.
- [PR #1](https://github.com/ioa2205/job-platform/pull/1) merged at 12:50:54 Asia/Tashkent; implementation merge `2e460b5a9429a21504185a95b5edbb2a7996600e` verified on remote main. No force push/admin bypass.
- Railway GitHub contexts subsequently reported both frontend and backend deployments **success** for that merge on the final status read. Backend deployment ID: `2d29ea01-46f8-402e-a2da-f3c04498c2ec`; frontend: `e0550aa7-cc65-4da7-8f51-fd6227b1d70e`. CLI authorization is expired; no manual deployment/settings changes were attempted.
- The final documentation-only follow-up records these observations. Existing green checks were reused as requested; no additional test rerun is claimed. Unrelated preview, prompt, review and Jobs test content remain excluded.
