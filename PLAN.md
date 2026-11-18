# Candidate Job Assistant — Build Plan

Last updated: 1 November 2026 (Serverless mode active; production sleep and cold wake verified)

## What we are building

A personal job-search assistant for candidates in Uzbekistan. The candidate creates a profile once. The assistant then finds suitable jobs, prepares and sends applications, follows up, and helps with interviews. It does as much of the repeated work as the candidate allows.

The first public release includes job discovery, assisted applications, and automatic applications on supported channels. The milestones below give these parts to pilot candidates one at a time, so real candidates use and shape each part before the public launch.

Source priority: **Telegram → HH.uz → LinkedIn → other sources.**

Success means relevant interviews with less candidate effort. More applications alone does not mean success.

Outside the first release: employer dashboards, recruitment fees, and countries beyond Uzbekistan. See [Later expansion](#later-expansion).

## Principles

1. **Interviews, not volume.** Apply to fewer, better-matched jobs with better materials. Limits and match thresholds protect quality.
2. **The candidate stays in control.** Every automatic action follows rules the candidate set, can be paused at any time, and appears in their history.
3. **Never invent.** Materials use only facts the candidate confirmed. Unknown information stays unknown and becomes a question.
4. **Honest status.** An application counts as submitted only with evidence. Anything uncertain is shown as uncertain.
5. **Protect the candidate's reputation and accounts.** No spam-like volume, and no automation that puts their LinkedIn, Telegram, or email accounts at risk.
6. **Meet candidates where they are.** Telegram first, mobile first, and usable on ordinary phones and connections.
7. **Speed matters.** Good Telegram vacancies fill within hours, so strong matches are sent within minutes.

## What the assistant does

| Step | What the assistant does | Milestone |
| --- | --- | --- |
| Build a profile | Reads a CV (PDF, Word, or photo) or builds one by asking questions; keeps a bank of confirmed facts and answers. | M1 |
| Find jobs | Collects vacancies from Telegram channels, HH.uz, and other sources; accepts forwarded posts, links, and screenshots; merges duplicates; flags scams. | M1 |
| Choose jobs | Removes deal-breakers, ranks by fit, explains reasons and gaps, and alerts instantly for strong matches. | M1 |
| Prepare | Tailors the CV and message to each job in the vacancy's language; answers screening questions from saved answers. | M2 |
| Apply | Sends, fills, or hands over each application according to the channel and the candidate's chosen level. | M2–M3 |
| Follow up | Tracks responses where possible, reminds the candidate, and drafts follow-ups. | M4 |
| Interview | Adds interviews to the calendar, briefs on the company, and practices likely questions. | M4 |
| Decide and improve | Compares offers with market salaries; reports weekly progress, skill gaps, and what to change. | M4 |

## How much the assistant does on its own

Candidates choose a level for each channel. Automatic levels are available only on channels that support them.

| Level | The assistant | The candidate |
| --- | --- | --- |
| 0 — Suggest | Finds and explains matches. | Does the rest. |
| 1 — Prepare | Prepares the CV, message, and answers; fills forms through the browser assistant. | Reviews and presses the final submit. |
| 2 — Send on approval (default) | Sends the application after the candidate taps Apply. | Taps Apply for each job. |
| 3 — Autopilot (opt-in) | Sends to jobs that pass the candidate's rules, within a daily limit, with a short undo window. | Sets the rules and reads the daily summary. |

Autopilot becomes available after the candidate has reviewed at least five prepared applications, so the profile and saved answers are proven first.

**Always ask the candidate.** The assistant never answers or does these automatically:

- Any question not covered by confirmed facts or saved answers.
- Salary expectations outside the saved range; relocation, travel, or schedule beyond saved preferences.
- Sensitive or legal questions: criminal record, health, family status, religion, passport or ID numbers, and bank details.
- Declarations, consents, tests, assessments, video interviews, captchas, and identity checks.
- Any request for payment. This is also flagged as a likely scam.

**Guardrails.** These are defaults; candidates can adjust them within limits.

- One application per job, even when the job appears in several sources.
- No repeat application to the same employer within 60 days unless the candidate chooses otherwise. Blocked companies, for example the current employer, are never contacted.
- Daily limits per candidate and per channel.
- A minimum match level for Autopilot.
- One-tap pause for everything, from Telegram or the web.
- When a channel starts failing, it drops back to Prepare and affected candidates are told.

## Application channels

Most Uzbek vacancies ask candidates to write to a recruiter on Telegram, send an email, fill a Google Form, or apply on HH.uz. Each channel gets the highest automation it safely supports. Confirm every row in M0.

| Channel | Finding jobs | Assisted | Automatic in first release | Notes |
| --- | --- | --- | --- | --- |
| Telegram job channels | Read public channels; candidates forward posts | — | — | Main discovery source. Many posts are images. The way to apply is inside the post. |
| Telegram message to recruiter | — | The bot gives a ready message and CV file and opens the recruiter's chat | No — decision pending | Automating this needs access to the candidate's own Telegram account, which brings account-restriction and security risks. |
| Email to recruiter | — | Draft ready to send | Yes, from the candidate's connected Gmail or Outlook | Sending needs Google and Microsoft app verification. Reading replies needs a stricter Google security assessment. |
| Google Forms | — | Browser assistant fills the form | Later, if reliable | Very common in Telegram vacancies. |
| HH.uz | Yes, through the HeadHunter API or another supported route | Browser assistant fills the application | Only if HeadHunter approves API access | The API can also report application statuses. |
| LinkedIn | Candidates paste or forward links | Browser assistant fills Easy Apply | No | LinkedIn prohibits automated use, and candidates' accounts could be restricted. |
| Company sites and hiring systems | Career pages of selected companies | Browser assistant fills forms | Later | More relevant for IT and international roles. |
| OLX.uz jobs | Confirm access | Message or call through OLX | No | |
| Phone-only vacancies | From posts | Call script, one-tap call, and outcome logging | No | Common in service and blue-collar jobs. |

## Success measures

These are proposed launch targets. Confirm or change them in M0, and measure a baseline during the pilot.

| Measure | Proposed target |
| --- | --- |
| Pilot candidates with at least one interview within 30 days | ≥ 40% |
| Median candidate time per submitted application | ≤ 2 minutes (Prepare), ≤ 30 seconds (Send on approval) |
| Time from sign-up to first job shortlist | ≤ 10 minutes, completed by ≥ 70% of sign-ups |
| Shortlisted jobs the candidate applies to or saves | ≥ 50% |
| Invented facts in audited application materials | 0 |
| Duplicate submissions | 0 |
| Automatic sends that end as submitted with evidence, or in a clear needs-action state | ≥ 98% |
| Employer complaints about spam | 0 |
| Running cost per active candidate per month | Set in M0 against the price |

## Current progress

- [x] **Visitor-driven Serverless cost mode (owner, 28 October; PR #9 plus recovery PR #10 merged 1 November 2026):** Telegram idle connections close for bot/notification senders; request-only database probes recover before authentication/side effects, with bounded 503 fallback and one explicit public-read retry. Required backend **336 tests / 41 files**, frontend **134 / 22**, types/lint, both builds, formatting and real stopped-database/session/single-write/cold-rollback checks passed. Both deployments succeeded with **production `WORKER_IDLE_MINUTES=1`**. Backend/Postgres/frontend were all observed **SLEEPING at 15:38:07 UTC**; the first cold visit returned **200 / six jobs / 5,342 ms without retry**, and health/privacy checks passed. One setting restores continuous operation. No schema or extra AI calls; matching/planning and catalogue retention are preserved. GitHub Actions could not start jobs; physical-device/authenticated production-write checks remain unperformed. See [actual results and limits](output/serverless-wake-verification-2026-11-01.md).

- [x] Define the candidate-only product and Uzbekistan-first direction.
- [x] Agree on discovery, assisted applications, and automatic applications for the first public release.
- [x] Create initial desktop dashboard, application review, and mobile design concepts.
- [ ] M0 — Decisions, research, and foundations
- [ ] M1 — Profile and daily job feed
- [ ] M2 — Application kit and one-tap applications
- [ ] M3 — Automatic applications and Autopilot
- [ ] M4 — Tracking, follow-up, and interview help
- [ ] M5 — Privacy, support, payments, and production readiness
- [ ] M6 — Public launch and verification

Current position: **The web app and M1–M4 backend exist; all 18 Candidate First + Next engineering checkpoints are implemented and their feasible acceptance checks passed, including PostgreSQL and real API browser journeys.** The authoritative batch progress and executed checks are in [CANDIDATE_FIRST_NEXT_TRACKER.md](CANDIDATE_FIRST_NEXT_TRACKER.md), and broader status is in [PROGRESS.md](PROGRESS.md). The mockups are references; their names, vacancies, salaries, scores, and results are illustrative.

Design references: the selected direction is **D09 — Morning stack**; see `track_design.md` and `dashboard-concepts/D09-*.png` (details may still change).

Current focus: **The [nonblocking Jobs plan](JOB_FEED_RESPONSIVENESS_PLAN.md) is complete, merged through PR #5 as `bbe44df` and deployed successfully for both apps. Remote main includes all new and prior language/CPU fixes; public health/readiness and private-route authentication checks passed. Final local checks include backend 290 tests, frontend 132 and eight real-API browser journeys across executed runs. Monitor authenticated production first loads before further hosting changes. Human relevance review, physical Telegram checks and exact production resource/latency diagnosis remain separate.**

## How to use this plan

Candidate First + Next engineering extension (25 October 2026; detailed acceptance remains in its tracker):

- [x] Implement and exercise pure fit/confidence/readiness, multilingual signals, uncertainty and deterministic planning without new AI calls.
- [x] Add seeded specification evaluation and unreviewed consistency replay; preserve its non-human-reviewed provenance.
- [x] Implement the four-language candidate UI and exercise the isolated setup → shortlist → search/comparison/save → review/handoff → Today journey with a fake API.
- [x] Complete feasible engineering verification: required backend check 263 tests, offline 81/CV regressions, frontend unit 112, both builds, type/lint/schema checks; prior fixture browser 12 candidate + 2 keyboard cases. See the [verification record](output/candidate-first-next-verification-2026-10-25.md).
- [x] Complete actual PostgreSQL upgrade/isolation/pagination/persistence/sending checks and eight real API browser journeys across all four languages on desktop/phone. Fixed historical mixed-source privacy and send-time salary-floor regressions.
- [x] Measure actual API query counts/cold-warm observations on 1,000 generated DB rows: first feed 2320.9 ms/25 statements, warm 42.4 ms/6; no production performance claim.
- [x] Verify enabled/shadow/legacy behavior, preserve legacy thresholds and keep a reversible configuration switch. Default remains shadow for review.
- [ ] Enable the deployed assessment policy only in a separately authorized release, with owner/production checks as applicable. No production deploy is authorized by this batch.
- [x] Obtain explicit final batch approval: user approved commit/push and main merge on 25 October 2026, after the required checks passed.
- [x] Complete approved Git delivery: feature remote verified at `94db9d4`, PR #1 merged to main as `2e460b5`, and remote main verified. Unrelated work preserved. Existing Railway autodeploy completed for both services as reported in GitHub; no manual setting changes.

Use `[ ]` for unfinished work and `[x]` only when the result exists and has been checked. After each meaningful milestone, update the relevant checkboxes, current focus, and progress log. Add a short blocker beside an item when needed. The milestone checklists are the detailed source of progress; update the overview above to match them. When an open decision is made, write the decision and its date beside it.

## Quality bar for every milestone

Work in a milestone is done only when it also meets these conditions:

- It works in Uzbek (Latin and Cyrillic), Russian, and English. Materials default to the vacancy's language.
- It is usable on a low-cost Android phone over an ordinary mobile connection.
- Screens cover new-user, empty, loading, error, and interrupted states. There are no placeholder actions.
- It is readable and accessible: enough contrast, scalable text, and keyboard and screen-reader basics on the web.
- Every action by the assistant is recorded in the candidate's history.
- Actions stay consistent between Telegram and the web.
- AI changes pass the evaluation set from M0 before release.

## Milestones

Rough sizes assume a small team of two or three builders. Replace them with dates once the team is known.

| Milestone | What candidates get | Who uses it | Rough size |
| --- | --- | --- | --- |
| M0 — Decisions, research, and foundations | — | Team | 1–2 weeks |
| M1 — Profile and daily job feed | Relevant jobs every day without scrolling channels | 10–20 pilot candidates | 3–4 weeks |
| M2 — Application kit and one-tap applications | Tailored materials and fast applications on every channel | 20–40 pilot candidates | 3–4 weeks |
| M3 — Automatic applications and Autopilot | Applications sent within their own rules | Pilot candidates who opt in | 2–3 weeks |
| M4 — Tracking, follow-up, and interview help | One place for progress, follow-ups, and interview preparation | All pilot candidates | 3 weeks |
| M5 — Privacy, support, payments, and production readiness | A safe, supported, stable service | Pilot, then public | 2–3 weeks |
| M6 — Public launch and verification | The full service for the first candidate group | Public | 2–4 weeks of observation |

### M0 — Decisions, research, and foundations

Product
- [x] Choose the first candidate group and job categories (see [Decisions](#decisions)).
- [x] Agree on the product name and language coverage: Uzbek (Latin and Cyrillic), Russian, and English. *(28 Sep 2026: "ish" is a placeholder; the owner wants a new name — kasbim.uz is taken; shortlist in PROGRESS.md)*
- [x] Confirm the application levels, the always-ask list, and the guardrail defaults above. *(28 Sep 2026: confirmed as written)*
- [ ] Confirm the launch targets, budget, launch owner, team, and the free or paid launch offer. *(28 Sep 2026: team, dates and launch offer decided; targets as proposed; budget still open)*

Research
- [ ] Interview at least 10 job seekers from the first group about how they search and apply, and where they lose time.
- [ ] Interview at least 5 recruiters or HR staff about how applications reach them and how they react to AI-prepared or high-volume applications.
- [ ] Recruit 10–20 pilot candidates for M1.

Sources and legal
- [ ] Confirm access and allowed automation for every row in the channel table, and record the result in that row. *(27 Sep 2026: public Telegram channels are readable without an account. 28 Sep 2026: HH API works with an application token from a registered app)*
- [ ] Apply for HeadHunter API access and start Google and Microsoft app verification for sending email. Both can take weeks. *(HH done 28 Sep 2026; Google and Microsoft not started)*
- [ ] Build the initial list of 50 or more Telegram job channels, tagged by category and language. *(7 verified active channels seeded; admins can add more)*
- [ ] Get a legal review of personal-data requirements: where data must be stored, database registration, consent wording, and sending CV data to AI providers outside Uzbekistan.

Foundation
- [ ] Choose the stack and hosting (see [Technical foundation](#technical-foundation)). Set up the code repository, the development, testing, and live environments, automated checks, and error tracking. *(Stack, repository, development and test environments, CI and Docker image done; hosting, live environment and error tracking remain)*
- [ ] Build the evaluation set: 30 or more anonymized CVs and 200 or more real vacancies in Uzbek, Russian, and English, with the expected extraction results and matches. *(Tooling done; ~210 anonymized posts labeled by Gemini Flash, not yet reviewed; CVs and matches not started)*
- [ ] Turn the design concepts into one design system for the web dashboard and the Telegram Mini App. *(D09 tokens and core components in code; Telegram theme done: light chrome, guarded by client version and checked with a stub on 29 Sep 2026. Real iOS/Android checks and the dark-theme decision remain)*

Ready when: scope, targets, channel limits, and legal constraints are written down; slow approvals have been requested; pilot candidates are recruited; and M1 can start without open blockers.

### M1 — Profile and daily job feed

Account and profile
- [ ] Sign up through Telegram in one tap or on the web; support sign-in, recovery, and private access to each candidate's own information. *(Backend done and tested; web screens built 28 Sep 2026: landing, sign up, log in, Confirm in Telegram with QR, phone + SMS code, "Can't get in?". Mini App sign-in verified through the real API with signed launch data and a Telegram script stub, 29 Sep 2026. Pending: real Telegram webview and live Telegram confirm, Google and SMS with the owner's accounts)*
- [ ] Onboarding: upload a CV (PDF, Word, or photo) or build one by answering questions; confirm the extracted information; answer only missing questions. *(Backend: upload, reading and confirmation done. Web screens built 29 Sep 2026: file, phone photo, or answers to questions (sent to the same reader), check and edit what was found, answer what the CV lacked; tested end to end with the live reader. Mini App polish implemented, 29 Sep 2026. Pending: real iOS/Android verification and watching real candidates use it)*
- [ ] Store confirmed information as a fact bank the candidate can edit. *(Backend done and tested; web Profile editor built 29 Sep 2026; personal name/photo editing, language proficiency, responsibilities/results and typed profile additions added 30 Sep 2026. Explicit employer contacts, LinkedIn, GitHub, portfolio links, projects and volunteering added to Profile/onboarding; pilot checks pending)*
- [ ] Preferences: roles, salary floor and period, location, work format, schedule, languages, deal-breakers, blocked companies, and notification settings. *(Backend done; web preferences and Account message settings built 29 Sep 2026; all salary periods, alert threshold, save/discard feedback and shared Settings navigation added 30 Sep 2026; pilot validation pending)*

Vacancies
- [ ] Collect vacancies from the selected Telegram channels every few minutes, including vacancies posted as images. *(Text posts done and verified on live channels; image-only posts need an AI key)*
- [x] Connect HH.uz through the supported route. *(28 Sep 2026: official API with an application token; 799 live vacancies from one day)*
- [ ] Let candidates add any vacancy by forwarding a post, sending a link, pasting text, or sending a screenshot to the bot. *(Built; text and links tested through the API; bot not yet run with a real token)*
- [ ] Extract a standard vacancy record: title, company, salary (amount, currency, gross or net, period), location, work format, requirements, how to apply, deadline, and language. *(Rule-based extraction verified on live posts; AI extraction built but not yet run with a real key)*
- [x] Merge duplicate vacancies, retain original links, track when listings were last checked, and hide expired ones.
- [ ] Clearly show missing salaries and uncertain availability. Flag scam signs such as payment requests, passport or card requests, unrealistic pay, or work abroad through an unlicensed agency. *(Backend flags tested; web feed and detail show missing salaries, expiry and warning signs, 29 Sep 2026; pilot checks remain)*

Matching
- [x] Remove jobs that break deal-breakers, then rank the rest against skills and preferences.
- [ ] Explain matches and gaps in plain language, and treat unknown information as unknown. A match level must not imply a guaranteed interview. *(Backend codes translated on Today, Jobs and Job detail in four web catalogs, including Uzbek Cyrillic, 29 Sep 2026; pilot checks remain)*
- [ ] Send strong matches instantly in Telegram and the rest as a daily shortlist. Show salary period, location, job source, and match reasons. *(Built; needs a bot token to verify live)*
- [ ] Offer Apply, Save, and Skip (with an optional reason) in Telegram and on the web, and use this feedback to improve ranking. *(API and bot built; ranking learns from skips for the wrong role. Web actions built and save/apply verified against the backend, 29 Sep 2026; sending review is step 5, live bot checks remain)*

Service and screens
- [x] Keep an action history for every candidate, and run collection and matching in the background.
- [ ] Provide a restricted internal view for source health, collection volume, failed tasks, and support lookup. *(Admin API done and tested; screens pending)*
- [ ] Build the onboarding, job feed, job details, profile, and settings screens on the web and in the Telegram Mini App. *(Web onboarding, Today, Jobs, Profile, Assistant and Account settings built and checked at desktop/phone widths, 29 Sep 2026; Mini App boot, native navigation, light chrome, safe areas and browser handoffs implemented and stub-tested, 29 Sep 2026. Real Telegram iOS/Android checks remain)*
- [ ] Watch five candidates complete onboarding without help, and fix what confuses them.

Ready when: pilot candidates get a relevant shortlist every day and no longer need to scroll job channels, and the match-relevance target is met in the pilot and on the evaluation set.

### M2 — Application kit and one-tap applications

Materials
- [x] Download the current confirmed profile as ATS, Modern or Classic PDFs with matching browser previews. *(Built and verified 27 Oct 2026: Unicode/link/dense-pagination PDF checks and desktop/phone browsers; ATS remains the application attachment default.)*
- [x] Refresh application CVs from current confirmed facts, including accepted newer CVs and new roles at past employers, while preserving the actual sent snapshot. *(Built and verified 27 Oct 2026: profile revisions, edited-draft confirmation, approval/final-send guards and a separate queued current-CV export for prior applications. No automatic resend.)*
- [ ] Tailor the CV for each approved job using only confirmed facts, in the vacancy's language by default. *(Backend done and tested with templates and a fake AI provider; live tailored wording remains to verify. All generated PDFs and browser previews follow the owner's ATS CV reference, including professional links and optional projects/volunteering, 30 Sep 2026)*
- [ ] Write the right message for the channel: a short Telegram message or a formal email. *(Backend done: templates in uz, uz-Cyrillic, ru, en; AI wording per channel)*
- [ ] Answer screening questions from saved answers. Ask the candidate when an answer is missing, and remember it once confirmed. *(Saved-answers library, common questions and web editor built 29 Sep 2026; reading a form's own questions comes with the browser assistant)*
- [x] Check every generated claim against the fact bank before the candidate sees it, and block anything unsupported.
- [ ] Review the CV's overall quality and suggest improvements for the candidate to confirm. *(Backend done and tested 28 Sep 2026; web review card and actions built 29 Sep 2026; pilot checks pending)*
- [ ] Preview: show what changed from the base CV, without asking the candidate to re-approve known facts. *(Backend done and tested 28 Sep 2026; web review and changes dialog built 29 Sep 2026; pilot checks pending)*

Applying
- [ ] Telegram recruiter: the bot gives the ready message and CV file and opens the recruiter's chat, so sending takes a few taps. *(Built; needs a bot token to verify live)*
- [ ] Email: after the candidate taps Apply, send from their connected Gmail or Outlook. The email appears in their Sent folder. *(Gmail built and tested with a fake Google, 28 Sep 2026; needs the owner's Google app and verification; Outlook later)*
- [ ] Browser assistant: fill HH.uz, Google Forms, LinkedIn Easy Apply, and common company forms. The candidate presses the final submit.
- [ ] Phone-only jobs: provide a call script, a one-tap call, and outcome logging. *(Call script and tel: link done; outcome logging via application status)*
- [ ] Hand over verification, captchas, assessments, and other steps that need the candidate, with clear instructions.
- [ ] Record every application: channel, exact content, attachments, time, and evidence of sending. *(Done for assisted sending (candidate-confirmed evidence); automatic channels will add their own evidence)*
- [x] Never submit the same job twice, including merged duplicates.

Screens
- [x] Make Profile documents/tools easy to find: prominent direct CV download, three design shortcuts, grouped application/settings cards above facts, and a sticky CV download action. *(Verified 27 Oct 2026: six desktop/phone workflows across English and both Uzbek scripts, frontend 132 tests/build and required backend 304 tests; backend behavior unchanged.)*
- [ ] Build the application preview, CV versions, browser assistant panel, and handover screens. Watch five candidates apply without help. *(Web preview, read-only tailored CV and channel handover built 29 Sep 2026; shared reference-style CV preview and confirmed-profile PDF download added 30 Sep 2026, checked on desktop/phone. Browser assistant and candidate observation pending)*

Ready when: pilot candidates complete real applications on every supported channel, the candidate-time target is met, and audited materials contain no invented facts.

### M3 — Automatic applications and Autopilot

- [ ] Let candidates choose a default level for each channel and change it at any time. *(Backend done and tested 28 Sep 2026; web channel matrix with locks and effective level built 29 Sep 2026; pilot validation pending)*
- [ ] Build automatic submission on the channels confirmed in M0 (email, and HH.uz if API access is approved), with a clear record of what was sent. *(Email from Gmail built and tested with a fake Google, 28 Sep 2026; needs the owner's Google app; HH.uz waits for approval)*
- [ ] Autopilot rules: minimum match, salary floor, allowed channels, blocked companies, and a daily limit. Autopilot unlocks after five reviewed applications. *(Backend done and tested 28 Sep 2026; web unlock progress, rules, channel levels, Never list and daily limit built 29 Sep 2026; pilot validation pending)*
- [ ] Add an undo window before sending (for example, 10 minutes) and a daily summary of everything sent. *(Backend done and tested 28 Sep 2026; web countdown, Undo and editable window built 29 Sep 2026; summary pending)*
- [ ] Support pause, resume, and recovery after interruptions without duplicate submissions, plus a one-tap pause for everything in Telegram. *(Backend done and tested 28 Sep 2026; web top bar and Assistant settings pause/resume built 29 Sep 2026; Telegram pilot check pending)*
- [ ] Distinguish prepared, awaiting candidate, sending, submitted, submission unconfirmed, and failed states, each with its next step. *(Backend done and tested 28 Sep 2026; web states and next actions built 29 Sep 2026; pilot checks pending)*
- [ ] Automatically drop a failing channel back to Prepare and tell affected candidates. *(Backend done and tested 28 Sep 2026; web level matrix shows effective fallback and inbox translates degraded-channel notices, 29 Sep 2026; pilot check pending)*
- [ ] Provide a test mode that prepares and records applications without sending them. *(Backend done and tested 28 Sep 2026; web switch and status built 29 Sep 2026; pilot check pending)*

Ready when: automatic submissions complete real journeys, the reliability and duplicate targets are met, and the candidate always knows whether an application was submitted or still needs action.

### M4 — Tracking, follow-up, and interview help

- [ ] Show application history, next actions, interviews, rejections, and offers in one place. *(Backend done and tested 28 Sep 2026; web Applications tracker and Interviews screen built 29 Sep 2026; pilot checks pending)*
- [ ] Read employer responses where available: HH.uz statuses and, if approved, replies in the connected mailbox.
- [ ] Ask about silent applications in Telegram ("Any reply from …?"), and allow quick manual status updates. *(Backend done and tested 28 Sep 2026; screens pending)*
- [ ] Suggest and draft a follow-up after a set number of days without a reply. *(Backend done and tested 28 Sep 2026; web follow-up editor built 29 Sep 2026; live Gmail check pending)*
- [ ] Interviews: add them to the calendar, send reminders, brief the candidate on the company and role, and practice likely questions with feedback. *(Backend done and tested 28 Sep 2026; web scheduling, calendar, brief and practice screens built 29 Sep 2026; live AI and reminder checks pending)*
- [ ] Offers: compare offers with the candidate's preferences and with salaries seen in collected vacancies, and suggest negotiation points. *(Backend done and tested 28 Sep 2026; web offer form and comparison built 29 Sep 2026; pilot checks pending)*
- [ ] Weekly report: matched → applied → responses → interviews, with specific suggestions, for example roles with low response or a weak CV section. *(Backend done and tested 28 Sep 2026; web Your week section built 29 Sep 2026; pilot checks pending)*
- [ ] Skill gaps: show the skills target jobs most often require that the candidate lacks, with learning suggestions. *(Backend done and tested 28 Sep 2026; web Profile card built 29 Sep 2026; learning suggestions and pilot checks pending)*
- [ ] Keep notifications focused: send instantly only strong matches, personal actions, deadlines, and confirmed employer responses. *(Backend done and tested 28 Sep 2026; web unread bell and grouped inbox built 29 Sep 2026; delivery policy needs pilot check)*

Ready when: candidates can follow progress without checking every job source, and unavailable employer activity never appears as confirmed.

### M5 — Privacy, support, payments, and production readiness

Privacy and control
- [ ] Clearly explain what information is stored, where it is sent (including AI providers), and what the assistant may do.
- [ ] Let candidates disconnect accounts, pause the assistant, and export or delete their information. *(Web Account and Assistant settings controls built 29 Sep 2026; live integrations and legal review pending)*
- [ ] Encrypt documents and connected-account access, request only the permissions each feature needs, and review the security of the browser assistant and integrations.
- [ ] Complete the personal-data obligations from the M0 legal review.

Support and business
- [ ] Prepare help content in all three languages, a support contact in Telegram, and an owner for incidents.
- [ ] Set service limits, track cost per active candidate, and add cost alerts.
- [ ] If launching paid plans, complete pricing, payments, cancellation, and refunds. Use Click or Payme on the web, and Telegram Stars inside Telegram, which Telegram requires for digital services (confirm the current rules).

Testing
- [ ] Test the full journey: profile → discovery → approval → application → tracking → personal action.
- [ ] Check every application level, supported channel, language, mobile use, and common failure case.
- [ ] Verify the handling of missing facts, duplicate vacancies, interruptions, and uncertain submissions.
- [ ] Compare pilot results with the targets, fix launch-blocking problems, and prioritize the rest.

Production
- [ ] Set up separate testing and live environments, the production domain, and secure access.
- [ ] Configure live sources, AI services, notifications, email sending, and payments if included.
- [ ] Enable monitoring, failure alerts, and cost alerts, with someone responsible for responding.
- [ ] Verify backups by restoring them, and verify that the team can return to a previous working release.
- [ ] Check expected launch traffic and repeat the main candidate journey in production.

Ready when: candidates control their information, the service is monitored and recoverable, the team can support it within budget, and pilot results meet the targets.

### M6 — Public launch and verification

- [ ] Open the service to the first candidate group, stating clearly which sources, channels, and application levels are supported.
- [ ] Confirm that live onboarding, matching, every application level, Telegram, and tracking work as expected.
- [ ] Watch errors, candidate effort, application completion, interview outcomes, employer complaints, support requests, and cost.
- [ ] Resolve launch issues and confirm the service remains stable during the agreed observation period.
- [ ] Record the production release and prioritize improvements using candidate feedback.

Production complete when: the candidate journey works in the live service, launch targets are met, and monitoring, recovery, and support are operating. Publishing the website alone does not complete this plan.

## Technical foundation

Chosen and built for the backend on 27 Sep 2026. The aim is one small, consistent system that a small team can run.

Surfaces
- **Telegram bot and Mini App:** the main mobile experience for alerts, Apply and Skip, approvals, forwarding vacancies, and quick status updates.
- **Web dashboard:** the same web app at full size, for profile editing, CV versions, and the tracker.
- **Browser assistant:** a Chrome and Edge extension that fills application forms on the candidate's own screen.

```
Telegram bot / Mini App ─┐
Web dashboard ───────────┼──► API ──► PostgreSQL (+ trigram search, job queue), encrypted file storage
Browser assistant ───────┘      │
                                └──► Task queue ──► Workers: collect vacancies · AI (extract, match, write)
                                                            · send applications · notifications
```

Stack
- TypeScript across all parts. The frontend and backend are separate apps with their own dependencies; they talk only through the HTTP API (OpenAPI spec generated from the code).
- Backend: Node.js 24, Fastify, Zod, Drizzle ORM. Bot: grammY. Background jobs: pg-boss on PostgreSQL, so there is no Redis to run.
- Frontend: React + TypeScript + Vite, TanStack Router and Query, Tailwind with the D09 tokens, a typed client generated from the OpenAPI spec, Vitest and Playwright — one responsive app that also serves as the Telegram Mini App.
- PostgreSQL with trigram search (pg_trgm) for duplicate detection; pgvector is available if embeddings are added. Documents are encrypted at rest (AES-256-GCM); S3-compatible storage is planned.
- Telegram channels are read through their public web pages or a dedicated reading account, never through candidates' accounts.
- AI: provider-neutral — Anthropic (Claude), OpenAI, Google Gemini, or any OpenAI-compatible endpoint, chosen by configuration. Each provider's flagship model is the default; a separate, cheaper model for high-volume extraction is an owner decision (`AI_MODEL_FAST`). All output is schema-validated and each call's usage is recorded for cost tracking. Rule-based fallbacks keep collection and matching working without AI.
- Remove phone numbers, emails, and ID numbers from CVs before sending text to AI providers (done); contacts are extracted locally.
- Hosting: in Uzbekistan if the legal review confirms a local-storage requirement; otherwise the nearest reliable region.

Core records
- **Candidate:** account, languages, and notification and application-level settings.
- **Fact:** one confirmed statement about the candidate (job, skill, achievement, education, or language), with its source.
- **Answer:** a confirmed reusable answer to a common question.
- **Rules:** preferences, deal-breakers, blocked companies, Autopilot rules, and limits.
- **Document:** the base CV and generated versions, each linked to the facts it uses.
- **Listing:** a vacancy exactly as collected from one source.
- **Vacancy:** the merged, standard job record, linked to all its listings, with its last-checked time and flags.
- **Match:** candidate × vacancy, with the match level, reasons, gaps, and the candidate's decision.
- **Application:** candidate × vacancy, with the channel, state, content sent, evidence, and a unique key that prevents duplicates.
- **Event:** an unchangeable history of every action by the candidate, the assistant, or the system.

Application states
```
prepared → awaiting candidate → approved → sending ─┬─► submitted (with evidence)
                                                    ├─► submission unconfirmed ─► submitted or failed after checking
                                                    └─► failed ─► retry, or hand over to the candidate
submitted → viewed* → responded → interview → offer or rejected
          → no response (after the follow-up period) · withdrawn by the candidate
* only when the source reports it
```

## Risks

| Risk | What we do about it |
| --- | --- |
| Employers treat assisted applications as spam, which hurts candidates. | Quality thresholds, daily and per-employer limits, and specific messages; interview recruiters in M0; track complaints. |
| A source blocks access or refuses API approval. | Confirm each source in M0. Forwarding and pasting always work, and channels fall back to assisted mode. |
| Automation gets candidates' accounts restricted. | No automation on LinkedIn or from the candidate's Telegram account at launch. |
| AI invents or distorts facts, or writes poor Uzbek. | Fact bank, claim checks, an evaluation set in all languages, and candidate review before Autopilot. |
| Personal-data law requires local storage or limits sending data abroad. | Legal review in M0, local hosting if required, identifiers removed before AI processing, and clear consent. |
| Scam vacancies harm candidates. | Scam flags, never sharing ID or card details, a report button, and dropping sources that repeatedly post scams. |
| Connected accounts or documents leak. | Encryption, minimal permissions, easy disconnection, and a security review before launch. |
| AI and running costs exceed revenue. | Small models for high-volume work, caching, per-plan limits, and cost per candidate tracked from M1. |
| Candidates will not pay. | A free core service; test paid features (Autopilot volume, interview practice, extra CV versions) during the pilot. |
| An application is shown as submitted without real confirmation. | Submitted requires evidence; otherwise the application shows as submission unconfirmed and is checked. |

## Decisions

The owner delegated these decisions on 28 September 2026; each can be changed later. Record any change here with its date.

1. **First candidate group and roles** — *decided 28 Sep 2026.* Office, sales, finance and accounting, marketing, and IT roles in Tashkent, plus remote roles open to candidates in Uzbekistan, for candidates who have a CV or can build one quickly. Evidence: 673 of 776 hh.uz vacancies published on 27–28 Sep 2026 were in Tashkent, and these roles dominate the collected Telegram channels; they are applied for with a CV, so results are measurable. Vacancies in other cities are still collected and matched; pilot recruitment and quality checks focus on this group. Service, blue-collar, and work-abroad candidates come later.
2. **Automatic Telegram messages from the candidate's own account** — *decided 28 Sep 2026: not at launch.* Sending in a few taps covers most of the benefit without the account-restriction and security risk. Revisit with M2 pilot data (share of applications sent by Telegram and time per send).
3. **Email from the candidate's connected mailbox** — *decided 28 Sep 2026: yes, Gmail first, then Outlook.* Only the send permission is requested (Gmail `gmail.send`), which needs Google's app verification but not the security assessment that reading mail requires. Start Google verification now; it takes weeks.
4. **Reading replies from the candidate's mailbox** — *decided 28 Sep 2026: after launch,* once usage justifies Google's security assessment. Until then, Telegram check-ins and manual status updates.
5. **Launch offer** — *decided 28 Sep 2026.* Free during the pilot (through M5). At launch, a free core (profile, job feed, alerts, prepared applications) and a paid plan for Autopilot volume, interview practice, and extra CV versions. Starting price to test in the pilot: 49,000 UZS a month, adjusted between 29,000 and 59,000 UZS by willingness to pay. Click or Payme on the web, Telegram Stars inside Telegram.
6. **Hosting location** — *decided 28 Sep 2026: a data centre in Uzbekistan.* Since the March 2026 amendments to the Law on Personal Data, most personal data may be stored abroad under conditions, but biometric data (which includes facial images) must stay in Uzbekistan, and many CVs contain a photo. Local hosting removes that question, keeps latency low, and lets us tell candidates their data stays in Uzbekistan. AI providers abroad receive only redacted text, or a scan when the candidate uploads one, with consent. The stack (Docker, PostgreSQL, S3-compatible storage) stays portable. The legal review still confirms database registration, consent wording, and transfers to AI providers.
7. **Team and dates** — *decided 28 Sep 2026.* The owner leads product, design, legal, accounts, and pilot recruitment; engineering is done with Claude. Target dates, revised after each milestone: designs final by 5 Oct 2026; M1 screens (web and Telegram Mini App) by 19 Oct; M1 pilot 20 Oct–2 Nov; M2 pilot 3–23 Nov; M3 24 Nov–7 Dec; M4 8–28 Dec; M5 5–25 Jan 2027; public launch (M6) on 1 Feb 2027.
8. **Product name** — *decided 28 Sep 2026: working name "Kasbim"* ("my profession"): short, the same in Latin and Cyrillic, and understood across Central Asia. On 28 Sep 2026 kasbim.uz had no DNS registration, while "IshTop" (an existing job app) and "Topdi" (domains taken) were ruled out. Before public use the owner runs a trademark search and buys the domain. The name is configuration (`APP_NAME`), so changing it needs no code change.
9. **AI provider and models** — *decided 28 Sep 2026: Google Gemini, Flash models only (never Pro).* `gemini-3.8-flash` for CV reading and application materials; the cheapest Flash model that passes the evaluation set for high-volume vacancy extraction (see PROGRESS.md for the current measurement). The code stays provider-neutral, so switching providers is configuration.

## Later expansion

After the first release proves its value for the first group, in rough priority order:

- **More candidate groups:** students and graduates (with universities), service and blue-collar work (voice answers in Telegram and phone-first applying), and work abroad (licensed agencies only, with strong scam protection).
- **Neighbouring countries** with similar Telegram, HH, and Russian-language job markets: Kazakhstan, Kyrgyzstan, and Tajikistan.
- **Remote international jobs** for Uzbek IT and digital candidates, with English materials and international job boards.
- **Passive mode** for employed candidates: quiet alerts for better jobs and salary checks.
- **Learning partners** for the skill gaps the assistant finds.
- **Partners and employers:** university career centres, public employment services, and outplacement programmes. Verified employers join only after the candidate side works well. The employer workspace (companies, verification, postings and applications delivered on the platform) is planned and built in [EMPLOYER_ADMIN_PLAN.md](EMPLOYER_ADMIN_PLAN.md), behind `EMPLOYER_SIDE`.
- **A native mobile app** if the Telegram Mini App reaches its limits.

## Progress log

| Date | Completed | Next focus |
| --- | --- | --- |
| 27 October 2026 | Delivered the reviewed six-job landing showcase, recent/diverse public selection, hidden provider labels, direct Uzbek copy and See more signup/login. Required backend 308/full frontend 132 tests, types/lint, both builds and ten updated browsers passed; candidate catalogue/matching remain intact. | PR #8 merged as `525b83d`; both deployments succeeded and anonymous checks passed, including six jobs posted today and private feed/profile protection. Actual results/limits: `output/landing-live-jobs-verification-2026-10-27.md` and production receipt. |
| 27 October 2026 | Replaced the buried Profile documents/settings list with a prominent CV panel and grouped tool cards above profile facts; added direct download, design shortcuts, URL-retained selection and a sticky CV-page action. Frontend 132 tests, required backend 304, six focused browser workflows and frontend build passed. | PR #7 merged as `9f2d71f`; frontend deployment and public health succeeded. Backend deployment was skipped because its watched paths were unchanged. No backend/PDF logic or AI call changed. |
| 27 October 2026 | Implemented/verified three current-profile CV designs, deterministic application freshness, stale-draft and final-send guards, and separate updated tailored CV downloads for past applications. Backend 304 tests, frontend 132, both builds, four fake-API and two real-API browser workflows passed; no SQL migration. See the current-CV verification record linked from PROGRESS.md. | PR #6 merged as `f88b7c6`, both automatic deployments and anonymous release checks succeeded. Unrelated work is preserved. Live AI wording, physical Telegram and authenticated production CV downloads remain unverified. |
| 26 October 2026 | Completed nonblocking Jobs, durable refresh/recovery and four-language retained-card update/retry UI. Corrected SQL typing, importer/database clock skew and retry throttling. Final backend 290 tests, frontend 132, eight real-API browser cases across executed runs, migration upgrade/repeat and local first-page/background/restart probes passed. First 20-job page: 343.7 ms on the 1,000-job fixture, all 1,000 retained after background work. | PR #5 merged as `bbe44df`, both automatic deployments succeeded, and public health/privacy checks passed. Observe authenticated production latency; host resource split and human relevance review remain unmeasured/deferred. |
| 26 October 2026 | Reproduced repeated CV/posting signal analysis and long event-loop pauses; added bounded reuse, cooperative catalogue scheduling and API timing headers. The local generated 250-job feed improved from 33.7 s to 1.82 s with identical assessment outputs and complete coverage. See the performance investigation record linked from PROGRESS.md. | With authenticated Railway access, correlate slow production request IDs with HTTP logs, CPU/memory, deployment and worker activity; retain the measured code fix without assuming every infrastructure cause is resolved. |
| 26 October 2026 | Fixed local/account language synchronization during slow, failed and rapid saves; kept all locale labels horizontal with an accessible dropdown trigger. All four languages pass the focused desktop/phone browser journeys. Final automated check results are recorded in the language verification record linked from PROGRESS.md. | Investigate wider production latency separately using server, client and network evidence before choosing a performance fix. |
| 25 October 2026 | Added a visible CV update path in Profile with upload, reviewed before/after changes, conservative reconciliation, protected manual/omitted details, stable IDs, stale-review recovery and resumable state. Final backend check passed 273 tests, frontend 120, and four focused browser journeys plus production build passed. | Owner review of actual CV imports; live-provider and physical Telegram checks remain separate. |
| 25 October 2026 | Jobs/Profile design follow-up: compact borderless search with optional filters; prominent project cards and associated CV links; structured project editing; consistent Uzbek month names across the UI and CV export. Automated acceptance is recorded in PROGRESS.md. | Owner review of the refreshed pages; existing pilot and provider/device checks remain separate. |
| 19 September 2026 | Product direction agreed; three initial design concepts created; build plan added. | Finalize Stage 1 decisions, then complete the candidate experience. |
| 27 September 2026 | Plan restructured into pilot milestones M0–M6. Added the capability map, application levels and guardrails, channel table, proposed targets, quality bar, technical foundation, risks, open decisions, and later expansion. | M0: decisions, research, source and legal checks, and foundation. |
| 27 September 2026 | Backend foundation and M1 backend built: accounts and Telegram sign-in, CV reading, preferences, Telegram collection (7 live channels), extraction, duplicate merging, scam flags, matching, feed, bot, admin API, security hardening, CI. 68 tests pass. Frontend deferred until designs are final. | Owner: AI key, bot token, HH app, designs. Backend: evaluation set, then M2 application kit. |
| 27 September 2026 | M2 backend: applications with a validated status flow, fact-checked tailored CV and message (AI or templates), CV PDF, saved answers, Apply in web and Telegram, guardrails. 91 tests pass. | Real AI key run and evaluation set; email sending; M3–M4 backend. |
| 28 September 2026 | Decisions made (see Decisions). Gemini verified live; HeadHunter connected (799 live vacancies); fixes from live data (contacts, cities, scams, duplicates); API v1 and signed-in devices; evaluation tooling. 123 tests pass. | Review the evaluation set and choose the extraction model; live checks of CV reading and materials; expansion groundwork; M3–M4. |
| 28 September 2026 | Backend for M3 and M4 and the designed screens: levels per channel, Send on approval with undo, Autopilot, test mode, channel health, Gmail sending, notification inbox, follow-ups, interviews, offers, weekly report, skill gaps, Today; sign-in with Google, phone + SMS and Confirm in Telegram; native-app tokens, markets, metrics, webhook. 171 tests pass. Owner: designs are sufficient to start the frontend. | Frontend; evaluation set and model choice; owner's Google app and Eskiz account. |
