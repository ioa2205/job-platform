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

All local checks are complete. Production remains mode 0 until the authorized release. Do not infer successful production sleep from local tests.

## Release and remaining limits

Pending. Preserve the original rollback setting and record exact commit/deployment IDs, observed service states and the first cold request before marking activation complete. Observe sleep through control-plane status without sending health probes during the quiet window. If live wake fails, restore mode 0 and leave a precise resume point.

Physical Telegram devices and real customer writes are not exercised by this automated recovery verification. Local tests use synthetic accounts, a disposable database and `AI_PROVIDER=none`. Production checks must stay read-only and must not retain cookies, credentials or customer data. GitHub Actions previously reported startup failures with no jobs run; that is not a CI pass.
