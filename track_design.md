# Candidate platform — design tracker

Source of product scope: `PLAN.md` only.

## Rules

- Preserve every generated image in `dashboard-concepts/`, including rejected concepts and superseded versions.
- Give each generation a unique filename. Never overwrite an earlier image.
- A generated concept remains **Awaiting review** until the user explicitly approves it.
- When the user prefers another version, update the selected version here and retain the previous selection in the decision log.
- Apply the selected dashboard direction to later pages only after approval.
- Product name, candidate details, vacancies, salaries, dates, and results in concepts are illustrative. Branding is provisional.
- English is the initial visual-review language. The final interface must support Uzbek Latin, Uzbek Cyrillic, Russian, and English.

## Dashboard concepts

Selected direction: **None yet**.

| ID | Direction | Image | Status | Feedback |
| --- | --- | --- | --- | --- |
| D01-v1 | Editorial shortlist — ink, ivory, vermilion; strong type and ruled job rows | `dashboard-concepts/D01-v1-editorial-shortlist.png` | Awaiting review | — |
| D02-v1 | Search workspace — charcoal navigation, white working area, cobalt actions; structured match list | `dashboard-concepts/D02-v1-search-workspace.png` | Awaiting review | — |
| D03-v1 | Daily planner — warm paper, aubergine, ochre; task-led split layout | `dashboard-concepts/D03-v1-daily-planner.png` | Awaiting review | — |

## Candidate pages and flows

These are design deliverables inferred from the candidate-facing scope in `PLAN.md`. They are not implementation milestones. No employer or internal operations dashboards are included.

| Done | Page / flow | Coverage | Selected image / version | Status |
| --- | --- | --- | --- | --- |
| [ ] | Desktop dashboard | Daily shortlist, next actions, interview focus, assistant controls | — | Exploring D01–D03 |
| [ ] | Telegram Mini App dashboard | Mobile daily overview and quick actions | — | Not started |
| [ ] | Sign-up, sign-in, recovery | Telegram entry, web access, recovery | — | Not started |
| [ ] | Onboarding: profile creation | Upload CV / photo or guided questions | — | Not started |
| [ ] | Onboarding: confirm facts | Extracted information, unknowns, missing answers | — | Not started |
| [ ] | Search preferences | Roles, salary floor and period, location, format, schedule, languages, deal-breakers | — | Not started |
| [ ] | Job feed | Filters, match reasons and gaps, source, freshness, save / skip | — | Not started |
| [ ] | Job detail | Vacancy, salary basis, original sources, match explanation, missing info, scam flags | — | Not started |
| [ ] | Add a vacancy | Forwarding, pasted link / text, screenshot | — | Not started |
| [ ] | Saved jobs | Shortlist management and expiry | — | Not started |
| [ ] | Profile and fact bank | Confirmed experience, skills, education, languages, editing | — | Not started |
| [ ] | Saved answers | Confirmed screening answers and unanswered questions | — | Not started |
| [ ] | CV library and versions | Base CV, tailored versions, changes and improvements | — | Not started |
| [ ] | Application preview and approval | Tailored CV, channel-specific message, screening answers, review | — | Not started |
| [ ] | Application handover | Telegram / email / phone / browser steps, verification and manual submission | — | Not started |
| [ ] | Browser assistant panel | Fill progress, candidate-required steps, final submit | — | Not started |
| [ ] | Channel levels and connections | Suggest / Prepare / Send on approval / supported Autopilot; connected accounts | — | Not started |
| [ ] | Autopilot rules and unlock | Five reviewed applications, thresholds, salary, channels, exclusions, daily limits | — | Not started |
| [ ] | Autopilot activity and controls | Undo window, summary, pause / resume, degraded channels, test mode | — | Not started |
| [ ] | Application tracker | History, next actions, interviews, rejections, offers | — | Not started |
| [ ] | Application detail and evidence | Sent materials, channel, confirmed vs unconfirmed status, retry / handover | — | Not started |
| [ ] | Follow-up review | Reminder, draft, candidate approval, manual response updates | — | Not started |
| [ ] | Interview schedule and detail | Calendar, reminders, role and company briefing | — | Not started |
| [ ] | Interview preparation and practice | Likely questions, practice, feedback | — | Not started |
| [ ] | Offer comparison | Preferences, observed salary context, negotiation suggestions | — | Not started |
| [ ] | Weekly progress and skill gaps | Matched → applied → responses → interviews, useful changes | — | Not started |
| [ ] | Notification centre and preferences | Strong matches, personal actions, deadlines, confirmed responses | — | Not started |
| [ ] | Privacy and account controls | Data use, disconnect, export, delete, pause | — | Not started |
| [ ] | Help and support | Localized help, Telegram support, reporting a suspicious vacancy | — | Not started |
| [ ] | Plans and payments, if enabled | Free / paid offer, limits, payment, cancellation / refund | — | Not started |
| [ ] | State coverage across approved pages | New user, empty, loading, error, interrupted, uncertain submission, failed channel | — | Not started |
| [ ] | Localization and accessibility pass | Uzbek Latin / Cyrillic, Russian, English; contrast, scaled text, keyboard | — | Not started |

## Decision log

| Date | Decision |
| --- | --- |
| 2026-09-27 | Start with three candidate desktop dashboard image concepts. All await explicit user selection. |
| 2026-09-27 | User asked to skip Superdesign for now and use image skills only. Three native image concepts generated, visually inspected, and copied unchanged into `dashboard-concepts/`. No selection yet. |

## Prompt and generation records

Full generation prompts and engine details are recorded in `dashboard-concepts/generation-prompts.md` after generation. Images are retained regardless of feedback.
