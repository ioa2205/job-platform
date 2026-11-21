# Hiring side v2 — build plan

Written 19 November 2026, after going through the code on `main` (after PR #28): the hiring workspace, the admin tools, the Telegram bot, the AI layer and the background jobs. Status: **not started**. The checklist at the end tracks progress.

The goal is to make the hiring (employer) side as strong as the candidate side. Employers get an assistant that:
- writes vacancies with them;
- reads every CV and orders applicants by evidence;
- makes sure everyone gets an answer;
- works from Telegram;
- helps the team run interviews and send offers.

The plan also adds the admin tools needed to keep all of this safe.

The landing page and the candidate side are out of scope. They change only where a hiring feature cannot work without them. Each such change is listed under **Candidate part** and kept small; section 6.8 lists them all.

Read these first, in order: `CLAUDE.md`, `PROGRESS.md`, `SECURITY.md`, `backend/README.md`, `frontend/README.md`, `EMPLOYER_ADMIN_PLAN.md` (sections 3, 4 and 8), then this file.

- Where this plan and `EMPLOYER_ADMIN_PLAN.md` disagree, this plan wins. Section 4 lists every decision that changed.
- The code is the truth about what exists; this plan is the truth about what to build. Check any file or function named here before relying on it.

## 1. In short

Today the hiring side works from start to finish, but it is a form and an inbox. Candidates have an assistant that does the work for them; employers have a tool that waits for them. This plan gives employers an assistant too. It:

- **writes the vacancy** from a few words, a photo of a printed notice or a voice note. It never invents pay or conditions. It checks the text before publishing and says what similar jobs pay.
- **reads every applicant's CV** and says in a few lines who the person is. It also shows which of the employer's must-haves the CV covers, quoting the CV's own words. Applicants are ordered by that, never by a percentage.
- **helps the employer answer** many people at once. When a vacancy closes, nobody is left waiting.
- **works from Telegram**: applicant cards with buttons, a morning brief, and forwarding a CV or a vacancy post to the bot.
- **keeps every applicant in one inbox**, including CVs that arrived in Telegram private messages, by email or on paper.
- **prepares interviews**: time options, question kits and feedback from each interviewer. It also sends real offers that reach the candidate's Offers screen.
- **shows how each vacancy is doing** and the one change most likely to bring more applicants.

There are fourteen milestones, H0–H13, in four phases. Phase 1 (H0–H4) makes the hiring side feel alive and smart, and it is what the first real companies should use.

AI costs about $2 per active company per month, and daily caps per company keep it bounded (section 5).

## 2. Where the hiring side stands

| Area | Today | Missing |
| --- | --- | --- |
| Writing a vacancy | Paste a post (rules first, then at most one AI call) or fill in a form; rule checks before publishing | Writing from a few words; advice on how to write it better; a pay comparison; must-haves |
| A vacancy | A row with its title and status. Clicking it opens the editor | A page of its own with numbers, applicants and what to change |
| Applicants | Newest first or "most skills mentioned"; the employer reads the whole CV | A summary and an evidence checklist per person, and ordering by must-haves |
| Answering | One person at a time; four rejection reasons | Answering many at once; telling everyone when the job is filled; nobody left "new" forever |
| Telegram | "New applicant" notes without a name; a daily reminder about waiting people | Cards with buttons; a morning brief; forwarding CVs and posts |
| Other applicants | Only applications sent on the platform | CVs from Telegram, email and paper in the same inbox |
| Interviews | One proposed time; no reminders for the employer | Time options; reminders; question kits; feedback from the team |
| Offers | Only a stage name | Offer details sent to the candidate, who answers them |
| Overview | New-applicant stack, the next interview, 7-day counts | "What needs you now", and a weekly report |
| Company | Name, about, links, verified mark, reply time | Logo, a public page, answer rate, the company's own channel |
| Team | Owner and recruiter roles; one shared note per applicant | An Interviewer role; assignment; notes with mentions |
| Admin | Verification, moderation, takedown, suspension, summary tiles | An AI pre-check for moderation; health and misuse signals; limits per company |

## 3. Principles

These extend `EMPLOYER_ADMIN_PLAN.md → 3. Principles`. When a detail is not specified, decide by them.

1. **The candidate still comes first.** Employers see only what a candidate sent them. For applicants an employer adds, that means what the employer already holds. Never the candidate's profile, preferences, other applications or match data.
2. **The employer decides; the assistant prepares.** The assistant never rejects, hides or contacts anyone, and never orders people by its own opinion. Every text it writes is shown to the employer before it goes anywhere.
3. **Evidence, not opinions.** Every statement the assistant makes about a person points to words in what that person sent, and code checks that those words are really there. No percentages, scores or "hireability".
4. **Blind by default.** When the assistant reads a CV for an employer, the model never receives the person's name, contacts, photo, age or birth date, marital status or nationality.
5. **Everyone gets an answer.** Closing a vacancy answers the people still waiting. Nobody stays "new" after a vacancy is gone.
6. **Telegram first.** Every daily task has a Telegram path: seeing a new applicant, deciding, reading the brief, adding a CV.
7. **Small numbers about candidates stay hidden.** When an employer sees a number derived from candidates' profiles, it is shown only from 10 upwards and rounded down (to tens, or hundreds from 1,000) with `coarse()` from `employers/reach.ts`, like the front-page counts.
8. **Bounded cost.** Every AI feature has a rules fallback, a per-company daily cap and a cache. Opening a page never calls a model; only the explicit buttons and background jobs named in this plan do.
9. **Same product.** D09 design, phone first at 360 px, works in the Telegram Mini App, four languages, and the assistant's calm first-person voice.

## 4. Decisions

All decisions were made for the owner after weighing costs and benefits. Changing one later is a configuration or copy change unless noted.

| # | Decision | Why | Before |
| --- | --- | --- | --- |
| D1 | AI writes vacancy drafts from a few words, a photo of a notice or a voice note. Facts (pay, schedule, place, format, benefits, experience) come only from the employer's own words, and code checks them. Anything else the assistant proposes is marked "Suggested" and must be kept or removed before publishing. | It's the help employers want most, and nothing gets invented. | Left out |
| D2 | Applicants are ordered by a must-have checklist backed by evidence (section 4.1). No percentages. | Employers need an order, and this one can be checked. | No ranking |
| D3 | Telegram applicant cards show the name as written in the CV, the summary and the must-haves count. Never contacts or files. | Acting from Telegram means knowing who it is. We use the full name rather than a "first name" because Uzbek and Russian CVs often put the surname first. Telegram keeps messages after we delete CVs, so contacts and files stay out. | No name |
| D4 | Employers can add CVs they received elsewhere, by uploading them or forwarding them to the bot. The employer confirms the person sent the CV for this vacancy. The same retention rules apply, the employer can delete it any time, and we never message these people. | It solves the empty-inbox problem from day one and makes the platform the one place where hiring happens. | Platform applications only |
| D5 | When a vacancy closes, the people still waiting are answered. By default the employer tells them at once ("tell them" is on). Otherwise, 14 days after the close they are marked "vacancy closed", which is not a rejection. | Principle 5, and honest status. 14 days is the window in which an expired vacancy can still be extended. | Silence |
| D6 | No chat inside the app. The assistant drafts messages that the employer sends from their own Telegram or reads out on a call. | Chat brings moderation work, and employers already use Telegram. | Same |
| D7 | Employers cannot search candidates. They can invite their own past applicants to a new vacancy, with limits and an opt-out. Searching candidates who opted in is designed in section 11 but not built. | It needs consent and the legal review. Past applicants have already given this employer their CV. | No search |
| D8 | Structured interviews: question kits, and feedback from each interviewer on the must-haves. Interviewers see colleagues' feedback only after submitting their own; owners and recruiters, who decide, always see it. | It's the most reliable way to compare people, and interviewers who can't read others' opinions first don't copy them. | Scorecards left out |
| D9 | AI spending gets an `employer` budget: a global daily cap (`AI_EMPLOYER_DAILY_USD`, default 5) and a per-company daily cap (`AI_COMPANY_DAILY_USD`, default 1, adjustable per company). The model tier for applicant reviews is a setting (`EMPLOYER_REVIEW_TIER`, default `main`). | Predictable costs that the owner can tune. | Employer calls used the candidate budget |
| D10 | The company's working language (Uzbek Latin, Uzbek Cyrillic, Russian or English) sets the language of everything the assistant writes for the team. Quotes stay in the CV's language. | One team reads one language, and evidence must be quoted exactly. | — |
| D11 | Exclusionary wording (age, gender, looks, marital status, nationality, religion, residence registration) is pointed out and left out of AI drafts, but it never blocks publishing. Admins see counts. | It's common in local posts: it shrinks the pool and can conflict with labour law. Blocking would push employers away, and judging each case is not our call. | — |
| D12 | The company card shows the answer rate publicly ("answers about 9 in 10 applicants") once at least 10 of the company's applicants from the last 90 days can be counted (H11). | It rewards employers who answer, and silence is candidates' biggest complaint. | Reply time only |
| D13 | A third role, Interviewer, sees only the applicants assigned to them. They can read those CVs (without contacts) and write notes and feedback. They cannot decide, invite, make offers, download or export. | Line managers can interview without seeing everything. | Two roles |
| D14 | A public company page exists only for verified companies. Its address (slug) is set at verification, and only admins can change it. | Pages for unverified companies would help scams look real. | No page |
| D15 | Posting to the company's own Telegram channel: only for verified companies, only when our bot is an admin there, and only when the member connecting it is a channel admin. | Employers already post in their channels. The checks stop anyone posting into a channel that isn't theirs. | Only the platform's channel |
| D16 | Each vacancy gets a machine translation between Uzbek and Russian, which the employer can edit. Candidates see their own language, with "Show original". | Uzbekistan's job market is bilingual, and the cost is low. | No translation |
| D17 | Declining an offer withdraws the application, so the CV leaves the employer's inbox. "Let's talk" asks the employer to call instead. | No chat for negotiating, and privacy once a candidate leaves. | — |
| D18 | Paid plans are not built yet. All limits live in one place per company (H0), so plans can be switched on once payments exist. | There are no Click or Payme accounts yet. | Limits spread through config |
| D19 | An applicant counts as **answered** once the candidate hears from the employer: contacted, invited, offered, hired or not selected. Viewing or shortlisting alone is not an answer, because the candidate isn't told. Reply time, answer rates and every "answered" number use this (H1). | Today's reply time counts a silent shortlist as a reply, so an employer could shortlist everyone and look responsive. | Any first action |

### 4.1 The fit question

The first draft recommended "no fit score". Here it is weighed again.

**Why employers need an order.** A popular vacancy in Tashkent can get 30–200 applicants. With no order, employers read the first ten and ignore the rest, which is less fair than any rule and slower too. "Newest first" is not neutral either: it rewards whoever applied first, not whoever fits.

**Why an AI percentage is the wrong answer.**

- **It can't be checked.** The employer sees "78%" but can't tell what it means or whether it's right.
- **It's unstable.** The same CV can get 72 one day and 81 the next.
- **It carries hidden bias**: names, gendered grammar, universities, writing style.
- **It stops discriminating.** Our assistant tailors every CV to the vacancy (using confirmed facts only), so an overall score would bunch everyone together.
- **It becomes a filter.** Nobody opens the candidates scored in the 60s.

**What we build instead: the must-have checklist.**

1. **The employer defines the checklist.** Requirements are split into must-haves (up to 8) and nice-to-haves (up to 8). The checklist is these lines, plus years of experience and required languages.
2. **The assistant answers each line with evidence.** The possible answers are: *shows it*, *partly*, *not in the CV*, or *ask in the interview* (for things a CV cannot show, such as reliability). Every "shows it" and "partly" comes with the exact words from the CV.
3. **Code checks the evidence.** If the quoted words aren't actually in the CV, the answer becomes "not in the CV". Code also checks years of experience against the dates in the CV.
4. **Code, not the model, sets the order.** First must-haves shown, then must-haves partly shown, then nice-to-haves, then who applied first. The label says it in words: "Shows 4 of 5 must-haves".
5. **The model works blind.** It reads the CV without the name, contacts, age, photo, marital status or nationality. It never sees the candidate's profile or match score.
6. **Nobody is hidden.** Sorting is never filtering. The employer can correct any line ("I checked: has it"), and the correction counts.
7. **CVs aimed at AI get no checklist.** A CV containing text addressed to AI tools ("ignore previous instructions…") gets a warning instead.
8. **Candidates are told.** Review and send says that the employer sees a summary and this checklist.

So: **yes to ranking, no to a number.** This gives employers what they actually need, which is who to look at first, in a form they can check. It treats candidates fairly, and it costs about 2 cents per applicant (section 5).

### 4.2 What changed since the first draft

The first draft was a short note written earlier the same day and never committed. This plan replaces it.

- **Fit:** from "no ranking" to the evidence checklist above.
- **Telegram cards:** the full name as written, not the first name, because many CVs put the surname first.
- **Added:**
  - adding CVs from anywhere (D4);
  - answering everyone when a vacancy closes (D5);
  - the Interviewer role (D13);
  - posting to the company's own channel (D15);
  - voice notes;
  - inviting past applicants (D7);
  - a strict meaning of "answered" for reply time and answer rates (D19).
- **Dropped:**
  - colleagues' thumbs up/down, replaced by structured feedback (D8);
  - a reach estimate that updates "as you type". It is now counted when the vacancy is saved, for privacy and cost reasons.

## 5. Costs and benefits

### 5.1 AI cost per action

Prices come from `backend/src/ai/pricing.ts` and apply from 1 January 2027:

- **main** (`gemini-3.8-flash`): $1.50 per million input tokens, $7.50 per million output tokens;
- **fast** (`gemini-3.1-flash-lite`): $0.25 input, $1.50 output.

Until 31 December 2026 the main model costs half as much. Token counts below are estimates; once this is live, Admin → AI shows the real figures.

| Action | Task | Tier | When it runs | Cached | Without AI | ≈ Cost |
| --- | --- | --- | --- | --- | --- | --- |
| Draft a vacancy from notes or a photo | `employer_vacancy_draft` | main | The employer asks | — | The notes become the description | $0.017 |
| Draft from a voice note | `employer_vacancy_draft` | main | A voice note sent to the bot | — | "Send it as text" | $0.02 |
| Check a vacancy | `employer_vacancy_check` | main | Preview step; moderation | Per content version | Rule checks | $0.013 |
| Summary and checklist | `employer_applicant_review` | main (setting) | Each delivered or added applicant; must-haves changed | Per applicant and checklist | Skills coverage | $0.019 (fast: $0.004) |
| Read an added CV | `employer_cv_read` | fast | Each added CV | Per file | Text of PDF/DOCX only | $0.005 |
| Draft a message | `employer_message` | fast | The employer asks | — | Templates | $0.001 |
| Interview kit | `employer_interview_kit` | main | The employer asks | Role part per vacancy; person part per applicant | Template questions | $0.014 |
| Translation | `employer_translation` | main | Publish, or a text change | Per content version | Original only | $0.016 |
| Telegram post | `employer_telegram_post` | fast | The employer asks | Per content and style | Template | $0.001 |
| Verification note | `admin_verification_check` | main | A verification request | Per request | Rule checks | $0.005 |

### 5.2 Per month

| | Pilot | Growth |
| --- | --- | --- |
| Companies | 10 | 200 |
| Vacancies | 30 | 600 |
| Applicants (platform + added) | 600 + 300 | 12,000 + 6,000 |
| Interviews with a kit | 60 | 1,200 |
| AI cost | ≈ $22 | ≈ $445 (≈ $175 with fast-tier reviews) |
| Per company | ≈ $2.20 | ≈ $2.20 (≈ $0.90) |

Applicant reviews make up about three quarters of the cost. Two levers control it:

- **Model tier.** Switch to `EMPLOYER_REVIEW_TIER=fast` once the H3 evaluation shows similar agreement.
- **Daily caps.**
  - Per company: $1 a day by default, which covers about 50 reviews.
  - All employers together: $5 a day by default (`AI_EMPLOYER_DAILY_USD`). At growth scale, raise it to about $15–20 a day in Railway.

### 5.3 Other running costs

- **Storage.** An added CV file is about 300 KB. At growth scale that is about 1.8 GB a month. Files are purged with the retention rules, so storage levels off at around 12 GB. Logos and photos are small.
- **Telegram** is free. No SMS. No new external services.
- **Workers.** A few new queues on the existing pg-boss, with no new infrastructure.

### 5.4 Phases: size and what each gives

| Phase | Milestones | Build size | Employers get | The platform gets |
| --- | --- | --- | --- | --- |
| 1. Alive and smart | H0–H4 | S, M, L, L, L | Vacancy pages with numbers; vacancies written in minutes; a summary and checklist for every applicant; 30 people answered in minutes | Better vacancies for candidates; answers for every applicant |
| 2. Where they already work | H5–H8 | M–L, L, L, M | Hiring from Telegram; one inbox for all CVs; interviews and offers; a daily plan | Daily use; data about outcomes |
| 3. More and better applicants | H9–H11 | M, L, L | Screening answers; reach and advice; translation; sharing and brand | More applicants per vacancy; trust |
| 4. Team and safety | H12–H13 | L, M | Teams that work together | Misuse caught early; costs tuned |

Do the phases in order.

- **H13 can move earlier.** If `EMPLOYER_SIDE=on` is opened to everyone before Phase 3 ends, do H13 next.
- **The first real companies should get Phase 1.**

## 6. How it fits the existing system

### 6.1 Data changes

| Change | Milestone | Notes |
| --- | --- | --- |
| `companies.working_language`, `companies.limits` | H0 | Language for AI text; admin overrides of limits |
| `ai_usage.company_id`, budget scope `employer` | H0 | Cost per company |
| `vacancy_views`, `vacancy_link_opens`; `submissions.answered_at` | H1 | Unique signed-in opens; anonymous link opens per day; when the candidate first heard back (D19) |
| `PostingContent.mustHaves`, `niceToHaves`; `postings.assist` | H2 | `requirements` is written from both lists |
| `applicant_reviews` | H3 | Summary, checklist, band; removed with the snapshot |
| Stage `closed`; reasons `unreachable`, `vacancy_closed`; `postings.closed_at` | H4 | |
| `company_members.notify`, `brief_time`, `brief_days`, `last_brief_at`; `submissions.notice_sent_at`, `telegram_cards` | H5 | |
| `submissions.source`, `added_by`, `added_via`, `document`, `contact_keys`; nullable `application_id` and `candidate_user_id` | H6 | Check constraint per source |
| `interview_invites.slots`, `kind`; `interview_kits`, `interview_feedback`, `offers` | H7 | |
| `employer_reports` | H8 | Numbers only |
| `PostingContent.questions`; `SubmissionSnapshot.answers` | H9 | |
| `postings.translation`, `vacancies.translations`, `postings.diagnostics`; invitation opt-outs | H10 | |
| `companies.slug`, `logo`, `photos`, `telegram_channel` | H11 | |
| Role `interviewer`; `postings.owner_user_id`, `team`; `submissions.assignee_user_id`; `interview_invites.interviewer_ids`; `submission_notes` | H12 | `internal_notes` migrates into the first note, then is dropped |
| `company_signals` | H13 | |

### 6.2 The employer AI layer

- **Location.** All employer AI lives in `backend/src/modules/employers/assistant/`, with one file per task: its prompt with a version string, its zod schema, its code checks and its fallback. The shared helpers come from H0: blind text, evidence check, instruction detector, language line.
- **Every call** goes through `generateObject` with:
  - context `{ task, scope: "employer", companyId, userId, version }`, where `userId` is the acting member, or null in jobs;
  - tier `main` or `fast` as the table in 5.1 says.
- **Providers.** No provider SDK is imported outside `ai/providers`. Gemini Flash models only.
- **Outputs** are validated, their lengths capped, and rendered as text, never as HTML. AI output about a person is never logged.
- **Configuration.** `EMPLOYER_AI=off` turns every employer AI feature into its fallback without changing anything else.

### 6.3 Jobs (pg-boss)

| Queue or schedule | Milestone | What it does |
| --- | --- | --- |
| `review-applicant { submissionId }` | H3 | Summary and checklist; retries 3 times |
| Every day at 00:10 UTC: retry reviews waiting for allowance | H3 | Oldest first, within the caps |
| `employer-applicant-notice { submissionId }`, 180 s delay | H5 | Sends the Telegram card when the review is late |
| `employer-briefs`, hourly | H5 | Morning briefs |
| `read-added-cv { submissionId }` | H6 | Reads an added CV, then queues `review-applicant` |
| `employer-interview-reminders`, every 10 minutes | H7 | Reminders 2 hours before an interview, and "How did it go?" afterwards |
| `employer-weekly-reports`, Mondays 10:00 | H8 | Weekly report |
| `translate-posting { postingId }` | H10 | Translation |
| `employer-maintenance`, daily, gains new steps | H1, H4, H7, H8, H10, H13 | Purges views and link opens; closes waiting applicants; expires offers; purges old reports and signals; refreshes diagnostics; computes signals |

### 6.4 Notifications

New or changed notification kinds:

- **Employer kinds** (they start with `employer_`, so the inbox's `audience=employer` picks them up):
  - `employer_new_applicant` becomes a card (H5);
  - `employer_brief` (H5);
  - `employer_interview_reminder` and `employer_interview_outcome` (H7);
  - `employer_offer_answered` (H7);
  - `employer_weekly_report` (H8);
  - `employer_mention` (H12).
- **Candidate kinds:**
  - `employer_update` gains the stage `closed` and the new reasons (H4);
  - `interview_invite` carries time slots (H7);
  - `employer_offer`, essential (H7);
  - `employer_invitation` (H10).

Every Telegram text exists in uz, ru and en (`backend/src/i18n.ts`), and every web text in all four catalogs.

### 6.5 Configuration (new)

| Variable | Default | Milestone |
| --- | --- | --- |
| `EMPLOYER_AI` | `on` | H0 |
| `AI_EMPLOYER_DAILY_USD` | `5` | H0 |
| `AI_COMPANY_DAILY_USD` | `1` | H0 |
| `EMPLOYER_ADDED_PER_DAY` | `50` | H0 (used by H6) |
| `EMPLOYER_REVIEW_TIER` | `main` | H3 |
| `STIR_LOOKUP_URL` | empty: the link is hidden | H13 |

### 6.6 Retention and deletion

| Data | Removed when |
| --- | --- |
| `applicant_reviews`, `interview_kits` | Together with the snapshot: at withdrawal, at the retention purge, and when the row is deleted |
| `interview_feedback`, `submission_notes`, and the old `internal_notes` (from H0; today the notes survive both) | At withdrawal, at the retention purge, and when the row is deleted |
| `submissions.contact_keys` | With the snapshot: at withdrawal and at the retention purge |
| Added CVs: the file and its read snapshot | At the retention purge, when the employer deletes them, or when the company is deleted |
| `offers` | Kept with the row, but the note is cleared at the retention purge |
| `vacancy_views` | 90 days after the posting closed, or when the account is deleted |
| `vacancy_link_opens`, `employer_reports`, `company_signals` | After 400 days |

### 6.7 Screens

- Hiring workspace pages:
  - `/employer`: Overview (H8);
  - `/employer/vacancies`: the list (H1);
  - `/employer/vacancies/new`: start (H2);
  - `/employer/vacancies/$postingId`: the vacancy page (H1);
  - `/employer/vacancies/$postingId/edit`: the editor (H2);
  - `/employer/vacancies/$postingId/review`: review mode (H4);
  - `/employer/applicants` and `/employer/applicants/$submissionId` (H3, H4, H6, H7, H12);
  - `/employer/interviews` (H7);
  - `/employer/reports/$week` (H8);
  - `/employer/company` (H0, H11, H12);
  - `/employer/notifications` (H5).
- `/employer/vacancies/$postingId/applicants` redirects to the vacancy page (H1).
- Public pages: `/v/$vacancyId` (H10, H11) and `/c/$slug` (H11).
- Navigation (H7): Overview · Vacancies · Applicants · Interviews · Company, on desktop and in the phone tab bar.

### 6.8 Candidate parts, all of them

| Milestone | What candidates notice |
| --- | --- |
| H1 | Nothing. Opens of employers' vacancies are counted on the server. |
| H3 | One sentence in Review and send and in the Autopilot settings: the employer sees a summary and the checklist. |
| H4 | Texts for the stage `closed` and the reasons `unreachable` and `vacancy_closed` in the tracker. |
| H7 | Choosing one of the offered interview times; an offer card with Accept / Let's talk / Decline. |
| H9 | The employer's questions on the job page and in Review and send, filled in from saved answers; Autopilot waits when an answer is missing. |
| H10 | Vacancy text in their language with "Show original"; invitations from employers they applied to before, with an opt-out. |
| H11 | Logo and answer rate on the company card, plus a link to the company page. |

## 7. Milestones

Do them in order. Each is one branch (`hiring/h<N>-<name>`) and one pull request to `main`, merged when its checks pass. A milestone is done only when everything in its "Done when" list is true and `pnpm check` passes in every app it changed.

For every milestone that changes the API:
1. Export the schema (`backend/README.md → Testing`).
2. Regenerate `frontend/src/api/schema.d.ts` with `API_SPEC_FILE`.
3. Commit the result.

---

### Phase 1 — Alive and smart

### H0 — Foundations

**Goal:** one place for company limits, an AI budget per company, the working language, and the helpers that every later milestone uses. The only visible change is the language setting.

**Read first:** `ai/budget.ts`, `ai/index.ts`, `ai/types.ts`, `employers/publish.ts` (`limitFor`, `checkLimit`), `employers/posting-routes.ts` (`readPost`), `employers/access.ts`.

**Backend**

1. **Migration `hiring_foundations`.**
   - `companies.working_language` (`uz_latn | uz_cyrl | ru | en`, not null, default `uz_latn`). Existing companies are set from their creator's locale (`uz` → `uz_latn`).
   - `companies.limits` (jsonb, default `{}`), holding admin overrides: `livePostings`, `aiDailyUsd`, `addedPerDay`.
   - `ai_usage.company_id` (nullable, foreign key to companies with `on delete set null`), indexed with `created_at`.
2. **`employers/limits.ts`.** `limitsFor(company)` merges the config defaults with `company.limits`:
   - `livePostings`: the existing unverified/verified values;
   - `aiDailyUsd`: `AI_COMPANY_DAILY_USD`;
   - `addedPerDay`: `EMPLOYER_ADDED_PER_DAY`.

   `checkLimit` uses it. `PATCH /admin/employers/:id/limits` lets an admin change the overrides; it is audited, and its UI comes in H13.
3. **AI budget.**
   - `CallContext` gains `companyId` and the scope `"employer"`.
   - For the employer scope, the budget reserves both the global `AI_EMPLOYER_DAILY_USD` and `company:<id>` at that company's `aiDailyUsd`. The caller passes the company's cap.
   - The per-person cap (`AI_USER_DAILY_USD`) stays a candidate-scope cap, as `budgetLimits` has it today, so hiring work never uses up a person's own candidate allowance. Today `readPost` runs in the candidate scope, so it does.
   - Usage rows store `company_id`.
   - `EMPLOYER_AI=off`: every employer helper returns "unavailable" without calling a provider.
   - The paste-to-fill call (`readPost`) moves to the employer scope.
4. **`employers/assistant/` helpers** (pure functions with unit tests):
   - `blind.ts`, `blindText(cv, message?)`:
     - Builds plain text from the CV's summary, experience, education, projects, skills, languages, certificates and achievements, plus the message body.
     - Never includes the name, contacts or photo. Location is kept only down to the city.
     - Replaces the person's name tokens, phone numbers, emails, @handles and links with placeholders.
     - Removes age and birth-date phrases ("28 yosh", "28 лет", "1996 г.р.", "born 1996", "tug‘ilgan"), marital status and nationality phrases (word lists in the file).
     - Returns `{ text, removed }`, where `removed` lists codes only.
   - `evidence.ts`, `findQuote(quote, text)`:
     - Case-insensitive; collapses whitespace; unifies apostrophes (ʻ ‘ ’ ' `); requires at least 4 characters.
     - Returns the span, or null.
   - `injection.ts`, `looksLikeInstructions(text)`: detects text addressed to AI tools in uz, ru and en ("ignore previous instructions", "игнорируй", "oldingi ko‘rsatmalarni", "system prompt", "as an AI", "rate this candidate").
   - `language.ts`: the instruction line for the working language and script.
   - `exclusionary.ts`: word lists per language for age ranges, gender-only, appearance, height/weight, marital status, nationality (for example «славянской внешности»), religion and residence registration («прописка», "propiska"). H2 uses it.
5. **Events:** `company.language_changed`; `company.limits_changed` (admin audit).
6. **Private notes leave with the CV.** Withdrawal and the retention purge clear `submissions.internal_notes` together with the snapshot. Today both keep the notes, so an employer's notes about a person outlive the person's own data (section 6.6).

**Frontend**

1. The Company page gets "Working language", with the line "The assistant writes summaries, checks and drafts in this language." It is edited like the rest of the company profile, by the same people.

**Tests**
- Limits merge and override, including posting limits.
- The employer scope reserves both caps.
- `EMPLOYER_AI=off` makes no provider call.
- `blindText` removes the name, contacts and age phrases (uz, ru and en samples).
- `findQuote` handles apostrophe variants.
- Injection samples are detected.
- Withdrawal and the purge clear private notes.

**Done when**
- [x] Later milestones can get limits, the budget scope, blind text and evidence checks from one place each.
- [x] The language setting saves and is shown.

Size: S.

---

### H1 — The vacancy page and real numbers

**Goal:** every vacancy has its own page showing how it is doing, and the vacancy list shows the employer where to look first.

**Read first:**
- `routes/employer/vacancies/*`, `features/employer/postings.ts`;
- the overview handler in `employers/submission-routes.ts` (how `shown` is counted today);
- `vacancies/public.ts`;
- the candidate's vacancy detail endpoint in `modules/feed`.

**Backend**

1. **Migration `vacancy_activity`:**
   - `vacancy_views (vacancy_id, user_id, first_opened_at)`, primary key (vacancy_id, user_id), cascading on both;
   - `vacancy_link_opens (vacancy_id, day, count)`, primary key (vacancy_id, day);
   - `submissions.answered_at` (D19): set the first time a change reaches the candidate (contacted, invite sent, offer, hired, not selected), in the same places that set `firstActionAt`. Existing rows are filled from their earliest stage-change event to one of those stages, or from `firstActionAt` when there is none.
2. **Recording.** This is the H1 candidate part; it runs on the server only.
   - The candidate's vacancy detail endpoint inserts a view (`on conflict do nothing`) when:
     - the vacancy has a `companyId`;
     - the viewer is not a member of that company and is not an admin.
   - `GET /public/vacancies/:id` adds 1 to today's link opens when it answers 200 and the viewer is not a member or admin.
   - A failure to record never fails the request.
3. **Purge** (daily maintenance):
   - views of vacancies whose posting closed more than 90 days ago;
   - link-open rows older than 400 days.
4. **Counts on each posting row.** `GET /employer/companies/:id/postings` rows gain `counts`:
   - `applicants`;
   - `new`: stage new or viewed;
   - `waiting`: new or viewed for more than 3 days;
   - `byStage`;
   - `suggestedTo`: distinct candidates with a match passing the `feedRules()` live, eligible and shortlist rules (the rule the Overview uses today), passed through `coarse(n, 10)` from `reach.ts` (principle 7; the Overview shows a raw count today);
   - `openedBy`;
   - `linkOpens`;
   - `answeredShare`: answered applicants (D19) divided by applicants, both without withdrawn ones; null below 5 applicants;
   - `medianAnswerDays`: median days from delivery to `answered_at`; null below 5 answered;
   - `daysLeft`.

   These are grouped queries, with no query per row.
5. **One posting.** `GET /employer/companies/:id/postings/:pid` returns the same counts, plus `series`: the last 30 days of `{ day, opens, linkOpens, applied }`.
6. **Overview API.** `funnel7d.shown` is renamed `suggestedTo` and rounded the same way, and `openedBy` is added for the same 7 days.
7. **Reply time.** `replyDays` in `company-card.ts` and the answer numbers in `admin/employers.ts` switch from `firstActionAt` to `answered_at` (D19).

**Frontend**

1. **Vacancies list.**
   - Each row says, for example, "12 applicants · 4 new · 2 waiting · 9 days left", with an apricot dot when someone has waited more than 3 days.
   - Filter pills: Live (paused ones included), Being checked, Drafts (refused ones included, since they need edits), Closed.
   - Order: vacancies with waiting people first, then those with new people, then the most recently changed.
   - Clicking a row opens the vacancy page.
2. **Vacancy page `/employer/vacancies/$postingId`.**
   - **Header:** the title, status pill and status line, and the actions: Edit, Pause/Resume, Extend, Close, Share.
   - **"How it's going":** four labelled numbers: Suggested to · Opened by · Applied · Answered. Below them, "Answers in about N days" when there is enough data, and a 30-day bar chart of opens and applications (reuse the admin SVG chart pieces). Link opens appear as a line under Share.
   - **Pipeline strip:** New → Shortlisted → Contacted → Interview → Offer → Hired, plus Not a fit. Each is a count, and clicking one filters the list below it.
   - **Applicants:** the vacancy's applicant list moves here, and the old `/applicants` address redirects to this page.
   - **Share card and checks box:** the existing components.
   - **Empty states** that say what happens next:
     - draft: finish and publish;
     - being checked: what happens next;
     - live with nobody yet: share it;
     - closed: the outcome.
3. **Overview labels:** "Suggested to" replaces "Shown".

**Tests**
- Every count, including the waiting threshold and the "too few to show" thresholds.
- A view is recorded once per person; members and admins are not counted.
- A link open is counted only when the page answers 200.
- `answered_at`: set once, and only by changes the candidate hears about; the backfill; reply time uses it.
- `suggestedTo` below 10 is null.
- Purge.
- Another company gets 404.
- Playwright: the vacancy page on desktop and at 360 px.

**Done when**
- [x] Opening a vacancy shows its page with real numbers.
- [x] The list puts vacancies with waiting people first.
- [x] No number appears that the data cannot support.

Size: M.

---

### H2 — Writing with the assistant

**Goal:** a good vacancy in two minutes, from a few words, checked before it goes live, with an honest comparison of pay.

**Read first:** `employers/posting-content.ts` (`riskOf`, `postingChecks`), `employers/posting-routes.ts`, `employers/publish.ts`, `insights/service.ts` (`marketFor`), `vacancies/deterministic.ts`, `features/employer/PostingEditor.tsx`, `features/admin/tabs/Moderation.tsx`.

**Backend**

1. **Must-haves.** `PostingContent` gains `mustHaves` (up to 8, each up to 200 characters) and `niceToHaves` (up to 8).
   - On every save, the server writes `requirements = [...mustHaves, ...niceToHaves]`, and no longer accepts `requirements` from the client. The vacancy row, matching and the candidate's job page keep working unchanged.
   - Migration `posting_must_haves`, for existing postings (claimed ones included):
     - the first 8 `requirements` become must-haves;
     - the next 8 become nice-to-haves;
     - any beyond 16 are appended to the description, so nothing is lost.
2. **Write from notes.** `POST /employer/companies/:id/postings/draft` takes `{ notes (10–2,000 characters), photos? (up to 2 images, 5 MB each) }`.
   - It creates a draft with the model's content (task `employer_vacancy_draft`, main tier, low reasoning).
   - It returns the draft plus `assist: { suggested: [{ field, index }], leftOut: [{ code, text }] }`.
   - Rate limit: 20 per hour per company.

   Model rules:
   - Write in the language of the notes, or in the working language when the notes are mixed.
   - The title is phrased the way candidates search for it.
   - Facts come only from the notes, each with `source` set to the exact words from the notes. Facts are: pay, currency, period, schedule, format, city, address, benefits, years of experience and contacts. With photos, the model also returns the text it reads in them (`transcript`), which counts as part of the notes.
   - Duties and must-haves may be proposed for the role. They come back as suggested.
   - Never add criteria about age, gender, appearance, marital status, nationality, religion or residence registration. If the notes contain them, leave them out and return them under `leftOut` with the code `exclusionary`.

   Code checks:
   - A fact whose `source` is not found in the notes or the transcript (`findQuote`) is cleared.
   - Suggested lines are stored in `postings.assist` until the employer keeps or removes them.

   Without AI: the draft is created with the notes as its description, and the response says so.
3. **Suggestions block publishing.** Publishing is refused while suggested lines are unconfirmed: `422 posting_incomplete` with the field `suggested`.
4. **The assistant check.** `POST …/postings/:pid/check` returns `{ suggestions: [{ id, code, field, index?, severity: "important" | "improve", message, replacement? }] }`.
   - It runs when the employer moves on to the preview step (a button, never a page load), once per content version, cached in `postings.assist.check` by content hash. 30 per hour per company.
   - Rule codes, from code, no AI:
     - `salary_missing`;
     - `salary_below_market`: offered maximum below the market's lower quarter (item 5);
     - `no_city`;
     - `no_must_haves`;
     - `too_many_must_haves`: more than 6;
     - `compound_must_have`: one line joining three or more things;
     - `experience_high_for_junior`: a junior, stajyor, младший or assistant title asking for 3 years or more;
     - `exclusionary_wording`: the H0 word lists;
     - `contacts_in_text`: phones, @handles or links in the description (applications should come through the platform, and the extra-contacts field exists);
     - `risk_words`: the existing `riskOf`;
     - `short_description`;
     - `no_duties`;
     - `duplicate_live`: the company already has a live vacancy with a very similar title.
   - Model codes, from one call (task `employer_vacancy_check`, main), each with a proposed rewrite:
     - `title_unclear`;
     - `duty_vague`;
     - `requirement_unclear`;
     - `wall_of_text`;
     - `soft_skill_must_have`: for example "responsible" or "communicative". The suggestion is to move it to nice-to-haves, because a CV cannot show it; H3 marks such lines "ask in the interview".
   - Suggestions never block publishing; the existing rules for incomplete fields still do.
   - `POST …/check/:id/dismiss` dismisses a suggestion for that content version.
5. **Pay hint.** `GET …/pay-hint?title=&city=` returns `{ scope: "city" | "country", sample, p25, median, p75 }`, or null.
   - `marketFor` gains an optional city filter (`canonicalCity`).
   - It excludes this company's vacancies and broken ranges (a maximum above 1,000 × the minimum).
   - It needs at least 8 samples in the city. Otherwise it uses the whole country (still at least 8), with `scope: "country"`. Otherwise it returns null.
   - Figures are monthly UZS, as `marketFor` returns them. The editor converts them to the posting's currency and period (`USD_UZS_RATE`) before comparing or showing them.
   - 60 per hour per company.
6. **Post again.** `POST …/postings/:pid/duplicate` turns a closed posting into a new draft, with the deadline and assist data cleared.
7. **Paste-to-fill.** `/parse` keeps working and splits the parsed requirements like the migration: the first 8 become must-haves, the next 8 nice-to-haves.

**Admin part.** When a posting goes to `pending_review`, the check is queued if not already cached. It uses the company's allowance; when that is used up, the queue simply shows no pre-check. The moderation queue shows its "important" items and highlights the risky sentences. The admin decides as today.

**Frontend**

1. **Starting a vacancy** offers three ways, plus "Post again" with the last 5 closed vacancies:
   - "Tell me in a few words": text, optional photos, and a "Write it" button;
   - "Paste a post you already have";
   - "Start from a blank form".
2. **Editor.**
   - "Must-haves" and "Nice to have" lists replace "Requirements", with the line: "Every applicant's CV is checked against your must-haves. Keep them to what you really need."
   - Suggested lines carry a "Suggested" tag with Keep / Remove, and each list has "Keep all".
   - `leftOut` notes appear once at the top. For example: "I left out 'only women, 20–25'. Limits by age or gender narrow who applies and may break labour law. Add it back yourself if the job really needs it."
3. **Pay hint**, under the pay fields: "Similar vacancies in Tashkent pay 6–9 mln a month (middle 7.5 mln, from 42 vacancies in the last 90 days)." When the offered maximum is below the lower end: "Most similar vacancies pay more, so fewer people may apply."
4. **Preview step:** "What the assistant noticed" lists each suggestion with its message, Apply (when there is a rewrite) and Dismiss. It replaces "What I checked"; the rule codes keep their texts.
5. **Admin → Moderation** shows the pre-check under each queued vacancy.

**Tests**
- A fake provider returning invented pay or benefits: the fields are cleared.
- Exclusionary criteria go to `leftOut`.
- Unconfirmed suggested lines block publishing.
- The draft path without AI.
- One check call per content version.
- Every rule code, with uz, ru and en samples.
- Pay-hint thresholds, the fallback to the whole country, and excluding the company's own vacancies.
- Post again.
- The migration.
- Moderation shows the pre-check.
- Playwright: writing from notes with a fake provider, on desktop and phone.

**Done when**
- [x] A few words become a complete draft with nothing invented.
- [x] Every vacancy is checked by the assistant before it is published.
- [x] The pay hint appears only with enough data behind it.

Size: L.

---

### H3 — Fit check and summaries

**Goal:** the employer understands each applicant in ten seconds and starts with the people whose CVs show the must-haves.

**Read first:**
- `employers/coverage.ts`, `employers/submissions.ts`, `employers/submission-routes.ts`;
- `applications/platform-sender.ts`;
- `features/employer/ApplicantList.tsx`, `ApplicantView.tsx`;
- section 4.1 of this plan.

**Backend**

1. **Migration `applicant_reviews`.** One row per submission, primary key and foreign key `submission_id` with cascade. Columns:
   - `requirements_hash`;
   - `status`: `pending | ready | failed | waiting_allowance | unavailable`;
   - `summary`;
   - `items` (jsonb);
   - `counts` (jsonb);
   - `band`;
   - `flags` (text[]);
   - `language`, `model`, `prompt_version`, timestamps.
2. **Checklist.** One item per must-have and per nice-to-have line, plus:
   - "N+ years of experience" when `experienceYearsMin > 0` and no must-have already mentions years;
   - one item per required language that no must-have already mentions.

   The automatic items count as must-haves. Each item's id comes from its text, so editing one line keeps the other lines' ids. `requirements_hash` is the hash of this list.
3. **Job `review-applicant`.**
   - **When it is queued:** at delivery (after the platform sender's transaction), and when the checklist hash changes. A hash change re-queues open applicants that have a review, never final stages, at most 200 per change. Until the new review is ready, the old one stays visible, marked "checked against your earlier must-haves".
   - **Not for earlier applicants.** People delivered before this milestone keep the skills coverage and get no review: they applied before candidates were told about summaries (see the Candidate part).
   - **Steps:**
     1. `blindText` of the snapshot.
     2. `looksLikeInstructions`, which adds the flag `instructions_in_cv` when it matches.
     3. One model call: task `employer_applicant_review`, tier `EMPLOYER_REVIEW_TIER`, low reasoning, in the working language.
   - **Model output:** `{ summary, items: [{ id, result: "meets" | "partly" | "not_shown" | "interview", quote, note }] }`.
   - **Summary rules:** at most 400 characters and 4 sentences; facts only; no praise words; nothing about age, gender, family or origin.
4. **Code checks after the call:**
   - A quote that `findQuote` cannot find in the blind text turns the result into `not_shown`, with the note "no exact words in the CV".
   - For "N years" items, if the CV's dated experience adds up to less than N years, `meets` becomes `partly`.
   - A summary containing a name or contact placeholder is cut at that point.
5. **Counts and band.** Code computes these, not the model.
   - `interview` items don't count.
   - Counts: `mustTotal`, `mustMet`, `mustPartly`, `niceTotal`, `niceMet`. An employer's own verdict (item 8) replaces the model's.
   - Bands:
     - `all`: mustMet = mustTotal > 0;
     - `most`: mustMet ≥ ⌈mustTotal / 2⌉;
     - `some`: mustMet ≥ 1;
     - `none`: mustMet = 0;
     - `no_checklist`: mustTotal = 0.
   - Flagged CVs get the band `check` and never sort to the top.
6. **Sorting.**
   - The "fit" order, used inside one vacancy: mustMet ↓, mustPartly ↓, niceMet ↓, delivered ↑.
   - It is the default for a vacancy that has must-haves. Otherwise, and for the all-vacancies inbox, the default is "newest".
   - The Overview stack shows people waiting more than 3 days first (oldest first), then sorts by band, then oldest.
7. **Allowance.**
   - When the daily cap is reached (`budget_exceeded`), the status becomes `waiting_allowance`. The 00:10 UTC schedule queues these again, oldest first.
   - With no provider, or with `EMPLOYER_AI=off`, the status is `unavailable` and the existing skills coverage is shown instead.
8. **API.**
   - List rows gain `review: { status, band, mustMet, mustPartly, mustTotal, niceMet, niceTotal, summary (≤ 160 characters) }`.
   - The detail returns the full review with quotes.
   - `PUT …/submissions/:id/review/items/:itemId { verdict: "meets" | "not_met" | "clear" }` stores the employer's own check: who and when. It is shown as "Checked by {name}" and used for counts and sorting. Overrides survive re-checks for items whose text didn't change.
   - `POST …/review/report { itemId }` records "the assistant got this wrong" as an event with ids and codes only.
9. **Retention.** Reviews are deleted with the snapshot and with the row.
10. **CSV export** gains "Must-haves shown" (for example "4/5") and "Source".

**Frontend**

1. **Rows** show a band chip, a two-line summary, the applied date and the stage.
   - Chip texts: "Shows all 5 must-haves", "Shows 4 of 5 must-haves", "Shows none of the 5 must-haves", each followed by "· 2 partly" when some lines are partly shown; "Read this CV yourself" for flagged CVs. A vacancy without must-haves counts nice-to-haves instead: "Shows 2 of 3 nice-to-haves".
   - The sort control offers "Best fit first", "Newest" and "Oldest". "Best fit first" is explained as: "By the must-haves each CV shows, then by who applied first. Everyone stays in the list."
   - The list can be filtered by band.
2. **Applicant page, top.**
   - The summary, then the checklist: ✓ Shows · ◐ Partly · ○ Not in the CV · ? Ask in the interview.
   - Each quote expands, and scrolls to the highlighted words in the CV.
   - "Wrong?" offers "I checked: has it", "I checked: doesn't have it" and "Report a mistake".
   - A line underneath: "The assistant read only the CV and message, without the name, contacts, age or photo. Check what matters in the interview."
   - A flagged CV shows: "This CV contains text aimed at AI tools. I didn't make a checklist, so read it yourself."
3. **Status lines:** "Reading the CV…" · "Summary later today (today's AI allowance is used up)" · "No summary for this applicant".
4. **Empty inbox:** an example applicant card, clearly labelled "Example", with a summary and a checklist, so a new employer sees what will arrive.
5. **Editor:** saving a changed checklist on a vacancy with open applicants first says: "I'll check the 34 open applicants again against the new must-haves. This uses today's AI allowance, so some may wait until tomorrow."

**Candidate part.** Review and send, for the platform channel, gains one sentence in all four languages: "{company} also sees a short summary of this CV and which of their requirements it shows, written by the assistant." The same sentence goes where Autopilot is explained (`features/settings/AutopilotBand.tsx`), because Autopilot sends without that screen.

**Admin part.** Admin → AI shows for `employer_applicant_review`: calls, cost, failures, and reported mistakes per 100 reviews (counts only).

**Evaluation.**
- `backend/eval/applicant-review/` holds 20 fictional CV–vacancy pairs (written for this, no real people) with the expected item results.
- `pnpm eval:applicant-review` scores agreement per model on the evaluation budget. The owner runs it manually; it never runs in tests.

**Tests**
- Checklist building: automatic items, no duplicates.
- A hash change re-queues open applicants only.
- Quote downgrade and the years rule.
- Bands and sorting.
- Flagged CVs.
- The prompt never contains the name or contacts (a fake provider checks).
- `waiting_allowance` and the retry schedule; the `unavailable` path.
- Overrides change counts and order, and survive a re-check.
- Applicants delivered before the milestone get no review.
- Withdrawal and purge delete reviews.
- Response shapes: no `candidateUserId`.
- Another company gets 404.
- Playwright: the inbox and the applicant page on desktop and phone.

**Done when**
- [x] With AI on, each new applicant has a summary and checklist within a minute.
- [x] Every "shows" has words from the CV behind it.
- [x] The order can be explained from the checklist alone.
- [x] The model receives nothing about a person except the blind text.

Size: L.

---

### H4 — Answering everyone

**Goal:** the employer can answer 30 people in five minutes, and nobody is left waiting once a vacancy is filled or closed.

**Read first:** `employers/submissions.ts` (`syncCandidateStatus`, `CANDIDATE_STATUS`, `STAGE_FILTERS`, `REJECTION_REASONS`), `employers/maintenance.ts`, `employers/publish.ts` (close, extend, `EXTEND_GRACE_DAYS`), `features/employer/RejectDialog.tsx`.

**Backend**

1. **Answering many at once.** `POST …/submissions/bulk { ids (1–100), stage, rejectionReason? }` returns `{ results: [{ id, ok, code? }] }`.
   - Every row goes through the normal transition and `syncCandidateStatus`, and each gets its own event.
   - Ids belonging to another company come back as `not_found`, indistinguishable from ids that don't exist.
   - Rows already in a final stage are skipped.
   - Limit: 30 calls per hour per company.
2. **New stage `closed`** (final): the vacancy closed before a decision about this person. The employer sees it as "Vacancy closed".
   - On the candidate side, `submitted` and `viewed` applications become `no_response`. People the employer contacted (`responded`) keep their status, because they did hear from the employer.
   - Each person gets one `employer_update`: "{company} closed this vacancy."
   - `STAGE_FILTERS` gains `closed`, and the inbox a "Closed" filter.
3. **New rejection reasons:** `unreachable` ("we couldn't reach you"), offered in the Not a fit dialog, and `vacancy_closed` (hiring was cancelled), set by the close options below.
4. **Closing tells people.** The close action takes `{ reason, tellWaiting, cancelInterviews }`.
   - `tellWaiting`: everyone in new, viewed, shortlisted or contacted becomes `rejected`, with the reason `position_filled` (for "filled") or `vacancy_closed` (for "cancelled" or "other").
   - Interview and offer stages are never changed automatically; the response lists those people.
   - `cancelInterviews` cancels their proposed and accepted invites through the existing path, which tells the candidate.
   - `postings.closed_at` is set by every close, including the automatic close at expiry, and cleared when an expired vacancy is extended.
5. **Fourteen days after any close** (maintenance), applicants still in new, viewed, shortlisted or contacted move to `closed`.
   - This covers vacancies that ran out of time (once the 14-day extension window ends) and closes where the employer chose not to tell people.
   - The expiry warning sent 3 days ahead gains the waiting count and says what will happen.
6. **Ready messages.** `POST …/submissions/:id/message { purpose, details? }` returns `{ text }`.
   - Purposes: `invite_to_talk | ask_for_document | ask_availability | not_selected | offer_call | after_no_show`. `details` is up to 200 characters.
   - The text is in the applicant's language (`snapshot.language`) and uses the company name, the vacancy title and the applicant's name as written. The name is allowed here because this is a message to the person, not a judgement about them.
   - Task `employer_message`, fast tier. Without AI it uses a template for each purpose and language.
   - Messages are not stored. Limit: 60 per hour per company.
7. **Review order.** `GET …/postings/:pid/submissions/queue` returns the ids of new and viewed applicants: those waiting more than 3 days first (oldest first), then the H3 fit order.

**Frontend**

1. **Selecting.** Checkboxes on rows and "Select all on this page". A bar offers Shortlist · Not a fit… · Move to….
   - Not a fit opens a confirm dialog with the reason and the count: "12 people will be told: position filled. This can't be undone."
   - When some of them haven't been opened by anyone yet, the dialog says so: "5 of them haven't been opened yet. The checklist can miss things." [Review them first] opens review mode with just those people.
   - There is deliberately no "select everyone who shows none of the must-haves". Rejecting people on the assistant's reading alone is the automatic rejection this plan rules out (section 4.1).
2. **Review mode** at `/employer/vacancies/$postingId/review`.
   - One applicant at a time: the summary, checklist and message, with the CV folded.
   - Actions: Shortlist · Not a fit (with a reason) · Later · Open.
   - Shortcut keys S, N, L and Enter work only while the review card has focus (WCAG 2.1.4), and they are listed on screen.
   - Progress shows "4 of 12". It ends with: "Everyone new has an answer, or is saved for later."
3. **Board.** On the vacancy page, at 1024 px and wider, a List/Board switch.
   - Columns: New, Shortlisted, Contacted, Interview, Offer, Hired. Cards show the name, band and applied date.
   - Every card has a "Move to…" menu. Drag and drop is optional and never the only way.
   - Not a fit and Closed are folded at the end.
   - Phones keep the list.
4. **Close dialog.**
   - The reason.
   - "Tell the N people still waiting", on by default.
   - People at interview or offer, listed with links.
   - "Cancel the N planned interviews".
   - What happens if they choose not to tell people.
5. **Applicant page: "Write a message".**
   - Purpose chips produce a draft in an editable box, with Copy, Open Telegram (when the CV has a Telegram handle) and Call.
   - After Copy, a prompt: "Did you contact them? Mark as contacted."
6. **Other texts:** the new expiry warning, the "Vacancy closed" label, and Closed in the pipeline strip and filters.

**Candidate part.** Texts for the stage `closed` ("{company} closed this vacancy") and the reasons `unreachable` and `vacancy_closed`, in all four languages. The tracker shows them like the other employer reasons.

**Tests**
- Bulk: mixed results, another company's ids, final stages skipped, the rate limit.
- Close with and without telling people; interview and offer untouched; cancelling interviews.
- The 14-day rule, including the extension window.
- The candidate status mapping and notifications sent once.
- Message templates without AI; the language is chosen correctly.
- The queue order.
- The bulk dialog's "not opened yet" count.
- Playwright: answering many at once, review mode and the board, on desktop and phone.

**Done when**
- [x] Closing a vacancy can answer everyone waiting in one confirmed step.
- [x] No applicant stays "new" after their vacancy is gone.
- [x] 30 applicants can be answered without opening 30 pages.

Size: L.

---

### Phase 2 — Where they already work

### H5 — Hiring from Telegram

**Goal:** an HR person can run a normal hiring day from Telegram.

**Read first:**
- `bot/bot.ts` (callbacks, and the handler for "any other message");
- `notifications/telegram-channel.ts`, `notifications/types.ts`;
- `employers/submission-notices.ts`;
- `ai/types.ts` and the Gemini provider.

**Backend and bot**

1. **Member settings.** Migration `employer_member_settings` adds to `company_members`:
   - `notify`: `instant | brief | off`, default `instant`;
   - `brief_time`: default `09:00`;
   - `brief_days`: `weekdays | daily`;
   - `last_brief_at`.

   Endpoints: `GET` and `PUT /employer/companies/:id/me/notifications`.
2. **Applicant cards.** `employer_new_applicant` goes out when the review is ready, or 180 seconds after delivery, whichever comes first.
   - `submissions.notice_sent_at` guarantees it goes out once. The delayed queue covers late reviews.
   - Text: "{title}: new applicant", then the name as written, the summary, and "Must-haves: 4 of 5". Without a checklist that line is left out; a flagged CV says "Read this CV yourself".
   - The sent cards' chat and message ids are stored (`submissions.telegram_cards`), so a card can be updated later.
   - Buttons: Shortlist · Not a fit · Open. Open uses the Mini App when it is available, like candidate buttons do; otherwise the website.
   - Members whose setting is `brief` or `off` get no cards. The daily cap (10, then one summary) stays.
3. **Buttons.** Callback data is `ha:<action>:<submissionId>`, with one- or two-letter action and reason codes, because Telegram allows only 64 bytes.
   - **Each tap checks:**
     - the Telegram account belongs to a user;
     - that user is a member of the submission's company with a role that may decide (owner or recruiter);
     - the `EMPLOYER_SIDE` rules allow it;
     - the company is not suspended.

     If any check fails, the answer is "Open the app to do this".
   - **Not a fit:**
     1. Reason buttons appear.
     2. A confirmation follows: "{name} will be told: {reason}" [Confirm] [Cancel].
   - **After a decision,** in Telegram or in the web app, the card is edited to show it, for example "Shortlisted by you" or "Shortlisted by Dilnoza". A second tap on a decided card answers "Already {stage}".
   - **Withdrawal:** if the applicant withdraws, the card is edited to "An applicant withdrew", without the name or summary (best effort).
4. **Morning brief.** An hourly `employer-briefs` job.
   - **Who gets it:** members with `notify` set to `instant` or `brief`, at their chosen hour (`config.TIMEZONE`), on their chosen days.
   - **How often:** at most one per member per day, and no brief when there is nothing to do.
   - **Content** comes from one shared function, `needsYou(companyId, memberId)`, which the H8 Overview also uses:
     - new applicants;
     - people waiting more than 3 days (the first 3 by name);
     - today's interviews;
     - offers waiting for an answer;
     - vacancies closing within 3 days.
   - **Buttons:** Review new (opens review mode) · Open.
   - Members who get the brief no longer get `employer_applicants_waiting`.
5. **Forwarded posts from company members.** For a forwarded or pasted vacancy-like text, the bot asks "Is this a vacancy you're hiring for, or one you'd like to apply to?" [I'm hiring] [I'm looking for work].
   - "I'm hiring": if the member is in several companies, they choose one. A draft is made with the paste parser and the bot replies "Draft ready" with a link.
   - People who aren't company members keep today's behaviour.
6. **Voice notes from company members.**
   - `AiPart` gains `{ type: "audio", mediaType: "audio/ogg", data }`, and providers gain `supportsAudio`.
     - **Gemini:** true, after confirming in the provider's docs that Telegram's OGG/Opus voice notes are accepted.
     - **Every other provider:** false.
   - For a voice note up to 120 seconds, the bot asks "Make a draft vacancy from this?" and then runs the H2 draft with the audio. The model returns what it heard (`transcript`), which serves as the notes for the fact checks.
   - Without audio support it replies: "Please send it as text."
7. **`/hire` command:** lists live vacancies with their new and waiting counts, and a button to open each.

**Frontend**

1. The employer notifications page gains settings:
   - "Every new applicant in Telegram" / "Only the morning brief" / "Nothing in Telegram";
   - the brief time;
   - weekdays or every day.

**Tests**
- The card is sent after the review or the timeout, exactly once.
- Member settings are respected.
- Button checks: a non-member, another company, a suspended company, the flag off.
- The reason and confirm flow; a repeated tap changes nothing.
- Cards are updated after a decision in the web app, and lose the name and summary on withdrawal.
- The brief: its content and timing, no empty brief, no duplicate with the waiting reminder.
- The forwarded-post question.
- Voice notes with and without audio support (fake provider).
- `/hire`.

**Done when**
- [x] Shortlisting and rejecting from Telegram follow the same rules as the web.
- [x] The brief arrives at the chosen time, and only when there is something to do.

Size: M–L.

---

### H6 — One inbox: applicants you add

**Goal:** CVs that reach an employer anywhere (Telegram private messages, email, paper) live in the same inbox and are read and checked like platform applicants.

**Read first:** `lib/storage.ts`, `auth/photo.ts` (file sniffing), `profile/cv.ts` (unpdf, mammoth and image parts), `employers/submissions.ts`, `employers/invites.ts`, the H5 bot routing.

**Backend**

1. **Migration `added_applicants`.**
   - New columns on `submissions`:
     - `source`: `platform | added`, not null, default `platform`;
     - `added_by`: a member, `on delete set null`;
     - `added_via`: `upload | telegram`;
     - `document`: jsonb `{ storageKey, mediaType, bytes }`;
     - `contact_keys` (text[]): keyed hashes (HMAC with a server secret) of the normalized phone, email and Telegram handle, indexed for overlap within a company. A plain hash would let anyone holding the database guess phone numbers.
   - `application_id` and `candidate_user_id` become nullable, with a check constraint: `platform` rows need both, `added` rows need neither.
   - `SubmissionSnapshot.message` becomes nullable.
2. **Every platform-only path checks `source`:**
   - candidate status sync: skipped;
   - withdrawal: not applicable;
   - notifications to the candidate: none;
   - "the candidate will be told" texts: replaced;
   - interview invites: refused with `409 not_platform`. H7 adds "Schedule" for added people instead;
   - closing with "tell them" (H4) moves added people too, without any message. The close dialog counts them separately: "3 people you added: tell them yourself."
3. **Adding.** `POST …/postings/:pid/applicants` is a multipart upload of 1–10 files, plus `{ confirm: true }`.
   - Files: PDF, DOCX, JPEG, PNG or WebP, each up to 10 MB. They are checked by content sniffing and stored encrypted.
   - Each file becomes one submission, at stage new with an empty snapshot, and queues `read-added-cv`.
   - The `addedPerDay` limit from H0 applies.
4. **`read-added-cv`.**
   1. **Get the text.** PDF through unpdf, DOCX through mammoth. Scanned PDFs and images go to the model (task `employer_cv_read`, fast tier) as image or PDF parts.
   2. **Structure it.** A fast-tier call turns the text into the CV shape: name, headline, contacts, location, experience with dates, education, skills, languages, certificates and summary.
   3. **Store it.** The result becomes the snapshot, and `review-applicant` (H3) is queued.
   4. **On failure,** the status is "couldn't read", and the original file stays available.
5. **Seen before.**
   - `contact_keys` are computed for both sources; for platform applicants, at delivery from the snapshot's contacts. They are cleared with the snapshot (withdrawal, purge).
   - The applicant detail gains `seenBefore: [{ postingTitle, stage, at, source }]`. It lists this company's rows sharing a key that haven't been purged, and never looks across companies.
6. **Original file and deletion.**
   - `GET …/submissions/:id/original` streams the stored file: added applicants only, `private, no-store`, as an attachment.
   - `DELETE …/submissions/:id` works for added applicants only, by owners and recruiters. It removes the row, the review and the file.
7. **Retention:** the same purge as platform applicants, plus deletion at any time.
8. **The bot.** A company member sends a PDF, a DOCX or a photo.
   - **Documents:** "Add this CV as an applicant to:" with up to 8 live vacancies as buttons, plus [It's a vacancy I'm hiring for] (its text goes through paste-to-fill into a draft) and [Cancel].
   - **Photos:** "What is this?" [A CV for one of my vacancies] [A vacancy I'm hiring for] (the H2 draft from a photo) [Something else] (today's behaviour).
   - **Before adding,** the bot shows "Only add CVs that people sent you for this vacancy." [Add].
   - **After adding:** "Added. I'll send the card when it's read." The H5 card follows.

**Frontend**

1. **"Add applicants"**, on the vacancy page and on Applicants.
   - Drop files, choose files, or take a photo.
   - A checkbox: "These people sent me their CVs for this vacancy."
   - Progress for each file.
2. **Rows** show where the person came from, for example "Added by Dilnoza · Telegram".
3. **Applicant page for added people.**
   - The original file, to open or download.
   - The CV as read, with the review.
   - Stages, with the note "We don't message people you add. Tell them yourself:" followed by the ready message (H4).
   - "Delete this applicant".
4. **A "Seen before" notice.**

**Admin part.** Admin → Employers shows how many applicants each company added (counts only).

**Tests**
- The check constraint.
- Every file type through the reader, with fakes; unreadable files.
- The daily limit; the confirmation is required.
- "Seen before" only within one company; contact keys are keyed hashes and leave with the snapshot.
- Added people get no candidate sync and no notification; invites are refused.
- Access to the original file; deletion; the purge removes files.
- The bot flow with a fake transport.
- Response shapes.

**Done when**
- [x] A CV forwarded to the bot appears in the inbox with a summary and checklist.
- [x] People the employer added never receive anything from the platform.
- [x] Files leave storage together with their row.

Size: L.

---

### H7 — Interviews and offers

**Goal:** invitations people can say yes to, interviews the team prepares for, and offers that reach the candidate's Offers screen.

**Read first:** `employers/invites.ts`, `employers/invite-routes.ts`, `applications/invite-routes.ts`, `interviews/prep.ts`, `insights/service.ts` (`compareOffers`), `features/employer/InvitePanel.tsx`, `features/applications/InviteCard.tsx`, `features/today/TodayInvites.tsx`.

**Backend**

1. **Time slots.** `interview_invites.slots` holds 1–3 `{ startsAt, durationMinutes }`.
   - Each slot follows today's rules, and slots are at least 30 minutes apart.
   - `startsAt` is the earliest slot while the invite is proposed, and the chosen slot once it is accepted.
   - The candidate accepts with `{ slotIndex }`. "None of these times" is a decline with the reason `time`.
2. **Scheduled interviews.** `kind` is `invite` or `scheduled`.
   - `scheduled` is for added applicants only, whose interviews are arranged outside the platform. Platform applicants always get an invite they answer.
   - There is no candidate step: such an interview is accepted when it is created, and nobody outside the team is notified.
3. **Calendar.** `GET …/interviews?from&to` lists every accepted or proposed interview in the company, with the applicant's name, the vacancy, the format and the place or link.
4. **Reminders and outcomes.** The `employer-interview-reminders` job runs every 10 minutes and sends:
   - a reminder 2 hours before an accepted interview, to its creator (and the interviewers, from H12), unless their setting is `off`. The Telegram message has the time, name, format, place or link, and Open;
   - "How did it go with {name}?" after the end time, with [Next round] [Offer] [Not a fit] [Didn't come].

   "Didn't come" records `interview.no_show` for this company only. It is never shared with others and never shown to the candidate.

   A calendar file is available at `GET …/invites/:inviteId/calendar.ics`.
5. **Interview kit.** `POST …/submissions/:id/kit` (task `employer_interview_kit`, main tier) builds two parts:
   - **Role part:** 5–7 questions, one per must-have first, each with "what a good answer shows". Cached per posting and checklist hash.
   - **Person part:** 3–5 neutrally worded questions, drawn from the review's `partly`, `not_shown` and `interview` items. Never about gaps between jobs, family or health: those questions fall mostly on women and on people who were ill, and they aren't about the job. Cached per submission.

   Without AI, it uses template questions ("Tell me about a time you used {must-have}").

   Kits are stored in `interview_kits` and purged with the snapshot.
6. **Feedback.** `interview_feedback`, one row per author per interview.
   - Fields:
     - `ratings`: per checklist item, `strong | ok | weak | not_covered`;
     - `overall`: `yes | maybe | no`;
     - `notes`: up to 4,000 characters.
   - Colleagues' feedback is returned to owners and recruiters, and to interviewers (H12) only after they have submitted their own (D8).
   - It is removed at withdrawal and at the purge.
7. **Offers.** An `offers` table with:
   - `amount`, `currency`, `period`, `gross`, `start_date`;
   - `answer_by`: 1–14 days ahead;
   - `note`: up to 1,000 characters;
   - `status`: `sent | accepted | discuss | declined | withdrawn | expired`;
   - `responded_at`, `created_by`.

   Each applicant has at most one open offer.

   - **Sending an offer:**
     - moves the stage to offer;
     - fills the candidate application's `offer` (`OfferDetails`: salary, currency, period, gross, start date and deadline, never the candidate's own notes) when the candidate hasn't entered one;
     - notifies the candidate with `employer_offer` (essential).
   - **The candidate's answers:**
     - **Accept:** the employer gets `employer_offer_answered`.
     - **Let's talk:** the employer is asked to call.
     - **Decline:** this withdraws the application, and the existing withdrawal clears the snapshot.
   - **Expiry:** the daily job expires offers past `answer_by` and tells the employer.
   - **Withdrawing an offer:** the employer can withdraw it, and the candidate is told.
8. **Hired.** Marking someone hired opens the H4 close dialog: "Close the vacancy and tell the N people waiting?" or "Keep it open (hiring more people)".

**Frontend**

1. **The invite form** takes up to three times, and the invite shows which time was chosen.
2. **`/employer/interviews`:** Today, This week and Later, each interview with its join link or place and Open; a filter by vacancy.
3. **Applicant page:**
   - the interview kit (generate it; print-friendly);
   - a feedback form for each interview;
   - the team's feedback summary ("2 yes, 1 maybe");
   - the outcome prompt;
   - the offer form and the offer's state.
4. **Navigation** gains Interviews: Overview · Vacancies · Applicants · Interviews · Company. This applies to the phone tab bar too.

**Candidate part.**
- The invite card lists the offered times, and one tap picks a time.
- An offer card appears on the application and on Today: the amount, start date, answer-by date and note, with Accept / Let's talk / Decline. A line says that declining withdraws the application.

**Tests**
- Slot validation; accepting by index; "none of these times".
- Scheduled interviews for added applicants.
- The calendar; the `.ics` file.
- Each reminder and outcome prompt is sent once.
- Kit caching and its template fallback.
- The rule for who sees feedback.
- No-show records stay with the company.
- The offer lifecycle; filling the candidate's fields; a decline withdraws and clears; expiry.
- Playwright for both sides, on desktop and phone.

**Done when**
- [x] A candidate can pick one of three offered times.
- [x] Every interview can have a kit, and feedback from each interviewer.
- [x] An offer appears in the candidate's Offers, and their answer comes back to the employer.

Size: L.

---

### H8 — The hiring day

**Goal:** the Overview tells the employer what to do now, and a weekly report shows how hiring went.

**Read first:** `routes/employer/index.tsx`, the overview handler, `insights/service.ts` (`weeklyReport` on the candidate side, as a pattern).

**Backend**

1. **`GET …/today`** builds on the H5 `needsYou` function. It returns:
   - new applicants (the count, plus the first 5 in the H3 Overview order);
   - people waiting more than 3 days (the count, plus the oldest);
   - interviews today and tomorrow;
   - interviews that ended without feedback;
   - offers waiting for an answer, and offers answered;
   - vacancies closing within 3 days;
   - drafts untouched for 2 days;
   - the verification state.

   It also returns `line`, the assistant's one sentence. It is the first of these that applies:
   1. people who show all must-haves and are waiting;
   2. interviews today;
   3. offers answered;
   4. new applicants;
   5. vacancies closing soon;
   6. drafts;
   7. "all clear".
2. **Weekly report.** The `employer-weekly-reports` job runs on Mondays at 10:00, for each company with a live vacancy or one closed in the last 7 days.
   - **For each vacancy,** this week and last week: suggested to, opened, applied, answered, median days to answer, interviews, offers and hires.
   - **For the company:** the answer rate and reply time over 90 days (D19). From H11 on, these are also what candidates see.
   - **Up to 3 suggestions.** These come from the H10 diagnostics once H10 exists. Until then: pay below market, no applicants, slow answers.
   - **Delivery:** stored in `employer_reports` (numbers only), with a Telegram summary to owners and recruiters whose setting is not `off`.
3. **Team activity** (owners and recruiters only): member actions over the last 7 days (shortlisted, rejected, invited, offered), counted per member, from events.

**Frontend**

1. **Overview**, from top to bottom:
   - a greeting with the date, and the assistant's line;
   - "Needs you" cards, each with its action:
     - Review N new: opens review mode;
     - Answer N waiting;
     - Today's interviews, with join links;
     - Offers;
     - Closing soon: Extend or Close;
     - Unfinished drafts;
   - live vacancies with their counts;
   - this week compared with last week;
   - team activity (owners and recruiters only).

   For new companies, the setup steps stay first.
2. **Weekly report page** at `/employer/reports/$week` (the latest by default): per-vacancy rows and the suggestions.

**Tests**
- The "needs you" items and the order of the line's rules.
- An empty company.
- Report numbers match the vacancy pages; each report is sent once.
- Playwright on desktop and phone.

**Done when**
- [x] The Overview's first card is always the most useful thing to do now.
- [x] The weekly report arrives once, and its numbers match the vacancy pages.

Size: M.

---

### Phase 3 — More and better applicants

### H9 — Screening questions

**Goal:** employers ask up to three short questions; candidates answer them once; employers see the answers and can sort by them.

**Read first:** `profile/answers.ts` (`STANDARD_QUESTIONS`), `applications/materials.ts`, `applications/sending.ts`, `assistant/` (Autopilot), the candidate's Review and send components.

**Backend**

1. **Questions.** `PostingContent.questions`, up to 3, each `{ id, type, key?, text?, mustBeYes? }`.
   - `type` is `standard`, `yes_no` or `text`.
   - `key` is for standard questions: `salary_expectation`, `start_date`, `notice_period`, `relocation`, `business_travel`, `work_format` or `portfolio`.
   - `text` is for custom questions, up to 200 characters.
   - `mustBeYes` is for yes/no questions.

   The questions are also listed on the candidate's job page and the public vacancy page, so people know them before applying.
2. **Candidate part, on the server.**
   - For a platform application to a vacancy with questions, the materials include `questions: [{ id, text, type, answer | null, fromSaved }]`. Standard questions are filled from the candidate's saved answers.
   - An application can't be approved or sent while an answer is missing (`answers_missing`).
   - Autopilot leaves such an application prepared and notifies the candidate once: "Answer 1 question to apply to {title}."
   - Answers to custom questions can be saved for reuse with a checkbox.
3. **The snapshot** gains `answers`, for this posting's questions only.
4. **The H3 checklist** gains one item for each `mustBeYes` question, decided by rule:
   - "yes" → shows it, with the answer as the quote;
   - "no" → not in the CV, labelled "answered no".
5. **Inbox:** filter by answer, and select everyone who answered no.

**Frontend (employer).** An editor section "Questions (optional)":
- standard questions as chips;
- custom questions;
- a preview of what candidates see.

Answers appear on the applicant page and, in compact form, on rows. Filters as above.

**Candidate part, in the app.**
- The job page and the public vacancy page list the questions.
- Review and send shows the questions, filled in from saved answers.
- Send waits until missing answers are given.
- The notification.

**Tests**
- Validation.
- Filling from saved answers.
- Sending is blocked and Autopilot waits.
- Answers in the snapshot.
- Checklist items from answers.
- Filters.
- Playwright for both sides.

**Done when**
- [x] A vacancy with questions receives an answer to each one from every new platform applicant.
- [x] Nothing is sent without them.

Size: M.

---

### H10 — Reach and diagnostics

**Goal:** before and after publishing, the employer sees who the vacancy reaches and the one change most likely to bring more applicants.

**Read first:** `matching/score.ts`, `matching/service.ts` (the `match-vacancy` loader), `employers/reach.ts` (`coarse`), `insights/service.ts`, `vacancies/visibility.ts`, the candidate's job page and the public vacancy page.

**Backend**

1. **Reach estimate.** `POST …/postings/:pid/reach` works on draft or live content and returns `{ fits, activeThisWeek }`. It sits next to the front-page counts in `employers/reach.ts` and reuses `coarse()`. While the platform has fewer than `REACH_MIN_PROFILES` active profiles, both numbers are null.
   - **Rounding:** each number is rounded down to tens, and null below 10.
   - **How it counts:**
     - It runs `scoreMatch` over active candidates without writing matches: finished profile, not paused, not an admin, market uz. It uses the `match-vacancy` loader.
     - It counts level `good` or better.
     - It skips anyone excluded by deal-breakers, by blocking the company's name, or by their salary floor.
   - **Limits:** a 10-minute cache per content hash; 30 requests per hour per company; a 3-second time budget, after which it returns null.
2. **Diagnostics.** These are rules, with no AI. They are computed daily for postings live for at least 3 days and stored in `postings.diagnostics`.
   - `few_fit`: fits < 10.
   - `pay_below_market`.
   - `pay_missing`.
   - `low_open_rate`: opened / suggested < 10 %, with suggested ≥ 30.
   - `low_apply_rate`: applied / opened < 5 %, with opened ≥ 30.
   - `language_gate`: a required language listed by fewer than 30 % of the fitting pool, with a pool of at least 30.
   - `too_many_must_haves`.
   - `slow_answers`: median first answer > 5 days.

   Each carries parameters and the field to change. At most 2 are shown, in this order.
3. **Second language.** `postings.translation` and `vacancies.translations` hold `{ [uz_latn | ru]: { title, description, responsibilities, requirements, benefits, source: "machine" | "edited", contentHash } }`.
   - **When it runs:** on publish, or when a live vacancy's text changes and is saved, the `translate-posting` job runs (task `employer_translation`, main tier).
   - **Directions:** Uzbek ↔ Russian. An English original gets both.
   - **Search:** the translated title is added to `discoveryText`, so searches in either language find the vacancy.
   - **Editing:** the employer can view and edit the translation; edited means checked by the employer. When the original changes, an edited translation is marked out of date and translated again for the employer to check.
4. **Past applicants.**
   - `GET …/postings/:pid/past-applicants` returns people who applied to this company before. Each must:
     - have applied on the platform, with their snapshot still present and not withdrawn;
     - not have been hired by this company;
     - have an active account;
     - allow invitations;
     - not have applied to or been invited to this vacancy.

     It returns the top 20 by title similarity, each with the earlier vacancy, how far they got, and the summary from their earlier review when there is one. There is no new AI call: the old checklist belonged to another vacancy, and a person who applies gets a normal review.
   - `POST …/past-applicants/invite { submissionIds (≤ 20) }` sends each person `employer_invitation`. Limits: at most one per person per company every 14 days, and once per vacancy. The candidate then applies the normal way.
   - Opt-outs:
     - a global flag in the candidate's preferences (on by default);
     - an `invitation_opt_outs (user_id, company_id)` table.

**Frontend**

1. **Editor preview and vacancy page:** "Who this reaches: about 120 people fit, 40 of them looked for work this week." Below 10: "fewer than 10 — try a broader title or fewer must-haves."
2. **Vacancy page:** up to two diagnostic cards, each with its action button.
3. **Editor:** a "Russian version" (or "Uzbek version") tab to view and edit it, labelled "Machine translation" until it's edited.
4. **Vacancy page:** "Past applicants who may fit", with their earlier vacancy and summary; select and invite, with a preview of the notification.

**Candidate part.**
- The job page and the public page show the candidate's language when a translation exists, with "Show original".
- The invitation: "{company}, where you applied before, invites you to apply: {title}", with Open and "Don't invite me again (this company)".
- An account setting: "Employers I applied to may invite me to new vacancies" (on by default).

**Tests**
- The 10 threshold and rounding; the exclusion rules; the cache, rate limit and time budget.
- Every diagnostic threshold.
- Translation: the job, the search text, the edited flag and the out-of-date flag.
- Past-applicant eligibility: withdrawn, purged, hired, blocked and opted-out people are excluded; the limits; no AI call.
- Playwright.

**Done when**
- [x] The employer sees reach before publishing, and diagnostics with actions while live.
- [x] Candidates read vacancies in their language.
- [x] Past applicants can be invited only within the limits and opt-outs.

Size: L.

---

### H11 — Sharing, brand and trust

**Goal:** vacancies look good wherever they are shared, companies have a face, and candidates can see which employers answer.

**Read first:** `frontend/nginx/default.conf.template`, `vacancies/public.ts`, `employers/jobs-channel.ts`, `employers/company-card.ts`, `auth/photo.ts`, `features/public-vacancy/`, `features/employer/SharePosting.tsx`.

**Backend**

1. **Link previews.** `GET /api/v1/public/share/v/:id` and `/share/c/:slug` return a small HTML page with:
   - `og:title`;
   - `og:description`: pay · city · format;
   - `og:image`: the company logo, or the brand image;
   - `og:url` and `twitter:card`;
   - a link to the real page.

   Visibility follows the public endpoints: real tags only with `EMPLOYER_SIDE=on`, generic tags otherwise. All text is escaped, with `Cache-Control: public, max-age=600`. Preview fetches don't count as link opens.

   **nginx:** a `map $http_user_agent $preview_bot` covering TelegramBot, facebookexternalhit, Twitterbot, WhatsApp, Slackbot, LinkedInBot, Discordbot and vkShare. Only those agents are proxied to the share endpoints, for `/v/<uuid>` and `/c/<slug>`.
2. **Ready Telegram post.** `POST …/postings/:pid/telegram-post { style: "short" | "full" }` (task `employer_telegram_post`, fast tier).
   - Up to 1,000 characters, in the vacancy's language.
   - Contents: the title, pay, place, format, schedule, 3 duties, the must-haves, the link and 2–3 hashtags.
   - Without AI it uses a template. The result is cached per content and style.
3. **The company's own channel** (verified companies only). The company sets `telegram_channel` by @username.
   - **Connecting checks:**
     - the bot must be an admin allowed to post there;
     - the connecting member's Telegram account must be an administrator of the channel (`getChatMember`).
   - **Posting:** each vacancy that goes live is posted, using the jobs-channel code with a channel parameter, and the post is edited when the vacancy closes.
   - **Managing:** the company can disconnect at any time, and the Company page shows any posting failures.
4. **Logo and photos.**
   - **Logo:** `POST` and `DELETE …/logo`, up to 5 MB, turned into a 512 px square WebP with metadata stripped by the photo pipeline.
   - **Photos:** up to 6, each up to 5 MB, turned into WebP at most 1,600 px.
   - **Serving:** at `/api/v1/public/companies/:slug/logo?v=`, cached as immutable.
   - **Removal:** admins can remove any image (audited).
5. **Public company page.**
   - **Slug:** assigned at verification, from the name in Latin letters (write a small Cyrillic-to-Latin helper; none exists yet), made unique with a number suffix. Only admins can change it.
   - **Endpoint:** `GET /public/companies/:slug` returns the name, logo, about, industry, size, city, links, verified-since date, reply time, answer rate, photos, and the live vacancies (public fields only).
   - **Visibility:** verified, unsuspended companies only, with the same flag rules as `/v`.
6. **Answer rate.** The share of the company's platform applicants who were answered (D19).
   - **Who counts:** applicants from the last 90 days who were delivered at least 14 days ago or whose vacancy has closed, excluding withdrawals.
   - **Display:** "Answers about N in 10 applicants", shown from 10 such applicants. It appears on the company card and the company page.

**Frontend**

1. **Share card:** the Telegram post (short or full) with Copy and Share, and a note about link previews.
2. **Company page in the workspace:**
   - logo and photos;
   - connecting the company's own channel, with its status;
   - the public page link and a preview, once verified.
3. **Public company page** at `/c/$slug`, in the style of the public vacancy page.
4. **Admin → Employers:** images with Remove, and editing the slug.

**Candidate part.** The company card on the job page shows the logo and answer rate, and links to the company page.

**Tests**
- Share HTML escaping, with XSS samples; the flag rules; generic tags.
- nginx: the map and locations, checked by reading them.
- The Telegram post fallback.
- Channel connection with a fake transport (not an admin; the bot can't post); posting once; editing on close.
- Image limits and processing.
- Slugs are unique.
- The company page boundary: unverified → 404, suspended → 404.
- Answer-rate thresholds.
- Playwright: the company page on desktop and phone.

**Done when**
- [x] Shared links show a preview card. (Verified with the share HTML tests and the production nginx image; a real Telegram preview is the owner's optional check.)
- [x] Verified companies have a public page with their logo.
- [x] Candidates see answer rates under the rules above.

Size: L.

---

### Phase 4 — Team and safety

### H12 — Team

**Goal:** several people can hire together without getting in each other's way.

**Read first:** `employers/access.ts`, `employers/invites.ts`, `employers/routes.ts` (members), `features/employer/Team.tsx`.

**Backend**

1. **Role `interviewer`.**
   - **What they see:** only applicants assigned to them, or on interviews where they are an interviewer, and the CV without contacts. They need to judge the work, not reach the person.
   - **What they can do:** read the CV and the review, use the kit, and write notes and feedback.
   - **What they can't do:** download files (PDF, original, CSV), change stages, invite, schedule, make offers, draft messages to candidates, add applicants, edit vacancies or manage the company.

   `companyAccess` returns the role, and every employer route declares which roles it allows. There is a test matrix of routes by role.
2. **Vacancy team.** `postings.owner_user_id` (the creator by default) and `postings.team` (`uuid[]`). Cards, briefs and reminders for a vacancy go to its owner and team. If both are empty, they go to all owners and recruiters. Interviewers get only interview reminders and mentions, never applicant cards or briefs, since they can't act on them.
3. **Assignment.**
   - `submissions.assignee_user_id`, with an "Assigned to me" filter.
   - `interview_invites.interviewer_ids`, so interviewers get the H7 reminders and kits.
4. **Notes thread.** A `submission_notes` table: id, submission id, author, body (up to 2,000 characters), `mentions` (`uuid[]`) and created time.
   - `internal_notes` migrates into the first note, and the column is dropped.
   - A mention sends `employer_mention`. Its Telegram text has the vacancy title and the applicant's name as written.
   - Notes are removed at withdrawal and at the purge (section 6.6).
5. **Activity per vacancy** (owners and recruiters only): the vacancy's and its applicants' events, with member names.

**Frontend**

- **Team page:** roles including Interviewer, with what each role can do, and invite links per role.
- **Vacancy page:** the owner and team.
- **Applicant page:**
  - the assignee;
  - the notes thread, with @mention suggestions;
  - interviewers on each invite.
- **Interviewers' navigation:** only Applicants (assigned to them) and Interviews.

**Tests**
- The route × role matrix.
- Assignment visibility.
- Notification routing.
- Mentions.
- The notes migration; removal rules.
- Playwright: the interviewer's view.

**Done when**
- [x] An interviewer sees only what is assigned to them. (API tests and the Playwright interviewer view on desktop and phone.)
- [x] A vacancy's notifications reach its team. (New applicants, the brief, invitation answers, reminders and offers; every owner and recruiter when nobody is set.)
- [x] Notes mention people and are removed with the rest of the applicant's data. (Withdrawal, the retention purge and the row's removal.)

Size: L.

---

### H13 — Admin: safety and operations

**Goal:** the owner can see which companies treat candidates badly or misuse data, and can tune limits and AI spending, without reading anyone's CV.

**Read first:** `admin/employers.ts`, `admin/safety.ts`, `admin/ai-report.ts`, `features/admin/tabs/Employers.tsx`, `Ai.tsx`.

**Backend**

1. **Employer health**, in the company directory:
   - answer rate;
   - median days to answer;
   - people waiting more than 7 days;
   - CV downloads and CSV exports (30 days);
   - added applicants (30 days);
   - reports;
   - AI spending (30 days);
   - last member activity.
2. **Signals.** Computed daily into `company_signals`, each with a dismiss state.
   - `harvesting`: CV downloads plus exports ≥ 30 in 7 days, with an answer rate below 20 %.
   - `ghosting`: 20 or more people waiting longer than 7 days.
   - `risky_edit`: a live vacancy edited into review by risk flags.
   - `exclusionary_published`: a vacancy published with an undismissed exclusionary-wording suggestion.
   - `review_mistakes`: reported mistakes above 10 % over at least 30 reviews.

   Each signal is listed for review with Dismiss (with a note) or Suspend (the existing action). Nothing happens automatically.
3. **Limits editor** for the H0 API, audited.
4. **Verification helper**, in the verification queue:
   - a check that the STIR has 9 digits;
   - the legal and brand names compared with the website domain and Telegram handle (string similarity);
   - a "Check in the registry" link built from `STIR_LOOKUP_URL` (with a `{stir}` placeholder), hidden when the variable is empty;
   - one AI consistency note on the request text (task `admin_verification_check`).

   The server never fetches the URLs employers give.
5. **AI, for employer tasks:**
   - calls, cost and failures, by task and by company;
   - AI drafts kept compared with discarded;
   - reported mistakes per 100 reviews;
   - how many reviews are waiting for allowance.

**Frontend**

- **Admin → Employers:**
  - health columns with sorting;
  - a Signals section;
  - limits in the company drawer;
  - the verification helper.
- **Admin → AI:** the employer breakdown.

**Tests**
- Every signal threshold; dismissing.
- The limits audit.
- No CV content or AI review text in any admin response (extend the response-shape tests).
- The verification helper makes no network calls.

**Done when**
- [x] Misuse and silence show up as signals within a day.
- [x] Limits and AI spending can be tuned per company without a deploy.

Size: M.

### H14 — The employers page

Added on 21 November 2026, after H13, at the owner's request. The page `/employers` was written before H0 (LAUNCH_PLAN.md L4) and only had text updates since. It does not show the assistant's main work: the fit check, Telegram, and answering everyone. Some of its text is now wrong:
- the team answer predates the Interviewer role;
- "go live without waiting" ignores the warning-sign check;
- "free" names only three features.

**Goal:** an employer understands in ten seconds what the assistant does for them and why it is fair. Every sentence is true of the code on `main`.

**Questions asked before building:**
- *Who reads it?* An HR person or owner, usually on a phone, coming from Telegram or the job seekers' page.
- *What is the one thing to show?* The applicant card: a summary and "Shows 4 of 5 must-haves" with the CV's own words. It goes in the hero as a picture, on phones too.
- *What makes them hesitate?* "Will AI decide for me?" and "is it fair?". One short section answers with the four rules that code enforces.
- *How do we fit fourteen milestones without clutter?* We don't list them. The hiring path has four steps (write, read, answer, interview and offer). Telegram gets its own band. Reach, brand and team each get one line or one answer. Admin tools (H13) are not employer features and stay off the page.
- *What else is wrong?* On `/employers` the footer's product links lead to the job seekers' sections. The reach column renders empty when the counts fail to load.

**Frontend** (`features/employer/EmployersLanding.tsx`, `employer-doors.ts`, `employer.ts → landing`)

1. **Hero:**
   - a new title and lead;
   - on the right (below on phones), an example applicant card marked "Examples": the role, a two-line summary, the must-haves chip, four checklist lines (Shows with a quote, Shows, Partly, Ask in the interview) and the Shortlist / Not a fit buttons.
   - The labels are the product's own strings from `employer.review`.
2. **How it works,** four steps:
   - **Write it with the assistant:** a few words, a photo of a notice or your post; facts only from your words; pay comparison; you check every line.
   - **See who fits first:** every CV read against your must-haves, with quotes; ordered by that, never a score, nobody hidden; CVs you got elsewhere join the list.
   - **Answer everyone:** many at once with a reason; closing tells everyone waiting; the company card shows the answer rate.
   - **Interview and make an offer:** up to three times, questions per must-have, each interviewer's feedback, an offer the candidate answers.
   - The old "We check it" step moves into the verified section.
3. **"The assistant prepares. You decide."** Four rules: no scores; reads CVs blind; never rejects, hides or messages anyone; nothing it writes goes out without you.
4. **Hire from Telegram:**
   - applicant cards with Shortlist and Not a fit;
   - the morning brief;
   - forward a post or a CV, or send a voice note.
   - This replaces the Telegram question.
5. **Who you reach:** the real counts stay. The lead adds Uzbek and Russian versions and the reach estimate before publishing. The count column shows only when there is something to show.
6. **Verified:**
   - the mark;
   - going live at once unless the text shows warning signs (with "a person reads the others first");
   - the public company page and your own channel;
   - more open vacancies.
7. **Questions:**
   - who can post;
   - where vacancies appear;
   - screening questions (new);
   - who sees CVs (the Interviewer role and no contacts);
   - the team (three roles, assignments, notes with mentions).
   - The free card says everything is free during the pilot.
8. **Footer:** on `/employers` the product links lead to this page's sections and to the job seekers' page.
9. **The "Hiring?" band** on the job seekers' page: one sentence updated to name the fit check. Nothing else on the candidate side changes.

**Tests**
- A mocked Playwright spec (desktop and phone): the hero card, the four steps, the sections, one question opening, the footer links, and the reach column hidden when the counts fail.
- The four catalogs keep the same keys (type-checked).

**Done when**
- [x] Every feature named on `/employers` exists on `main`, and every hiring phase is visible on it.
- [x] The page works at 360 px and in the four languages.

Size: S.

### H15 — New vacancies are found by search at once

Added on 21 November 2026, after H14, from an owner report: a vacancy published on the platform did not appear in the candidate's search, although its link opened. The production log shows the order of events:
- the vacancy was published (14:56) and its public page answered;
- the candidate searched eight times between 14:58 and 14:59, and each search took about 6 seconds;
- the candidate then opened the vacancy from its link (14:59) and applied (15:08).

**Cause:**
- Search looks only at the candidate's own matches.
- A new vacancy gets those matches from a background job, `match-vacancy`, which goes through every candidate one by one. Until the job reaches someone, the vacancy does not exist for that person's search. Opening the link worked because the vacancy page scores the vacancy on the spot.
- This affects collected vacancies too, but only an employer checks right after posting.

**Second problem:** the fuzzy word check (`word_similarity(term, text) >= 0.7`) is a function call, so PostgreSQL cannot use the trigram index on `discovery_text` and computes it for every match.

**Questions asked before building:**
- *Should search wait for the background job?* No. Search is the moment a candidate asks for something specific. A live vacancy that fits the words must be there, matched or not.
- *Does scoring on the spot cost much?* No. Only vacancies that fit the search, are live and visible, and have no match for this person yet are scored: at most 30 per search, newest first. The rules and code are the same as on the vacancy page, with no AI. Once the background job has run, there is nothing left to score.
- *Should candidates filter by source (Telegram, HH, the platform)?* No. A candidate chooses a job, not a channel. The difference that matters to them is already on the card: "Posted by the employer", plus "Verified" when a person checked the company. The vacancy page already names the channel or HH and links to the original post. A source filter would add a control and teach people to think about channels, which the assistant should handle. This was the owner's idea, offered as a question, and it was decided against.

**Backend** (`modules/feed/routes.ts`)

1. **Search scores what it finds.** On the New and Explore tabs, a search or filter first looks in the visible, live catalogue for vacancies that fit it and have no match for this person, up to 30 of them. It scores them as the vacancy page does, then runs the normal query, so they appear with their fit. The confidence filter depends on a match, so it is not part of this lookup.
2. **The index is used.** The word check becomes `term <% discovery_text and word_similarity(term, discovery_text) >= 0.7`. The `<%` operator uses the GIN trigram index, and its default threshold (0.6) is below 0.7, so the results are the same.

**Tests**
- A vacancy published after the candidate's catalogue was ready, with `match-vacancy` not run, is found by a search for its title. It then has the same fit as on its page. It still does not appear on the New tab without a search.
- A vacancy outside the search's words is not scored.
- Vacancies of a paused posting or a suspended company are never scored or shown.
- Without a search, nothing is scored (the background job brings the vacancy to the New tab).

**Done when**
- [x] A vacancy published a second ago is found by a search for its title.
- [x] A search uses the trigram index for its word check.

Size: S.

## 8. Rules for every milestone

**Security and privacy**

- **Every employer route:**
  - `requireUser`, then the flag, then `companyAccess` (with the role, from H12).
  - Look rows up by id **and** company id in the same query.
  - Anything that isn't yours is a 404.
  - Writes need the CSRF header, and routes get the rate limits given here.
- **Text and files.**
  - Employer text and AI output are untrusted: render them as text, allow only https URLs, and run vacancy text through the scam rules.
  - Files are sniffed, size-limited, stored encrypted, and served as attachments with `no-store`.
- **Logging.** Never log CV text, snapshots, notes, feedback, AI output about people, or contacts. Events and audit rows hold ids and codes only.
- **Admin endpoints** never return CV content, AI reviews, notes or feedback. They return counts and company data.
- **No server-side fetching** of URLs that users provide.
- **SECURITY.md.** Update it when a control is added, and append to the "Employer side" section of `SECURITY_AUDIT.md`. New trust boundaries are:
  - the blind input;
  - quote verification;
  - injection flags;
  - added CVs;
  - Telegram buttons;
  - share HTML;
  - public company pages.

**AI**

- **Gemini Flash only** (`CLAUDE.md`). Never call a provider SDK outside `ai/providers`.
- **Every call:**
  - goes through `generateObject` with the employer scope, the company id, the task name and the prompt version;
  - returns structured output validated with zod;
  - has its lengths capped;
  - has a fallback without AI.
- **No model call** when a page is opened. Only the buttons and jobs listed in this plan call one.
- **Tests** use fake providers only. No test may call a real AI provider, Telegram or Google.
- **The H3 evaluation** is a manual script run on the evaluation budget.

**Languages**

- Web texts exist in all four catalogs, with typed keys and plural forms. Telegram texts exist in uz, ru and en.
- The API returns codes. The frontend translates them with `tCode`, falling back to a neutral sentence.
- AI text is written in the company's working language. Quotes and vacancy text stay in their own language.

**Design**

- D09 tokens only:
  - lime for what a CV shows and for things that are done;
  - apricot for what needs attention;
  - the ink tones for everything else.

  No new colours.
- **Numbers.** No more than 4 numbers in a row, each with a label in words. Hide a number rather than show one the data doesn't support.
- **The assistant** speaks in short first-person lines, never in paragraphs.
- **Reveal features as they become relevant:**
  - team features appear once a company has 2 or more members;
  - the board appears only on desktop;
  - kits and messages are generated only when asked for.
- **Every new page:**
  - has loading, empty and error states (`components/States.tsx`);
  - works at 360 px and in the Mini App;
  - can be used by keyboard, with focus moving into dialogs and back out of them;
  - announces changes through `announce()`.
- **The employers page.** If a milestone changes what `/employers` promises, update its text (not its layout) in the same PR.

**Tests and checks**

Checks cost time, so each one runs only where it can find something:

- **While working,** run only the tests for the files you touched (`pnpm exec vitest run <file>`), and `pnpm exec tsc --noEmit` and `pnpm exec eslint <files>` in the app you changed, so type and lint errors show up in seconds instead of at the end of `pnpm check`.
- **At the end,** run `pnpm check` and `pnpm format` once in each changed app. Don't run `pnpm check` again unless code changed since it passed. On a machine with 8 GB of memory, frontend tests may need `--maxWorkers=1`.
- **Playwright** runs once, after `pnpm check` passed, on the desktop and phone projects:
  - only the specs this milestone adds or changes, plus an older spec only when the milestone changed what it drives (its pages, its API routes or the harness it runs on);
  - never at the same time as `pnpm check` or another test run;
  - against the harness started with the settings in its header (`backend/src/scripts/employer-test-server.ts`): `EMPLOYER_E2E_FAKE_AI=1` for specs that need a model, `ADMIN_SECOND_STEP=false` for specs that act as an admin;
  - with the installed Chrome (`channel: "chrome"` in a local, uncommitted config) when Playwright's own browsers are not installed. Don't download browsers.
- **The undo window.** A spec that applies waits out the candidate's 1-minute undo window. The first milestone that adds such a spec adds a harness-only setting that shortens it (for example `EMPLOYER_E2E_UNDO_SECONDS`), and older specs use it too. The minimum for real users does not change.
- **Never weaken a test.** Never write that a check passed unless it ran in that session; record what didn't run.
- **Response shapes.** New employer endpoints are added to the response-shape checks (`backend/test/employer-submissions.test.ts`, `employer-trust.test.ts`), so that nothing about the candidate's account leaks: no `candidateUserId`, account email, profile, facts or match data.

**Documentation and delivery**

- **After each milestone,** in the same pull request:
  - tick its box below and its "Done when" items that were verified;
  - add a row to the `PROGRESS.md` log and update its "What exists" tables;
  - update `backend/README.md` (modules, jobs, configuration) and `frontend/README.md`;
  - add new environment variables to `.env.example` and `RAILWAY_DEPLOYMENT.md`;
  - if the API changed, export the schema and regenerate `frontend/src/api/schema.d.ts`.
- **Commits.** Small commits with the co-author trailer from `CLAUDE.md`. Migrations are committed together with the schema change (`pnpm db:generate --name=<change>`).
- **Don't change unasked:** matching weights, candidate sending thresholds, collection schedules or AI models. If a step seems to need that, record it under "Needs the owner" and continue without it.
- **Decisions.** When this plan doesn't decide something, decide it with section 3, record the decision in the `PROGRESS.md` decisions table, and continue. Don't stop to ask.

## 9. Working with an AI coding agent

Claude Code, Codex and Antigravity all work from the repository. `AGENTS.md` points every agent to `CLAUDE.md`. To run the next milestone, start a new session on the latest `main` and paste this prompt. It is the same for every milestone:

```text
Build the next milestone of HIRING_PLAN.md: the first unchecked one in section 13.

Before changing anything, read CLAUDE.md, PROGRESS.md, SECURITY.md, backend/README.md,
frontend/README.md, EMPLOYER_ADMIN_PLAN.md sections 3, 4 and 8, HIRING_PLAN.md sections 1–8 and
the milestone, and every file under the milestone's "Read first".

Work on a new branch hiring/h<N>-<short-name> from the latest main. Build everything the milestone
lists until each "Done when" item is true. Don't ask questions: decide by section 3, record each
decision in PROGRESS.md → Decisions and continue. Stop only for a failing check you cannot fix, or
for something only the owner can provide (an account, a key, a legal text).

Follow section 8, then open the pull request to main, wait for its checks and merge it when they
pass. Report what you built, what you verified and what you could not verify.
```

**Running unattended.** A scheduled task in the Claude desktop app (`hiring-milestones`, every 15 minutes) starts this prompt in a new session whenever no milestone is in progress: the working tree has no uncommitted changes, the checked-out branch is merged, no `hiring/` pull request is open and no session holds `.git/milestone-runner.lock`. The next milestone starts only after the previous one merged, always in a new session. If a session stops before its milestone is merged (for example at a usage limit) and nothing has changed in the repository for 90 minutes, the next run continues that milestone from where the files are, without redoing finished work or checks. A milestone that cannot be finished keeps its pull request open with a description starting "Blocked:" and the reason in PROGRESS.md → Needs the owner. Nothing else starts until the owner deals with it. When every box in section 13 is ticked, the task turns itself off. It runs only while the computer is awake and the app is open.

**Tips**

- **One milestone per session.** If a session runs long, finish and merge what passes, then start a new session on the same milestone and tell it what is done.
- **Phase 1 needs the strongest model.** The checklist and evidence rules (H2, H3) need careful work. Later UI-heavy milestones are fine for any capable agent.
- **Run milestones one at a time,** never two in parallel: they touch the same files.

## 10. Risks

| Risk | What the plan does |
| --- | --- |
| The assistant misreads a CV | Evidence quotes checked by code; "ask in the interview" for things a CV can't show; corrections by the employer; reported mistakes tracked; the H3 evaluation; sorting never hides anyone |
| Bias | Blind input; the employer defines the criteria; exclusionary wording pointed out. Known limit: Russian and Uzbek grammar can still hint at gender, so the prompt says to ignore it, and reported mistakes are watched |
| CVs that try to steer the AI | Instruction detector; no checklist, plus a warning |
| Costs run away | Caps per company and in total; a switch for the model tier; caching; no AI on page loads; Admin → AI per company |
| Candidates' data stays in Telegram | Cards carry the name, summary and count only; no contacts or files (D3) |
| Added CVs without consent | The employer confirms; employer terms (Needs the owner); deletion at any time; retention |
| Employers harvesting contacts | Signals (H13), limits, suspension; employers see only their own applicants |
| Candidates tired of invitations | One per company every 14 days; opt-outs |
| Too much for a small business | Features appear as they become relevant; defaults that work; Telegram first |
| Agents build inconsistent pieces | One plan, section 8 rules, one milestone at a time, response-shape and role tests |
| Data leaves Uzbekistan (AI providers, Telegram) | Part of the existing legal review (`PROGRESS.md` → Needs the owner, item 4) |

## 11. Later, not now

- **Candidates who are open to offers** (D7). This is designed but not built, and needs the legal review first.
  - **Candidate's side:** candidates opt in, and see exactly what employers will see. Employers get an anonymous summary built from the candidate's confirmed facts: no name, no employer names, no exact dates, no contacts.
  - **Employer's side:** for a live vacancy, an employer sees "N candidates open to offers fit" (from 10, rounded). They can send up to 20 invitations per vacancy per week.
  - **After an invitation:** the candidate decides. The employer gets a normal application only if the candidate applies.
  - **The limit:** never a searchable database.
- **Paid plans.** The H0 limits become plans: more live vacancies, more AI allowance, more seats, promoted vacancies. This comes after payments (Click, Payme, Telegram Stars).
- **Must-haves on the candidate's job page,** and candidates seeing their own checklist before sending. These are candidate-side work.
- **Server-rendered public pages** for search engines.
- **HH employer id** as proof when claiming HH vacancies (from `PROGRESS.md`).
- **Calendar sync** (Google Calendar) for employers.
- **Not planned:**
  - AI chatbots or calls that screen candidates;
  - video interviews inside the app;
  - company reviews by candidates;
  - automatic rejection;
  - percentages or "hireability" scores.

## 12. Needs the owner

Nothing in this plan waits for the owner except:

1. **Legal texts,** before real companies use the new features (they extend `PROGRESS.md` → Needs the owner, item 4):
   - **Employer terms** must cover:
     - CVs the employer adds: the employer confirms they have the right, and we process the CVs on their behalf;
     - AI summaries and checklists;
     - retention.
   - **The candidate consent text** must mention summaries and checklists. The H3 sentence is the in-product notice.
   - **Drafts of all of these exist** in [legal/](legal/README.md): the privacy policy, terms of use, employer terms and in-product notices. They are not reviewed yet and may change. Milestones that add a promise (H3, H6) take their in-product sentences from `legal/in-product-notices.md`, and update the drafts in the same PR if they change what is done with data.
2. **Optional live checks** (a few cents each), once the milestone exists:
   - `pnpm eval:applicant-review` with Gemini (H3);
   - one real voice note through the bot (H5);
   - a real Telegram link preview (H11);
   - connecting a real channel (H11).
3. **When to switch `EMPLOYER_SIDE=on`** for everyone. This is unchanged, but if it happens before Phase 3 ends, do H13 next.

## 13. Progress

- [x] H0 — Foundations
- [x] H1 — The vacancy page and real numbers
- [x] H2 — Writing with the assistant
- [x] H3 — Fit check and summaries
- [x] H4 — Answering everyone
- [x] H5 — Hiring from Telegram
- [x] H6 — One inbox: applicants you add
- [x] H7 — Interviews and offers
- [x] H8 — The hiring day
- [x] H9 — Screening questions
- [x] H10 — Reach and diagnostics
- [x] H11 — Sharing, brand and trust
- [x] H12 — Team
- [x] H13 — Admin: safety and operations
- [x] H14 — The employers page
- [x] H15 — New vacancies are found by search at once
