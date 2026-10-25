# Candidate First + Next engineering policy

Policy: `candidate-assessment-1`. Dictionary: `candidate-signals-1`. These are versioned engineering rules, not calibrated hiring predictions. Human relevance labeling remains deferred.

`assessment.ts` produces eligibility, professional fit, evidence confidence, application readiness, supporting facts, uncertainties and an internal ordering value. Missing competencies mean **not shown**, not inability. A matching title alone remains preliminary. Strong fit needs at least two substantive confirmed competency/activity signals and no unshown listed competencies; soft skills and employment conditions cannot provide that support. Conditions do not inflate professional fit. Suggested facts contribute only small tentative discovery signals and never support application claims.

Unclassified skill labels cannot establish professional competence by themselves. General office tools receive small discovery weight and cannot establish a strong fit for an unrelated occupation without role/activity evidence. Required experience or language proficiency that remains unresolved reduces professional evidence confidence and application readiness; missing salary or city does not erase professional support. Unknown mandatory conditions require clarification before automation while remaining discoverable. An additional Autopilot salary floor is a separate send-only constraint; it never rewrites discovery preferences, weakens a stronger hard floor or confirms ambiguous legacy rules.

Known comparable signals supply alignment; an empty comparison has null alignment. Salary, location, schedule and remote permission are evaluated separately. Exact currency, period and gross/net basis are required for decisive salary exclusions. Open-ended “from” offers cannot fail a hard floor merely because their starting amount is low. A remote label does not prove eligibility from Uzbekistan. Existing preferences with no explicit `hardRules` remain ambiguous for automation; the candidate can confirm soft preferences or mark individual conditions mandatory. Existing free-text exclusions require clarification or explicit confirmation as literal phrases. Literal rules are labeled as such and can match even negated text. The separate no-night-shifts rule handles conservative negation; complex wording needs clarification.

## Dictionaries and counterexamples

- Existing `lib/roles.ts` preserves unmatched specialty/seniority words while canonicalizing aliases in Uzbek Latin/Cyrillic, Russian and English: Accountant / Buxgalter / Бухгалтер / Ҳисобчи; Frontend developer / Frontend dasturchi / Фронтенд разработчик.
- `lib/skills.ts` supplies equivalent skills, including JS/JavaScript and 1C/1С. C++, C#, .NET, Java and JavaScript stay distinct. An extracted skill contradicted by a negated clause cannot become positive evidence without a separate positive assertion.
- `matching/signals.ts` documents role families separately from equivalence. Software roles, finance-related work and customer support can supply exploration signals; related roles never prove a missing skill. A broad “manager” cannot link sales, office, project and product work by itself.
- The activity table covers accounting, reporting, web interfaces, APIs, customer service, sales, analysis and recruiting. Unknown titles can be found through duties, projects and experience. “Build user interfaces”, “разработка интерфейсов” and “veb/веб interfeys” are tested equivalents. Reporting experience can justify exploration across occupations without proving every required tool.
- Negative cases include Sales manager versus Office manager, Java versus JavaScript, C++ versus C#, SQL versus NoSQL, negated requirements, and soft skills without professional evidence.

The dictionary is deliberately finite. Lack of a dictionary entry never removes an otherwise eligible vacancy: Explore pages cover all visible eligible active jobs, including low internal ranks. Main shortlist ordering reserves preliminary opportunities with role/activity/tentative evidence. Saves, skips and applications survive rematching. Modest feedback changes ordering, never catalogue existence.

## Persistence, privacy and cost

Assessments store policy/dictionary versions and hashes of candidate/vacancy inputs. Candidate signal caches are account scoped. Vacancy signals are cached by relevant content and dictionary version. Profile/preference/feedback and catalogue signatures trigger deterministic rematching; batched upserts preserve decisions. Exact PostgreSQL timestamp cursors retain submillisecond pagination boundaries. Search has its own indexed document rather than changing the deduplication document.

Manual listings are scoped by account before deduplication. Private vacancy ownership and legacy source visibility are checked on feed, details, decisions, background matching, bot access, alerts and queued sends. A public source cannot expose a historical private contribution. Multi-owner or unattributed manual records are hidden pending source audit; fresh public collection stays separate. Data and decisions are retained. Manual source URLs are omitted from shared source links. Generated migration/DB regressions verify this policy; no audit of actual production data is claimed.

Matching, rematching, explanations, filtering, comparison, saved searches, planning and evaluation add **zero AI calls**. CV reading, vacancy extraction and application generation keep their existing explicit workflows and budgets. Reading Jobs/Today or completing minimal setup does not start paid preparation, mailbox connection or increased autonomy.

## Rollout and rollback

`CANDIDATE_ASSESSMENT_MODE` defaults to `shadow`:

| Mode      | Behavior                                                                                                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shadow`  | Compute/store assessments; retain legacy visible assessment and sending decisions.                                                                                                 |
| `enabled` | Use assessment eligibility/ranking/explanations for discovery and shared consumers. Keep legacy numerical alert/Autopilot thresholds and add conservative readiness/expiry checks. |
| `legacy`  | Roll back assessment display/selection. Existing score semantics remain; new schema and saved account data are retained.                                                           |

Never copy a new rank into the legacy score or reinterpret its thresholds. Switching modes requires consistent configuration on API/worker/bot processes and rematching; process restart invalidates in-memory signatures. PostgreSQL/isolation/pagination/sending and real API journey checks now pass locally. Default remains `shadow` pending batch review and an authorized release. Private-source access checks apply in every mode. Do not use a schema downgrade as rollback.

Migrations 0016–0018 were applied to isolated test databases and verified by an actual upgrade from 0015 with generated legacy records. The user lifted the earlier Docker deferral on resuming. Production migration/data inspection and deployed rollout are not authorized or claimed verified.

## Reproducible checks

- `pnpm test:offline`: matching/planning specification tests, baseline pure regressions and database-free HTTP schema/auth boundaries. Provider imports in pure assessment/planning tests fail; direct matching/planning AI imports are guarded.
- `pnpm eval:matching ../output/candidate-first-next-evaluation-2026-10-25.json`: 240 seeded variations, all 140 unreviewed source records (144 extracted vacancies), deterministic replay and a fixed 1,000-job cold/warm pure benchmark. Network access throws. This measures consistency, not human relevance or production performance.
- `pnpm test:cv`: existing database-free material/PDF regressions with fake providers.
- `pnpm check`: required before commit; includes PostgreSQL migrations and isolated DB/API suites `test/discovery-api.test.ts` and `test/discovery-sending.test.ts`. Final full run passed 263 tests.
- `src/scripts/audit-candidate-migrations.ts` verifies the actual upgrade in a disposable generated-data DB. `measure-candidate-api.ts` measures actual handlers/auth/PostgreSQL on 1,000 generated rows. Both are local/test guarded; see backend README for environment setup.
- Frontend `pnpm check --maxWorkers=1`, `pnpm build` and the two fixture browser specs pass. The dedicated `pnpm exec playwright test --config playwright.candidate.config.ts --workers=1` passed eight real API/browser cases using the local generated-data harness. Physical devices/live services remain unverified.

On this Windows sandbox, long Vitest runs need persistent task-local `TEMP` and `TMP` directories (`tmp/candidate-first-next/` is ignored). Browser tests need local loopback/browser access. See the tracker and [verification record](../../output/candidate-first-next-verification-2026-10-25.md) for executed results, failures fixed, limitations and the exact next steps.
