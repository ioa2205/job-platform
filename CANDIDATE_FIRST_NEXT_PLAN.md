# Candidate improvements: First + Next

Date: 25 October 2026. Status: all 18 engineering checkpoints implemented and feasible automated acceptance completed; actual progress and evidence are in the tracker.

Implementation handoff: the user later returned with Docker available and requested continued building, lifting the earlier database deferral. PostgreSQL/API tests, actual migration upgrade, all four-language desktop/phone real API journeys, query measurements and required local checks have passed; see `CANDIDATE_FIRST_NEXT_TRACKER.md` and `output/candidate-first-next-verification-2026-10-25.md`. Normal runtime remains `CANDIDATE_ASSESSMENT_MODE=shadow` pending review and an authorized release. Human relevance remains deferred; owner/legal/live-service/device and actual production-data facts remain unverified. On 25 October 2026 the user explicitly approved commit, push and merge to main to view the result, superseding the original feature-branch-only restriction. The normal main deployment integration is the intended publication path; no manual service/flag changes are part of this delivery. Feature batch `94db9d4` was pushed and PR #1 merged to main as `2e460b5`, verified remotely; both Railway deployments reported success. See the tracker for actual delivery observations. The earlier one-time shutdown request was scheduled at that handoff; no new shutdown was requested on resuming.

**Outcome.** Help candidates reach a useful shortlist quickly, understand why jobs might suit them, explore alternatives, and choose a practical next action. Scope ends at the daily plan. Recruiter features, new application channels, unrestricted agents, and major visual redesigns are outside this plan. Keep the existing D09 design and four interface languages.

**Delivery agreement.** Implement the whole roadmap, or the maximum set of features possible with available dependencies, in one continuous development effort. Use small, independently testable steps internally; test and update `CANDIDATE_FIRST_NEXT_TRACKER.md` after each step, then continue without asking for feature-by-feature approval. Dependencies need implementation and appropriate verification, not separate approval or a push. If an item is blocked, record the reason and continue all independent work. Stop for one final review only when the whole plan is complete or no further unblocked work remains. Present the combined changes, actual verification, and remaining blockers, then ask for approval. Do not commit or push until that explicit approval. If interrupted, leave a precise resume point in the tracker; completing one small feature is not a reason to end the implementation run. Split oversized items into lettered subitems when useful without adding approval gates.

**Read before implementation.** Follow applicable `AGENTS.md`, `CLAUDE.md`, `PROGRESS.md`, and repository conventions. Inspect current code and Git state; this plan describes the repository as reviewed on this date. Preserve unrelated edits. The initial workspace already has changes in `frontend/e2e/jobs.spec.ts` and an untracked `standalone-preview/` directory. Earlier analysis is in `output/candidate-strategy-review-2026-10-25.md`; this plan overrides its requirement for human review during this engineering phase.

**1. Matching: treat uncertainty carefully.**

Produce separate answers to four questions:

| Question | Meaning |
| --- | --- |
| Eligibility | Does a confirmed condition conflict with a candidate's explicit hard rule? |
| Fit | How well does the available, comparable evidence support this opportunity? |
| Evidence confidence | How much relevant information supports that assessment? This is not a hiring probability. |
| Application readiness | Can we prepare an application, or is a particular fact, condition, or supported channel missing? |

Compute alignment from known, comparable information. Missing fields receive neither invented positive evidence nor automatic failure. If nothing useful is comparable, report insufficient evidence. Keep employment-condition completeness separate from professional fit: an unstated salary must not erase otherwise relevant work experience.

An exact title alone cannot produce a strong, well-supported recommendation. Strong fit also needs substantive competency or directly relevant experience supported by confirmed candidate facts. Salary, city, and generic soft skills cannot supply that evidence. Numerical ranking may remain internal; never describe it as the percentage chance of being hired. Initial weights are versioned engineering policy, not empirically calibrated truth.

Not finding a skill in a CV means “not shown,” not “candidate cannot do it.” Preserve suggested facts as tentative signals for discovery; use confirmed facts for supported claims and application materials. Show the most useful clarification rather than requiring a complete profile before browsing.

**2. Match meaning with existing data and no additional AI calls.**

Use the existing extracted vacancy fields, original descriptions, and candidate facts. Extend shared, versioned dictionaries for Uzbek Latin/Cyrillic, Russian, and English role aliases, skill aliases, role families, and common work activities. Search titles, responsibilities, requirements, relevant projects, and experience—not just the skill list.

Distinguish equivalent names from related capabilities. “JS” and “JavaScript” can be equivalent; related experience can justify exploration without proving a missing skill. Preserve specialties, seniority, negation, and meaningful punctuation such as C++, C#, and .NET. Do not let a broad word such as “manager” imply suitability across unrelated occupations.

Use a union of signals: role aliases, relevant duties, competencies, related experience, and approximate text similarity. No single missing word or similarity cutoff may make a job undiscoverable. Unknown titles can still be relevant through responsibilities. Document dictionary entries and test examples and counterexamples.

| Operation | Additional AI calls allowed in this plan |
| --- | --- |
| Matching, rematching, explanations, browsing, comparison, saved searches, daily planning, automated evaluation | 0 |
| Existing CV reading, vacancy extraction, and application generation | Existing behavior and budgets only; no new automatic triggers or paid backfills. |

Cache vacancy signals by relevant content and dictionary version; candidate signals by relevant facts/preferences and version. Scope candidate caches by account. Recompute affected records after changes. Reuse extraction results; never resend a vacancy or CV to AI because someone opens Jobs or Today. New embeddings, models, or paid enrichment require a separate proposal and budget.

The repository already uses PostgreSQL 17 and `pg_trgm`. Start there, with indexed search where needed. Trigram similarity is a spelling signal, not semantic proof; language-aware aliases and duties provide additional recall. [PostgreSQL trigram documentation](https://www.postgresql.org/docs/17/pgtrgm.html), [text-search controls](https://www.postgresql.org/docs/17/textsearch-controls.html).

**3. Separate exclusion from ranking.**

Exclude on an explicit hard-rule conflict only when the underlying evidence is sufficiently reliable. Preserve existing protections for blocked employers, removed/expired vacancies, and high-risk listings. Other preferences affect ranking unless explicitly marked mandatory. Do not silently reinterpret existing candidate rules; explain ambiguous legacy rules and require clarification before automated sending relies on them.

Missing location, remote eligibility, language proficiency, or salary is uncertainty. “Remote” alone does not establish eligibility to work from Uzbekistan. A salary ceiling below a hard floor is a conflict only when currency, period, and gross/net basis are comparable. Approximate exchange rates or assumed working hours must not create decisive exclusions. A “from” salary below the floor may still qualify.

Free-text deal-breakers need context: “no night shifts” must not be rejected because it contains “night shifts.” Ambiguous phrases become clarification items, not automatic rejection. Existing explicit literal-word exclusions must be identified as such, not presented as semantic understanding.

Keep the active catalogue intact. Replace the current practice of discarding low-scoring matches with a discoverable Explore path. A limited shortlist can prioritize likely fits; all otherwise eligible jobs must remain reachable through paginated browsing. Reserve some exploration space for opportunities with relevant signals but incomplete evidence, without flooding the main shortlist with unrelated roles.

Preserve saves, skips, applications, and historical content during rematching. Feedback may adjust ordering modestly; it must not become an irreversible filter. Confirm visibility rules before expanding catalogue access: private candidate-added material must not leak into other accounts or anonymous responses. This plan does not require a public vacancy endpoint.

**4. Integrate safely across the existing product.**

Use one shared assessment policy for background matching, manual vacancy additions, Jobs, detail pages, Today, Telegram, notifications, and application readiness. Store policy/input versions so stale results can be identified. Add fields and migrations compatibly; regenerate frontend API types from the actual schema.

Introduce the assessment in shadow mode first: calculate and inspect it without changing sending decisions. Then enable discovery and explanations. Existing alert and Autopilot thresholds depend on the old score. Never treat a new ranking scale as equivalent or silently broaden automatic sending; preserve legacy send checks and add conservative readiness checks. Keep a reversible configuration switch until the final automated journey passes.

Cards should explain a useful reason, the important uncertainty, and the available next action. Detail pages show supporting candidate facts and vacancy evidence. Confidence must be understandable text rather than false precision. Distinguish source collection time from confirmed vacancy availability. Unknown submission outcomes must continue to prevent blind retries.

**5. Verify automatically; defer human validation.**

No human relevance labeling, pilot recruitment, or manual data validation is required for this engineering phase. One final approval covers the completed implementation batch. Add a repeatable offline suite of specification-based scenarios and seeded variations. Cover sparse postings, alternative wording, multilingual equivalents, misleading titles, genuine transferable experience, explicit conflicts, incomplete CVs, negation, salary ambiguity, and unrelated roles.

Test behavior under changes: punctuation or equivalent wording should preserve eligibility; adding relevant evidence should not worsen fit without a documented reason; removing information should increase uncertainty rather than invent a conflict. Include negative examples so broad aliases do not match everything. Check retrieval across pages and ensure a low score cannot erase an eligible job.

Instrument the tests to fail if matching or planning calls an AI provider. Replay the existing 140 unreviewed vacancies for errors, coverage, and consistency only. Do not relabel them human-reviewed or claim they establish real-world relevance. Record commands, results, skipped checks, and limitations. “Automated scenarios passed” is an acceptable claim after execution; “human validated” or “production proven” is not established by those tests.

Provide database-free tests for pure matching and planning. Add isolated database/API tests for persistence, visibility, migrations, and pagination; browser tests for complete candidate journeys. Run meaningful checks as each feature changes. If a database, browser, or external service is unavailable, report that limitation and continue independent work. Use test databases, fake connectors, disabled sending, and AI disabled. Avoid real applications, candidate uploads, paid AI requests, or production writes during testing.

**6. Make current capabilities and data use clear.**

Show the actual capability of each channel: supported sending, preparation/handoff, unavailable, or connection required. Align the landing page with this behavior. A Gmail message ID supports a sent-state claim; it does not prove recipient delivery. Explain failures and degraded channels without exposing credentials.

Replace vague privacy/support placeholders with facts supported by actual processing and configuration. Clearly identify unresolved operator/contact or policy information. Do not invent legal approval, retention rules, consent history, or support ownership. Missing owner information is tracked separately and must not block unrelated engineering. Real-device checks and legal review remain explicitly unverified where they have not happened.

**7. Reach value before a full CV.**

Offer a short, resumable setup using target role and a small set of optional preferences. A CV and complete employment history are optional for the first shortlist. Reuse existing onboarding components; preserve existing users' settings. Keep discovery readiness separate from completed profile details so candidates are not trapped in onboarding redirects.

Show preliminary recommendations honestly when evidence is limited. Ask for additional facts when they improve a particular decision or application. Do not trigger application generation, connect a mailbox, or enable greater autonomy merely because setup was completed. Distinguish “still searching,” “no jobs collected,” “preferences restrict results,” and “temporary failure,” with a useful recovery action for each.

**8. Give candidates control over Jobs.**

Add server-side search, temporary filters, and sorting. Support role/company/text, location, work format, salary, freshness, and confidence where meaningful. Unknown salaries stay included by default; an explicit “stated salaries only” control can narrow them. Search may use related terms, but must explain broadened results. Preserve state in validated URLs, use stable pagination/tie-breakers, and include every filter in query-cache keys.

Filters must not rewrite profile preferences. Provide reset controls, useful empty states, and keyboard/mobile access. Comparison supports two or three jobs with pay basis, location, schedule, relevant evidence, uncertainties, application method, and source dates. Missing information remains missing. Saved searches are private, editable, and reusable; saving one must not silently enable notifications or replace matching preferences.

**9. Turn Today into a small, practical daily plan.**

Build a deterministic planner using existing applications, matches, interviews, follow-ups, profile gaps, and deadlines. Start with clear priority rules: imminent interview/deadline; unresolved or failed submission requiring attention; ready application review; due follow-up; useful clarification; discovery. Choose based on actual context, not a requirement to fill every category.

Return up to three primary actions, with a separate visible urgent overflow if necessary. Each action has a stable identity, reason, estimated minutes, internal destination, and current readiness. Support a candidate-selected time budget, initially 5/15/30 minutes. Estimates are estimates. An urgent task must not disappear because it exceeds the budget. An empty day can legitimately have no tasks.

Allow snooze and dismiss without changing the underlying job/application. Completion should follow actual domain progress, not merely opening a page. Persist choices per account across devices; use the candidate's timezone where available and the configured service timezone otherwise. Reconcile stale tasks when a job expires, an application changes, or an interview moves. Pausing the assistant remains respected. Reading Today must never send messages, generate paid materials, or change autonomy.

**10. Measure, release, and hand off clearly.**

Extend existing events and admin reporting rather than building a second analytics system. Track first useful shortlist, saved/applied decisions, setup drop-off, plan actions, uncertainty, hidden/excluded reasons, retrieval coverage, latency, cache reuse, and AI calls by task. Keep raw CVs, queries, and message contents out of analytics. Respect existing tracking preferences. Missing outcome data remains unknown.

Feature acceptance requires the stated behavior, appropriate executed checks, and a reviewable result. Final acceptance covers minimal setup → shortlist → search/filter → comparison/save → application review/handoff → next action. Test all four languages and narrow mobile layouts through available automation. Report query counts and cold/warm timings on a fixed generated dataset; do not claim production performance from local measurements.

Use `codex/candidate-first-next` unless the user specifies another branch. Verify the remote before pushing. This repository documents Railway deployment from `main`, so keep the implementation on the feature branch; merging and production deployment require separate authorization. After the user approves the final implementation batch, commit its changes in sensible logical commits, push the approved work and associated tests/documentation/tracker updates, verify the remote commit, and record the result. Never push unrelated existing changes.

Follow the repository's required checks before committing. If a mandatory check is unavailable, record the blocker; do not silently waive the rule or invent a passing result. A user can explicitly approve a documented exception. At completion, publish an honest verification summary and remaining owner/environment items. This plan establishes engineering verification; real-world relevance and hiring outcomes remain to be measured later.
