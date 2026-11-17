# Prompt for implementing EMPLOYER_ADMIN_PLAN.md

One fresh session per milestone, Claude Opus 5.5 at high effort. Paste the same prompt each time: it picks the next milestone itself. Merge each milestone's pull request before starting the next session.

```
Implement the next milestone of EMPLOYER_ADMIN_PLAN.md: the first one not ticked in its section 13. Only that milestone.

Read CLAUDE.md, PROGRESS.md, backend/README.md, SECURITY.md and the plan once, then work. If a branch employer/m<N> already exists for this milestone, continue it. Otherwise create it from up-to-date main, or from the local branch docs/employer-admin-plan if the plan is not on main yet. If the plan cannot be found on either, or an earlier milestone is ticked but its code is not in your checkout, stop and tell me what to merge. Preserve unrelated work. Start PostgreSQL with `docker compose up -d` if it is not running.

Backend first, then frontend. Follow the plan's decisions. Where the plan does not match the code, keep the behaviour and the "Done when" list, adapt the names, and note it in PROGRESS.md. Do not ask me questions: decide by section 3 of the plan and record the decision.

Verify once, not repeatedly:
- While working, run only the tests for the code you just changed.
- When the milestone is complete, run `pnpm check` and `pnpm format` once in backend and once in frontend, and the milestone's Playwright spec once.
- If something fails, fix it and re-run only what failed. Repeat the full check only if the fix touched shared code.
- Do not re-run a suite that passed on unchanged code, re-read files you already read, or repeat visual checks. One look at each new page on desktop and at 360 px is enough.

Then tick the milestone in section 13 if every "Done when" item is true, update PROGRESS.md and the READMEs as section 8 of the plan says, commit in a few described steps with the co-author trailer, push, and open a pull request to main. Do not merge.

Finish with a short report: what was built, the checks you ran with their real results, and any "Done when" item that is not true or was not run.
```
