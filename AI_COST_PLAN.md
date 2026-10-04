# Job discovery: cost audit, implementation and verification

Audited and implemented 30 September 2026. The original audit below was read-only and used no paid AI requests. The implementation was subsequently tested with paid, separately attributed evaluation requests.

## Implementation status

Implemented for this release:

- Shared, versioned extraction cache keyed by exact content and image identity, with database leases and paid results saved before job merging.
- Old automatic Telegram imports are retained for review before spending tokens; unknown dates, candidate submissions and explicit deadline signals remain eligible. A narrow text-only seeker gate avoids clearly irrelevant requests. HeadHunter remains structured and uses no AI.
- Gemini 3.1 Flash-Lite for routine extraction. Gemini 3.8 Flash remains the model for CVs/application writing and is used directly for image-dependent and complex posts. Multi-job Lite results or invalid/truncated output receive at most one main-model review. Network/auth/budget errors do not trigger escalation.
- Atomic, separate daily budgets for shared ingestion, candidate actions, individual candidates, and evaluations. Unknown usage consumes the reserved maximum. Delayed imports are automatically retried after reset; raw posts remain available.
- Per-call source/listing/operation/version/reason, latency and visible/thinking/cached-input token attribution. Available usage from failed model responses is included. Admin views show models, allowances, scopes, reuse, escalations, delayed posts and source yield.
- Conservative multilingual role aliases and indexed keyset pagination replace the newest-2,000 matching cutoff. Cursors preserve PostgreSQL microsecond precision. Matching continues to use zero generative AI calls.

The existing complete vacancy schema and token ceiling are retained to preserve application facts and multi-job coverage. Compact span extraction, batch ingestion, embeddings, learned ranking, recruiter forms, and shortlist caching remain later phases, requiring their own quality/usage evidence. They are not prerequisites for these cost controls, and are not claimed as delivered.

### Evaluation evidence

| Run on existing 140 cases | Estimated model cost | Vacancy recall vs saved labels | Contact agreement |
| --- | ---: | ---: | ---: |
| Main-model baseline | $0.3185 | 96.5% | 95.8% |
| Initial Lite route | $0.1560 | 92.4% | 87.5% |
| Refined Lite + main-model cascade | $0.2642 | 95.8% | 94.4% |

These are diagnostic comparisons against **model-generated, unreviewed labels**, not measured real-world accuracy. The refined cascade saves approximately 17% in this comparison, including escalations. It is intentionally more conservative than using Lite for everything. The baseline and initial Lite run each exposed one short phone-code validation failure, fixed in the cascade. Source-age filtering and cache reuse are excluded from this comparison, so no production savings percentage is inferred from it.

The final prompt additionally requires explicit evidence before returning office work. A separate 22-case synthetic suite with deliberately stated facts passed all checked fields, including salary currency/period, contacts, multi-job separation, unknown work format and all supported language scripts. It cost approximately $0.0155 including one escalation. These authored regression fixtures are marked unreviewed and are not a substitute for independent human review. Evaluation rejects provider fallback to heuristics and counts failed requests as failed cases.

Verification: all 210 backend tests passed across 19 files, including concurrent budget reservations, unknown-usage charging, automatic deferred-work recovery, cache contention/reuse, bounded escalation, source attribution, and matching 2,001 jobs across microsecond timestamps. Both production builds, focused lint checks, 21 frontend unit tests, and six desktop/mobile admin browser tests passed. A separate synthetic image was correctly extracted by 3.8 Flash with media-token reservation enabled. The first combined full-suite run hit a large-test timeout during simultaneous builds; the clean sequential rerun passed, with the large matching case completing in 16 seconds. Mobile tables were visually checked for readable columns and contained horizontal scrolling.

Default daily USD allowances are ingestion $2, all candidate actions $5, each candidate $0.50, and evaluations $2, resetting at 00:00 UTC. These are application estimates based on configured model prices, not provider billing limits. The new ledger starts when this version is activated; historical usage remains visible but is not retroactively charged to the new daily ledger. Unknown responses and interrupted workers conservatively retain the reserved amount until the next day. Changing models requires a known price; arbitrary custom providers must configure pricing/media counting or explicitly disable enforcement.

## Original audit and roadmap

## Decision

Treat job discovery as a shared search catalogue. Collect once, reuse extraction results, enrich only when needed, and retrieve/rank from stored data. Spend generative AI on ambiguous posts and useful candidate actions, such as preparing an application.

The current matching engine already uses no generative AI. The immediate problem is Telegram ingestion, not the matching algorithm. Improving retrieval is a separate quality and scaling project.

## What the screenshot actually measures

| Task | Calls | Input tokens | Output tokens, including thinking | Estimated USD |
| --- | ---: | ---: | ---: | ---: |
| Vacancy extraction | 128, including one failed attempt | 99,146 | 94,175 | 0.427516 |
| CV extraction | 1 | 881 | 3,103 | 0.012297 |
| Total | 129 | 100,027 | 97,278 | 0.439813 |

The production database reproduced the screenshot. All 128 vacancy calls had no candidate user ID; the collector processes shared source posts. The CV call belonged to a candidate action. Opening the job feed and deterministic matching do not themselves call the model.

124 of the vacancy calls occurred during the first UTC hour of ingestion, accounting for approximately $0.42048, or 98.4% of the recorded vacancy expense. This is predominantly the initial catalogue load. It is not evidence that every search costs $0.44, nor enough history to establish daily steady-state spending.

The pricing arithmetic agrees with Google's current standard paid rates for Gemini 3.8 Flash. Output contributes approximately 82.6% of vacancy extraction cost. This includes thinking, which the database combines with visible output; we cannot determine their individual shares retrospectively. The dashboard is an estimate, not a provider invoice: free-tier allowances, credits, and unrecorded usage on failed responses can change the billed amount. [Google pricing](https://ai.google.dev/gemini-api/docs/pricing)

### Production observations

The collector continued running between the two audit snapshots, so source counts below are a snapshot rather than immutable totals.

- 1,189 HeadHunter listings were processed through the structured API adapter, with no AI calls; 1,178 active HH vacancy records resulted after merging.
- The first snapshot contained 127 Telegram posts: 96 marked extracted and 31 marked not a vacancy. One post can contain many vacancies.
- Telegram extraction produced 94 active and 134 expired vacancy records. A later query linked expired vacancies to 32 distinct posts.
- In the later snapshot, 37 of 128 Telegram posts were already more than 30 days old when collected. This exceeds the application's default vacancy lifetime. An explicit future deadline can override that default, so age alone is not proof that every such post was useless.
- A conservative text-only check found nine repeated posts across eight groups. This identifies reuse candidates, not nine proven cache hits: images and relevant context must also match.
- No outer listing retries appeared in the first snapshot. There was one internal invalid-output AI attempt. Repeated failures are not the main explanation for this bill.
- Both `AI_MODEL` and `AI_MODEL_FAST` are explicitly `gemini-3.8-flash` in production. The high-volume route is therefore using the main model. Extraction already requests low thinking.

There is currently no listing ID or source ID on an AI usage row. We cannot reliably calculate the exact dollars attributable to old posts, duplicates, non-vacancies, or a particular channel. These groups overlap; their counts must not be added to claim a savings percentage.

## Where the code spends work

| Component | Current behavior | Implication |
| --- | --- | --- |
| `backend/src/modules/sources/collector.ts` | Source/external-ID uniqueness prevents recollecting the same post; each new post queues extraction | Existing deduplication is useful, but reposts under new IDs still reach extraction |
| `backend/src/modules/sources/telegram.ts` | Initial collection reads the latest page without an age cutoff | An inactive channel can introduce old material immediately |
| `backend/src/modules/vacancies/pipeline.ts` | HH maps structured fields; other posts run extraction before job merging and expiry assignment | Stale posts and reposts can spend tokens before being rejected or merged |
| `backend/src/modules/vacancies/extract.ts` | AI first, rules on absence/permanent failure; broad JSON with lists and many fields | Even clearly irrelevant posts are sent to AI; output repeats facts retained in the original text |
| `backend/src/ai/providers/gemini.ts` | Low thinking for extraction; output counts combine answer and thinking tokens | Prompt caching alone addresses the smaller share of observed expense |
| `backend/src/ai/index.ts` | Fast model falls back to configured main model; failed calls record zero tokens | Configuration can erase the cost distinction; failed-response accounting is incomplete |
| `backend/src/modules/matching/score.ts` | Deterministic filters, role/skill/experience/salary scoring, templated explanations | Matching itself costs zero AI tokens today |
| `backend/src/modules/matching/service.ts` | A new vacancy scores all onboarded users; a profile update scores at most 2,000 recent active vacancies | Future CPU/database scaling and older-job recall require indexed retrieval |

## Architecture to build

```text
Source feeds
  -> source identity, freshness checks, reusable extraction lookup
  -> structured adapter / trusted template parser / compact AI extraction
  -> shared, versioned job catalogue
  -> indexed filters + lexical and semantic retrieval
  -> inexpensive ranking of a bounded candidate set
  -> shortlist and explanations from stored evidence

Candidate approves a job
  -> cached CV facts + job facts
  -> tailored application materials when needed
```

LinkedIn's published architecture separates retrieval from ranking, generates job embeddings offline, and uses smaller models trained from a stronger teacher. It also retains explicit filters and caches work. The useful principle here is doing expensive understanding once and using efficient search for repeated requests. Recreating LinkedIn's GPU infrastructure would be premature for this application's current catalogue. [LinkedIn engineering](https://www.linkedin.com/blog/engineering/ai/building-the-next-generation-of-job-search-at-linkedin)

HeadHunter exposes structured vacancy data through its official API. Our existing adapter already takes advantage of this. This does not establish how HH implements its private recommendation systems. [HeadHunter API](https://github.com/hhru/api)

### Phase 1: eliminate unnecessary work and make spending controllable

1. **Apply a freshness policy before paid processing.** Retain raw posts, but defer old automatic imports outside the product window. Allow verified active vacancies or explicit current deadlines. Unknown dates and user-submitted jobs need a separate policy rather than silent rejection. Store an explicit processing reason; do not label old jobs as non-vacancies.
2. **Cache extraction by content before calling AI.** Use conservatively normalized text plus image-content identity, extractor/schema version, and relevant context. Preserve numbers, contact details, locations, and negation. Reuse extracted facts across reposts, while validating source-specific contacts and calculating freshness per listing. Job merging remains a separate step. Never equate semantic similarity with identity.
3. **Make concurrent work safe.** Use a database claim/lease per extraction key, persist validated results before downstream matching, and make recovery idempotent. Multiple workers or a crash after a paid response must not routinely repeat completed extraction.
4. **Add spend attribution.** Record operation/listing/source IDs, processing reason, prompt/schema version, model, attempt number, latency, visible output, thinking, cached input where available, and estimated cost. Preserve available provider usage when a response fails validation. Separate evaluations from production usage.
5. **Enforce budgets before dispatch.** Separate catalogue ingestion from candidate actions. Reserve estimated maximum cost atomically across workers, reconcile actual usage, and account for retries and in-flight calls. On ingestion exhaustion, preserve the queue, serve existing jobs, and show freshness status. Candidate actions need their own limits so ingestion cannot consume their entire allowance. Unknown-price models need an explicit configured limit.

Add dashboard views for shared ingestion versus candidate actions, initial import versus ongoing ingestion, cost per 1,000 fresh unique jobs, avoided AI calls, cache hits, model escalation, source yield, and daily spending. Alerts alone do not enforce a cap.

### Phase 2: spend less on the posts that still need AI

- Preserve the HH structured adapter and build similar adapters for other permitted structured sources. Repeated Telegram templates can have tested parsers with explicit coverage conditions.
- Use high-precision, inexpensive gates for clearly irrelevant posts. Ambiguous posts continue to AI; missing a good vacancy is costly. A template parser should accept only formats it understands, not trust a self-reported model confidence value.
- Benchmark Gemini 3.1 Flash-Lite as the default vacancy extractor. Escalate a bounded minority to 3.8 Flash when validation or task structure warrants it. Include image posts, mixed languages, digests, contacts, salary periods, and ambiguous employer/candidate posts.
- Return compact matching facts, not rewritten copies of the entire advert. Keep original text for display. Where practical use source spans for requirements and responsibilities, with strict validation. Preserve all facts needed for matching, scam checks, and applications; defer optional enrichment until there is demand and cache it per job version.
- Keep separate output bounds for short single-job posts and multi-job digests. Simply slashing `maxOutputTokens` can truncate valid responses and trigger paid retries. Model-specific thinking controls must be supported: Gemini 3.8 does not accept `minimal`, and the current extraction route is already `low`. [Google model guide](https://ai.google.dev/gemini-api/docs/latest-model?hl=en)
- Use asynchronous Batch API for evaluation, historical imports, or optional enrichment that can tolerate delay. It offers a 50% discount but targets completion within 24 hours; it is unsuitable as the only route for fresh-job alerts. [Google Batch API](https://ai.google.dev/gemini-api/docs/batch-api)

Do not prioritize prompt caching ahead of avoiding calls and reducing repeated output: the screenshot's input share is only about 17.4%. Do not introduce a second AI classifier call for every post without measuring whether total cost falls.

### Phase 3: improve matching quality without a generative call per pair

1. Normalize job roles and skill aliases across Uzbek Latin, Uzbek Cyrillic, Russian, and English. Transliteration alone does not equate translations such as accountant and buxgalter. Preserve role level and specialty distinctions.
2. Add indexed retrieval in the existing PostgreSQL stack. Combine structured filters with lexical search and cached multilingual embeddings; evaluate extension availability and language performance before choosing an implementation. Embed each job version once and each profile/preference version on change, not on every page load. Embeddings still have computation or API cost.
3. Retrieve a bounded, high-recall pool, then apply the existing evidence-based scorer. Missing information stays unknown; enforce hard exclusions only from known facts and explicit preferences. Keep multiple retrieval routes so semantic search does not suppress exact qualifications or rare roles.
4. Replace the arbitrary newest-2,000 cap and avoid materializing every user-job pair. Cache shortlists by profile version, filter settings, ranking version, and catalogue changes, with expiry/status invalidation. Explanations can continue to use structured evidence and translated templates.
5. Measure recall and top-result relevance before adding a trained ranker. Once enough reliable feedback exists, test a small reranker or learning-to-rank model. Track impressions, saves, skips and their reasons, applications, and interview outcomes; clicks alone are not success. Keep exploration to avoid trapping new users in an overly narrow role profile.

Prioritize enrichment across the union of current user demand while retaining broad raw coverage. This reduces unused processing without permanently restricting the catalogue to one person's preferences. An unprocessed job must not be treated as irrelevant simply because it lacks extracted fields.

### Longer-term product opportunity: structure jobs at the source

Offer participating recruiters a short vacancy form or Telegram bot flow. They enter role, salary, location, requirements, application contact, and closing date once. Store those fields directly and generate a shareable Telegram advert with templates. Give recruiters an easy way to close or update the vacancy. This removes extraction for participating employers and improves freshness and contact accuracy. It requires recruiter adoption, so it complements external ingestion rather than replacing it at launch. Channel partnerships that provide a structured feed can achieve the same result.

## Savings: arithmetic versus evidence

These comparisons use the screenshot's vacancy workload. They exclude the CV call, hosting, storage, embeddings, and additional model escalation. Equal token counts are an illustrative assumption, not a prediction of another model's outputs.

| Scenario | Estimated USD | Meaning |
| --- | ---: | --- |
| Current recorded vacancy calls | 0.4275 | Observed tokens at current standard paid prices |
| Same tokens on 3.1 Flash-Lite | 0.1660 | Approximately 61% price-only reduction; quality and actual token volume unverified |
| Same tokens on 3.1 Flash-Lite Batch | 0.0830 | Conditional on non-urgent processing |
| Avoid 80% of current token volume; remaining 20% uses Lite | 0.0332 | Illustrative 92% reduction, not a measured result or promised target |

The 80% scenario is deliberately conditional. Existing data establishes avoidable work, but not an 80% avoidable token fraction. Measure dollars and usable-job coverage before claiming realized savings.

For scale intuition, the observed average is approximately $0.00337 per processed Telegram post (127 posts, 128 attempts). At an assumed 1,000 new posts/day for 30 days and an identical mix, that is about $101/month shared ingestion. Across 1,000 monthly active candidates it would allocate about $0.10 per candidate, before personal AI actions and infrastructure. Neither that daily volume nor the cost mix has been established from the short live sample.

Use this accounting model:

`monthly cost per active candidate = shared catalogue cost / active candidates + personal AI usage + allocated infrastructure`

Do not extrapolate the entire initial-import bill per user or per search. Do not assume catalogue ingestion stays fixed if geographic coverage, sources, or freshness requirements expand. Re-evaluate model prices after the introductory 3.8 rates end.

## Quality checks before rollout

The saved dataset has 140 examples and zero human-reviewed labels. Its labels are generated by another model. Current language counts: 114 Uzbek Latin, 11 Russian, eight English, four Uzbek Cyrillic, three mixed. Only one case includes an image.

A local text-only run of the existing heuristic extractor against those model labels produced 87.9% post-kind agreement and 38.2% vacancy recall. These are diagnostic comparisons, not independently verified accuracy; the image case was not read. Multi-vacancy posts and free-form text are major reasons not to replace AI globally with the existing fallback.

Before changing the extraction model or adding rejection gates:

- Review and expand the evaluation set, especially underrepresented scripts, images, digests, false vacancy signals, stale-but-still-open jobs, and duplicate posts with changed salary or contact details.
- Compare baseline, Lite, and the complete proposed routing policy on the same held-out cases. Include escalations, failures, retries, and caching in the cost calculation. Count failed evaluation requests as failures; the current evaluator catches exceptions and omits them from scored cases, which must be corrected before it becomes a release gate.
- Gate on vacancy recall and accurate contacts, salary/currency/period, location, remote status, and multi-vacancy separation. Track unknowns separately from wrong answers and score each language. Do not substitute format-valid JSON for correct extraction.
- Measure cost per fresh unique usable vacancy, first-pass success, escalation rate, p95 latency, and coverage. Check that a budget cap delays work visibly instead of silently losing it.
- For retrieval, use reviewed profile-job relevance judgments and compare recall before ranking, relevance among the top ten, and violated preferences. Test cold-start profiles and multilingual aliases.
- Roll out in stages, retaining the existing route as a controlled fallback and comparing accepted samples. Increase traffic only after cost and quality results support it.

## Recommended order

1. Freshness policy, extraction reuse, complete attribution, and enforced budgets.
2. Reviewed benchmark, compact extraction, then Lite with bounded escalation if it passes.
3. Multilingual role normalization and indexed hybrid retrieval.
4. Learning from user outcomes once there is enough data to evaluate it.

This order addresses the measured expense first and avoids adding expensive infrastructure to solve a problem that is currently mostly unnecessary ingestion.
