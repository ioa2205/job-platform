# Evaluation set

`vacancies.jsonl` holds real posts from the seeded Telegram channels, with contacts replaced by consistent fakes (`anonymizeContacts`), and the expected extraction for each. One case per line.

- `reviewed: false` — labeled by Gemini 3.8 Flash with more thinking than production uses. Good for comparing setups; not ground truth.
- `reviewed: true` — a person checked and corrected the expected result. Aim: all cases reviewed before the public launch.

## Commands

```bash
pnpm eval:build --per-channel 30          # add new posts (skips ones already in the file); costs ~$0.005 per post
pnpm eval:extraction                      # score the configured extraction (AI_MODEL_FAST)
pnpm eval:extraction --model gemini-3.1-flash-lite --show-misses
pnpm eval:extraction --rules              # rule-based extraction only
pnpm eval:extraction --reviewed-only --min-field 0.9   # release gate: exit 1 below 90% on any field
```

Owner rule: Gemini Flash models only, never Pro.

## Reviewing a case

Open the line, read `text`, fix `expected` (kind, vacancies, and for each vacancy: title, company, salary, city, work format, apply contacts as `type:value`), then set `"reviewed": true`. Cities use the canonical names in `src/lib/geo.ts`.
