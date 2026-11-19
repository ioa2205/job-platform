# Applicant review evaluation (HIRING_PLAN.md H3)

`cases.json` holds 20 **fictional** CV–vacancy pairs in Uzbek (Latin and Cyrillic), Russian and English, with the
expected answer for every checklist line: `meets`, `partly`, `not_shown` or `interview`. Two cases contain words
aimed at AI tools and must be flagged without a model call. The people, companies and contacts are invented.

```bash
pnpm eval:applicant-review                 # the configured provider and EMPLOYER_REVIEW_TIER
pnpm eval:applicant-review --show-misses   # every line that differs from the expected answer
pnpm eval:applicant-review --min-accuracy 0.8
```

It runs in the `evaluation` budget scope and reports line accuracy, how often a line the CV does not show was
answered "shows it" (the costly mistake), flag detection, latency and cost. It is manual and never part of
`pnpm test`. Gemini Flash models only; for more quality raise the Flash thinking level, never switch to Pro.

Expected answers follow the code checks: a years line becomes `partly` when the CV's dated experience is shorter
(undated jobs count as nothing), and an answer without the CV's exact words becomes `not_shown`.
