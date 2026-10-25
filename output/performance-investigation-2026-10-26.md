# Slowness investigation — 26 October 2026

The language synchronization/layout fix was first committed and pushed as `1bea29f6885d0e751013256478816c03390fe5f7`, as requested. This follow-up isolates the deeper backend investigation. Unrelated Jobs-test content, strategy review, implementation prompt and standalone preview are preserved. This record describes measured results; Git/PR/deployment history records the later delivery.

## Findings and practical limits

There is a demonstrated code bottleneck: `assessCandidate` previously called `signals` repeatedly for every confirmed fact, tentative CV and relevant posting paragraph on each vacancy, even when those inputs were unchanged. The existing top-level signal caches did not cover those operations. A CPU profile of generated workloads was dominated by normalization/transliteration. `matchUser` ran each 250-row scoring batch synchronously; production is documented as running API, workers and bot in one process, so that batch can delay unrelated requests on the same event loop.

The real-handler/PostgreSQL reproduction below confirms a long feed request and a 33-second timer pause with only generated local data and no provider/network calls. This establishes an actionable code cause of server-side pauses. It does **not** establish that every earlier production request was delayed by this exact batch; that correlation needs production logs and resource metrics.

Production evidence is intermittent, not uniformly slow:

- Initial signed-out samples: frontend HTML 0.595/0.684 s; proxied API configuration 7.186/15.646 s; proxied readiness 15.673/16.018 s. Direct backend configuration took 6.648/15.875 s and direct liveness 15.287/15.580 s. Liveness has no database query, so route-specific feed SQL or the frontend proxy alone cannot explain all those samples. DNS/TCP connection times were below 0.33 s.
- A later eight-cycle, low-rate run measured backend liveness at 0.506–0.741 s, frontend health at 0.465–0.718 s, and GitHub's control endpoint at 0.319–0.363 s. All returned 200. An additional Cloudflare control returned in 0.492 s. These samples show the internet connection can deliver prompt responses; they are not an alternate-ISP test.
- One laptop snapshot after local tests stopped showed 7.78 GB RAM, 0.72 GB available and 55% CPU. PowerShell/WMI diagnostics contributed CPU to that snapshot. Memory pressure can affect this laptop, but it does not identify why a phone was also slow or prove it caused the earlier backend delays.
- Railway CLI returned `Unauthorized`; the dashboard opened a login/404 state, and no local metrics token was configured. No credentials were extracted or authentication bypassed. Production CPU, memory, HTTP logs, serverless configuration and worker timing therefore remain unavailable. No service size, region, credentials or production settings were changed speculatively.

[Raw before/after reports, assessment hashes, public timings and snapshot](performance-investigation-2026-10-26.json).

## Fix and measured effect

Derived fact/tentative/posting signals now reuse the existing bounded caches, keyed by the complete candidate or vacancy content version and account identity. Edits invalidate naturally; the existing candidate invalidation clears all of its derived entries. The scoring loop yields between vacancies after about 20 ms of work. A single expensive vacancy or host scheduling may exceed that cooperative budget. No assessment, salary threshold, evidence claim, uncertainty, eligibility or sending rule changes; incomplete promising jobs remain available. No AI call, dependency, schema migration or provider integration was added.

| Guarded local API workload                                     |      Before |      After |
| -------------------------------------------------------------- | ----------: | ---------: |
| First feed, 250 jobs / 18 confirmed facts / 30 tentative facts | 33,702.5 ms | 1,816.6 ms |
| Warm feed                                                      |     67.3 ms |    61.7 ms |
| Longest gap of a 20 ms timer during the cold read              | 33,189.8 ms |   181.3 ms |
| Cold/warm database statements                                  |      16 / 6 |     16 / 6 |
| Jobs retained                                                  |         250 |        250 |
| AI / external HTTP calls                                       |       0 / 0 |      0 / 0 |

Cold request duration decreased **94.61%**; the largest timer gap decreased **99.45%**. These are Fastify-inject measurements with real authentication and isolated PostgreSQL on this laptop, excluding internet transport. They are not production benchmarks or latency promises.

The separate pure CPU measurement used the same generated profiles, 250 extracted-post variations per case, fixed date and V8 profiling flags before/after. Confirmed-profile cold/warm times changed from 18,868.5/11,186.1 ms to 5,052.0/43.3 ms; the profile with unreviewed CV facts changed from 28,684.4/27,048.9 ms to 5,146.8/492.9 ms. Both complete assessment arrays have identical SHA-256 hashes before/after. This pure script intentionally calls the assessor synchronously; the cooperative scheduling is in the actual catalogue service and is measured in the API run.

`Server-Timing: app;dur=…` now exposes only Fastify request-to-`onSend` duration. It includes authentication/handler work after dispatch, excludes transport and pre-dispatch queueing, and adds no query or external telemetry. It helps future diagnostics but cannot alone distinguish all event-loop, proxy and hosting delays.

## Actual checks and corrected attempts

- The pre-fix warm-assessment regression failed: `signals` was called 14 times rather than the eight from the initial assessment. After the cache change, all four focused cache/invalidation tests passed.
- The final full backend `pnpm check` passed typecheck, lint and **278 tests / 29 files** (276.75 s), including the timing header and existing authentication, CV, matching, planning and sending guards. The backend production build also passed.
- The offline evaluation passed 240 specification variations and replayed 140 unreviewed source records / 144 extracted vacancies for consistency. AI/network attempts: zero. Human relevance review remains deferred; no accuracy claim is made from those labels.
- Before/after measurement scripts passed, with identical full assessment output hashes in both pure cases and all 250 jobs retained in both API reads. Raw CPU profiles and scratch logs remain ignored.
- The initial API diagnostic used a generated password containing the account's local email name and was correctly rejected by the existing password policy. The fixture password was corrected; no production policy changed. A first coarse liveness probe happened before the CPU phase and did not capture the pause, so a continuous timer was added for the final comparable before/after runs. Failed/unmeasured attempts are not counted as passes.
- The language batch already passed frontend typecheck/lint, 130 tests, four focused desktop/phone browser cases and the production build, plus the then-current backend check of 273 tests. Frontend source is unchanged by this backend follow-up. The complete historical browser suite, authenticated production profile/job flow, physical Telegram devices and alternate ISP/mobile connection were not tested here.

Reproduce pure CPU measurements from `backend/` with `node --import tsx --cpu-prof --cpu-prof-dir=../tmp/candidate-first-next src/scripts/measure-matching-cpu.ts <output.json>`. For the API measurement, set `NODE_ENV=test`, `AI_PROVIDER=none`, `AI_BUDGET_ENFORCED=false`, `DATABASE_URL=postgres://jobassistant:jobassistant@localhost:5433/jobassistant_candidate_benchmark`, clear Telegram token/webhook variables and run `pnpm exec tsx src/scripts/measure-api-responsiveness.ts <output.json>`. The shared fixture guard refuses other hosts, database names or production mode. These scripts use generated disposable data.

## Remaining operational resume point

With the owner signed into Railway, inspect backend HTTP logs around **25 October 2026 19:29–19:33 UTC** (26 October 00:29–00:33 Asia/Tashkent), including direct-liveness request ID `EWXgSYCISySRdvoVm3z_FQ` from the later 19:32:38 UTC sample. Correlate slow requests with deployment/restart times, CPU and memory limits, collection/extraction/rematching activity and event-loop delay. The later healthy control run is stored at **19:59:41–20:00:15 UTC**. Check serverless configuration and routing only from actual settings/log evidence; do not assume cold starts from one slow request. Railway's [logs](https://docs.railway.com/observability/logs), [metrics](https://docs.railway.com/observability/metrics) and [slow-application guidance](https://docs.railway.com/deployments/troubleshooting/slow-deployments) describe those diagnostic surfaces.

Safe independent code work and local verification are complete; the final full backend check and both app builds passed. The owner authorized commit/push, merge after working checks, graceful app closure and shutdown five minutes after finishing. Shutdown is scheduled only at the final handoff, not while work or deployment checks remain.
