# Serverless cold wake and idle Telegram transport — 1 November 2026

## Reason for this follow-up

The owner reported backend/Postgres still showing Online. At the start of this follow-up, production deliberately used `WORKER_IDLE_MINUTES=0`: the previous mode-1 release let Postgres sleep, but its first cold public request returned HTTP 500 / connection ETIMEDOUT. Restoring continuous workers protected existing features; it also kept the database active. The earlier release and rollback remain documented in [the original record](serverless-idle-verification-2026-10-28.md).

Read-only Railway settings showed Serverless enabled, no static outbound gateways and no legacy static egress. Historical flow logs for the earlier idle deployment showed TCP/443 packets continuing to Telegram during the quiet window. Resolving `api.telegram.org` inside that backend matched the destination, and installed grammY 1.46.0 uses cached Node HTTP/HTTPS agents with `keepAlive: true`. The sanitized [network receipt](serverless-wake-network-2026-11-01.json) retains packet counts/times, without user/source IPs or credentials. A single `/proc/net/tcp` snapshot that only showed the listening port had not ruled out intermittent traffic.

## Change

- In optional idle mode, both Telegram bot commands and the separate notification sender use agents without persistent connection reuse. Active API calls finish normally. Mode 0 retains the SDK's existing connection reuse, bot behavior and continuous workers.
- An on-demand, single-flight `SELECT 1` probe runs before idle-mode API authentication/handlers, readiness checks and valid Telegram webhooks. It uses a private disposable connection, a four-second retry window and one-second per-attempt timeout. Success is cached for four seconds; there is no background polling. Liveness and CORS preflight remain independent of the database.
- Only transient connection/startup errors are retried. Business handlers, migrations and sending actions are never replayed. Exhausted readiness returns HTTP 503 / `database_waking` / `Retry-After: 1` before a handler runs. Saved session cookies are retained.
- Migrations perform the same harmless connection check before migration writes, including when rolling the setting back to 0 with an already-sleeping database.
- Public landing jobs retry that explicit wake response once after one second. Other errors retain the existing no-retry policy. Saved-session reads already use the application's bounded query retry and treat only HTTP 401 as signed out.

There are no dependencies, SQL migrations, AI calls or layout changes. Catalogue retention, matching/planning, application safeguards, stored CVs and other profile features are unchanged. Work and freshness still pause while idle; this is the reversible cost/freshness tradeoff documented in the backend README.

## Actual validation and corrections

Focused readiness/API/activity tests passed 11 tests across three files before the final retry-window change. Telegram's first socket test incorrectly assumed the HTTP `Connection` header must change; actual socket closure is the relevant behavior. After correcting that assertion, both original bot transport tests passed. The final suite also exercises the notification sender.

The initial real stopped-Postgres run failed: all three concurrent requests returned 503 after 1,605 ms. Recovery was changed from three short attempts to a bounded four-second window. A subsequent run also returned 503 and its observer got ECONNREFUSED; the harness used Docker's dynamically assigned port, which was not guaranteed across container restarts. Those failed runs do not establish a reliable PostgreSQL startup duration. The final harness reserves a fixed loopback port and verifies it after restart. No production or ordinary development database was stopped.

The corrected stopped-database smoke **passed**: cold saved-session/public-job/write responses were **200 / 200 / 201 in 2,733 ms**, the saved session still identified the same synthetic account, exactly one intended user write existed, and AI usage remained zero. No read retry was needed in that final run. The mode-0 migration process also succeeded after another real database stop/start. Its disposable app/container were removed. The [machine-readable receipt](serverless-wake-runtime-2026-11-01.json) records the results. Separate API regressions cover exhausted readiness, unchanged cookies, no pre-handler write and explicit one-time resubmission.

The first full backend check stopped at lint because the notification refactor left a value import used only as a type; that import was corrected. No tests ran in that stopped check. The final check below supersedes it.

The initial concurrent frontend test run did not start its Vitest fork within 60 seconds (zero tests ran); the focused rerun alone passed both retry-policy tests. This was a runner failure, not a passing test run.

Final required backend `pnpm check` **passed: typecheck, lint, 336 tests / 41 files, 364.55 seconds**. This includes the final bounded-window tests, actual HTTP socket tests for both Telegram senders in idle/normal modes, API session/write guards and all existing backend regressions. `pnpm format` and the final backend production build also passed. The separate stopped-database runtime test above passed with `AI_PROVIDER=none`.

Final frontend `pnpm check --maxWorkers=1` **passed: typecheck, lint, 134 tests / 22 files, 122.93 seconds**. Frontend production build and changed-file Prettier check passed. Backend formatting was run before the check, and final README/receipt formatting also passed. The unrelated Jobs browser file retains SHA-256 `AB828A9FF3A2E6DF4FBA754D87AD41A752763B279D38343FCC208C67330D9F89` and is excluded from this release, along with the owner's existing untracked work.

All local checks are complete. The authorized release below enabled mode 1, and actual production sleep/cold wake were verified separately.

## Release and remaining limits

Commit `add768fa9314d683b96245685fd167c2b7d1ca2e` was pushed to `codex/serverless-wake-recovery` and merged through [PR #10](https://github.com/ioa2205/job-platform/pull/10) as **`8a6ae6e6dd64ebc16ba80319a293f8ed0c859c4d` at 15:25:01 UTC / 20:25:01 Asia/Tashkent**. The exact PR head and clean mergeability were checked; the recovery commit is verified on remote main. The merged backend/frontend source is identical to the checked feature head.

Only backend `WORKER_IDLE_MINUTES=1` was staged with `--skip-deploys` before merge, so the old rollback image continued using mode 0 until replaced by the new image. Roles remain `api,worker,bot`, `AUTO_MIGRATE=false`, and credentials, Serverless flags, database settings and volumes are preserved. Both automatic deployments succeeded:

- Backend `e256f0cb-653a-4099-8f9f-a968ebd2c565`.
- Frontend `39401654-1408-42b2-9f9d-9240d4757489`.

At **15:26:40 UTC**, filtered backend startup logs confirmed `idleMinutes: 1` and the existing Telegram webhook registration. The warm read-only release check at **15:27:30 UTC** passed: public jobs **200 / six jobs / 1,226 ms** with API `Server-Timing` 278.8 ms, readiness 200, frontend 200, private profile 401 anonymously. No production sign-in, user write or live AI action was performed.

The quiet window started after that last application probe. Observation used Railway control-plane status only; no health or frontend requests were sent during the wait. At **15:36:26 UTC**, Postgres and frontend were sleeping while backend was still online. At **15:38:07 UTC / 20:38:07 Asia/Tashkent**, **all three services reported `SLEEPING`**, about 10 minutes 37 seconds after the last probe completed. This is an observed detection time, not a promised fixed sleep delay.

The first cold visit completed at **15:38:36 UTC**: public jobs returned **200 / six jobs / 5,342 ms**, with API `Server-Timing` 1,673.0 ms. It succeeded on the first attempt, without using the new read retry. Subsequent readiness/frontend reads returned 200 and private profile 401 anonymously. At **15:39:56 UTC**, all three services were online again, as expected after the visit. No further application probes are needed. [The production receipt](serverless-wake-production-2026-11-01.json) retains safe service state/response summaries and the confirmed setting; **mode 1 remains active**.

No implementation blocker remains. A first visit is slower because sleeping services must start; this observed 5.3-second cold request is one production sample, not a performance guarantee. `WORKER_IDLE_MINUTES=0` plus redeploy restores continuous operation, with cold migration recovery tested above. Source code was not changed after the passing full checks; final follow-up changes record verification and delivery only.

GitHub Actions runs **41321050191**, **41321044258** (feature/PR) and **41321112519** (merged main) all reported `startup_failure`, each with **zero jobs** verified through the jobs API. No branch-protection bypass or CI-success claim was used; the normal exact-head merge succeeded. Local required checks above are the passing test evidence.

Physical Telegram devices, authenticated production sessions and real customer writes are not exercised by this automated recovery verification. Local tests use synthetic accounts, a disposable database and `AI_PROVIDER=none`. Production checks stay read-only and retain no cookies, credentials or customer data. Stored volumes remain billable separately from sleeping compute; visitor-driven operation still delays scheduled work and job freshness while dormant.
