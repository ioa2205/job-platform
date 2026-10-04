# Step 4: Today, Jobs, Job detail

Read `prompts/frontend/00-shared-rules.md` first. It has the rules, patterns and quality gates this file assumes.

**Goal**: replace the placeholders at `/today` and `/jobs` with the real screens, and add the job detail page at `/jobs/$vacancyId`. The candidate sees what the assistant found, why each job fits or doesn't, and decides: apply, save or skip. At the end of this step a candidate can go from Today to a job, read the assistant's view of it, and start an application (the Review and send screen comes in step 5).

**Designs**: `dashboard-concepts/D09-v2-morning-stack.png` (Today), `D09-P01-v1-jobs.png` (Jobs), `D09-P02-v1-job-detail.png` (Job detail). Keep their structure and feel. Parts that the API can't support are listed below as "leave out"; don't build them.

---

## 0. Backend change allowed in this step (do this first)

The Jobs design has a panel explaining why other vacancies were left out. Matches removed by the candidate's rules are stored with `matches.excludedBy` (a JSON note `{ code, params }`), but the API doesn't return them. Add them to Today:

1. In `backend/src/modules/insights/service.ts`, function `today()`: add one more query to the `Promise.all`. It counts this user's matches created in the same window as `overnight` (`gte(matches.createdAt, dayAgo)`) where `excludedBy` is not null, grouped by the note's code. `excludedBy` is a JSON column: check its type in `backend/src/db/schema.ts` and group by `excludedBy->>'code'` with Drizzle's `sql` helper, as other queries in that file do. Return it as `overnight.leftOut: { code: string; count: number }[]`, sorted by count, highest first.
2. In `backend/src/modules/insights/routes.ts`, extend the response schema: `overnight: z.object({ newVacancies: z.number(), newMatches: z.number(), leftOut: z.array(z.object({ code: z.string(), count: z.number() })) })`.
3. Add an assertion to the existing Today test in `backend/test/tracking.test.ts` ("summarizes today and the week…"): `leftOut` is an array. Also create one excluded match in the test (for example a vacancy from a company in the candidate's `blockedCompanies`) and expect `{ code: "blocked_company", count: 1 }`, if the test's setup makes that simple. If it doesn't, the array assertion is enough.
4. `cd backend && pnpm check && pnpm format`. Start the backend, then `cd frontend && pnpm api:generate`, and commit the regenerated `src/api/schema.d.ts` with this step.

No other backend changes.

## 1. Files you will create or change

```
frontend/src/
  api/types.ts                       + FeedView, FeedItem, Match, MatchNote, VacancyDetail, VacancySummary aliases
  components/CompanyTile.tsx         new: first letter of the company in a rounded tile (extract from MatchStack; use it there too)
  components/Icon.tsx                + bookmark, shield, external (↗), calendar, pause: only what you use
  lib/dates.ts                       new: formatAgo, formatDay, formatTime, dayLabel (today / tomorrow / weekday), greetingFor(hour)
  features/jobs/format.ts            new: formatSalary, salaryBasis, placeLine, noteText, levelOf
  features/jobs/queries.ts           new: jobsKeys, feed (infinite), vacancy, decision, startApplication, addVacancy
  features/jobs/JobCard.tsx          new: one feed item
  features/jobs/NoteList.tsx         new: reasons / gaps / unknowns with dots (light and night variants)
  features/jobs/SkipMenu.tsx         new: skip with an optional reason
  features/jobs/RulesPanel.tsx       new: "What I look for", "Never", "Left out by your rules", "Saw a job I missed?"
  features/jobs/ApplyFlow.tsx        new: start an application, with the confirmations the API asks for
  features/jobs/jobs.test.ts         new: unit tests for format.ts and dates.ts
  features/today/TodayStack.tsx      new: the card stack of prepared applications / top matches
  features/today/Horizon.tsx         new: the night band: next interview + last 7 days
  features/today/today.ts            new: pure helpers (headline state, stack items)
  routes/_app/today.tsx              replace the placeholder
  routes/_app/jobs.tsx               replace the placeholder (search: tab)
  routes/_app/jobs_.$vacancyId.tsx   new: job detail (trailing underscore = not nested under jobs.tsx)
  i18n/messages/*.ts                 new namespaces: today, jobs, notes, flags, money, work
  i18n/i18n.test.ts                  latinNames: add only what must stay Latin (for example "HH.uz")
e2e/jobs.spec.ts                     new
```

Reuse, don't duplicate: `useToday()` and `profileKeys.today` from `features/onboarding/queries.ts`, `useProfile()` for preferences, `useAssistant()` / `assistantMode()` / `useSetPaused()` from `features/assistant/queries.ts`, `QueryState`, `Button`, `buttonClass`, `Chip`/`ToggleChip` from `features/onboarding/parts.tsx` when the look matches.

## 2. API you will use

| Call | Returns / notes |
| --- | --- |
| `GET /api/v1/today` | `name`, `paused`, `overnight { newVacancies, newMatches, leftOut[] }`, `prepared[]` (applicationId, channel, language, answers, score, reasons[], vacancy{id,title,company,city,workFormat,salary…}), `topMatches[]` (matchId, score, level, reasons[], vacancy{…}), `needsYou { toReview, scheduled, failed, unconfirmed }`, `nextInterview` (id, title, company, startsAt, format, durationMinutes, practiced, questions) or null, `last7Days { matched, applied, responses, interviews }`, `unreadNotifications` |
| `GET /api/v1/feed?tab=new\|saved\|applied\|skipped&limit=20&offset=` | `items[] { match, vacancy }`, `counts { new, saved, applied, skipped }`. Excluded matches are never in the feed. `new` = undecided and still active, best score first |
| `GET /api/v1/vacancies/{id}` | `{ vacancy: VacancyDetail, match }`. 404 `not_found` when the candidate has no match for it |
| `POST /api/v1/matches/{matchId}/decision` `{ decision: "save"\|"skip"\|"none", reason? }` | `reason` only with skip: `role`, `salary`, `location`, `company`, `other`. `"none"` undoes a save or a skip. Don't send `"apply"` here; use the next row |
| `POST /api/v1/matches/{matchId}/applications` `{ confirmRepeat?, confirmRisk? }` | Starts an application (tailored CV + message). **Idempotent**: returns the existing one for this job. 202 `{ application, created: true }` while `status: "preparing"`, 200 when it already exists. Refusals (409 with `error.code`): `recent_application_to_employer` (retry with `confirmRepeat: true` after the candidate confirms), `likely_scam` (retry with `confirmRisk: true` only after an explicit warning), `blocked_company`, `no_apply_method` |
| `POST /api/v1/vacancies/manual` `{ text }` or `{ url }` | `{ vacancyId, matchId }`. 422 `not_a_vacancy`, 422 `unreadable_link`. Reading can take up to ~30 s (AI) |
| `GET /api/v1/profile` | `preferences` for the rules panel |

Shapes: `match { id, score (0–100), level: strong|good|possible|low, reasons[], gaps[], unknowns[], excludedBy, decision: none|apply|save|skip, skipReason, decidedAt, createdAt }`. Notes are `{ code, params? }`. Vacancy summary: `title, company, salaryMin, salaryMax, salaryCurrency (UZS|USD|EUR|RUB|null), salaryPeriod (month|hour|day|week|year|project|null), salaryNegotiable, city, workFormat (office|hybrid|remote|null), schedule (full_time|part_time|shift|flexible|null), flags[{code, severity: info|warning|danger}], status: active|expired|removed, firstSeenAt, lastCheckedAt`. Detail adds `salaryText` (the post's own words), `salaryGross` (true = before tax, false = after tax, null = not said), `locationText`, `experienceYearsMin`, `requirements[]`, `responsibilities[]`, `benefits[]`, `skills[]`, `languagesRequired[]`, `applyMethods[{type, value}]`, `deadline`, `postLanguage`, `description`, `sources[{url, sourceTitle, kind, postedAt}]`.

### Codes to translate (new catalog namespaces)

Start from the backend's own wording in `backend/src/i18n.ts` (keys `note.*`, `level_*`, `reason_*`, `salary_*`), which already has English, Uzbek and Russian. Rewrite the Uzbek with the ‘ ’ characters from §6 of the shared rules, and write Uzbek Cyrillic yourself.

- `notes.<code>`: match notes. Reasons: `role_match {role}`, `skills_match {skills}`, `experience_ok {have} {required}`, `no_experience_needed`, `salary_ok`, `remote`, `city_match {city}`. Gaps: `skills_missing {skills}`, `experience_short {required} {have}`, `salary_may_be_low`, `language_missing {languages}`. Unknowns: `salary_not_stated`, `salary_negotiable`, `experience_not_stated`, `your_experience_unknown`, `skills_not_listed`, `location_not_stated`, `target_role_unknown`. Exclusions: `likely_scam`, `blocked_company {company}`, `deal_breaker {word}`, `salary_below_floor`, `city_mismatch {city}`, `format_mismatch`, `schedule_mismatch`. Write full, calm sentences in the assistant's voice, not labels: "Fits “{role}”", "You have {skills}", "Needs {required} years; you have {have}", "The salary isn’t stated". Some params (`skills_match`, `skills_missing`) also carry `count`; plain strings are fine.
- `flags.<code>`: vacancy warning signs: `payment_request`, `personal_documents_request`, `card_details_request`, `unrealistic_pay`, `work_abroad`, `easy_money`, `crypto_or_forex`, `crypto_scheme`, `betting`, `no_company_name`, `ai_suspicious`, `salary_not_stated`. Examples: "Asks you to pay", "Asks for passport or ID documents", "Pay looks too good to be true".
- `jobs.level.<level>`: "Strong fit", "Good fit", "Partial fit", "Weak fit".
- `jobs.skipReasons.<reason>`: "Wrong role", "Pay too low", "Location", "Company", "Other".
- `jobs.leftOut.<code>`: labels for the exclusion codes above: "Below your salary floor", "Companies you blocked", "Mention words you avoid", "Outside your cities", "Work format doesn’t fit", "Schedule doesn’t fit", "Looked like scams".
- `work.format.<office|hybrid|remote>`, `work.schedule.<full_time|part_time|shift|flexible>`.
- `money.*`: currency and period words (see §3).
- `errors.<code>`: add `recent_application_to_employer`, `likely_scam`, `blocked_company`, `no_apply_method`, `not_a_vacancy`, `unreadable_link`, `invalid_transition`.
- `languages.<code>`: language names for `uz`, `uz_cyrl`, `ru`, `en` (application and post languages): "Uzbek", "Uzbek (Cyrillic)", "Russian", "English". The `language` namespace already exists for the menu; check it and reuse what fits instead of duplicating.

Every `tCode` call needs a fallback (§6 of the shared rules): for notes use `notes.fallbackReason` / `notes.fallbackGap` / `notes.fallbackUnknown`, for flags `flags.fallback` ("Something in this post looks unusual").

## 3. Shared helpers (pure, unit-tested)

`src/lib/dates.ts` (take `locale: Locale` and use `localeInfo[locale].tag`):
- `formatAgo(iso, now, locale)`: "5 minutes ago", "2 hours ago", "yesterday", "3 days ago" via `Intl.RelativeTimeFormat(tag, { numeric: "auto" })`; 7 days or older → `formatDay`.
- `formatDay(iso, locale)`: "Mon, 28 Sep" (`weekday: "short", day: "numeric", month: "short"`), with the year only if it isn't the current year.
- `formatTime(iso, locale)`: "14:00" (24-hour in every language: `hourCycle: "h23"`).
- `dayLabel(iso, now, locale)`: "Today" / "Tomorrow" (from the catalog, `today.day.today` / `today.day.tomorrow`, so you pass `t`) or the weekday and date.
- `greetingFor(hour)`: `"morning" | "afternoon" | "evening"` (5–11 morning, 12–17 afternoon, otherwise evening).

Use the browser's time zone (the candidates are in Uzbekistan; don't hard-code one).

`src/features/jobs/format.ts`:
- `formatSalary(v, i18n)` → `{ amount: string; period: string | null } | null` (null when there are no numbers).
  - UZS amounts of 1,000,000 or more are shown in millions with at most one decimal, in the locale's decimal format: 14,000,000 → "14", 14,500,000 → "14.5" in en, "14,5" in uz/ru. Template per language: `money.millionUzs` = en "{amount}M UZS", uz "{amount} mln so‘m", uz-Cyrl "{amount} млн сўм", ru "{amount} млн сум".
  - UZS below a million: grouped number + `money.uzs` ("UZS" / "so‘m" / "сўм" / "сум").
  - USD, EUR, RUB: `Intl.NumberFormat(tag, { style: "currency", currency, maximumFractionDigits: 0 })`.
  - Range with an en dash: "14–18M UZS" (convert both ends to millions once, then join: `money.range` "{from}–{to}"). Only min: `money.from` "from {amount}"; only max: `money.upTo` "up to {amount}".
  - `period` from `money.period.<month|hour|day|week|year|project>`: "a month", "an hour", … ("oyiga", "в месяц", …).
- `salaryBasis(detail, t)`: the small text after the salary on the detail page: "a month, before tax, as stated in the post". Parts: the period; "before tax" / "after tax" from `salaryGross` (nothing when null); "as stated in the post" when `salaryText` is present. When there's no number: `salaryNegotiable` → "Salary negotiable", otherwise "Salary not stated".
- `placeLine(v, t)`: `[city, work.format]` joined with ", " ("Tashkent, hybrid"); empty string if neither.
- `noteText(i18n, note, kind: "reason" | "gap" | "unknown" | "excluded")`: `tCode("notes", …)` with the fallback for that kind.

Tests in `jobs.test.ts`: formatSalary (range UZS in en and ru, min only, max only, USD, below a million, null), salaryBasis (gross true/false/null, negotiable), formatAgo (minutes, hours, yesterday, a week → date), noteText fallback for an unknown code.

## 4. Today (`/today`, design D09-v2)

**Desktop (lg+)**: two columns at the top, the night band below.

Left column:
1. Meta line (`text-ink-3`): "Good morning, Aziza · Monday, 28 September". Greeting by the local hour (`today.greeting.morning|afternoon|evening` with `{name}`), first name only (first word of `today.name`); without a name, just "Good morning". Date via `Intl.DateTimeFormat(tag, { weekday: "long", day: "numeric", month: "long" })`.
2. Hero title (`font-display font-medium text-display-md lg:text-display-xl`), chosen by state (write a pure `headlineState(today)` in `today.ts` and test it):
   - `prepared.length > 0`: plural `today.title.prepared`: "{count} job is worth your time today." / "{count} jobs are worth your time today." Lead: "Overnight I read {vacancies} new vacancies. These {count} fit what you asked for, and each application is prepared." plus a second sentence from the assistant mode (`assistantMode(useAssistant().data)`): for `approve`/`prepare`/`suggest`/`test`: "Nothing goes out until you approve it."; for `autopilot`: "Autopilot sends only what fits your rules, and you can undo each one."
   - no prepared, `topMatches.length > 0`: "{count} jobs fit you today." Lead: "Overnight I read {vacancies} new vacancies. Open one to see why it fits, then decide."
   - nothing: "Nothing new fits yet." Lead: "Overnight I read {vacancies} new vacancies and none fit your rules. I’ll keep looking and tell you as soon as one does." with two quiet links: "Check what I look for" (→ `/onboarding/preferences` for now; step 6 moves it to Profile) and "Add a job yourself" (→ `/jobs`, with a hash that focuses the "Saw a job I missed?" field).
   - `paused` (from `today.paused`): above the title, an apricot-soft panel: "I’m paused. I’m not preparing or sending anything." + a `Resume` button (`useSetPaused`, not optimistic, announce the result). Keep the rest of the page.
3. Links row: "See all {count} matches →" (→ `/jobs`; count = `counts.new` from the feed query with `tab: "new"`, the same query key the Jobs page uses so the cache is shared; hide the number while it loads).
4. Needs-you notes (only non-zero ones), small apricot lines with a link to `/applications`: `failed` "{count} application couldn’t be sent", `unconfirmed` "{count} may not have been sent. Please check.", `scheduled` (lime, not apricot) "{count} will be sent soon. You can still undo."

Right column: **TodayStack** (the D09 card stack, as in the design and `MatchStack.tsx`):
- Items: `prepared` first (ready to review), then `topMatches`, at most 3 (write `stackItems` in `today.ts`; `features/onboarding/stack.ts` has a similar one; generalize it and use it from both places if that's clean, otherwise keep a separate one).
- Front card: CompanyTile + company (or "Company not named") and "1 of N" on the right; title (display, 1.75 rem); salary + place line ("14–18M UZS a month · Tashkent, hybrid"); the first reason as a sentence (`noteText`); for a prepared item, a lime check line: "CV, message in {language} and {count} answers are ready" (plural on answers; without answers: "CV and message in {language} are ready").
- Front card actions:
  - prepared item: primary **"Review and send →"**. In this step it links to `/jobs/$vacancyId` (the job detail); **step 5 changes it** to the review screen. Quiet **"Skip"**: withdraws the prepared application: `POST /api/v1/applications/{applicationId}/status { status: "withdrawn" }` (valid from `prepared`). Confirm first with a small AlertDialog: "Don’t send this application? You can still find the job in Jobs." Not optimistic; after success invalidate `today` and announce.
  - match item: primary **"See why →"** (→ `/jobs/$vacancyId`); quiet **"Skip"** opens `SkipMenu` (decision `skip` with an optional reason).
  - After a skip, the next card comes forward (`animate-rise`); the counter updates.
- Behind cards: one-line labels "{company} · {title}", `aria-hidden` (they are decoration; the front card is the only interactive one). Add a visually hidden list or a "Next: {title}" note so screen readers know more are waiting.
- Empty stack: don't render the stack; the headline state "nothing" covers it. On desktop, put a quiet DotField or nothing there; don't invent content.

**Night band** (`Horizon.tsx`), full content width, `rounded-horizon bg-night text-on-night on-night`, `px-8 py-10 lg:px-14 lg:py-14`, placed below the columns (the design lets the stack overlap its top edge on desktop; do that with a negative margin only if it stays clean at every width, otherwise don't overlap):
- Left, when `nextInterview`: apricot `dayLabel` ("Tomorrow"), the time huge (`font-display text-apricot text-[4.5rem] lg:text-[5.5rem] tabular-nums leading-none`), then "Interview with {company}" (or the title when company is null), "{title} · {format} · {minutes} minutes" (`interviews.format.*`: add `online` "online", `in_person` "in person", `phone` "by phone" in a small `interviews` namespace now; step 6 extends it), practice dots (`questions` dots, the first `practiced` in lime, the rest `bg-white/20`) with "{practiced} of {questions} likely questions practised", and a lime link "Continue practice →" (→ `/interviews`). With `questions === 0`: "Prepare for it →".
- Left, without an interview: "No interviews yet." in `text-on-night-2` and one line: "When an employer invites you, add it in Applications and I’ll help you prepare." Keep it small.
- Right: "Last 7 days" and three numbers with arrows between them: `applied` "sent", `responses` "replied", `interviews` "interview"/"interviews" (plural), numbers `font-display text-[3rem]`, `useCountUp` when the band scrolls into view (`useInView`). Under them: "{matched} matches in the last 7 days." (The design's sentence about portfolio links needs data the API doesn't have: leave it out.)

**Phone**: one column: meta line, title (`text-display-md`), lead, the stack (full width, aspect ratio smaller: about 20 rem tall), links, needs-you notes, then the night band with the interview block above the numbers.

**States**: `QueryState` on `useToday()` with a skeleton shaped like the page (two text lines + a tall card + the band). Error and offline come from QueryState.

**Leave out**: "Why these three?", the sample sentence about portfolio replies, source and time on the stack card (Today's items don't include them).

## 5. Jobs (`/jobs`, design D09-P01)

Route search: `validateSearch` → `{ tab: "new" | "saved" | "applied" | "skipped" }`, default `"new"`, unknown values → `"new"`.

**Header**: title from `counts.new`: plural `jobs.title` "{count} job fits your rules." / "{count} jobs fit your rules."; zero: "No jobs fit your rules yet." Lead (only when Today has loaded; don't block the page on it): "Picked from {vacancies} new vacancies overnight." + when `prepared.length > 0`: "{count} already have applications ready for you." (plural).

**Tabs**: pills as links with search params: "Fits you {new}", "Saved {saved}", "Applied {applied}", "Skipped {skipped}". Active: `bg-ink text-white` with the count in lime; inactive: text `text-ink-2` with the count in `text-ink-4`. `aria-current="page"` on the active one. Horizontal scroll inside the row on narrow phones is fine (only the row, not the page).

**List** (`useInfiniteQuery`, 20 per page, `getNextPageParam` from the offset and the tab's count; "Show more" button at the end, not infinite scroll):
- Tab `new`: two sections. "Ready for your review": items whose `vacancy.id` is in `today.prepared[].vacancy.id` (so the candidate reviews them first); "Worth a look": the rest. Hide a section header when it has no items.
- Other tabs: one list, newest decision first (the API's order).

**JobCard** (white card, `rounded-card`, `p-5 sm:p-7`, gap-3 between cards, no shadow):
- CompanyTile; title line: **Title** + " at Company" (company in regular weight, `text-ink-2`; without a company only the title); meta line (`text-ink-3 text-[0.9375rem]`): place line · `formatAgo(firstSeenAt)`.
- Right side (below the title on phones): the salary amount (bold, tabular) and the period under it; or "Salary not stated" (`text-ink-3`).
- Notes (max two lines): the first reason with a lime check dot; then the first gap with an apricot dot, or, when there's no gap, the first unknown with a hollow ring. Warning/danger flags: one apricot line (danger: `text-danger`) with the first flag's text.
- Actions (right, vertically centred; on phones a row under the notes):
  - `new`: Save (icon button, bookmark; `aria-label` "Save {title} at {company}"), Skip (icon button, close icon, opens SkipMenu), and a primary "Review" link to the detail page.
  - `saved`: "Remove from saved" (decision `none`) and "Review".
  - `skipped`: the skip reason in `text-ink-3` if there is one, and "Undo skip" (decision `none`).
  - `applied`: "Applied {ago}" (`decidedAt`) and "Open" to the detail page (step 5 changes it to the application).
- The title is the card's main link (stretched link pattern, §5 of the shared rules); the icon buttons sit above it.
- After a decision succeeds: invalidate the feed (all tabs, the counts change) and `today`; announce ("Saved.", "Skipped. I’ll show fewer jobs like this.", "Moved back to your list."). Buttons show `busy` while the request runs. Decisions are small and reversible; don't show them before the server confirms, but keep the card in place with a busy state rather than flickering.

**SkipMenu**: a Radix DropdownMenu (reuse `components/Menu.tsx`) titled "Why skip it? (optional)" with the five reasons and "Skip without a reason". Each item sends the decision.

**Right column** (`RulesPanel.tsx`, lg+ on the right, `w-[22rem]`; below the list on phones):
- "What I look for" + "Edit" link (→ `/onboarding/preferences` for now; step 6 changes it). White chips: each target role; "From {salary} a month" when `salaryMin` (use `formatSalary` with min only); places and formats together ("Tashkent or remote": join locations and formats with the catalog's "or"); schedules.
- "Never": apricot-soft chips for `blockedCompanies` and `dealBreakers`. Hide the group when both are empty.
- "Left out by your rules" (only when `overnight.leftOut` has entries): each code with its label, its count (tabular, right) and a thin bar under it (track `bg-ink/10`, fill `bg-ink`, `likely_scam` fill `bg-apricot`), width proportional to the largest count. The design titles this "Why the other 1,278 didn’t fit"; we can't count the vacancies that never matched, so use the honest title "Left out by your rules overnight".
- "Saw a job I missed?" (id `add`, so `/jobs#add` scrolls to it and focuses the field): a textarea "Paste a link or the vacancy text", button "Check it". If the value is a single URL (`/^https?:\/\/\S+$/`), send `{ url }`, otherwise `{ text }` (at least 30 characters; otherwise show "Paste the whole vacancy text or a link"). While it runs: "Reading the vacancy…" (can take up to half a minute). On success navigate to `/jobs/$vacancyId`. Errors: `not_a_vacancy` "I couldn’t find a vacancy in this text. Paste the vacancy itself or a link.", `unreadable_link` "I couldn’t open that link. Copy the vacancy text and paste it instead." If Telegram is on (`useQuery(authConfigQueryOptions).data` has `telegramEnabled` and `botUsername`; see `features/landing/useBotLink.ts`), add under it: "You can also forward posts to @{bot}."

**States**: QueryState per tab. Empty tabs: `new` "No new jobs fit right now." + "I read new vacancies all day. I’ll tell you when one fits." + the "Saw a job I missed?" hint; `saved` "Nothing saved yet." + "Save a job to come back to it later."; `skipped` "Nothing skipped."; `applied` "You haven’t applied anywhere yet."

**Leave out**: the Telegram channel / HH.uz source per card (the summary has no source), coloured logos.

## 6. Job detail (`/jobs/$vacancyId`, design D09-P02)

Loader-free: query `GET /vacancies/{id}` in the component through QueryState. A 404 shows an EmptyState "This job isn’t in your list" + link "All jobs".

**Left column** (`lg:pr-16`, max ~46 rem):
1. Back link "← All jobs" (→ `/jobs`, keep it simple).
2. CompanyTile + company name; under it `text-ink-3` the location text (`locationText` or city). The design shows an industry line; the API has none; leave it out.
3. Title: `font-display font-medium text-display-md lg:text-display-lg`.
4. Salary row: amount in `font-display text-display-sm` + `salaryBasis` in `text-ink-3` beside it (wraps under it on phones). Without a salary: `salaryBasis` only, as an apricot line (unknown = unknown).
5. Chips (white): location, format (+ schedule), "{n}+ years" when `experienceYearsMin`, and an apricot chip "Apply by {day}" when `deadline`.
6. **Status banner** when `vacancy.status !== "active"`: apricot-soft "This vacancy has expired." / "This vacancy was removed by its source." + "I keep it here for your records." Apply is disabled.
7. **The post** (white card): header with a round icon (telegram for `kind === "telegram"`, briefcase for `hh`, document otherwise), `sourceTitle` (or the kind's name), and "{kind name} · {ago(postedAt)}" + " · also on {other source titles}" when there are several sources. Body: `description` with `whitespace-pre-line`, `text-[0.9375rem] leading-relaxed`; longer than ~1,200 characters → clamp and show "Show the whole post". Footer: "Open the original post ↗" for the first source with a `url` (`target="_blank" rel="noopener noreferrer"`).
8. "What they ask for" (white card, only if any exist): skills as chips, "Languages: …", "Experience: {n}+ years". Requirements, responsibilities and benefits as short lists only when `description` is empty (otherwise the post already says it).

**Right column: "My read"** (night card, `rounded-horizon` or `rounded-card`, `bg-night text-on-night on-night p-8 lg:p-10`, sticky at `lg:top-8`):
- Eyebrow "My read" (`text-on-night-3`), then the level (`jobs.level.*`) in `font-display text-display-sm` with a lime dot after it for strong/good (apricot dot for possible, none for low), and one line under it by level: strong "One of your best matches.", good "A good match, with a few gaps.", possible "Some of it fits. Check the gaps.", low "Probably not for you."
- If `match.excludedBy`: first an apricot line "This doesn’t fit your rules: {reason}".
- NoteList (night variant): reasons (lime check circles), gaps (apricot dot) and unknowns (hollow ring, `text-on-night-2`). For gaps with codes `skills_missing`, `language_missing`, `your_experience_unknown`, add a lime link under the gap: "Answer in your profile" (→ `/profile`; the page is a placeholder until step 6, which is fine).
- Safety box (`bg-night-raised rounded-panel p-5`): with no warning/danger flags: shield icon (lime) + "I found no warning signs in this post." With flags: apricot shield + "Be careful:" + the translated flags (danger ones first). Never say "legitimate" or "safe"; we can't know that.
- Actions:
  - `match.decision !== "apply"`: primary lime **"Apply"** (→ ApplyFlow), secondary night **"Save"** / **"Saved"** (toggle, `aria-pressed`), quiet **"Skip"** (SkipMenu; after success navigate to `/jobs` and announce).
  - `match.decision === "apply"`: primary lime **"Open application"**: calls the idempotent `POST /matches/{id}/applications` to get the application, then (this step) shows its state inline (see ApplyFlow); step 5 changes this to navigate to the review screen.
  - Vacancy not active: no Apply; keep Save/Skip.

**ApplyFlow** (`features/jobs/ApplyFlow.tsx`):
1. `POST /api/v1/matches/{matchId}/applications {}` (busy button, not optimistic).
2. 409 `recent_application_to_employer` → AlertDialog: "You applied to {company} recently." + "Apply again anyway?" [Apply again] [Cancel] → retry with `confirmRepeat: true`.
3. 409 `likely_scam` → AlertDialog with apricot styling: "This vacancy shows signs of a scam." + the translated flags + "Never pay an employer or share card details. Apply anyway?" [I understand, apply] [Don’t apply] → retry with `confirmRisk: true`.
4. 409 `blocked_company` → inline: "This company is on your “Never” list." + link "Edit the list". 409 `no_apply_method` → "The post doesn’t say how to apply." + "Open the original post ↗".
5. Success (`preparing`): replace the actions with a lime status: "Preparing your application: a CV and a message for this job…" and poll `GET /api/v1/applications/{id}` every 3 s (stop at any status other than `preparing`, at most 40 tries). When `prepared`: "Your application is ready to review." + link to `/applications` (step 5 replaces this with the review screen). When `failed`: apricot "I couldn’t prepare it." + "Try again" (`POST /applications/{id}/retry`).
6. Invalidate the feed and `today` after the application starts.

**Phone order**: back link, header (company, title, salary, chips), status banner, **My read** card (it's the point of the page), the post, "What they ask for". The action buttons stay at the bottom of My read; also repeat a sticky bottom bar with the primary action only if the card is far from the fold (skip this if it gets complicated).

**Leave out**: the "Original / English" translation toggle (no translation API), company industry and size, "One of the three best matches this week" (no data).

## 7. E2E: `e2e/jobs.spec.ts` (desktop project)

Setup in `beforeEach`: register a fresh user, finish onboarding with `PUT /profile/preferences` (roles "Product designer", location "Tashkent", salary 10,000,000 UZS a month; see §7 of the shared rules), then `POST /vacancies/manual` with a clear vacancy text, for example:

```
Product Designer — Meridian (Toshkent, gibrid)
Meridian jamoasiga Product Designer kerak.
Talablar: marketplace yoki e-commerce sohasida 2+ yil tajriba, Figma, prototiplash.
Ish haqi: 14–18 mln so‘m. Rezyume: hr@meridian-test.uz
```

Keep the returned `vacancyId` and `matchId`. Give this call a 60 s timeout.

One test, in order:
1. `/jobs`: the card for "Product Designer" is visible under "Fits you".
2. Click Save on it → "Saved" tab count becomes 1; open the Saved tab (link) → the card is there.
3. Open the job (title link) → heading level 1 "Product Designer", "My read" visible, the salary "14–18M UZS" visible.
4. Click "Apply" → the preparing status appears (don't wait for AI; assert the status text, then check via API that `GET /applications/{id}` exists, using the id from the POST response if you capture it, or `GET /api/v1/applications`).
5. `/today`: the page renders a level-1 heading (any of the headline states).

Delete the account in `afterEach`. Run: `pnpm e2e e2e/jobs.spec.ts --project=desktop`.

## 8. Done when

- [ ] Backend change done with a test; `backend: pnpm check` green; `schema.d.ts` regenerated.
- [ ] Today, Jobs (4 tabs, show more, rules panel, add a vacancy), Job detail (my read, safety, apply flow with all refusals) work against the real backend, in the D09 style, at 1440 and 390 px.
- [ ] All new strings in four catalogs; `pnpm check` green (i18n tests included); `pnpm format` run.
- [ ] `e2e/jobs.spec.ts` passes on desktop.
- [ ] PROGRESS.md, PLAN.md notes (job feed, job details, Apply/Save/Skip on the web), frontend/README.md updated.
- [ ] Commit: `Frontend step 4: Today, Jobs and Job detail` (body: screens, the `/today` leftOut addition, what was left out and why).
