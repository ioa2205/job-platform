# Nonblocking Jobs and prompt new-job updates

Owner-approved plan, 26 October 2026. The owner explicitly requested implementation immediately after planning, followed by local validation, commit/push and merge to main if effective. No additional per-feature approval is needed. Preserve unrelated work and the supplied log export. No new shutdown request applies to this resumed task.

## Evidence and regression

The supplied `logs.1792988221368.json` contains completed feed requests of 94.5, 32.7 and 5.0 seconds that finish within about 85 ms of one another; two earlier feed requests lack completion entries. Other routes return in milliseconds. All records identify the backend deployment from PR #4, so the previous optimization is present.

Commit `7525acb` (25 October) introduced `await ensureCatalogue()` on feed reads and extended rematching from the recent window to all active visible vacancies. Its process-local signature includes global vacancy count/last-seen timestamps. Startup and catalogue touches can therefore cause a full rematch before existing jobs are returned. The prior optimization reduced repeated text work and event-loop stalls but retained this blocking architecture. Production CPU/RAM and per-query cost remain unmeasured; do not invent a hosting diagnosis.

Remote main was verified at `bf511be0924cf30a90e93066e03aba2a5cbbe77b`, including both prior fixes `1bea29f` and `669e855`; PR #4 is merged.

## Implementation decisions

1. **Read stored results immediately.** Feed, plan and other discovery reads must never await a full catalogue scan. A brand-new account with no matches may score a bounded recent first page, then browse while the rest is processed. Preserve older-job coverage, uncertain jobs, private-source ownership and saved/applied/skipped decisions.
2. **Durable refresh coordination.** Add per-account PostgreSQL freshness/status and renewable leases, content-versioned by candidate inputs, assessment policy/mode and relevant configuration. Persist completion across process restarts; guard concurrent workers, changed inputs during work, errors and expired leases. Queue full refreshes through the existing worker and recover durable queued requests. Do not put global last-seen timestamps into the candidate version.
3. **Incremental new jobs.** Retain the existing collected-listing → match-vacancy path. New or rechecked jobs must not force a full refresh of every candidate on the next GET. Profile/setup changes request background rematching and invalidate profile-derived caches promptly. Do not add AI calls, new services or speculative hosting changes.
4. **Visible, lightweight updates.** Add private refresh-status/retry API operations and a match revision. Jobs shows calm four-language update/error feedback while retaining real cards and URL filters. Poll lightweight status while visible/online, limit rapid pending polling, and refetch feed/Today only when results change. Keep D09 styling and the language fix.
5. **Validate actual behavior.** Add database/API regressions for existing jobs during held work, bounded first-page seeding, restart persistence, worker races/failures/recovery, profile edits during a refresh, incremental new jobs, permissions and complete >2,000-job coverage. Run focused desktop/phone acceptance, relevant unit/type/lint/build checks, the required full backend check and deterministic no-AI evaluation. Measure first-page, refresh and restart timings separately with generated data; never call a pending/aborted check a pass.
6. **Deliver safely.** Generate and inspect the additive migration/API types; update this checklist, PROGRESS.md, PLAN.md and app documentation with actual results and limits. Stage only task files, commit/push, create and attach a PR, merge normally after passing checks, verify remote main and automatic deployment. Record any operational diagnostics still blocked by unavailable access.

## Execution checklist

- [x] Inspect repository instructions, unrelated changes, log evidence, history and remote merge ancestry.
- [x] Write this approved plan before production edits.
- [x] Implement and verify durable background coordination, bounded seeding and read integration with actual PostgreSQL.
- [x] Preserve incremental ingestion and add status/retry plus browser refresh behavior; four fake-API desktop/phone cases passed.
- [x] Generate/inspect migration 0019 and API types; snapshot has one new table and the match revision index.
- [x] Run database-free checks: 87 backend offline tests, 132 frontend tests/types/lint/build, zero-AI evaluation. See the verification record for final backend static/build results.
- [x] Author database regressions, adapt discovery acceptance to asynchronous completion and prepare separate first-page/background/process-restart measurement scripts.
- [x] Update implementation docs and record actual checks, failed attempts, limits and a precise Docker resume point.
- [x] Apply/check migration 0019 and run focused PostgreSQL/API regressions: all 20 catalogue-refresh/discovery tests passed (2 files, 123.15 s), including lease fencing/recovery and >2,000-job coverage. Disposable pre-0016 upgrade/repeat audit passed through all 20 migrations, preserving saved decisions and existing records. Fixed the initial PostgreSQL `concat_ws` parameter-type error before the passing rerun.
- [x] Run required full backend check: 290 tests / 31 files plus types/lint passed; final build passed. All eight real-API/PostgreSQL four-language desktop/phone cases passed across the full run (7) and targeted budget-save synchronization rerun (1).
- [x] Record final first-page, background/concurrent API and fresh-process restart measurements after the clock-skew correction. Generated 1,000-job API: first page 343.7 ms, background refresh 6,130.0 ms, warm read 97.8 ms, filtered read 114.4 ms; fresh-process read 221.4 ms, all 1,000 matches retained and ready. The separate 250-job/48-fact workload returned first page in 769.3 ms, full refresh 3,515.7 ms and warm feed 146.5 ms; concurrent background liveness dispatched after 1.3 ms scheduling delay and handled in 2.4 ms. AI/external HTTP calls zero. These local Fastify-inject timings exclude browser/internet and are not production guarantees.
- [x] Commit/push and merge normally via [PR #5](https://github.com/ioa2205/job-platform/pull/5): backend `dac583e`, frontend `1719179`, verification/docs `b3761c2`; merge `bbe44df05fb648804e6bc3554050eb38e35e4791`. Fetched remote main and verified all three new commits plus prior language/CPU fixes are ancestors.
- [x] Verify automatic backend/frontend deployments and live health. Railway backend `ddac842b-e683-4f10-b274-f36663b2971e` and frontend `787bedc1-23a0-4281-b934-183a27e9de93` both succeeded. Frontend/direct/proxied readiness returned 200; the deployed private refresh route returned the expected anonymous 401. Root documentation receipt records exact evidence and limits without redeploying app code.

Complete: implementation, local checks, Git merge, remote ancestry and both automatic deployments are verified. No engineering blocker remains. [Verification record](output/nonblocking-feed-verification-2026-10-26.md) and [production receipt](output/nonblocking-feed-production-2026-10-26.json) preserve actual results, corrected failures and limits. Authenticated production Jobs timing, resource attribution, human relevance review and physical Telegram checks remain unmeasured/deferred. The owned API helper is stopped; unrelated work is preserved and no new shutdown is scheduled.
