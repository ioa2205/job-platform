# Language responsiveness — 26 October 2026

Based on main `fc73963fb245760510ea996c78fc9bf13e18afed`, on `codex/language-responsiveness`. Unrelated Jobs-test content, strategy review, implementation prompt and standalone preview are preserved.

## Change and reproduction

The interface already bundles all four language catalogs, but `useChangeLocale` cleared the pending-device flag before the account request completed. `useLocaleSync` could then restore the old server locale. The first deliberately held-response regression failed: expected `uz-Latn`, received `en`, before releasing any account response.

Device choices now remain pending while saves run in an ordered mutation scope shared by the menus. Interface rendering never waits for those responses. Only the final successful save clears the pending choice; rapid changes, returning to the original language, failed older writes, Uzbek script-only changes, pending sign-in/reload choices and sign-out are covered. A late response updates only the matching account's locale, preserving other account edits. Failed saves keep the device choice without repeatedly retrying.

The compact desktop trigger keeps the two-letter label on one line, reserves its width and shows a dropdown arrow. It retains the existing Radix menu/radio semantics, native language names, visible focus and D09 borderless styling. Phone choices remain in the account menu. No backend contracts, matching/planning rules, CV behavior, database schema or production settings are changed by this batch.

## Actual validation

| Check                             | Result                                                                                                                            |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Original held-response regression | Failed before the fix, reproducing the rollback. Seven other cases were deselected in this intentional one-case run.              |
| Initial focused locale suite      | Eight tests passed after the fix; two more regression cases were then added for concurrent account edits and older failures.      |
| Frontend full check               | Typecheck, lint and **130 tests / 20 files passed**, including all ten locale synchronization regressions (152.87 s).             |
| Required backend full check       | Typecheck, lint and **273 tests / 28 files passed** on the isolated PostgreSQL test database (263.13 s).                                                                             |
| Browser desktop journey           | Passed, all four languages at 1024/1280/1440 px, with held account responses and no extra feed requests.                          |
| Browser phone journey             | Passed, all four languages at 320/360/390 px, with held account responses and no extra feed requests. Phone screenshot inspected. |
| Production build                  | `pnpm exec vite build` passed; the full frontend check separately passed TypeScript.                                              |

The first browser attempt used `jobs.title` instead of the page's `nav.jobs` heading key; that assertion was corrected and both device journeys passed. The first frontend type check caught a Playwright-only `exact` option used in a Testing Library test; it was removed. Failed checks are not counted as passes. Both app formatters ran; unrelated formatter changes and broad root-document table reformatting were restored. Final frontend typecheck and lint passed again after public-header coverage was added.

Two further public-header cases passed: phone landing/login/legal pages and desktop login/legal pages, each in all four languages. The first public desktop attempt incorrectly expected a dropdown on the landing page, which uses an existing segmented control; the test now targets the pages that use the shared dropdown. Overall, all four focused browser cases passed through targeted device runs. The complete historical browser suite was not rerun.

Browser tests use the isolated fake API, not production accounts or live AI. Language synchronization tests use the real query/mutation implementation with deferred HTTP responses. Wider server latency and physical Telegram WebViews are outside this focused acceptance.

## Preliminary latency observation

Public, signed-out curl samples from this laptop measured the frontend HTML at **0.595/0.684 s**, proxied auth configuration at **7.186/15.646 s**, signed-out account responses at **15.560/14.446 s**, and proxied readiness at **15.673/16.018 s**. Direct backend configuration measured **6.648/15.875 s**, direct liveness **15.287/15.580 s**, and direct readiness **15.574/15.499 s**. HTTP statuses were 200 except the expected signed-out 401. DNS/connect times were below 0.33 s. One subsequent direct liveness/header sample took 8.754 s and reported Railway edge `lhr1`.

These measurements establish a slow backend path even for liveness, which performs no database query, and show that the delay does not require the Jobs feed or the frontend proxy. They do not distinguish application event-loop starvation, hosting resources, upstream routing or a local network path. The owner's requested deeper investigation follows the language commit/push as a separate batch; no server root cause or general performance improvement is claimed here.
