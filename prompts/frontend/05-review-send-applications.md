# Step 5: Review and send, Applications

Read `prompts/frontend/00-shared-rules.md` first. Step 4 must be committed (Today, Jobs, Job detail).

**Goal**: the candidate reviews each prepared application (tailored CV, message, what changed, saved answers), then sends it, or sends it themselves where the assistant can't, and can undo during the undo window. The Applications page shows every application honestly: what needs them, what's waiting, what happened, follow-ups and offers.

This is the most safety-critical step. **Nothing is sent without the candidate pressing Send** (or their Autopilot rules, which the backend enforces). Sending, undoing, withdrawing and status changes are **never optimistic**.

**Designs**: `dashboard-concepts/D09-P03-v1-review-and-send.png`, `D09-P04-v1-applications.png`. Screens without a design (scheduled/undo state, application detail, follow-up, offer) extend these two.

---

## 0. Backend change allowed in this step (do this first)

`GET /api/v1/applications` has no response schema, so its type in `schema.d.ts` is empty. In `backend/src/modules/applications/routes.ts`, the `app.get("/applications", …)` route: add a `response` to its `schema`, matching exactly what the handler returns (read the handler; don't change it):

```ts
response: {
  200: z.object({
    items: z.array(
      z.object({
        id: z.uuid(),
        status: Status,
        channel: Channel,
        statusChangedAt: z.string(),
        submittedAt: z.string().nullable(),
        vacancy: z.object({
          id: z.uuid(),
          title: z.string(),
          company: z.string().nullable(),
          city: z.string().nullable(),
          status: z.enum(["active", "expired", "removed"]),
        }),
      }),
    ),
    counts: z.record(z.string(), z.number()),
  }),
},
```

`Status` and `Channel` are the Zod enums already defined in that file. Check that `iso()` returns `string | null` for `submittedAt`. Run `cd backend && pnpm check && pnpm format` (the existing applications tests must still pass), start the backend, `cd frontend && pnpm api:generate`, commit the regenerated schema with this step. No other backend changes.

## 1. Files

```
frontend/src/
  api/types.ts                               + Application, ApplicationStatus, ApplicationChannel, ApplicationListItem,
                                               Materials, TailoredCv, FollowUp, OffersView aliases
  features/applications/queries.ts           keys, application (with polling), list, patch, approve, undo, retry,
                                               regenerate, markSent, setStatus, withdraw, followUp (+save/send/sent), offer, offers
  features/applications/status.ts            pure: trackerRow(), sendMode(), changesSummary(), funnel(), nextFollowUpDate()
  features/applications/applications.test.ts
  features/applications/ReviewView.tsx       prepared / preparing (design P03)
  features/applications/ScheduledView.tsx    approved / sending: countdown + Undo
  features/applications/DetailView.tsx       everything after sending: status, evidence, next steps
  features/applications/MessageCard.tsx      the message as the employer will see it; edit in place
  features/applications/CvPreview.tsx        the tailored CV, read-only, in a dialog or disclosure
  features/applications/BeforeISend.tsx      right column: tailored CV, saved answers, needs you, one question, send block
  features/applications/SendYourself.tsx     instructions per channel, copy, download, open, "I sent it"
  features/applications/FollowUpCard.tsx
  features/applications/OfferCard.tsx        offer details form + comparison
  features/applications/TrackerRow.tsx
  routes/_app/applications.tsx               replace the placeholder: the tracker
  routes/_app/applications_.$applicationId.tsx  new: one application; view chosen by status; search { from?: "today" }
  + update step-4 links (see §6)
  i18n/messages/*.ts                          namespaces: applications, channels (+ errors codes)
e2e/applications.spec.ts
```

## 2. API

| Call | Notes |
| --- | --- |
| `GET /applications/{id}` | `{ application }` with `status`, `channel`, `target`, `language`, `materials { cv, message { subject, body }, answers[{question, answer, answerId}], editedByCandidate }` or null while preparing, `check { removed[{section, text, reason}] }`, `evidence { kind, at, details? }`, `error` (failure code), `origin` (candidate/autopilot), `sendAt`, `submittedAt`, `statusChangedAt`, `instructions { channel, target, link }`, `allowedStatuses[]`, `automatic { available, reason }`, `needsCandidate[]` (codes), `changes { summaryTailored, experienceIncluded, experienceLeftOut[{factId,title}], bulletsRewritten, skillsShown, skillsLeftOut[], removedClaims }` |
| `GET /applications?group=all&limit=100` | after §0: `items[]` + `counts` by status. Groups exist (`active`, `sent`, `progress`, `closed`) but fetch `all` once and group on the client |
| `PATCH /applications/{id}` `{ message }` or `{ cv }` | edit before sending; `not_editable` after that. The candidate's wording is kept as written |
| `POST /applications/{id}/approve` | 202, status → `approved`, `sendAt` = now + undo window. Refusals: `channel_not_automatic`, `daily_limit`, `paused` |
| `POST /applications/{id}/undo` | back to `prepared`; `too_late` once sending started |
| `POST /applications/{id}/retry` | `failed` → prepared (or preparing) |
| `POST /applications/{id}/regenerate` | 202, → `preparing` (rewrites the CV and message; replaces the candidate's edits) |
| `POST /applications/{id}/sent` | the candidate sent it themselves → `submitted`, evidence `candidate_confirmed`. Valid from `prepared`, `failed`, `submission_unconfirmed` |
| `POST /applications/{id}/status` `{ status }` | manual: `responded`, `interview`, `offer`, `rejected`, `no_response`, `withdrawn`; only those in `allowedStatuses`. Withdrawing a prepared one = "Don't send" |
| `GET /applications/{id}/cv.pdf` | the tailored CV as PDF: a plain link, `not_ready` while preparing |
| `GET /applications/{id}/follow-up` | `{ draft { subject, body }, due, sentAt, canSendFromMailbox }`. **Creates the draft on first call**: call it only when the candidate opens the follow-up, not on page load |
| `PUT /applications/{id}/follow-up` `{ subject, body }` | save the edited draft |
| `POST /applications/{id}/follow-up/send` | from Gmail, in the same thread. 409 `send_yourself`, 502 `send_failed` |
| `POST /applications/{id}/follow-up/sent` | the candidate sent it themselves |
| `PUT /applications/{id}/offer` | `{ salary, currency, period, gross, startDate, deadline, notes }` (all keys required, nulls allowed) |
| `GET /offers` | `{ minimumMonthlyUzs, items[{ applicationId, title, company, offer, monthlyUzs, market { sample, p25, median, p75 } \| null, points[{code, params}] }] }` |
| `GET /assistant` | `testMode`, `paused`, `limits.undoMinutes` for the send block |
| `GET /connections` | the Gmail address for "From" |
| `GET /profile/answers` | `{ answers[], suggested[{key, question}] }` for "Only you can answer this" |
| `PUT /profile/answers/{key}` `{ answer, question }` | save one answer |

**Statuses** (the pipeline): `preparing` → `prepared` → (Send) `approved` (undo window) → `sending` → `submitted` (with evidence) · `submission_unconfirmed` · `failed` · `test_recorded` (test mode). Then `viewed`, `responded`, `interview`, `offer`, `rejected`, `no_response`, `withdrawn`. Channels that the assistant can't send through stay `prepared` until the candidate marks them sent.

**Codes to translate**:
- `channels.name.<channel>`: Email, HH.uz, Telegram, Form, Website, Phone. `channels.via.<channel>`: "by email", "on HH.uz", "on Telegram", "through a form", "on their website", "by phone".
- `applications.status.<status>`: short labels (see the table in §4).
- `applications.lock.<reason>` (why the assistant can't send it; `automatic.reason`): `level` "Your level for this channel is below Send on approval.", `connect_mailbox` "Connect Gmail and I can send emails for you.", `account_safety` "I never send from your Telegram account. It keeps your account safe.", `awaiting_hh_approval` "Sending through HH.uz is waiting for HeadHunter’s approval.", `coming_later` "I can’t fill in forms and websites yet.", `needs_you` "This one needs a phone call from you.", `channel_degraded` "Sending by this channel isn’t working reliably right now, so please send it yourself." Fallback: "I can’t send this one for you."
- `applications.needs.<code>` (`needsCandidate`; take the meaning from `needs.*` in `backend/src/i18n.ts`): `salary_outside_range`, `salary_unknown`, `sensitive_request`, `test_or_assessment`, `risk_flags`, `daily_limit`, `channel_unavailable`.
- `applications.failure.<code>` (`application.error`): `gmail_error`, `gmail_uncertain`, `invalid_recipient`, `mailbox_disconnected`, `mailbox_limit`, `not_prepared`, `paused`, `internal_error`, `interrupted`, `unconfirmed`. Fallback: "Something went wrong while sending."
- `applications.evidence.<kind>`: `email_sent` "Sent from your Gmail · {when}", `candidate_confirmed` "You confirmed you sent it · {when}", `test_mode` "Test mode: recorded, not sent · {when}".
- `applications.offerPoint.<code>` (`GET /offers` points): `above_market`, `at_market`, `below_market`, `below_your_minimum`, `ask_salary`, `ask_gross_or_net`, `ask_start_date`, `get_in_writing`. Params: `below_your_minimum { minimum }` and `below_market { target }` are monthly so‘m amounts: format them with `formatSalary` from step 4. The others have no params (see `compareOffers` in `backend/src/modules/insights/service.ts`).
- `applications.removedReason.<reason>` for `check.removed[].reason` (declared in `backend/src/db/schema.ts`): `unknown_source` "Not in your confirmed facts", `number_not_in_facts` "A number your facts don’t show", `skill_not_in_facts` "A skill you haven’t confirmed". Fallback "Your confirmed facts don’t support it."
- `errors.<code>`: `too_late` "Too late: it’s already being sent.", `paused` "I’m paused. Resume me to send, or send it yourself.", `daily_limit` "Today’s sending limit is reached. It can go tomorrow, or you can send it yourself.", `channel_not_automatic` "I can’t send through this channel. Send it yourself.", `not_editable` "It can’t be changed anymore: it’s already on its way.", `not_ready` "The CV isn’t ready yet.", `send_yourself` "Send this follow-up yourself, then mark it sent.", `send_failed` "Gmail didn’t accept the message. Try again or send it yourself."

## 3. The application page (`/applications/$applicationId`)

`validateSearch` → `{ from?: "today" }`. One query `useApplication(id)` with `refetchInterval`: 3 s while `preparing`, `approved` or `sending`; otherwise off. Choose the view from the status (write it in `status.ts`, tested):

| Status | View |
| --- | --- |
| `preparing`, `prepared` | ReviewView |
| `approved`, `sending` | ScheduledView |
| everything else | DetailView |

**Flow header** (all views): with `from=today`: "← Back to Today" on the left, and in the centre dots (one per prepared application in `today.prepared`, the current one a wide ink pill, the others `bg-ink/20`) with "Application {n} of {total}". Without `from`: "← Applications". After the candidate sends, withdraws or marks one sent from this flow, go to the **next** prepared application (`today.prepared` after invalidating Today; skip the current id) with `from=today`, or back to `/today` when none are left, and announce what happened.

### ReviewView (design P03)

**Title**: "Here’s what {company} will get." (no company: "Here’s your application.") in the page-title style. Lead: when the assistant can send it (`automatic.available`): "Written only from facts you’ve confirmed. Nothing is sent until you press Send."; otherwise: "Written only from facts you’ve confirmed. You send it yourself; I’ll show you how."

**While `preparing`**: instead of the message card, a calm card like the CV-reading card from onboarding (`features/onboarding/CvParts.tsx` → `ReadingCard`: a page sketch with the lime band moving over it): "I’m writing your CV and message for this job…". The right column shows only the job's name and "Usually under a minute." If it turns `failed`, show DetailView's failure block.

**Left: MessageCard** (white, `rounded-card shadow-card p-6 sm:p-10`):
- Header rows as a two-column grid (`text-ink-3` labels, `font-semibold` values): **To** = `instructions.target` (email address, @username, phone number or link); **From** (email channel only, when Gmail is connected: the connection's email + " · your Gmail" in `text-ink-3`); **Subject** (when `message.subject`). On the right: a small chip with the message language: "In Uzbek" (`languages.<code>` from step 4). The design shows an Uzbek/English toggle; there's no translation, so it's just a label.
- The body: `whitespace-pre-line`, `text-[1.0625rem] leading-relaxed`.
- **Edit**: a quiet "Edit" button in the header. Editing turns subject and body into inputs in place (same size, `bg-canvas rounded-panel`), with "Save" (primary) and "Cancel". Save → `PATCH { message: { subject, body } }` → put the response in the cache → announce "Saved. I’ll keep your wording." Validation: body not empty, at most 5,000 characters; subject at most 300.
- Attachments row (tiles `bg-canvas rounded-panel`): the CV PDF: document icon, file name `{Full_Name}_CV.pdf` (from `materials.cv.fullName`, spaces → underscores; fallback "CV.pdf"), a lime-soft "Tailored" badge; the tile is a link to `/api/v1/applications/{id}/cv.pdf` that opens in a new tab. A second tile "See the CV" opens **CvPreview** (a Radix Dialog, `max-w-3xl`, scrollable): headline, summary, experience (title, company, period, bullets), skills, languages, education, certificates, in a clean document style on white. Read-only in this step.

**Right: BeforeISend** (`lg:w-[26rem]`; below the message on phones):
1. Eyebrow "Before I send" (the design's wording; keep it even for manual channels, because these are checks either way).
2. Lime check row "CV tailored to this job" + one line from `changesSummary(changes)`: join the parts that apply: "Summary written for this job", "{n} lines reworded", "{n} older jobs left out", "{n} skills left out"; always end with "Nothing new added." (materials only use confirmed facts). Link "See changes" opens a Dialog: experience left out (titles), skills left out (chips), and, when `check.removed` has items, "Removed because your profile doesn’t support them:" with each `text` struck through and its reason. If `changes` is null, show only "CV tailored to this job".
3. Lime check row "{count} saved answers used" (plural) + the first two questions in `text-ink-3`, "and {n} more" when needed. Hide when there are none.
4. **Check before you send** (apricot-soft card) when `needsCandidate` is not empty: each code as a sentence (`applications.needs.*`). These are things the assistant always leaves to the candidate.
5. **Only you can answer this** (apricot-soft card, design P03): the first item of `GET /profile/answers` → `suggested` whose question isn't already among `materials.answers`. Eyebrow "Only you can answer this", the question as `text-xl font-semibold`, a text input (or a textarea when the question is open-ended; keep it simple: a textarea of 2 rows), and "Save answer". Saving → `PUT /profile/answers/{key} { answer, question }` → then:
   - if `!materials.editedByCandidate`: show "Saved. Add it to this application?" with a button **"Add it"** → `POST regenerate` (the page switches to preparing and back). Never regenerate without this click.
   - if the candidate edited the message: "Saved. I’ll use it from your next application." (regenerating would replace their edits).
   - "Ask me later" (quiet) hides the card for this visit.
   Show at most one question. The design's chips ("Right away / In 2 weeks / …") are for a start-date question; our questions come from the API, so use free text.
6. **The send block** (`sendMode(application, assistant)` in `status.ts`, tested):
   - **Assistant sends** (`automatic.available === true`): a full-width primary button, size `xl`: "Send to {company} →" (no company: "Send application →"). Under it in `text-ink-3`: "Sends from your Gmail in {minutes} minutes, so you can still undo. Proof of delivery will show in Applications." (`limits.undoMinutes`). In test mode add an apricot line: "Test mode is on: I’ll record it but not send it." → `POST approve` (busy; not optimistic) → the page moves to ScheduledView. Errors: `paused` (show the error with a **Resume** button using `useSetPaused`), `daily_limit`, `channel_not_automatic` → fall back to the Send-yourself block below.
   - **Candidate sends** (`automatic.available === false`): **SendYourself**:
     - Why, in one line: `applications.lock.<automatic.reason>`. For `connect_mailbox` add a secondary button "Connect Gmail" (reuse `useConnectGmail` and `rememberConnectReturn(location.pathname + location.search)` from `features/onboarding/connect.ts`, then `window.location.assign(url)`; the return lands on `/settings/connections`, which forwards back here).
     - How, per channel (`applications.how.<channel>`, with `{target}` and `{subject}`; meaning from `send_how_*` in `backend/src/i18n.ts`): telegram "Open the chat with {target}, send the CV file and paste the message.", email "Email {target} with the subject “{subject}”, attach the CV and paste the message.", form / url "Open the link, paste the message and upload the CV if they ask for it.", phone "Call {target}. Use the message as a short script.", hh "Open the vacancy on HH.uz and apply there with this CV."
     - Buttons in a wrap row: "Copy message" (`navigator.clipboard.writeText` of subject + blank line + body; announce "Copied."; if the clipboard fails, select the text in the card instead), "Download CV" (the PDF link), and the channel's open action when `instructions.link` exists: telegram "Open chat", url/form/hh "Open link", phone "Call" (`tel:`), email "Write email" (`mailto:` with the subject).
     - Then the primary **"I sent it"** → `POST /sent` → announce "Recorded: application sent." → next (see Flow header).
   - Always under the block: quiet **"Don’t send"** → AlertDialog "Don’t send this application? The job stays in Jobs." → `POST /status { status: "withdrawn" }` → next. And quiet **"Write it again"** → if `editedByCandidate`, AlertDialog "Your edits will be replaced. Write it again?" → `POST regenerate`.

**Phone**: flow header, title, lead, MessageCard, then BeforeISend; the primary send action (or "I sent it") repeats in a sticky bottom bar (copy `StepFooter`'s classes) so it's always reachable.

### ScheduledView (`approved`, `sending`)

Same header and title ("Sending to {company}"). A lime-soft panel, large: "I’ll send it at {time}." (`formatTime(sendAt)`) and a countdown `mm:ss` (`useNow(1000)` from `lib/useNow.ts`; `aria-live="off"` on the ticking number, and a visually hidden sentence that updates each minute only). Primary-secondary **"Undo"** → `POST undo` → back to ReviewView, announce "Undone. It won’t be sent." `too_late` → show the error and refetch. When the time passes or status is `sending`: "Sending now…" (no Undo). When the poll returns a final status, the page switches to DetailView by itself. Below: the message (read-only) and the CV link.

### DetailView (after sending)

- Header: CompanyTile, title (`font-display text-display-sm`), "{company} · {channels.via}". A status line: dot + `applications.status.*` + the evidence line (`applications.evidence.<kind>` with `formatDay` + `formatTime` of `evidence.at`). Origin `autopilot`: add "Sent by Autopilot" in `text-ink-3`.
- **`submission_unconfirmed`** (apricot-soft card): "I’m not sure it was sent." + "Check your Sent folder or the site." + buttons "It was sent" (`POST /sent`) and "Send again" (`POST retry`). Be honest: never show it as sent.
- **`failed`** (apricot-soft card): "I couldn’t send it." + `applications.failure.<error>` + "Try again" (`POST retry`) and "Send it yourself" (shows SendYourself; "I sent it" works from `failed`).
- **What happened next?** (white card, for statuses whose `allowedStatuses` include manual ones): one secondary button per allowed manual status: responded "They replied", interview "They invited me to an interview", offer "I got an offer", rejected "They said no", no_response "No reply", withdrawn "I withdrew". → `POST /status` → announce. For `interview`, after success show a note: "Add the date in Interviews and I’ll help you prepare." (step 6 turns it into a link that opens the new-interview form with this application).
- **FollowUpCard** (statuses `submitted`, `viewed`, `no_response`): when `submittedAt` is 7+ days ago (or the status is `no_response`): apricot "No reply for {days} days." + "Write a follow-up". Before that: `text-ink-3` "If they stay quiet, I’ll suggest a follow-up on {day}." (`nextFollowUpDate(submittedAt)` = +7 days). Opening it calls `GET follow-up`; the draft shows in inputs (subject when present, body); "Save" (PUT); then `canSendFromMailbox` ? primary "Send from Gmail" (`POST follow-up/send`; `send_yourself` / `send_failed` → switch to copy mode) : "Copy" + "I sent it" (`POST follow-up/sent`). With `sentAt`: "Follow-up sent {day}."
- **OfferCard** (status `offer`): "Offer details" form: salary (digits, grouped like onboarding's salary input: reuse `groupDigits`/`salaryDigits` from `features/onboarding/preferences.ts`), currency select, period select (month default), "Before tax / After tax / Not said" (three toggle chips → `gross` true/false/null), start date and "Answer by" date (`<input type="date">`), notes (textarea). Save → `PUT offer` (all keys, nulls for empty) → invalidate `offers`. Then the comparison for this application from `GET /offers`: monthly UZS vs your minimum, and when `market` exists a bar with p25, median and p75 marks and this offer's position (ink marker, apricot if below your minimum), "Based on {sample} similar vacancies" and the points as sentences.
- **What I sent** (disclosure, closed by default): MessageCard read-only + the CV link.

## 4. Applications (`/applications`, design P04)

One query: `GET /applications?group=all&limit=100`. Group rows with `trackerRow(item, now)` in `status.ts` (tested):

| Status | Group | Dot | Label | Detail (`text-ink-3`) | Action |
| --- | --- | --- | --- | --- | --- |
| `preparing` | Needs you | lime, `animate-glow` | Preparing | Writing your CV and message | (row link) |
| `prepared` | Needs you | apricot | Ready to review | Prepared {ago} | primary "Review" |
| `approved` | Needs you | lime | Sending soon | You can undo until {time} | secondary "Open" |
| `sending` | Waiting | lime | Sending | — | chevron |
| `failed` | Needs you | apricot (text `text-danger`) | Couldn’t send | Try again or send it yourself | primary "Fix" |
| `submission_unconfirmed` | Needs you | hollow apricot ring | Not confirmed | Check it was sent | secondary "Check" |
| `test_recorded` | Waiting | ink-4 | Test: not sent | Recorded {day} | chevron |
| `submitted` | Waiting | ink-4 | Sent | {day}; right side: "Follow-up on {day}" | chevron |
| `viewed` | Waiting | lime-deep | Viewed by the employer | {day} | chevron |
| `no_response` | Waiting | ink-4 | No reply | Since {day} | secondary "Follow up" |
| `responded` | Needs you | apricot | They replied | Decide what’s next | primary "Update" |
| `interview` | Needs you | apricot | Interview | Prepare for it | primary "Prepare" (→ `/interviews`) |
| `offer` | Needs you | apricot | Offer | Compare and decide | primary "Open" |
| `rejected`, `withdrawn` | Closed | — | Not selected / Withdrawn | {day} | — |

Every row links to `/applications/$id` (stretched title link); the action button is a separate link/button above it. Rows: white `rounded-card`, `px-5 py-4 sm:px-6`, grid on lg: `[job 1fr][status 1fr][next 1fr][action auto]`: job column = CompanyTile + title + "{company} · {channels.via}"; status column = dot + label + detail; next column = the right-side text; action. On phones: job on top, status under it, action at the right of the job line.

**Header**: title from the counts: "{needs} need you. {waiting} are waiting." (two plural messages joined), "{waiting} are waiting." when nothing needs them, "Nothing needs you right now." when both are 0 but some exist. Lead: when some application is `submitted` without a reply, "If {company} stays quiet, I’ll suggest a follow-up on {day}." for the one whose follow-up date comes first (only a future date); otherwise nothing.

**Funnel** (top right on lg, under the title on phones): four numbers with small arrows: sent (everything that reached an employer: `submitted`, `viewed`, `no_response`, `responded`, `interview`, `offer`, `rejected`), replied (`responded` + `interview` + `offer`), interview (`interview` + `offer`, number in `text-apricot-deep`), offers (`offer`). `funnel(counts)` in `status.ts`, tested. `font-display text-[2.5rem]`, labels `text-ink-3`.

**Sections**: "Needs you", "Waiting for employers", then a quiet one-line toggle "{n} closed" that expands the closed rows. Under the rows, when any offer exists: "Offers" with a compact comparison per offer (reuse OfferCard's comparison part).

**Empty**: EmptyState "No applications yet." + "When you apply to a job, you’ll see every step here." + link "Find jobs" (→ `/jobs`).

**Leave out**: the design's "Email from hr@… · yesterday 18:40" and "Decide by Wed" details (the API doesn't read replies), "4 questions left to practise" (comes with step 6's interview data; show "Prepare for it").

## 5. Queries and cache

- Keys: `applicationsKeys = { all: ["applications"], list: ["applications", "list"], one: (id) => ["applications", id], followUp: (id) => ["applications", id, "follow-up"], offers: ["offers"] }`.
- Every mutation that returns `{ application }` puts it into `one(id)` and invalidates `list` and `profileKeys.today`. Decisions from Jobs (`POST /matches/{id}/applications`) also invalidate `list`.
- `useApplication(id)` polls as described in §3; the list polls every 10 s only while some item is `preparing`, `approved` or `sending`.

## 6. Update step 4's links

- Today stack, prepared card: "Review and send →" → `/applications/$applicationId?from=today` (with `search: { from: "today" }`).
- Jobs, "Ready for your review" cards: "Review" → the application (map `vacancy.id` → `applicationId` from `today.prepared`).
- Job detail: "Open application" and ApplyFlow's "ready" state → navigate to `/applications/$applicationId`.
- Today needs-you notes and Applications links now land on the real tracker.

## 7. E2E: `e2e/applications.spec.ts` (desktop)

Setup as in step 4 (register, preferences, `POST /vacancies/manual` with an email apply address), then `POST /matches/{matchId}/applications` and poll `GET /applications/{id}` until `status` is `prepared` (up to 90 s; the AI may write it, or the backend's template does). No Gmail is connected, so the candidate sends it themselves.

1. Open `/applications/{id}`: heading "Here’s what Meridian will get." (or the company from your text); "Send it yourself" guidance visible; the "To" row shows the email.
2. Edit: click "Edit", change the body, "Save" → "Saved. I’ll keep your wording." announced; reload → the new text is there.
3. "I sent it" → the page shows "Sent" with "You confirmed you sent it".
4. `/applications`: the row is under "Waiting for employers"; open it → "They replied" → the status label "They replied" shows, and the row moves to "Needs you".

Run: `pnpm e2e e2e/applications.spec.ts --project=desktop`.

## 8. Done when

- [ ] Backend schema fix done, backend `pnpm check` green, `schema.d.ts` regenerated.
- [ ] Review (prepared/preparing), Scheduled (countdown, undo), Detail (evidence, unconfirmed, failed, next status, follow-up, offer), Applications tracker (groups, funnel, closed, offers) work against the real backend, in D09, at 1440 and 390 px.
- [ ] No send/undo/withdraw/status change is shown before the API confirms it.
- [ ] Step 4 links updated; four catalogs complete; `pnpm check` green; `pnpm format` run; the e2e spec passes.
- [ ] PROGRESS.md, PLAN.md notes (application preview, what changed, undo window, states with next steps, tracker, follow-ups, offers), frontend/README.md updated.
- [ ] Commit: `Frontend step 5: review and send, applications tracker`.
