# Step 6a: Interviews and Profile

Read `prompts/frontend/00-shared-rules.md` first. Steps 4 and 5 must be committed.

`FRONTEND_PROMPT.md` lists one big step 6. It is split in two commits: **6a** (this file: Interviews, Profile with facts, CV, saved answers, preferences, plus "Your week") and **6b** (Assistant settings, Account settings, notification inbox).

**Goal**: the candidate prepares for interviews (schedule, calendar file, a brief, practice with feedback) and manages what the assistant knows about them (facts, CV, CV review, saved answers, what to look for).

**Designs**: `dashboard-concepts/D09-P05-v1-interviews.png`, `D09-P06-v1-profile.png`. The onboarding screens (`D09-O03`, `D09-O04`) and their code show how facts and preferences look when edited.

**No backend changes in this step.**

---

## 1. Files

```
frontend/src/
  api/types.ts                              + Interview, InterviewPrep, PracticeQuestion, PracticeFeedback, Answers,
                                              CvReview, WeeklyReport, SkillGaps aliases
  features/interviews/queries.ts            list(when), one, create, update, remove, prep, practice
  features/interviews/interviews.ts         pure: featured(interviews, now), practisedCount(prep), toStartsAt(date, time),
                                              splitUpcomingPast(items, now)
  features/interviews/interviews.test.ts
  features/interviews/InterviewHorizon.tsx  the night card (time, title, calendar, prep progress)
  features/interviews/Brief.tsx             "Know before you go"
  features/interviews/PracticeStack.tsx     question stack + write answer + feedback
  features/interviews/InterviewForm.tsx     add / edit an interview
  features/profile/queries.ts               review, answers (+ save, delete), skill gaps, weekly report
  features/profile/profile.ts               pure: profileSummary(facts), sourceLabel(fact), reviewAction(item)
  features/profile/profile.test.ts
  features/profile/*.tsx                    the profile's cards (see §4)
  features/onboarding/PreferencesForm.tsx   moved out of routes/onboarding/preferences.tsx (see §5)
  features/onboarding/CvUpload.tsx          moved out of routes/onboarding/cv.tsx (see §6)
  features/onboarding/MorningTime.tsx       moved out of routes/onboarding/done.tsx (reuse in 6b)
  routes/_app/interviews.tsx                replace the placeholder
  routes/_app/interviews_.$interviewId.tsx  new
  routes/_app/interviews_.new.tsx           new: search { applicationId?: string }
  routes/_app/profile.tsx                   replace the placeholder
  routes/_app/profile_.cv.tsx               new: replace the CV
  routes/_app/profile_.answers.tsx          new: saved answers
  routes/_app/profile_.preferences.tsx      new: what I look for (full form)
  routes/_app/applications.tsx              + "Your week" section (weekly report + skill gaps link)
  i18n/messages/*.ts                        namespaces: interviews (extend), profile (+ errors)
e2e/interviews-profile.spec.ts
```

## 2. API

| Call | Notes |
| --- | --- |
| `GET /interviews?when=upcoming\|past\|all` | `items[]`: `id, applicationId, vacancyId, title, company, startsAt (ISO), durationMinutes, format: online\|in_person\|phone, location, meetingUrl, contactName, notes, status: scheduled\|done\|cancelled, outcome: waiting\|next_round\|offer\|rejected\|null, prep` |
| `prep` | `null` or `{ brief { role: string[], company: string[], sources[{label, url}] }, questions[{ id, question, why, outline[{text, factIds}], practice[{ answer, feedback, at }] }], language, generatedBy, generatedAt }` |
| `POST /interviews` | body: `startsAt` (ISO **with offset**, required), `title` (required when there's no `applicationId`: error `title_required`), `company`, `durationMinutes` (5–600), `format`, `location`, `meetingUrl`, `contactName`, `notes` (≤ 3,000), `applicationId`. Linked to an application, it takes the job's title and company and moves the application to Interview. 201 `{ interview }` |
| `GET/PATCH/DELETE /interviews/{id}` | PATCH also takes `status` and `outcome` (outcome `offer`/`rejected` updates the application too) |
| `GET /interviews/{id}/calendar.ics` | a plain link (download) with a one-hour alarm |
| `POST /interviews/{id}/prep` | prepares (or prepares again) the brief and likely questions. AI: can take 10–40 s. **Replaces earlier practice** |
| `POST /interviews/{id}/practice` `{ questionId, answer }` (1–5,000 chars) | `{ feedback { score 1–5, strengths[], improvements[], suggestion \| null }, practiced, total }`. AI: a few seconds. Keeps the last three attempts per question |
| `GET /profile` | `facts[]` (kind, text, data, source: cv\|candidate\|answer, status: suggested\|confirmed\|rejected, createdAt), `preferences`, `documents[]` |
| `POST /profile/facts`, `PATCH /profile/facts/{id}`, `POST /profile/facts/confirm { ids? }` | already wrapped in `features/onboarding/queries.ts` (`useAddFact`, `useEditFact`, `useConfirmFacts`) |
| `GET /profile/review` | `{ score 0–100, items[{ code, severity: important\|suggestion, factId?, params? }] }` |
| `GET /profile/answers` | `{ answers[{ id, key, question, answer, updatedAt }], suggested[{ key, question }] }` (questions in the candidate's language) |
| `PUT /profile/answers/{key}` `{ answer, question? }`, `DELETE /profile/answers/{key}` | key: `^[a-z][a-z0-9_]{1,49}$`. For the candidate's own question use `custom_${Date.now().toString(36)}` and send `question` |
| `GET /insights/skill-gaps` | `{ jobsConsidered, items[{ skill, count, share (0–1) }] }` |
| `GET /reports/weekly` | `{ from, to, current { matched, applied, responses, interviews }, previous {…}, suggestions[{code, params}] }` |

**Codes to translate**:
- `profile.review.<code>` (CV review, params in `backend/src/modules/profile/review.ts`): `confirm_suggested_facts {count}`, `experience_dates_missing {title}`, `experience_description_missing {title}`, `experience_add_results {title}`, `explain_gap {from} {to}`, `add_skills {have}`, `add_summary`, `add_experience`, `add_education`, `add_languages`, `add_contact`, `add_achievement`. Write them as friendly suggestions: "Add dates to “{title}”", "Say what changed because of your work at “{title}”: a number helps", "Explain the gap from {from} to {to}".
- `applications.weekly.<code>` (weekly suggestions, from `weeklyReport` in `backend/src/modules/insights/service.ts`): `review_matches {count}` ("{count} jobs fit you this week, but you haven’t applied yet."), `low_response_role {role} {applied}` ("{applied} applications as “{role}” and no replies yet. Want me to adjust the CV for it?"), `learn_skill {skill} {share}` ("{share}% of jobs that fit you ask for {skill}."), `follow_up {count}` (plural: applications waiting for a follow-up), `add_summary` ("Add a short summary to your profile. Employers read it first.").
- `interviews.format.*` (started in step 4), `interviews.outcome.<outcome>`: waiting "Waiting to hear", next_round "Next round", offer "Offer", rejected "Not selected"; `interviews.status.cancelled` "Cancelled".
- `errors.title_required` "Add the job title or choose the application."

## 3. Interviews (design P05)

### `/interviews`

Queries: `upcoming` and `past` (two lists; `featured` = the first upcoming `scheduled` interview by `startsAt`).

1. **InterviewHorizon** for the featured one (night card, `rounded-horizon bg-night text-on-night on-night p-8 lg:p-12`, three columns on lg, stacked on phones):
   - Left: `dayLabel(startsAt)` in apricot ("Tomorrow"), the time `font-display text-apricot text-[4.5rem] lg:text-[6rem] tabular-nums leading-none`, the full date under it (`text-on-night-2`, `weekday long, day, month long`).
   - Middle: "Interview with {company}" (`text-[2rem] font-semibold`; title when no company), "{title} · {format} · {minutes} minutes", "With {contactName}" when present, location for in-person. Actions: **"Add to calendar"** (`night` button, calendar icon, link to `calendar.ics`), **"Join the call"** (`lime` button, only with `meetingUrl`, new tab). The design's "Message the recruiter" needs a contact we don't have; leave it out.
   - Right: "Your preparation", "{practised} of {total}" in `font-display` (the "of {total}" part in `text-on-night-3`), dots (practised lime, the rest `bg-white/20`), "likely questions practised". Without prep: "Not prepared yet".
2. Under it, two columns (lg): **Brief** (left, `lg:w-[26rem]`) and **Practice** (right). On phones: Practice first (it's the action), then Brief.
3. "Coming up" (other upcoming) and "Past" lists: white rows: date + time (apricot time), "{company} · {title}", status/outcome; row links to the detail. Past interviews still `scheduled` show "How did it go?" with four small chips (outcome) → `PATCH { status: "done", outcome }`.
4. Header actions: "Add an interview" (secondary, → `/interviews/new`).
5. Empty (no interviews at all): EmptyState "No interviews yet." + "When an employer invites you, add it here. I’ll write a short brief and the questions they’re likely to ask, and you can practise." + primary "Add an interview".

### `/interviews/$interviewId`

The same layout for one interview (horizon, brief, practice), plus: "Edit details" (opens InterviewForm prefilled; PATCH), "Cancel interview" (`PATCH { status: "cancelled" }`, confirm), "Delete" (DELETE, confirm, → `/interviews`). A link back "← Interviews". A cancelled interview shows a quiet banner and no practice actions. Linked to an application: a link "Open the application".

### Brief ("Know before you go")

- `prep.brief.role` and `prep.brief.company` as short paragraphs (`text-lg leading-relaxed`), role first, with section labels "The role" / "The company". Then "Sources" with each `sources[].label`, linked when `url` exists (new tab). The design shows a source per line; the API gives one list; show it once at the end.
- The brief is built only from the vacancy (the API says so). Say it once in `text-ink-3`: "From the vacancy and public sources I found. Check anything important."
- Without prep: a white card "I haven’t prepared this interview yet." + primary **"Prepare me"** → `POST prep` (busy; show a calm reading state: "Reading the vacancy and writing likely questions…"; the request can take up to 40 s, so keep the button busy and don't time out before 60 s). With prep: quiet "Prepare again" → AlertDialog "This writes new questions and clears your practice answers." → `POST prep`.

### PracticeStack (the D09 stack, one question at a time)

- Header row: "Practice" and "Question {n} of {total}".
- Front card (white, `shadow-card`): eyebrow "Likely question"; the question (`text-2xl sm:text-[1.75rem] font-semibold leading-tight`); "Why they may ask: {why}" (`text-ink-2`); the outline points with lime dots ("Start with the decision, then the research…"). Behind it, the next two questions peek out (lime, then night-card), labelled "{number} · {question}" (truncate), `aria-hidden`.
- Actions: primary **"Write my answer"** → a textarea (8 rows, `bg-canvas rounded-panel`) with "Get feedback" (busy: "Reading your answer…") → `POST practice` → the feedback panel inside the card: the score as five small dots (lime for the score, `bg-ink/10` for the rest) with "{score} of 5", "What worked" (lime check list), "What to improve" (apricot dot list), and the suggestion as a quote in `bg-lime-soft rounded-panel p-4` when present. Then "Try again" (keeps the text) and "Next question". Quiet **"Next question"** is always there; after the last question: "Back to the first".
- Practised questions (with at least one attempt) show a lime check "Practised" in the card's corner and the last attempt's score.
- Update the horizon's "{practised} of {total}" from the practice response (`practiced`, `total`) and invalidate the interview.
- **Leave out** "Practise out loud" (no audio in the API).

### InterviewForm (`/interviews/new`, and edit)

No design: extend the onboarding form style (`FormRow` from `features/onboarding/parts.tsx`, white inputs, pill toggles, sticky footer on phones with "Save" / "Cancel").

Fields: **Application** (select: the candidate's applications with status `submitted`, `viewed`, `responded`, `interview` from `GET /applications`, shown "{title} · {company}", plus "Not linked"; preselected from `?applicationId=`). **Job title** and **Company** (shown only when not linked; title required then). **Date** (`<input type="date">`, required) and **Time** (`<input type="time">`, required) → `toStartsAt(date, time)` = `new Date(`${date}T${time}`).toISOString()` (tested; local time). **Duration** (select 15, 30, 45, 60, 90 minutes; default 45). **Format** (three toggle chips: Online / In person / By phone; default online). **Meeting link** (online only; `type="url"`) or **Address** (in person). **Who you’ll meet** (optional). **Notes** (optional, 3,000 max). Save → POST (or PATCH) → navigate to the detail page → announce "Interview added. I can prepare you for it." and show "Prepare me".

**Link from step 5**: in the application DetailView, the note after "They invited me to an interview" becomes a link: "Add the date →" (`/interviews/new?applicationId={id}`). The tracker's "Prepare" action for `interview` rows goes to `/interviews`.

## 4. Profile (`/profile`, design P06)

Two columns on lg (`lg:grid-cols-[22rem_1fr] gap-16`); on phones the left column comes first, but compact.

**Left column**
1. Avatar: a `size-24 sm:size-32` circle, `bg-apricot-soft text-apricot-ink font-display`, with `initialOf(name, locale)` from `features/session/user.ts`.
2. Name (`font-display text-display-md`), from `displayNameOf(user)`; under it `profileSummary(facts)` (tested): "{headline} · {years} years · {city}" from confirmed facts (headline text, `summary.data.totalYears` with plural, location city), leaving out missing parts.
3. "Languages": each confirmed language fact as a row: language on the left, level (`data.level`) on the right in `text-ink-3` (see `languageLabel` in `features/onboarding/facts.ts`).
4. A white card of links (rows with icon tile, title, one line, chevron), design P06:
   - **Your CV**: the latest document's file name (or "Your answers" for the questions CV; see `documentName`), "Updated {day}" → `/profile/cv`.
   - **Tailored CVs**: "{count} versions, one per application" (count of applications that aren't `preparing`, from the applications list) → `/applications`.
   - **Saved answers**: "{count} answers" → `/profile/answers`.
   - **What I look for**: the first role and the city ("Product designer · Tashkent") → `/profile/preferences`.

**Right column**
1. Title "What I know about you", lead "I only use facts you’ve confirmed. Change anything, any time."
2. **New facts to check** (only when some facts are `suggested`, for example after a new CV): apricot-soft card "{count} new facts from your CV", the facts as chips/rows with remove, and primary "Looks right" → `useConfirmFacts()` with their ids.
3. **Things I don’t know yet** (apricot-soft card, one at a time, design P06): `openQuestions(latest.questions, facts)` from `features/onboarding/facts.ts`. "{n} things I don’t know yet" eyebrow and "1 of {total}"; the question (`text-xl font-semibold`); a textarea + "Save" (→ `useAddFact` kind `other`, `data: { question }`, same as onboarding's MissingCard; reuse it if you can make it fit) and quiet "Ask me later" (next question; local only). The design's quick-answer chips need yes/no questions we don't have; use free text.
4. **How strong your CV is** (white card): a lime bar of `score` out of 100 with "{score} / 100", and up to three items (important first) as sentences (`profile.review.*`) with an action from `reviewAction(item)` (tested): with a `factId` → "Edit" scrolls to that fact and opens its editor; `add_*` → "Add" opens the add form of that section; `confirm_suggested_facts` → scrolls to "New facts to check". "Show all {count}" expands the rest. Hide the card when there are no items ("Your CV covers the basics." in `text-ink-3` instead).
5. **Experience** (section label + "Add" on the right): a white card with one row per confirmed experience fact: title (semibold), "{company} · {period}" (`periodOf` from onboarding/facts.ts), and on the right a source label (`sourceLabel(fact)`, tested): `cv` "From your CV", `candidate` "You told me · {day}", `answer` "From your answer · {day}", with a lime check circle. Each row is editable in place and removable: reuse `JobRow` from `features/onboarding/FactsParts.tsx` (it isn't exported yet: export it, and extend it with an optional `source` slot rather than copying it; the same for `OtherRow` below). "Add" opens an empty JobRow editor that creates the fact (`useAddFact` kind `experience`, `data { title, company, start, end, current }`).
6. **Skills** (label + nothing else): white chips with remove, plus `AddChip` "Add a skill". Suggested (not confirmed) skills: apricot chip "{skill}: not confirmed" with a confirm action.
7. **Skills your matches ask for** (from `GET /insights/skill-gaps`, only when `items` isn’t empty): "In {jobs} jobs that fit you, these came up most:" and up to 5 rows: skill, a thin bar of `share`, "{percent}%"; each with "I have it" → adds the skill (`useAddFact` kind `skill`). This covers the plan's skill-gaps item.
8. **Education and other**: reuse `OtherCard` / `OtherRow` from FactsParts.

States: `QueryState` on the profile; the review, gaps and applications queries render their cards only when loaded (their errors show a small inline retry, not a page error).

## 5. What I look for (`/profile/preferences`)

1. Move `PreferencesForm` from `routes/onboarding/preferences.tsx` to `features/onboarding/PreferencesForm.tsx` with props `{ profile, firstTime, onSaved, footer }`, so onboarding keeps its exact behaviour (its e2e must still pass) and the profile page can use it.
2. In the profile version (`firstTime = false`), add the fields onboarding didn't show, as more `FormRow`s: **Schedule** (toggle chips: full time, part time, shifts, flexible → `schedules`), **Words to avoid** (chips + AddChip → `dealBreakers`; hint "I’ll leave out jobs that mention them"), **Tell me right away** (a toggle for `instantAlerts`, "Strong matches as soon as I find them"), **Morning shortlist** (`MorningTime`, moved from `routes/onboarding/done.tsx` into `features/onboarding/MorningTime.tsx` → `digestHour`; add an "Off" option that saves null if it has none).
3. Save keeps the page and announces "Saved. I’ll use this from now on."; the footer has "Save" and a back link "← Profile".
4. Update the step 4 links ("Edit" in the Jobs rules panel, "Check what I look for" on Today) to `/profile/preferences`.

## 6. Your CV (`/profile/cv`)

Move the reusable part of `routes/onboarding/cv.tsx` (the body that picks a file, uploads, polls the document and shows reading/read/failed) into `features/onboarding/CvUpload.tsx` with props `{ onProcessed, allowQuestions }`. Onboarding keeps its behaviour. The profile page uses it without the questions option: title "Replace your CV", lead "I’ll read the new one and ask you to check anything new. Nothing changes until you confirm it." When processed → navigate to `/profile` (the new facts appear under "New facts to check"). Show the current CV's name and date above the upload.

## 7. Saved answers (`/profile/answers`)

- Title "Saved answers", lead "I use these when an application asks. Change them any time."
- Saved answers: white rows: the question (semibold) and the answer (`text-ink-2`, clamp to 3 lines); "Edit" turns the answer into a textarea with Save/Cancel (PUT); "Delete" (confirm, DELETE).
- "Questions employers often ask": the `suggested` list; each opens an inline answer field (PUT with its key and question).
- "Add your own": question + answer fields → PUT with `custom_…` key and the question.
- Empty: "No saved answers yet." + "Answer a few common questions below and I’ll use them in your applications."

## 8. Your week (on `/applications`)

Under the tracker, a section "Your week" (`GET /reports/weekly`): the four numbers for the last 7 days with the change from the 7 days before ("+2" in lime-deep, "−1" in `text-ink-3`, no red), and the suggestions as sentences (`applications.weekly.*`) with a link where one makes sense (review_matches → `/jobs`, follow_up → the first application with no reply, learn_skill → `/profile`, add_summary → `/profile`). Hide the section when every number is 0 and there are no suggestions.

## 9. E2E: `e2e/interviews-profile.spec.ts` (desktop)

Setup: register, preferences via API (§7 of the shared rules), and add two confirmed facts through the API (`POST /profile/facts` kind `experience` with `data { title: "Product designer", company: "Bozor", start: "2022-01", current: true }` and kind `skill` "Figma").

1. `/interviews` → empty state → "Add an interview" → fill title "Product Designer", company "Atlas", a date 2 days ahead, time "14:00", Online → Save → heading or text "Interview with Atlas" visible; the "Add to calendar" link has an `.ics` href.
2. `/profile` → "What I know about you" visible; "Product designer" row visible with "You told me"; add a skill "User research" with the add-chip → it appears.
3. `/profile/answers` → answer the first suggested question → it moves to the saved list.

Don't call the AI (no "Prepare me" in the test). Run: `pnpm e2e e2e/interviews-profile.spec.ts --project=desktop`. Also re-run `e2e/onboarding.spec.ts` once, because you moved code out of the onboarding routes.

## 10. Done when

- [ ] Interviews list/detail/new, brief, practice with feedback, outcome, calendar link; Profile with facts, suggested facts, missing questions, CV review, skill gaps; Your CV; Saved answers; What I look for; Your week — against the real backend, in D09, at 1440 and 390 px.
- [ ] Onboarding still works (its e2e passes) after moving PreferencesForm, CvUpload and MorningTime.
- [ ] Four catalogs complete; `pnpm check` green; `pnpm format` run; the new e2e passes.
- [ ] PROGRESS.md, PLAN.md notes (fact bank editing, preferences, saved answers, CV review, interviews, weekly report, skill gaps), frontend/README.md updated.
- [ ] Commit: `Frontend step 6a: interviews and profile`.
