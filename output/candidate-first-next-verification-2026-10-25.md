# Candidate First + Next verification record

Date: 25 October 2026. Batch: `pushed`; implementation merged to main in PR #1. All 18 engineering checkpoints are implemented and the previously deferred database acceptance is complete. [Tracker](../CANDIDATE_FIRST_NEXT_TRACKER.md) · [Plan](../CANDIDATE_FIRST_NEXT_PLAN.md) · [Engineering policy](../backend/eval/CANDIDATE_MATCHING.md).

The user returned with Docker running and authorized continued building. Actual PostgreSQL tests, migration upgrade, API measurement and real browser journeys now supersede the previous deferred-check handoff. Runtime defaults to `shadow`. Verification used no real application submissions or paid provider calls. The user subsequently approved commit/push and main merge on 25 October 2026; current Git delivery results are recorded in the tracker.

## Combined result

Separate deterministic eligibility, fit, evidence confidence and readiness preserve promising jobs with incomplete evidence. Confirmed facts support claims; tentative information only helps discovery. Multilingual aliases/duties, explicit hard rules, comparable salaries, negation, versioned account/content caches and batched persistence are shared by discovery and readiness. Legacy sending scores retain their scale.

Explore preserves eligible low-ranked jobs. Optional-CV setup/drafts, server search/filter/sort, four-language explanations, comparison and private saved searches lead into a deterministic Today plan with budgets/timezone/urgent overflow and revision-based choices. Public capability/privacy/support text states supported facts and owner unknowns. Existing analytics respects tracking preferences and excludes raw searches from event payloads/request logs.

Database acceptance found and fixed historical mixed-source privacy and send-time Autopilot-floor bugs. A public link cannot expose private contributions. Ambiguous manual ownership is hidden pending source audit without deleting data; fresh public collection stays separate. Queued sends/alerts recheck current access. The send-only floor never rewrites discovery preferences or weakens a stronger hard rule. Mandatory unknown conditions require clarification before automation while remaining discoverable.

## Actual executed checks

All commands ran on 25 October 2026. No new dependency installation was required. Windows runs used persistent ignored `TEMP`/`TMP` at `tmp/candidate-first-next`; browser/DB commands used permitted host loopback access. Checks ran sequentially with one worker.

| Directory | Command | Actual result |
| --- | --- | --- |
| backend | `pnpm check` | **27 files / 263 tests passed**, including real PostgreSQL tests; typecheck/lint passed. The full command was rerun after its older application fixture was corrected. |
| backend | `pnpm test:offline` | **7 files / 81 tests passed** after the final assessment changes, no DB. |
| backend | `pnpm test:cv` | Prior handoff: **3 files / 27 passed** with fake providers. These files also execute in the current full backend suite. |
| backend | `pnpm build` | Passed, including migrations/assets copy. |
| backend | `pnpm exec vitest run test/discovery-api.test.ts test/discovery-sending.test.ts test/candidate-assessment.test.ts --maxWorkers=1` | 28 passed at the expanded checkpoint; the added no-night-shifts case subsequently passed in the final 263-test suite and 81-test offline suite. |
| backend | `pnpm exec tsx src/scripts/audit-candidate-migrations.ts` | Passed in a disposable local database: actual 0016–0018 upgrade from 0015 preserved generated decisions/preferences/defaults and created the search index; DB removed afterward. |
| backend | `pnpm exec tsx src/scripts/measure-candidate-api.ts` | Passed with actual API handlers/auth/PostgreSQL and 1,000 generated vacancies. Query/timing/cost observations below. |
| backend | `pnpm eval:matching ../output/candidate-first-next-evaluation-2026-10-25.json` | Passed: 240 seeded variations, 140 unreviewed records / 144 vacancies, zero AI/network calls. |
| backend | `pnpm db:generate --name=verify_candidate_schema` | No schema changes; generation consistency only. Actual execution/upgrade is established by the DB suite and audit, not this command. |
| backend → frontend | `AI_PROVIDER=none pnpm exec tsx src/scripts/export-api.ts`, then `API_SPEC_FILE=../tmp/candidate-first-next/openapi.json pnpm api:generate` | Registered 98-path HTTP schema exported and actual frontend types generated without workers/DB. PowerShell used `$env:` assignments. |
| frontend | `pnpm check --maxWorkers=1` | **18 files / 112 tests passed**, typecheck/lint passed including the new real-API spec/config. |
| frontend | `pnpm build` | Passed, 499 modules. |
| frontend | `pnpm exec playwright test --config playwright.candidate.config.ts --workers=1` | **8/8 passed in 3.3 minutes**, four languages × desktop/360px phone using the real API/PostgreSQL. English desktop preflight also passed separately. |
| frontend | `pnpm exec playwright test e2e/candidate-first-next.spec.ts --workers=1` | Prior full run **12/12 passed**, fake API: four languages, narrow/320px, privacy, saved-search/reset/retry and expired/unavailable comparison. |
| frontend | `pnpm exec playwright test e2e/candidate-keyboard.spec.ts --workers=1` | Prior separate run **2/2 passed**, desktop/phone keyboard submission, comparison navigation and focus. |
| repository | Both app formatters; final backend/frontend typecheck/lint; final schema generation and scope/whitespace checks | Passed; no schema changes. Unrelated backend formatter-only files restored to HEAD. No staging or HEAD change. |

The 14 fixture cases and eight real-API cases are three separate full browser commands, not a single 22-case run. This was targeted candidate acceptance, not an execution of every historical browser spec. Physical devices and live integrations were not tested.

## Database/browser coverage

Real PostgreSQL cases cover every one of 2,003 older active jobs with identical submillisecond timestamps, stable page ties, low-match retention, rematching decisions, private/manual access, mixed-source ambiguity and public recollection. Draft/settings recovery from a second signed-in client, saved-search/plan-choice isolation, moved interview revisions, paused/timezone rules, strict validation and enabled/shadow/legacy score preservation are exercised.

Sending regressions use fake senders and the existing no-AI material fallback. They check the legacy numeric threshold, current Autopilot floor at consideration and execution, expiry at approval, changed visibility for queued sends/alerts and interrupted/unknown submission protection. No real recipient was contacted.

The real browser harness binds a dedicated API to loopback port 4012 and uses `jobassistant_candidate_e2e`, not the ordinary dev DB. It registers only the real preparation queue consumer; AI, send/collection/notification/Autopilot consumers and live connectors are disabled. The separate Vite port 5175/proxy prevents reuse of the owner's dev server or a production API URL. Test accounts are removed after each case. After all cases, direct DB inspection found **zero AI usage rows, zero remaining accounts and zero applications**. The owned API helper was stopped.

## Measurement evidence and limits

[Offline evaluation](candidate-first-next-evaluation-2026-10-25.json): policy `candidate-assessment-1`, dictionary `candidate-signals-1`; 140 records remain **zero human reviewed**. Replay distribution: 125 insufficient, 12 possible, 7 good for the fixed candidate. This measures specification/consistency, not human relevance accuracy. Latest pure 1,000-vacancy observation: **431.6 ms new vacancy signals / 174.6 ms warm**, zero DB queries. Candidate signals had already been exercised; this is not a cold process or database.

[Real API benchmark](candidate-first-next-api-performance-2026-10-25.json): fixed generated dataset `candidate-generated-v1`, 1,000 rows. Actual Fastify handlers/authentication/PostgreSQL via inject; browser/network transport excluded. First catalogue request has uncached catalogue/signals; modules and PostgreSQL/OS are already running.

| Request | Local milliseconds | PostgreSQL statements |
| --- | ---: | ---: |
| First Explore feed | 2320.9 | 25 |
| Warm Explore feed | 42.4 | 6 |
| Warm filtered feed | 48.7 | 6 |
| First daily plan | 140.1 | 11 |
| Warm daily plan | 81.0 | 8 |

Statement counts use the PostgreSQL driver's debug callbacks, including authentication/session/transaction statements. Each feed retained all 1,000 eligible jobs and returned 20 on the measured page. AI calls and external HTTP attempts were zero. These are single local observations on a resource-constrained laptop, not a production SLO, throughput study or proof of large-scale index effectiveness.

[Migration audit](candidate-first-next-migrations-2026-10-25.json): actual copied baseline SQL/journal through 0015, then actual current migrations 0016–0018 with generated historical rows. This is not an audit of production data. Runtime regression tests establish the fail-closed treatment of mixed/unattributed owners that a backfill cannot safely disambiguate.

## Failed attempts and corrections

- Initial sandbox temp/loopback failures, one Uzbek Cyrillic-copy unit failure and fixture/browser response races were corrected at the earlier handoff and their full runs passed.
- Two new historical privacy regressions failed before the visibility/dedup fix; two sending assertions exposed the unenforced explicit floor before its fix. Final relevant tests and the complete backend check passed.
- A new pagination test requested 100 rows despite the existing maximum 50; the fixture was corrected and all 2,003 jobs were verified.
- The first full backend run had 261 passes/one older fake-AI fixture failure. Added current schema fields and represented the unknown-source hallucination inside the covered experience entry; preserved coverage validation and hallucination-removal assertions. Its targeted five tests passed, then full 263 passed.
- The migration harness initially passed a raw Date through a driver configured by Drizzle; ISO serialization fixed it. The benchmark initially used its email name inside the test password and correctly received 400; corrected the fixture. Both final scripts passed.
- Frontend lint found the dedicated Playwright config absent from TypeScript includes; included it and reran the complete frontend check/build successfully.
- Docker was not retried during the initial deferral. It was used only after the user's later instruction made database testing available. No initial failed command is counted as passing.

## Remaining limits and approval handoff

No known engineering blocker remains from these checks. Human relevance labeling/pilots remain deferred. Real iOS/Android Telegram behavior, live channel/service verification, operator/support ownership, legal/retention/data residency, production historical-data inspection and production-scale performance remain **unverified**. Initial mode stays `shadow`; enabled/legacy behavior was exercised only in isolated tests. Enabling a deployed rollout is a separate authorized release step; rollback uses configuration, not schema downgrade.

Reviewed baseline was `f5c6ff91b55b89723f3ce6bfe05c2645d3ff75ae`. User-approved delivery now includes backend commit `7525acb`, frontend commit `fb20173`, documentation and normal main merge. Configured remote is `https://github.com/ioa2205/job-platform.git`; feature batch `94db9d4` was verified remotely and merged through PR #1 as `2e460b5a9429a21504185a95b5edbb2a7996600e`, verified on remote main. Both Railway deployment contexts subsequently reported success for the implementation merge. This verifies the deployment platform result, not physical devices or live provider behavior. The follow-up changes only delivery bookkeeping. Existing passing tests are reused at the user’s request; no new test rerun is claimed. The Docker support build argument’s invented default was also removed to match the approved configuration behavior.

Task-owned output is limited to this verification record plus the evaluation, API-performance and migration JSON files linked above. Preserve pre-existing `frontend/e2e/jobs.spec.ts` (no textual diff), `standalone-preview/`, earlier output reviews and `prompts/candidate-first-next-implementation.md`. Do not stage all of output indiscriminately.

Approval and Git delivery are complete: feature batch pushed/verified and PR #1 merged/verified on main. Reuse passed checks; do not oververify. Main normally triggers Railway autodeploy; do not claim a live release solely from a Git merge. Manual service settings remain unchanged. The prior one-time shutdown was scheduled at the previous handoff; the resumed run had no active countdown and no new shutdown was requested.
