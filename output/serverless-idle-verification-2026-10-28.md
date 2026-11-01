# Visitor-driven Serverless mode — verification and resume point

Date: **28 October 2026**, Asia/Tashkent. Branch: `codex/serverless-idle`; base release `e82f2dc9534486b1906cd9f445481a9d00d400d0`.

## Release verification — 1 November 2026

The owner approved updating main and enabling the reversible cost mode on **1 November 2026**, conditional on the checks. Docker/PostgreSQL is now available and local verification is complete. The approved release is in progress; no new approval is required for this batch.

- Real API/PostgreSQL targets: **7 tests / 2 files passed**, **111.06 s**, covering the activity boundary and public-job projection.
- [Real local runtime receipt](serverless-idle-runtime-2026-11-01.json): the compiled backend stayed dormant at boot and after anonymous job reads; a signed-in request resumed workers; after **87,169 ms** without further HTTP pings there were **zero application/queue DB connections**, and a due job remained stored. Another signed-in request completed that job, and the profile PDF still downloaded. Setting `WORKER_IDLE_MINUTES=0` restored workers without a signed-in visit. **Zero AI usage rows**, no external sources, and the disposable DB/processes were cleaned up.
- The initial source-loader smoke harness hit its 20-second boot wait and failed. The compiled-server harness with a bounded 60-second boot wait passed. The failed attempt was cleaned up and is not counted as a pass.
- Required **`pnpm check` passed: 324 tests / 38 files, 247.55 s test duration**, including full typecheck and lint. Backend production build and `pnpm format` completed. A subsequent complete Prettier check identified two existing formatting violations (`GOOGLE_OAUTH_SETUP.md`, `src/ai/index.ts`); those two formatting-only fixes are included, and the final full **Prettier check passed**. The AI source AST (excluding positions/trivia/source-file text) matches its pre-format backup exactly. Tests/build were not needlessly repeated for that formatting-only change.
- The local resume test reused the same saved session cookie; no second login was performed. Returning signed-in users resume workers through a successful authenticated request, including session/profile reads. Expired sessions still require normal authentication.
- Railway control-plane read confirmed backend/Postgres `SUCCESS`, frontend `SLEEPING`, all three with Serverless enabled. Backend roles are `api,worker,bot`, with webhook/bot/secret configured and no idle override yet. No secret values were logged. Previous main GitHub Actions runs reported `startup_failure` with zero jobs; this existing CI limitation is separate from local check results.
- No frontend behavior, dependency, schema, provider, matching/planning or application-material/sending-rule changes. Scheduling intentionally pauses while dormant. Live activation and actual sleep/wake evidence will be recorded after the merge.

## Historical status — 28 October 2026

At the end of the original implementation turn this was **local only and blocked on database checks**; no commit, push, deployment or activation had happened. The following original checks/limits are retained as history. The release verification above supersedes the old resume checklist.

## Behavior

- Opt-in `WORKER_IDLE_MINUTES=1`; default `0` retains existing behavior. Requires API/workers in one process and webhook delivery for an enabled Telegram bot.
- Workers do not start at boot in idle mode. Successful authenticated API responses and accepted Telegram webhooks activate them asynchronously; response handling never waits for worker startup or draining.
- Anonymous/public landing jobs, health/metrics, rejected requests and unknown routes do not activate collection or AI. Passive requests allow producer-only cleanup without extending an active background window.
- One minute after the last qualifying response, all application consumers stop fetching; active handlers finish before queue scheduler/pool closure. Future/child jobs stay durable in PostgreSQL. Sends already underway finish before closing; later producers wait and reconnect.
- The application DB pool releases unused sockets after five seconds. New requests reconnect lazily. No process exits or artificial keep-awake pings are introduced.
- Resume checks due sources and pending catalogues with existing singleton/backoff behavior. Matching/planning, incomplete-job preservation, application/CV generation and sending rules remain unchanged. No new dependency or SQL migration.
- The separate Railway sleep delay is documented as approximately 5–10 minutes without outbound traffic, after active work and cleanup finish. This is not an exact total sleep guarantee. See [Railway Serverless](https://docs.railway.com/deployments/serverless).

## Original checks — 28 October 2026

- Final offline regression suite: **100 tests / 12 files passed**, **50.25 s**. Includes seven lifecycle tests, three worker suspension/drain/startup tests, two idle configuration tests and three queue recovery/concurrent producer tests, plus existing offline regressions. All use no paid AI or live collection.
- Earlier focused offline run: **11 tests / 3 files passed**, **16.21 s**. Earlier broad offline run: **98 tests / 12 files passed**, **33.68 s**, before the final passive-cleanup cases were added.
- Final **`pnpm typecheck`, `pnpm lint` and `pnpm build` all passed** after the final runtime changes. `git diff --check` passed. There is no frontend content diff.
- Database/API target attempted through the normal Vitest configuration twice: setup failed at the migration subprocess; **no database test result is claimed**. A direct unrestricted TCP check confirmed **ECONNREFUSED** at local port 5433. The restricted TCP check reported EACCES and was not treated as evidence of a DB failure.
- `docker ps` failed because the `dockerDesktopLinuxEngine` named pipe is unavailable. Docker Desktop was not launched. No production database was used as a substitute.
- Initial restricted offline run: eight tests passed, one worker suite could not load a Vitest temporary module (ENOENT). The unrestricted offline reruns passed; this was a runner restriction, not an application-test pass.
- Initial lint found a forbidden inline import type in a new test. It was replaced with a static type import; the final full lint passed.
- Full backend `pnpm check`, real PostgreSQL idle/resume/durable-job verification and production sleep/wake measurement are **not passed**. Frontend checks were not repeated because no frontend content was changed.

## Tradeoffs and deployment limits

Collection and unattended tasks pause while dormant. Already queued applications may send late after resume; missed recurring reminder/digest windows are not guaranteed to replay. Anonymous visitors read stored jobs, which may age out of the seven-day showcase until signed-in activity restarts collection. The database/volumes remain separate costs. External probes, crawlers, Telegram messages and other incoming/outbound traffic can keep services awake. No fixed monthly saving or exact cold-start duration is claimed.

## Original resume checklist — superseded by 1 November verification

1. Start the existing local Docker/PostgreSQL service; use the isolated `jobassistant_test` DB, not production.
2. Run `pnpm exec vitest run test/serverless-api.test.ts test/public-jobs.test.ts` from `backend/`. Verify the three new real-API activity-boundary cases and public endpoint regressions; repair any failures.
3. In a disposable local database, verify a real one-minute idle cycle: no workers at boot or after anonymous public reads; signed-in activity resumes work; idle consumers drain and connections disappear; queued work survives and completes after another signed-in request. Disable AI/bot/external sources for this check. Physical Railway sleep cannot be proven locally.
4. Complete required backend `pnpm check` and `pnpm format`; preserve unrelated formatting/files. Update this record and the tracker with actual outcomes.
5. Obtain release approval for the reviewed batch, then commit/push/merge and activate `WORKER_IDLE_MINUTES=1` on Railway with Serverless enabled and a new deployment. Preserve current secrets, webhook, roles, volumes and other settings.
6. Observe Railway state/metrics without repeatedly pinging the service; confirm one later signed-in wake. Record actual cold-start/background resume results and limitations. Rollback: `WORKER_IDLE_MINUTES=0`, redeploy.

Unrelated working files remain untouched, including the existing stat-only `frontend/e2e/jobs.spec.ts` change and previous untracked logs/reviews/previews/prompts/standalone preview. No user applications were closed and no laptop shutdown was scheduled for this task.
