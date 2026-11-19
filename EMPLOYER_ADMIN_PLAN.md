# Employer and admin sides — build plan

Written 17 November 2026. Status: **M1–M8 built** (M1–M4 on 17 November, M5–M8 on 18 November 2026; the employer side behind `EMPLOYER_SIDE=off` until the owner turns it on, the jobs channel behind an empty `TELEGRAM_JOBS_CHANNEL`). Progress is tracked in the checklist at the end of this file.

> **19 November 2026:** the next round of hiring-side work is planned in [HIRING_PLAN.md](HIRING_PLAN.md). Where the two disagree, HIRING_PLAN.md wins. Its section 4 lists every decision that changed, for example AI-written vacancy drafts, ordering applicants by an evidence checklist, names in Telegram cards, and CVs added by employers.

This plan adds a hiring workspace for employers (HR, recruiters, small-business owners) and the admin tools needed to run it safely. It was written after reading `CLAUDE.md`, `PROGRESS.md`, `PLAN.md`, `track_design.md`, the D09 designs and the current code. It describes the repository as it was on that date; check the code before relying on a file or function named here.

Read first, in order: `CLAUDE.md`, `PROGRESS.md`, `backend/README.md`, `SECURITY.md`, then this file. The standing rules in `CLAUDE.md` apply to every milestone.

## 1. What we are building and why

Most hiring in Uzbekistan happens outside any system. An HR manager writes a post, pays a few Telegram channels to publish it, and then receives CVs as photos, PDFs and voice messages in private chats, plus phone calls. Nothing is tracked, most candidates never hear back, and candidates cannot tell a real employer from a deposit scam. HH.uz solves part of this but is priced for larger companies.

The candidate product already collects those posts, matches them and prepares applications. It has three gaps that only employers can close:

| Gap in the candidate product today | What the employer side adds |
| --- | --- |
| Application status depends on the candidate's memory ("Any reply?"). | Real statuses: viewed, contacted, interview, rejected, recorded by the employer's own actions. |
| Only email can be sent automatically, and it waits for Google's verification. | A second automatic channel, "on ish", with proof of delivery and no third party. |
| Candidates cannot tell which employers are real. | Verified employers, checked by a person, with complete vacancies (pay, place, format). |

So the employer side is deliberately small: **post a vacancy, receive prepared applications in one inbox, answer them.** It is not an applicant tracking system and not a CV database. Its job is to make the candidate product more truthful and more useful, and to give employers a better inbox than Telegram private messages.

The admin side grows for one reason: once strangers can publish vacancies and read candidates' CVs, someone has to verify companies, review first postings, take down bad vacancies and suspend abusers quickly.

## 2. Scope

**In scope**

- One account, two workspaces: a person can look for work and hire with the same sign-in.
- Company profile, team members, and verification by an admin.
- Vacancy postings: paste an existing post and get a filled form, review, publish, pause, close, extend.
- Applications delivered on the platform, an applicant inbox with stages, CV download, contact buttons, rejection with a reason.
- Interview invitations that land in the candidate's existing Interviews screen.
- Telegram notifications for employers (they live in Telegram).
- Candidate-facing trust signals: verified badge, company card, typical reply time, a report button.
- Admin: Employers tab (verification, suspension), Moderation tab (posting review, takedown, reports), user suspension.

**Left out on purpose** (see section 11 for the reasons and what could come later)

- Searching or browsing candidate profiles. Employers only see people who applied to them.
- In-app chat. Employers contact candidates by phone, Telegram or email from the CV; the platform records that it happened.
- Payments, paid plans, promoted postings.
- Custom pipelines, scorecards, team comments, bulk import, API or XML feeds.
- A numeric "match score" or ranking of people. See section 3.
- AI-written vacancies. Posting uses the existing extraction only to fill the form from pasted text.

## 3. Principles

These extend `PLAN.md → Principles`. When a detail is not specified below, decide by these.

1. **The candidate still comes first.** Employers see only what a candidate chose to send: the CV, message and name in that application. Never the fact bank, other applications, match internals, preferences, the profile photo or the account's sign-in details.
2. **Honest status in both directions.** A status shown to a candidate as coming from the employer exists only because an employer did something on the platform. The employer's inbox never shows a fit percentage or a hiring probability.
3. **"Not mentioned" is not "cannot".** The inbox may say a CV does not mention a skill the vacancy lists. It never says the person lacks it, and nobody is rejected or hidden automatically.
4. **Verified means checked by a person.** No scam flags is not verification. The badge appears only after an admin confirmed the company exists and the account represents it.
5. **Meet employers where they are.** Telegram sign-in, Telegram notifications, paste the post you already wrote, works on a phone at 360 px and inside the Telegram Mini App.
6. **Every answer counts.** Rejecting takes two taps and tells the candidate. Unanswered applicants are surfaced, never buried.
7. **Calm, same product.** D09 tokens, components and tone. The employer side must look like the same product, not a separate dashboard.

## 4. How it fits the existing system

These are decisions, not options. Do not revisit them during implementation.

**4.1 Accounts and workspaces.** Employers are ordinary rows in `users`, signing in with the existing methods. `users.role` stays `candidate | admin`; being an employer is **membership of a company** (`company_members`), not a role, because the same Telegram account must be able to both hire and look for work. A new nullable `users.homeWorkspace` (`candidate | employer`) decides where the person lands after sign-in. Employer-only accounts never finish candidate onboarding, so they are not matched or sent digests (`activeCandidates()` already requires `onboardingStep = 'done'` or `discoveryReady`).

**4.2 Postings and vacancies.** A new `postings` table is the employer's editable record (draft, review state, content). Publishing writes a normal row in `vacancies` with the new `vacancies.companyId` set, `ownerUserId` null and no listing. From there the existing pipeline works unchanged: `match-vacancy`, feed, alerts, Autopilot, landing rules. Paused, closed and awaiting-review postings set the vacancy's status to `expired`; an admin takedown sets it to `removed`. Drafts never create a vacancy row.

**4.3 The "platform" channel.** `ApplicationChannel` and `ApplyMethod.type` gain `"platform"`. Direct postings always carry `{ type: "platform", value: <postingId> }` as their first apply method. A new `ChannelSender` delivers an application by inserting a row in `submissions` (the employer's inbox) in one transaction. The channel supports levels 2 and 3 (Send on approval and Autopilot) with the existing undo window, daily limits and test mode.

**4.4 The privacy boundary.** Employer code reads `companies`, `company_members`, `postings`, `submissions`, `interview_invites` and the public columns of its own `vacancies`. It never selects from `facts`, `documents`, `answers`, `preferences`, `matches` or `applications` rows of candidates, except through the small, named functions this plan introduces. A submission holds an **immutable snapshot** of what was sent. It is cleared when the candidate withdraws, deleted when the candidate deletes their account, and purged 180 days after the posting closes.

**4.5 Notifications.** New kinds go through the existing `notify()` and Telegram delivery channel. Employer and admin kinds ignore the candidate "pause" switch. The inbox API gains an `audience` filter so the candidate inbox and the employer inbox do not mix.

**4.6 AI.** One possible call per "paste your post" (existing `deterministicExtract` first, then the existing fast tier, Gemini Flash-Lite, through `extractVacancies`). Nothing else on the employer or admin side calls a model. No provider SDK outside `backend/src/ai/providers/`.

**4.7 Feature flag.** `main` deploys to production automatically, so everything employer-facing sits behind `EMPLOYER_SIDE` (`off | on`, default `off`). When off: `/api/v1/employer/*` answers 404, `GET /auth/config` returns `employerEnabled: false`, the frontend hides every employer entry point, and the platform sender is not registered. Admin tabs are always available to admins. The owner turns the flag on in Railway after milestone M5 is verified.

**4.8 API and clients.** Everything is under `/api/v1`, Zod schemas on every route, codes instead of sentences, the same error format. Nothing assumes a browser: a future mobile app must be able to use the employer endpoints with bearer tokens exactly as it can the candidate ones.

## 5. Data model

Edit `backend/src/db/schema.ts`, then `pnpm db:generate --name=<change>` once per milestone that changes the schema, and commit the migration. All new tables use the existing `id()`, `createdAt()`, `updatedAt()` helpers and `timestamptz`. Add every new table to the `TRUNCATE` list in `backend/test/helpers.ts`.

**Changes to existing tables**

| Table | Change | Milestone |
| --- | --- | --- |
| `users` | `homeWorkspace` text null (`candidate` \| `employer`) | M1 |
| `users` | `status` text not null default `active` (`active` \| `suspended`), `suspendedReason` text null | M4 |
| `vacancies` | `companyId` uuid null → `companies.id` (on delete set null), index on it | M3 |
| `events` | `actor` type gains `"employer"` (type only, no migration) | M1 |
| `applications` | `ApplicationChannel` gains `"platform"`; `ApplicationEvidence.kind` gains `"platform"` (types only) | M5 |

**New tables**

`companies` (M1)

| Column | Notes |
| --- | --- |
| `name` | Display name, 2–80 characters. Becomes `vacancies.company`. |
| `kind` | `company` \| `agency` \| `individual` (sole proprietor). |
| `legalName`, `stir` | Optional until verification is requested. `stir` is 9 digits (tax number). Not unique: duplicates are shown to the admin. |
| `industry`, `size`, `city`, `about`, `website`, `telegram`, `phone` | Public profile. `size` is one of `1-10`, `11-50`, `51-200`, `201-1000`, `1000+`. `about` ≤ 1000 characters. `website` https only. `city` through `canonicalCity`. |
| `market` | Default `uz`. |
| `verification` | `unverified` \| `pending` \| `verified` \| `rejected`. |
| `verificationRequest` | jsonb: `{ legalName, stir, proof, requestedBy, requestedAt }`. `proof` is the employer's free text, ≤ 500 characters ("call our office number on the website", "I post from @company_hr"). |
| `verifiedAt`, `verifiedBy`, `reviewReason` | `reviewReason` is a code (see M2). |
| `suspendedAt`, `suspendedReason` | A suspended company's vacancies are hidden and its members cannot change anything. |
| `createdBy` | → `users.id`, on delete set null. |

`company_members` (M1): `companyId` (cascade), `userId` (cascade), `role` (`owner` \| `recruiter`), `createdAt`. Unique on (`companyId`, `userId`); index on `userId`.

`company_invites` (M1): `companyId` (cascade), `role`, `codeHash` unique, `createdBy`, `expiresAt` (7 days), `usedAt`, `usedBy`. Codes are `randomToken(24)`, stored as SHA-256, single use, exactly like `one_time_codes`.

`postings` (M3)

| Column | Notes |
| --- | --- |
| `companyId` (cascade), `createdBy` | |
| `origin` | `direct` \| `claimed` (M8). |
| `status` | `draft` \| `pending_review` \| `published` \| `paused` \| `closed` \| `rejected`. |
| `content` | jsonb `PostingContent`, see M3. |
| `sourceText` | The pasted original, ≤ 20 000 characters, null if typed by hand. |
| `vacancyId` | → `vacancies.id`, on delete set null. Null until first published. |
| `reviewReason` | Code set by an admin or by the automatic check. |
| `closedReason` | `filled` \| `cancelled` \| `expired` \| `other`, null while open. |
| `publishedAt`, `expiresAt`, `lastConfirmedAt`, `expiryNotifiedAt` | `lastConfirmedAt` is the last time the employer said "still hiring". |
| `channelMessageId` | Telegram message id when auto-posted (M7). |

Indexes: (`companyId`, `status`), (`status`, `createdAt`).

`submissions` (M5)

| Column | Notes |
| --- | --- |
| `applicationId` | Unique, → `applications.id` on delete cascade. |
| `vacancyId` (cascade), `companyId` (cascade), `postingId` (set null) | |
| `candidateUserId` | → `users.id` on delete cascade. Never returned by any employer endpoint. |
| `stage` | `new` \| `viewed` \| `shortlisted` \| `contacted` \| `interview` \| `offer` \| `hired` \| `rejected` \| `withdrawn`. |
| `snapshot` | jsonb, null after withdrawal or purge: `{ fullName, headline, language, cv, message, coverage }`. `cv` and `message` are copied from `applications.materials` at delivery. |
| `deliveredAt`, `firstViewedAt`, `firstActionAt`, `stageChangedAt`, `decidedBy` | `firstActionAt` is set the first time the stage becomes anything beyond `viewed`. |
| `rejectionReason` | Code, see M5. |
| `internalNotes` | ≤ 2000 characters, employer-only. |
| `purgedAt` | |

Indexes: (`companyId`, `stage`, `deliveredAt`), (`vacancyId`, `deliveredAt`).

`interview_invites` (M6): `submissionId` (cascade), `createdBy`, `startsAt`, `durationMinutes`, `format` (`online` \| `in_person` \| `phone`), `location`, `meetingUrl`, `note` (≤ 500), `status` (`proposed` \| `accepted` \| `declined` \| `cancelled` \| `expired`), `declineReason`, `respondedAt`, `interviewId` → `interviews.id` (set null).

`vacancy_reports` (M4): `vacancyId` (cascade), `userId` (cascade), `reason` (`asks_for_money` \| `fake_or_misleading` \| `closed` \| `duplicate` \| `offensive` \| `other`), `details` (≤ 500), `status` (`open` \| `resolved`), `resolution` (`removed` \| `kept`), `resolvedBy`, `resolvedAt`. Unique on (`vacancyId`, `userId`).

**New configuration** (`backend/src/config.ts`, `.env.example`, `RAILWAY_DEPLOYMENT.md`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `EMPLOYER_SIDE` | `off` | Feature flag, section 4.7. |
| `EMPLOYER_REVIEW_UNVERIFIED` | `true` | Postings from companies that are not verified wait for an admin. |
| `EMPLOYER_MAX_ACTIVE_UNVERIFIED` | `3` | Live postings allowed before verification. |
| `EMPLOYER_MAX_ACTIVE_VERIFIED` | `20` | Live postings allowed after verification. |
| `EMPLOYER_SNAPSHOT_RETENTION_DAYS` | `180` | How long application snapshots stay after a posting closes. |
| `TELEGRAM_JOBS_CHANNEL` | empty | M7: channel the bot posts verified vacancies to. Empty = off. |

## 6. Design

Follow D09 — Morning stack (`track_design.md`, `dashboard-concepts/D09-*.png`) and `frontend/src/styles/index.css`. Only D09 colours exist. No border lines: group with space, white surfaces on the canvas, and radius. Unbounded for headlines, Onest for everything else.

The colours keep their meaning, translated to hiring:

| Colour | Candidate side | Employer side |
| --- | --- | --- |
| Lime | The assistant | The assistant: what it checked, who it showed the vacancy to, "CV mentions 5 of 7 skills" |
| Apricot | Time, needs you | Applicants waiting, vacancy expiring, interview time, "being checked" |
| Forest | The candidate's actions | The employer's actions; the dark horizon band with the week's numbers |

**Employer shell.** Copy the structure of `features/layout/AppShell.tsx` and `TopBar.tsx` into `features/employer/EmployerShell.tsx`; do not fork shared pieces, reuse `Wordmark`, `LanguageMenu`, `AccountMenu`, `OfflineBanner`, `LiveRegion`, the phone `TabBar` pattern and `useBackButton`. Navigation has four places: **Overview**, **Vacancies**, **Applicants**, **Company**. Where the candidate bar shows the assistant pill, show a company pill: company name plus state. Verified = lime-soft with the lime dot. Being checked = apricot-soft. Not verified = canvas with a "Verify" link. Suspended = danger-soft. The account menu gains "Switch to job search" / "Switch to hiring".

**Screens**

| Screen | Structure (follow the named design for feel) |
| --- | --- |
| Overview | Like Today (`D09-v2`). Left: a display headline that states the day ("3 new applicants. 2 are waiting for an answer.") and a short first-person note from the assistant. Right: a card stack of new applicants, one decision at a time (Shortlist · Not a fit · Open). Below: the dark horizon band with the next interview in apricot and the last 7 days as numbers with arrows (shown → applied → shortlisted → interviews). |
| Vacancies | Like Applications (`D09-P04`). Rounded white rows: title, a status dot with a plain sentence ("Live · 12 applicants, 3 new", "Being checked", "Closes in 3 days"), and one action. "Post a vacancy" is the primary button. |
| New vacancy | Like onboarding (`D09-O02` → `O04`): one job per screen. Step 1: paste your post, or start blank. Step 2: the form in groups (role · pay · place and format · what they will do · what you need · how long), with a live "What candidates will see" card on the right using the real `JobCard` look, and the assistant's checks beneath it (lime tick or apricot note). Step 3: the result, "Live" or "Being checked". |
| Vacancy applicants | Header with the vacancy and its numbers; stage filters as pills (New · Shortlisted · Interview · Offer · Rejected · All) like the Jobs tabs; applicant rows. |
| Applicant | Like Review and send (`D09-P03`). Left: the CV, using the existing `CvDocument` component read-only. Right: the message, "What the CV mentions" (lime ticks, plain grey for not mentioned), contact buttons, stage actions, private notes, history. |
| Company | Like Account settings (`D09-S01`): profile, verification, team. |
| Employers landing (`/employers`) | One screen in the landing's night-to-morning language: headline, three plain promises, "Post a vacancy" button. No pricing section. |

**Admin screens** stay inside `features/admin` and use its `Panel`, `Stat`, `DataTable`, `ConfirmDialog` and the People tab's drawer. Two new tabs in `ADMIN_TABS`: `employers` and `moderation`. Queues sit at the top of each tab on an apricot-soft panel (same treatment as "Needs attention" on Overview), with the directory underneath.

**Every screen** has loading, empty, error and offline states (`components/States.tsx`), works in all four languages with long Russian and Uzbek strings, has no horizontal overflow at 360 px, is keyboard operable, and moves focus to the page on navigation. Empty states say what to do next ("No applicants yet. Share the link to your vacancy.").

**Words.** Plain, short, first person for the assistant, no hiring jargon. "Applicants", not "pipeline". "Not a fit", not "disqualify". Never "AI-ranked". Uzbek Cyrillic is written by hand, not transliterated. "ish" in this plan is the placeholder product name: always use the configured name (`VITE_APP_NAME`, `APP_NAME`), never the literal word.

## 7. Milestones

Do them in order. Each is one branch and one pull request to `main`. A milestone is done only when every item in its "Done when" list is true and `pnpm check` passes in both apps. Do not start the next milestone with a failing check.

For every milestone that changes the API: export the schema (`backend/README.md → Testing` explains `export-api.ts` with `AI_PROVIDER=none`), then regenerate `frontend/src/api/schema.d.ts` with `API_SPEC_FILE`, and commit it.

---

### M1 — Hiring workspace and company profile

Goal: a person can open the hiring workspace, create a company, edit it and invite a colleague. Nothing is published yet.

Backend (`backend/src/modules/employers/`)

1. Config: add `EMPLOYER_SIDE`. `GET /auth/config` returns `employerEnabled`.
2. Schema: `users.homeWorkspace`, `companies`, `company_members`, `company_invites`. Migration `employer_companies`.
3. `access.ts`: `requireEmployerSide` (404 `not_found` when the flag is off) and `companyAccess(request, companyId, { write?: boolean, owner?: boolean })`. It returns the company and membership, or throws 404 when the user is not a member (never 403, so company ids are not confirmable). With `write: true` it throws 403 `company_suspended` for a suspended company. With `owner: true` it throws 403 `owner_only` for a recruiter.
4. Routes, all under `/api/v1/employer`, `requireUser` then `requireEmployerSide`:
   - `GET /companies` → the caller's companies with role, verification and suspension.
   - `POST /companies` `{ name, kind, city?, about? }` → creates the company with the caller as `owner`, sets `homeWorkspace = "employer"`. Limit: 3 companies per user, 5 creations per day per user.
   - `GET /companies/:companyId`, `PATCH /companies/:companyId` (owner; profile fields only).
   - `GET /companies/:companyId/members`; `DELETE /companies/:companyId/members/:userId` (owner; cannot remove the last owner; a member may remove themselves); `PATCH …/members/:userId` `{ role }` (owner; there must always be at least one owner).
   - `POST /companies/:companyId/invites` `{ role }` (owner) → `{ url, expiresAt }` where `url` is `${WEB_APP_URL}/employer/join?code=…`. At most 10 unused invites per company.
   - `POST /invites/accept` `{ code }` → joins the company. Wrong, used or expired codes all return 400 `invalid_code`. Rate limit 10 per hour.
   - `PUT /workspace` `{ workspace: "candidate" | "employer" }` → sets `homeWorkspace`.
   - Members are returned as `{ userId, displayName, role, joinedAt }` only: no email, phone or Telegram.
5. `publicUser` gains `homeWorkspace` and `companies: [{ id, name, role, verification, suspended }]` (empty when the flag is off). Load memberships in the `/auth/me` handler, not in `userForSession`.
6. Account deletion (`DELETE /auth/me`): if the user is the only owner of a company that has other members, refuse with 409 `company_owner` ("Make someone else the owner first"). If the user is the only member, delete the company with the account. Account export adds `companies` (profile and role) for the caller's memberships.
7. Bot: `/start hire` replies with one message and a button opening `${WEB_APP_URL}/employer/start`. Add the three texts to `src/i18n.ts`.
8. Events: record `company.created`, `company.updated`, `company.member_added`, `company.member_removed`, `company.invite_created` with `actor: "employer"`.

Frontend

1. `routes/employer.tsx` as a layout route with a guard like `_app.tsx` (signed in, flag on), and a `routes/employer/` folder, following the existing `onboarding.tsx` + `onboarding/` pattern. Pages: `index` (placeholder Overview with the empty state until M5), `start` (create company), `company`, `join`.
2. `features/employer/`: `EmployerShell`, `nav.ts`, `queries.ts`, `CompanyForm`, `Team`, `CompanySwitcher` (shown only with more than one company; the chosen company id is kept in `localStorage`, falling back to the first).
3. `homeFor` in `features/auth/session.ts`: admin → `/admin`; `homeWorkspace === "employer"` → `/employer` (or `/employer/start` with no company); otherwise unchanged. `/employer/*` with no company redirects to `/employer/start`.
4. Account menu: "Switch to hiring" (or "Hire with ish" when the person has no company) and, inside the employer shell, "Switch to job search". Both call `PUT /workspace`.
5. Public `/employers` page and a quiet "For employers" link in the landing header and footer. Its button goes to `/signup?next=/employer/start`; `/signup` already validates and remembers `next` (`isSafeNext`, `rememberNext`). Use the web sign-up page, not the direct bot link, so the destination survives.
6. i18n: new `messages/employer.ts` exporting the four language objects, wired into `en.ts`, `ru.ts`, `uz-latn.ts`, `uz-cyrl.ts` the way `public-jobs.ts` is.

Tests

- `backend/test/employer-companies.test.ts`: flag off → 404 everywhere; create, edit, list; a non-member gets 404 on every company route; recruiter cannot edit the profile or invite; last owner cannot leave; invite single use, expiry, wrong code; member output has no contact fields; deletion rules; CSRF on every write.
- Frontend unit tests for `homeFor` and the switcher; Playwright `e2e/employer-workspace.spec.ts` (desktop and phone): landing → sign up → create company → edit → invite link shown → switch to job search and back.

Done when

- [x] With `EMPLOYER_SIDE=on` a new account can create a company, edit it, invite a second account that joins as recruiter, and both see the hiring workspace in four languages at desktop and 360 px.
- [x] With `EMPLOYER_SIDE=off` no employer link, route or API is reachable and all existing tests pass unchanged.
- [x] An account can use both workspaces; an employer-only account is never matched, alerted or shown the candidate setup banner inside `/employer`.
- [x] `SECURITY.md` and `backend/README.md` describe companies, membership and the flag.

---

### M2 — Admin · Employers: verification and suspension

Goal: the owner can see every company, verify or refuse it, and suspend it.

Backend (`backend/src/modules/admin/employers.ts`, registered inside `adminRoutes` so it inherits `requireAdmin` and `no-store`)

1. Employer route `POST /employer/companies/:companyId/verification` `{ legalName, stir, proof }` (owner): validates `stir` as 9 digits, stores `verificationRequest`, sets `verification = "pending"`. Allowed from `unverified` and `rejected`; at most 3 requests per company per 30 days.
2. `GET /admin/companies?verification=&suspended=&q=&page=` → paginated list: name, kind, city, verification, suspended, members count, live postings, created date, and `duplicateStir: boolean`.
3. `GET /admin/companies/:id` → profile, verification request, members (display name, role, masked phone via the existing `maskPhone`, Telegram username), posting counts by status, submission counts by stage, last 20 admin and employer events for the company. Record `admin.company_viewed`.
4. `POST /admin/companies/:id/verification` `{ decision: "verified" | "rejected", reason?, note? }`. `reason` is required for `rejected`: `not_found_in_registry` \| `cannot_confirm_representative` \| `details_mismatch` \| `outside_scope` \| `other`. `note` (≤ 300) is internal. Sets `verifiedAt`/`verifiedBy` or `reviewReason`. A verified company can be set back to `unverified` with the same route (`decision: "unverified"`).
5. `POST /admin/companies/:id/suspension` `{ suspended: boolean, reason? }`. Suspending sets every live vacancy of the company to `expired` and cancels sends in progress by making the platform sender refuse (M5). Unsuspending does not republish; the employer resumes postings by hand.
6. Notifications: new kinds `employer_company_reviewed` (to every owner) and `admin_review_needed` `{ queue: "company" | "posting" | "report" }` (to every admin; at most one per queue per hour, so a burst of requests sends one message). Add both to the Telegram renderer (`telegram-channel.ts`) and `src/i18n.ts` in three languages, each with an "Open" button to the right page. Make employer and admin kinds bypass the pause check in `notify()`: add a set `WORKSPACE_KINDS` next to `ESSENTIAL_KINDS` in `types.ts` and test it.
7. Audit: add `reason`, `decision`, `verification`, `suspended` to `SAFE_DETAIL_KEYS` in `audit.ts`. Every mutation records an `actor: "admin"` event with the company as the entity.

Frontend

1. Company page: a verification panel that explains, in two sentences, what verification means and what the employer gains (badge, postings go live without waiting, more live postings), then the form, then the current state with the refusal reason translated from its code.
2. Admin: add `employers` to `ADMIN_TABS`, `TAB_ICONS`, `tabHeading`. `tabs/Employers.tsx`: "Waiting for verification" queue (company, legal name, STIR, the proof text, a `duplicateStir` warning, Approve and Refuse with a reason dialog), then the directory with filters and a detail drawer with Suspend. Overview's "Needs attention" list gains "N companies waiting for verification".
3. Four languages in `messages/admin-insights.ts` (or a new `admin-employers.ts` following the same shape).

Tests: `backend/test/admin-employers.test.ts` (candidate and employer accounts get 403; request → approve → badge state; refuse needs a reason; suspension hides vacancies and blocks employer writes; audit rows contain only whitelisted fields; response fields are exactly the documented ones). Extend `e2e/admin.spec.ts`.

Done when

- [x] An owner can request verification; the admin gets a Telegram message, approves or refuses in `/admin`, and the owner gets the result in the app and in Telegram.
- [x] Suspending a company blocks every employer write for it with `company_suspended` and shows a banner in its workspace.
- [x] Every admin action appears in the audit log with safe details only.

---

### M3 — Vacancy postings: create, review, live

Goal: an employer publishes a vacancy and candidates see it in the existing feed, matched like any other.

`PostingContent` (Zod, shared by the API and stored in `postings.content`)

| Field | Rule |
| --- | --- |
| `title` | 3–120 characters. |
| `description` | 50–8000 characters. The text candidates read. |
| `responsibilities`, `requirements`, `benefits` | Up to 20 items each, ≤ 300 characters per item. |
| `skills` | Up to 30. `languagesRequired` up to 6. |
| `salaryMin`, `salaryMax`, `salaryCurrency`, `salaryPeriod`, `salaryGross`, `salaryNegotiable` | To publish: a number, or `salaryNegotiable: true`. `salaryMax ≥ salaryMin`. |
| `city`, `locationText`, `workFormat`, `schedule`, `experienceYearsMin` | To publish: a city, or `workFormat: "remote"`. |
| `deadline` | Optional date, at most 60 days ahead. |
| `extraContacts` | Up to 2, type `phone` or `telegram` only. Shown to signed-in candidates as other ways to ask a question. |

Backend

1. Schema: `postings`, `vacancies.companyId`. Migration `employer_postings`.
2. Refactor first, with no behaviour change: move the column values built inside `upsertVacancy` (`pipeline.ts`) into an exported `vacancyValues(v, ctx)` so collection and publishing produce the fingerprint, `searchText`, `discoveryText`, flags and scam score the same way. The existing tests must pass untouched.
3. In the "existing duplicate" branch of `upsertVacancy`: when `existing.companyId` is set, only link the listing and update `lastCheckedAt`. Do not change fields, apply methods or `expiresAt`. The employer's record wins.
4. `publish.ts` → `publishPosting(posting, company, actor)`:
   - Refuse with 403 `company_suspended`; refuse with 409 `posting_limit` when live postings ≥ the limit for the company's verification state.
   - Build the vacancy from the content. `applyMethods = [{ type: "platform", value: posting.id }, ...extraContacts]`. `company = company.name`. `extractedBy = "employer"`. `postLanguage` from `detectLanguage`. `expiresAt = min(deadline, now + 30 days)`.
   - Run `checkVacancyFlags` on title + description. If any flag is `danger` or the score ≥ `SCAM_HIDE_THRESHOLD` → `pending_review`, `reviewReason = "risk_flags"`.
   - Otherwise, if the company is verified, or `EMPLOYER_REVIEW_UNVERIFIED` is false → publish now. Else → `pending_review`, `reviewReason = "first_check"`.
   - Publishing inserts the vacancy (or updates the linked one in place, same id), sets `status = "active"`, `postings.status = "published"`, `publishedAt`, `expiresAt`, `lastConfirmedAt`, then `enqueue("match-vacancy", { vacancyId })`. A `pending_review` posting has no active vacancy: if one exists it is set to `expired`.
   - Entering `pending_review` sends `admin_review_needed` `{ queue: "posting" }`.
5. Employer routes under `/employer/companies/:companyId`:
   - `POST /postings/parse` `{ text }` (≤ 20 000). Runs `deterministicExtract`, then `extractVacancies` only if that returns null. Returns `{ content: Partial<PostingContent> | null, more: number }`; `content` is null when the text is not a vacancy or no AI is configured; `more` is how many additional vacancies the text contained. Rate limit 10 per hour per user. An AI allowance error returns `content: null`, not an error.
   - `GET /postings?status=`, `POST /postings` (creates a draft; `content` may be partial), `GET /postings/:id`, `PATCH /postings/:id` (draft: partial content; published: full valid content, which re-runs the checks in step 4 and re-enqueues matching; closed or rejected: refused).
   - `POST /postings/:id/publish`, `/pause` (vacancy → `expired`), `/resume` (same checks as publish), `/close` `{ reason }` (vacancy → `expired`; final), `/extend` (published, or closed with reason `expired` within 14 days: `expiresAt = now + 30 days`, `lastConfirmedAt = now`, vacancy active again).
   - `DELETE /postings/:id` for drafts only.
   - Every posting returned includes `checks`: codes for what a candidate will notice, computed without AI: `salary_not_stated`, `no_city`, `no_requirements`, `no_responsibilities`, `short_description`, `risk_flags`.
6. Admin (`modules/admin/moderation.ts`): `GET /admin/postings?status=pending_review` (posting content, flags, company name, verification, how many postings the company has had approved before), `POST /admin/postings/:id/review` `{ decision: "approve" | "reject", reason? }`. Reject reasons: `asks_for_money` \| `not_a_job` \| `misleading` \| `outside_scope` \| `duplicate` \| `incomplete` \| `other`. Approve calls the publish step directly, skipping the verification gate. Both notify the company's members (`employer_posting_reviewed`) and write audit events. Postings for work outside Uzbekistan that are not remote are refused as `outside_scope` (the reviewer decides; add this to the reviewer's on-screen guidance).
7. A new daily job `employer-maintenance` in `queue.ts` and `workers.ts` (cron `0 9 * * *`, `TIMEZONE`). It is idempotent and catches up after a sleeping period: postings whose vacancy has expired become `closed` with reason `expired`; postings expiring within 3 days get one `employer_posting_expiring` notification (`expiryNotifiedAt`).
8. Candidate-facing API: `VacancySummary` gains `employer: { name: string, verified: boolean } | null`, built from `vacancies.companyId`. The detail's `sources` gains an entry `{ kind: "employer", sourceTitle: company name, url: null, postedAt: publishedAt }`. `createApplication` refuses with a new code `own_company` when the candidate is a member of the vacancy's company.
9. Public landing (`vacancies/public.ts`): also allow vacancies whose company is verified and not suspended, in addition to the existing `publicSource` rule. Platform and extra contacts stay out of that response.

Frontend

1. `employer/vacancies`, `vacancies/new`, `vacancies/$postingId/edit` and the three-step flow from section 6. A draft autosaves (debounced `PATCH`) and shows "Saved" / "Saving…", so nothing is lost on leaving. Editing a live posting does not autosave: it has explicit Save and Discard with saved/unsaved state, as `PreferencesForm` does, because every save changes what candidates see.
2. The preview card reuses the candidate `JobCard` presentation (extract a presentational piece if needed; do not copy the markup).
3. Checks rendered from codes via `tCode`. Refusal reasons translated from codes.
4. Candidate side: on `JobCard` and the job detail, "Posted by the employer" in the source line, and a small "Verified employer" mark only when `employer.verified`.
5. Admin: `moderation` tab with the "Postings to review" queue: the posting as candidates would see it, flags, the company's state, Approve, Refuse with reason. Overview "Needs attention" gains the count.

Tests

- `backend/test/employer-postings.test.ts`: validation at publish; the verification gate with the flag both ways; risk flags force review even for verified companies; limits; edit of a live posting updates the same vacancy id and re-matches; pause/resume/close/extend state table; a non-member cannot read or change a posting; drafts and pending postings never appear in `/feed`, `/vacancies/:id` or `/public/jobs`; a collected duplicate links to the direct vacancy without changing it; `own_company`; the maintenance job run twice changes nothing the second time.
- A database-free unit test proving `vacancyValues` output equals the previous `upsertVacancy` values for the existing fixtures.
- Playwright `e2e/employer-posting.spec.ts`: paste → form filled → publish → (admin approves) → a candidate account sees it in Jobs with the employer line.

Done when

- [x] An unverified company's first posting waits for an admin, who approves it; a verified company's posting is live at once; in both cases a candidate account finds it in Jobs and its detail page.
- [x] No draft, paused, pending, rejected or closed posting is reachable by any candidate or anonymous request (tested).
- [x] Pasting a real Telegram-style post fills the form with zero or one AI call, and the AI usage row carries the employer's user id.
- [x] The matching and collection test suites pass with no changed expectations.

---

### M4 — Admin · safety tools: takedown, reports, account suspension

Goal: the owner can remove any bad vacancy, act on candidates' reports and stop an abusive account.

Backend

1. Schema: `users.status`, `users.suspendedReason`, `vacancy_reports`. Migration `admin_safety`.
2. Candidate route `POST /vacancies/:id/report` `{ reason, details? }` (visible vacancy only; one report per user per vacancy, a repeat updates it; 10 per day per user). Sends `admin_review_needed` `{ queue: "report" }`. When 3 different accounts have reported the same vacancy as `asks_for_money`, set its `scamScore` to at least `SCAM_HIDE_THRESHOLD` so the existing rules hide it, and record a `system` event. Nothing else is automatic.
3. Admin: `GET /admin/reports?status=open` grouped by vacancy (title, company, source kind, reason counts, latest details, never the reporters' identities), `POST /admin/reports/vacancy/:vacancyId/resolve` `{ resolution: "removed" | "kept" }` (resolves all open reports for it; `removed` sets the vacancy to `removed` and, for a direct posting, the posting to `rejected` with reason `misleading`, notifying the company).
4. Admin: `GET /admin/vacancies?q=` (search by id or title/company, 20 results: id, title, company, status, source kinds, company id) and `POST /admin/vacancies/:id/status` `{ status: "removed" | "active" }` with a required `reason` (≤ 200). Works for collected and direct vacancies. Restoring a direct vacancy is allowed only if its posting is `published`.
5. Account suspension: `POST /admin/users/:id/suspension` `{ suspended, reason? }`. Admins cannot be suspended. Suspending deletes all the user's sessions. `createSession` refuses a suspended user with a new `AuthError` code `account_suspended`, which covers every sign-in method in one place. Not every route wraps `createSession` in `authFailure`, so map this code to 403 `account_suspended` in the global error handler in `http/server.ts` as well, and test each sign-in route. `userForSession` returns null for a suspended user. The bot's `account(ctx)` answers a suspended user once with a short message and does nothing else. A suspended user's applications that are `approved` go back to `prepared`.
6. The user detail report gains `status` and `suspendedReason`. Audit events for all of the above; add `resolution` to `SAFE_DETAIL_KEYS`.

Frontend

1. Job detail: a quiet "Report this vacancy" action near the warning signs, opening a dialog with the six reasons and an optional note; a confirmation that says what happens next.
2. Admin Moderation tab: "Reported vacancies" queue (Remove / Keep) and "Find a vacancy" (search, Remove / Restore with a reason). People tab's drawer: Suspend / Restore with a reason dialog.
3. Sign-in pages show a clear message for `account_suspended` with the support link.

Tests: `backend/test/admin-safety.test.ts` (report limits and privacy; the three-report rule; takedown hides the vacancy from feed and detail and blocks new applications; suspension ends sessions, blocks every sign-in method including Telegram and phone, and cannot target an admin). Extend `e2e/admin.spec.ts` and `e2e/jobs.spec.ts`.

Done when

- [x] A candidate can report a vacancy; the admin sees it without learning who reported, and removes or keeps it.
- [x] A removed vacancy returns 404 to candidates and cannot be applied to; restoring works.
- [x] A suspended account is signed out everywhere and cannot sign back in by any method.

---

### M5 — Applications on the platform

Goal: a candidate applies to a direct posting with their prepared CV and message; the employer receives it, moves it through stages, and the candidate sees honest statuses. After this milestone the owner can turn `EMPLOYER_SIDE` on.

Backend

1. Schema: `submissions`. Migration `employer_submissions`. Types: add `"platform"` to `ApplicationChannel`, `ApplyMethod.type`, and `ApplicationEvidence.kind`.
2. `assistant/channels.ts`: `platform: { maxLevel: 3, lock: null, dailyCap: 25, minLevel: 2 }` and add it first in `ALL_CHANNELS`. Add the optional `minLevel` to the type; in `channelState`, `chosen` is never below `minLevel`; `updateSettings` rejects a lower level for that channel. Reason: there is no "send it yourself" path on this channel.
3. `applications/service.ts`: `"platform"` first in `CHANNEL_PRIORITY`; `instructionsFor` returns `{ channel: "platform", target: "", link: null }`; `POST /applications/:id/sent` refuses a platform application with 409 `invalid_transition`. `/capabilities` lists `platform` with a new capability value `direct`.
4. `applications/platform-sender.ts`, registered with `registerSender` only when `EMPLOYER_SIDE` is on:
   - `available()` → `{ ok: true }`.
   - `send(app, ctx)`: in one transaction, load the vacancy, its company and posting. If the company is missing or suspended, or the posting is not `published` → `{ ok: false, code: "vacancy_closed", message, channelFault: false }`. Otherwise insert the submission with the snapshot (`fullName`, `headline`, `language`, `cv`, `message` from `app.materials`; `coverage` from step 6) using `onConflictDoNothing` on `applicationId`, and return `{ ok: true, evidence: { kind: "platform", details: "submission:<id>" } }`. Ignore `ctx.cvPdf`.
   - After the transaction, notify the company's members. A notification failure must not fail the send.
5. `sending.ts`, the `status === "sending"` recovery branch: for `channel === "platform"`, look for a submission with this `applicationId`. If it exists, transition to `submitted` with the platform evidence. If not, continue and send normally; the insert is atomic, so a second delivery is impossible. Every other channel keeps the existing "submission unconfirmed" behaviour. Add a test for both paths.
6. `employers/coverage.ts` → `coverageOf(vacancy, cv)`, pure and database-free: for each of the vacancy's `skills`, "mentioned" when its `canonicalSkill` equals that of a CV skill, or its normalized form appears as a whole word in the CV's normalized text (skills, bullets, summary, headline); the same for `languagesRequired` against the CV's languages. Returns `{ skills: { mentioned: string[], notMentioned: string[] }, languages: { … } }`. No score, no percentage.
7. Employer routes under `/employer/companies/:companyId`:
   - `GET /postings/:id/submissions?stage=&sort=newest|coverage&page=` and `GET /submissions?stage=&page=` (all postings). Rows: `id`, `postingId`, `title`, `stage`, `deliveredAt`, `fullName`, `headline`, counts of mentioned and listed skills, `hasInvite`. Withdrawn rows return `fullName: null`.
   - `GET /submissions/:id` → the snapshot, coverage, stage, history (stage changes with the acting member's display name), internal notes, contacts taken from `snapshot.cv.contacts`. The first read by any member moves `new` → `viewed` and sets `firstViewedAt`.
   - `POST /submissions/:id/stage` `{ stage, rejectionReason? }`. Allowed targets from any open stage: `shortlisted`, `contacted`, `interview`, `offer`, `hired`, `rejected`. `rejected`, `hired` and `withdrawn` are final. `rejectionReason` is required for `rejected`: `position_filled` \| `other_candidate` \| `requirements_not_met` \| `not_stated`.
   - `PUT /submissions/:id/notes` `{ internalNotes }`.
   - `GET /submissions/:id/cv.pdf` → the snapshot CV through the existing `renderCvPdf` (ATS template), `private, no-store`. Records `employer.cv_downloaded`.
   - `GET /postings/:id/submissions.csv` → name, phone, email, Telegram, stage, applied date, using the same formula-safe escaping as `features/admin/export.ts` (port the rule to the backend). Records `employer.applicants_exported`. 10 per hour.
   - `GET /overview` → `{ newApplicants, waiting, stack: first 5 new rows, nextInterview, funnel7d: { shown, applied, shortlisted, interviews }, postings: { live, pending, expiringSoon } }`. `waiting` = stage `new` or `viewed` for more than 3 days. `shown` = candidates for whom the company's live vacancies pass the feed's shortlist rule; move that rule out of `feed/routes.ts` into a shared helper and use it in both places.
8. Stage → candidate. One function `syncCandidateStatus(submission, stage)` used by the stage route:

   | Employer stage | Candidate application status | Candidate is notified |
   | --- | --- | --- |
   | `viewed` | `viewed` | No (visible in the tracker only) |
   | `shortlisted` | `viewed` | No |
   | `contacted` | `responded` | Yes |
   | `interview` | `interview` | Yes |
   | `offer` | `offer` | Yes |
   | `hired` | unchanged | No |
   | `rejected` | `rejected` | Yes, with the reason code |

   Apply the candidate change only when `TRANSITIONS[current]` allows it; otherwise leave the candidate's status as it is (they may have updated it themselves) and still record the event. Record an event for the candidate (`userId` = candidate, `actor: "employer"`, `type: "application.employer_update"`, `data: { stage }`) so it appears in their history. New notification kind `employer_update` `{ applicationId, stage, reason? }` with the vacancy reference; add it to `ESSENTIAL_KINDS`.
9. Candidate withdrawal: in `transition()`, when the new status is `withdrawn` and a submission exists, set its stage to `withdrawn` and its `snapshot` to null. Deleting the account removes submissions by cascade.
10. Application detail and list responses gain `employer: { stage, updatedAt } | null` so the tracker can say where a status came from.
11. Employer notifications: `employer_new_applicant` `{ companyId, postingId, submissionId, title }` (no candidate name in Telegram), at most 10 per company per local day, then one `employer_applicants_waiting` summary. The daily `employer-maintenance` job also sends `employer_applicants_waiting` `{ waiting, oldestDays }` to companies with waiting applicants, and purges snapshots (`snapshot = null`, `purgedAt`) `EMPLOYER_SNAPSHOT_RETENTION_DAYS` after a posting closed. Notification list and unread count accept `audience=candidate|employer` (default `candidate`; employer = kinds starting `employer_`).
12. Bot: check the application card and the Apply flow for a channel with no link and an effective level ≥ 2; it must offer the existing Send (approve) action. Add `channel_platform` and related texts to `src/i18n.ts`.

Frontend

1. Employer: Overview (real data, the applicant stack), Applicants (all postings), vacancy applicants, applicant detail, the bell with `audience=employer`, CSV and PDF downloads through the existing `DownloadLink` (it already handles the Mini App handoff).
2. Rejecting opens a confirm dialog that says the candidate will be told and that it cannot be undone.
3. Candidate: `channels.platform` label everywhere channels are named; the row in `ChannelLevels` (levels 2 and 3 only); Review and send shows one sentence naming exactly what the employer will receive; tracker and application detail show "Viewed by the employer", "Says they contacted you", "Not selected — position filled" from codes; the inbox renders `employer_update`.

Tests

- `backend/test/employer-submissions.test.ts`: full journey with the real sending pipeline (apply → approve → undo window → delivered → employer sees it); test mode records without delivering; a closed or suspended posting returns the application to `prepared`; crash recovery in both branches; no duplicate submission on a repeated job; another company's member gets 404 on list, detail, PDF, CSV, stage and notes; the snapshot is unchanged when the candidate later edits their profile; withdrawal clears the snapshot; account deletion removes the row; the stage table above, including the "transition not allowed" case; notification caps; purge.
- A response-shape test asserting employer endpoints never contain `candidateUserId`, email of the account, `facts`, `answers`, `check`, match data or avatar.
- `coverage.test.ts` in the offline suite: Latin, Cyrillic and Russian aliases; C++, C#, .NET; "not mentioned" when absent.
- Playwright `e2e/employer-applications.spec.ts` with the real API harness (`candidate-test-server.ts` pattern): candidate applies → employer shortlists and rejects another → candidate tracker shows both statuses. Desktop and phone.

Done when

- [x] A candidate at level 2 sends an application to a direct posting and sees "Sent · delivered on ish"; at level 3 Autopilot can do the same within its existing rules.
- [x] The employer sees the applicant, the CV and message exactly as sent, what the CV mentions, and can download the PDF.
- [x] Each employer action in the table changes what the candidate sees, and nothing else does.
- [x] No employer endpoint returns data from outside the snapshot (tested), and cross-company access is 404 everywhere (tested).
- [x] `SECURITY.md` documents the snapshot boundary, retention and withdrawal.
- [x] `PROGRESS.md → Needs the owner` lists "turn on `EMPLOYER_SIDE`".

---

### M6 — Interview invitations and reminders

Goal: an employer proposes an interview; the candidate accepts in one tap and it appears in their Interviews with preparation and reminders.

Backend

1. Schema: `interview_invites`. Migration `employer_invites`.
2. Employer: `POST /employer/companies/:companyId/submissions/:id/invites` `{ startsAt, durationMinutes (15–240), format, location?, meetingUrl? (https), note? }`. `startsAt` must be between 1 hour and 60 days ahead. One `proposed` invite per submission. `POST …/invites/:inviteId/cancel`.
3. Candidate: the application detail gains `invite`. `POST /applications/:id/invites/:inviteId/accept` creates an `interviews` row (title and company from the vacancy, times and place from the invite, `contactName` = company name, `notes` = the note, linked to the application and vacancy), sets the invite to `accepted` with `interviewId`, moves the submission to `interview`, and applies the candidate status change through `syncCandidateStatus`. `POST …/decline` `{ reason: "time" | "not_interested" }` sets `declined`; the stage does not change.
4. Cancelling an accepted invite sets the linked interview to `cancelled` and notifies the candidate. Proposed invites past their `startsAt` become `expired` in the daily job.
5. Notifications: `interview_invite` (candidate, essential), `employer_invite_answered` (members), both with an Open button in Telegram. The existing interview reminders then work with no change.
6. `GET /employer/…/overview` fills `nextInterview` from accepted invites.

Frontend

1. Applicant detail: "Invite to interview" using the fields and validation of the existing `InterviewForm`; the invite's state; Cancel and "Suggest another time" (cancel plus a new invite).
2. Candidate application detail and Today: an apricot card "Oqim invites you to an interview · Tue 14:00 · online" with Accept and "I can't" (two reasons). After accepting, a link to the interview.
3. Overview's horizon band shows the next interview.

Tests: `backend/test/employer-invites.test.ts` (time bounds; one open invite; accept creates exactly one interview even when called twice; decline; cancel after acceptance; expiry; a different candidate cannot answer; reminders fire for the created interview). Extend the Playwright employer journey.

Done when

- [x] An accepted invitation produces one interview in the candidate's Interviews screen with calendar download, brief and reminders working as for a hand-entered interview.
- [x] The employer sees the answer in the app and in Telegram.

---

### M7 — Trust and reach

Goal: candidates can see who is behind a vacancy; employers can share a link; the owner can open a channel of verified vacancies.

Backend

1. Vacancy detail gains `company: { name, kind, about, size, city, website, telegram, verified, since, replyDays } | null`. `replyDays` = the median whole days from `deliveredAt` to `firstActionAt` over the company's submissions delivered in the last 90 days, returned only when at least 5 of them have a first action; otherwise null. Cache per company for one hour in memory.
2. `GET /api/v1/public/vacancies/:id`: anonymous, only for active vacancies with a `companyId` whose company is not suspended. Returns title, pay, place, format, description, requirements, responsibilities, benefits, the company card, and nothing else (no contacts, no apply methods). 60 per minute, `public, max-age=60`. It must never start collection or matching (the same rule as `/public/jobs`); add it to the exclusion in `server.ts → onResponse`.
3. Admin Employers tab summary: `GET /admin/employers/summary?days=` → companies by verification, live direct postings, platform applications in the period, share answered within 7 days, median days to first action.
4. Optional channel posting, only when `TELEGRAM_JOBS_CHANNEL` is set and the company is verified: when a posting first goes live, the bot sends one message to that channel (title, company, pay, place, the first 600 characters of the description, a button to the public page) and stores `channelMessageId`. When the posting closes, edit the message to mark it closed (best effort, failures logged). Never add this channel as a collection source: refuse it in `POST /admin/sources`.

Frontend

1. Job detail: a company card (about, size, city, links, "Verified employer" with a one-line explanation of what was checked, and "Usually answers in about N days" when present).
2. Public page `/v/$vacancyId` in the landing's style with one action, "Apply with ish", leading to `/jobs/$vacancyId` through sign-in (`next` is preserved). Not-found and closed states.
3. Employer posting page: "Copy link" and "Share in Telegram" (`https://t.me/share/url`) for a live posting, with the sentence "Put this link in your channel posts so applications arrive here."
4. Admin Employers tab: the summary as `Stat` tiles.

Tests: public endpoint boundary (collected vacancies 404, paused or suspended 404, no contact fields); `replyDays` sample rule; channel posting uses a fake Telegram transport and posts exactly once; Playwright for the public page on desktop and phone.

Done when

- [x] A signed-out visitor can read a direct vacancy from a shared link and reach the application after signing in.
- [x] The verified mark and reply time appear only under the rules above.
- [x] With `TELEGRAM_JOBS_CHANNEL` empty nothing is posted; with a fake channel one message is sent per verified live posting.

---

### M8 — Claim vacancies we already collected

Goal: a verified employer takes over vacancies the platform collected from Telegram or HH that are provably theirs, so they do not have to post again.

Rules

- Only verified, unsuspended companies. Only active, public vacancies with `companyId` null and at least one non-manual listing.
- Proof, checked on the server at claim time: one of the vacancy's apply methods is a Telegram handle equal (case-insensitive) to the current `telegramUsername` of a member who signed in with Telegram, or a phone equal to a member's verified `phone`. Email is not proof (emails are not verified).

Backend: `GET /employer/companies/:companyId/claimable` (up to 50, newest first), `POST /employer/companies/:companyId/claims` `{ vacancyId }`. A claim creates a `published` posting with `origin: "claimed"` and content derived from the vacancy, sets `vacancies.companyId` and `company`, and puts the platform method first while keeping the existing ones. Candidates' existing matches, saves and applications are untouched. Record `company.vacancy_claimed`; the admin company detail lists claims. Admin `POST /admin/vacancies/:id/unclaim` reverses it.

Frontend: on Vacancies, when `claimable` is not empty, a lime note "I found 3 of your vacancies in Telegram channels" opening a list with Claim. After claiming, the posting behaves like any other.

Tests: proof by Telegram and by phone; no proof → 404; unverified company → 403; a claimed vacancy keeps its id and candidates' matches; later collected duplicates do not change it; unclaim.

Done when

- [x] A verified company whose member's Telegram username appears in a collected post can claim it, and new applications arrive in its inbox.
- [x] No other company can claim it (tested).

## 8. Rules for every milestone

**Security and privacy**

- Every employer route: `requireUser`, the flag, then `companyAccess`. Look rows up by id **and** company id in the same query. Not-yours is 404.
- Every write needs the CSRF header like the rest of the API. Add per-route rate limits where this plan gives a number.
- Text typed by employers is untrusted: rendered as text, never as HTML; URLs https only; it goes through the same scam rules as collected posts.
- Never log snapshots, CV text, notes or contacts. Events and audit rows hold ids and codes.
- Admin endpoints never return candidate CV content. The admin sees postings and company data, and counts for submissions.
- Update `SECURITY.md` when a control is added. Leave the existing findings in `SECURITY_AUDIT.md` as they are and append a short "Employer side" section listing the new trust boundaries.

**Languages**

- Web: all four catalogs, typed keys, plural categories per language. Backend (`src/i18n.ts`): uz, ru, en for every Telegram text.
- The API returns codes for reasons, stages and checks. The frontend translates them with `tCode`; unknown codes fall back to a neutral sentence, never the raw code.
- Vacancy text is shown in the language the employer wrote it. No translation.

**Tests and checks**

- Backend tests use the real test database and fakes at the provider boundary, as today. No test may call a real AI provider, Telegram or Google.
- Verify once, not repeatedly. While working, run only the tests for the code you just changed. When the milestone is complete, run `pnpm check` and `pnpm format` once in `backend` and once in `frontend` (a full backend check takes about six minutes). After a fix, re-run what failed; repeat the full check only if the fix touched shared code. Never re-run a suite that passed on unchanged code. On this 8 GB machine frontend unit tests may need `pnpm test --maxWorkers=1`.
- Playwright specs run on desktop and phone projects, once, at the end. Look at each new page once on desktop and once at 360 px for overflow.
- Never write that a check passed unless it was run in that session; record what was not run.

**Documentation and delivery**

- After each milestone: tick its box below, add a row to the `PROGRESS.md` log, update "What exists" tables there, and update `backend/README.md` (modules, new job, new channel) and `frontend/README.md`.
- `PLAN.md`: tick nothing in M0–M6 for this work. When M5 is done, add a line under "Later expansion → Partners and employers" pointing here.
- Small commits with clear messages and the co-author trailer from `CLAUDE.md`. One pull request per milestone. Migrations are committed with the schema change.
- Do not change matching weights, sending thresholds, collection schedules or AI models. If a step seems to need that, stop and record it under "Needs the owner" instead.

## 9. Decisions for the owner

Each has a default that the plan already uses. Implementation does not wait for an answer; changing one later is a configuration or copy change unless noted.

| # | Decision | Default used | Why this default |
| --- | --- | --- | --- |
| 1 | Is the employer side free? | Free, with 3 live postings before verification and 20 after (config). | Supply first. Payments need Click/Payme accounts that do not exist yet. |
| 2 | Do unverified companies' postings wait for a check? | Yes (`EMPLOYER_REVIEW_UNVERIFIED=true`). | One scam vacancy costs more trust than a few hours' delay. You are the reviewer, so volume must stay manageable. |
| 3 | What does "Verified" require? | You confirm the STIR exists in the official registry and that the account represents the company (phone on the company's site, corporate channel, or a call). | Honest and doable by one person. No registry integration is promised. |
| 4 | Must a vacancy show pay? | A figure, or an explicit "negotiable". | Candidates' biggest complaint; forces a conscious choice without blocking employers. |
| 5 | How long do employers keep applicants' CVs? | 180 days after the posting closes; cleared at once on withdrawal or account deletion. | Needs the legal review already listed in `PROGRESS.md`; this is a cautious starting point. |
| 6 | Employer terms and the candidate consent sentence | Placeholder text saying the documents are being prepared, like `/terms` today. | Legal wording is yours. Must be final before `EMPLOYER_SIDE=on` for real companies. |
| 7 | An official Telegram channel of verified vacancies | Off until you create a channel, make the bot an admin and set `TELEGRAM_JOBS_CHANNEL`. | Needs your account and a name. |
| 8 | Recruiting agencies | Allowed, labelled "Recruiting agency" on every vacancy. | Common in Tashkent; hiding it would mislead candidates. |
| 9 | Work-abroad vacancies | Refused in review (`outside_scope`) unless remote. | `PLAN.md` postpones work abroad to licensed agencies with stronger scam protection. |
| 10 | Can employers search candidates? | No. | Candidate control and the pending legal review. Revisit with an explicit opt-in. |
| 11 | More admin roles (moderator, support) | One admin role, granted only by `pnpm admin:grant`. | You are the only operator today. |
| 12 | When to turn the flag on in production | After M5 passes and you have tried the flow with one friendly company. | The first real employer should not find bugs. |
| 13 | A time promise for checks ("within 2 hours") | No time is promised in the interface. | Only you know how fast you can answer. |

## 10. Risks

| Risk | What the plan does |
| --- | --- |
| Scam "employers" collect CVs and phone numbers. | First postings are checked by hand; scam rules run on every posting; reports; one-click suspension; employers see only applicants, never a database. |
| Few employers come, so the feature looks empty. | Claiming collected vacancies (M8), share links for their own Telegram posts (M7), and candidates lose nothing: collected vacancies keep working as before. |
| Applying on the platform needs a profile, so employers get fewer applicants than from private messages. | Stated honestly on the employers page: fewer, prepared, comparable applications. Extra contacts can stay on the posting. Measure applied per shown in M7's summary. |
| Employers ignore the inbox and candidates see silence. | Telegram notifications, the waiting digest, reply time shown to candidates, and the existing 21-day "no response" rule still applies. |
| A status sync bug tells a candidate they were rejected when they were not. | Rejection is a confirmed, final action; one function owns the mapping; the table in M5 is tested row by row. |
| The moderation queue outgrows one person. | Verified companies skip it; limits per company; the flag `EMPLOYER_REVIEW_UNVERIFIED`; decision 11 can add a moderator role later. |
| Half-built features reach production through autodeploy. | `EMPLOYER_SIDE=off` by default; the platform sender is not registered while off. |

## 11. Later, not now

- **Candidate search with opt-in** ("open to offers", visible to verified employers only). Needs the legal review and a consent design.
- **Screening questions** set by the employer, answered from the candidate's saved answers. Needs candidate-side review UI for new questions.
- **Market pay hint** while writing a vacancy ("similar roles we collected pay 8–14M"), reusing the market salary logic in `modules/insights`.
- **Paid options**: promoted postings, more seats, more live vacancies. After M5 of `PLAN.md` (payments).
- **Company logo** upload (reuse the avatar pipeline), public company pages.
- **Link previews** for shared vacancy links (needs server-rendered meta tags).
- **Posting by forwarding to the bot**, and Accept/Decline buttons inside Telegram.
- **In-app messages**. Only if phone and Telegram prove insufficient; brings moderation duties.
- **Reply reading from HH.uz**, university career centres and public employment services as partner workspaces (`PLAN.md → Later expansion`).
- **Moderator and support roles**, admin deletion of accounts on request, bulk tools.
- **Company reviews by candidates**. High defamation and manipulation risk; not planned.

## 12. Notes for whoever implements this

- **Order and size.** M1 → M8, one milestone per working session and pull request. M3 and M5 are the largest; split each into backend and frontend commits, backend first with its tests passing.
- **Read before writing.** For each milestone open the files named in it and the nearest existing example: `modules/admin/cost-items.ts` for a small CRUD module with audit, `modules/applications/email-sender.ts` for a sender, `features/admin/tabs/Operations.tsx` for an admin tab with mutations, `features/onboarding` for step flows, `features/profile` for autosaving forms.
- **When something here does not match the code**, the code is the truth about what exists and this plan is the truth about what to build. Adapt names, keep the behaviour and the "Done when" lists, and note the difference in the `PROGRESS.md` log.
- **Do not ask; decide by section 3**, record the decision in the `PROGRESS.md` decisions table, and continue. Stop only for things in section 9 that block a step (none should), or for a failing check you cannot fix.
- **Never** weaken an existing test to make a new one pass, change candidate-visible behaviour outside what a milestone lists, or expose a new field from `users` without adding it to the response-shape tests.

## 13. Progress

- [x] M1 — Hiring workspace and company profile
- [x] M2 — Admin · Employers: verification and suspension
- [x] M3 — Vacancy postings: create, review, live
- [x] M4 — Admin · safety tools: takedown, reports, account suspension
- [x] M5 — Applications on the platform
- [x] M6 — Interview invitations and reminders
- [x] M7 — Trust and reach
- [x] M8 — Claim vacancies we already collected
