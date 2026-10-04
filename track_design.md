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
- Do not create or keep a separate generation-prompts.md file; the user does not want one.
- Visual direction: less is more. Use carefully chosen colors, clear sans-serif typography, generous spacing, and grouping without border/divider lines. Wise is an explicit inspiration. Avoid generic AI-dashboard patterns.

## Dashboard concepts

Selected direction: **D04-v2 — Fresh green / Compact**. The user chose the first variation and asked to extend that exact style to the other candidate pages. D04-v1 remains the original reference; all versions are retained.

| ID | Direction | Image | Status | Feedback |
| --- | --- | --- | --- | --- |
| D01-v1 | Editorial shortlist — ink, ivory, vermilion; strong type and ruled job rows | `dashboard-concepts/D01-v1-editorial-shortlist.png` | Rejected; retained | Feels AI-generated; disliked colors and fonts. |
| D02-v1 | Search workspace — charcoal navigation, white working area, cobalt actions; structured match list | `dashboard-concepts/D02-v1-search-workspace.png` | Rejected; retained | Feels AI-generated; lacks soul. |
| D03-v1 | Daily planner — warm paper, aubergine, ochre; task-led split layout | `dashboard-concepts/D03-v1-daily-planner.png` | Rejected; retained | Least liked of the first round. |
| D04-v1 | Fresh green — Wise-inspired clarity, white canvas, forest text, fresh green action | `dashboard-concepts/D04-v1-fresh-green.png` | Original approved direction; retained | Superseded as the active reference by the user's choice of D04-v2. |
| D05-v1 | Quiet blue — focused daily list, restrained blue, generous whitespace | `dashboard-concepts/D05-v1-quiet-blue.png` | Awaiting review | — |
| D06-v1 | Warm sand — top navigation, warm neutral surfaces, subtle terracotta | `dashboard-concepts/D06-v1-warm-sand.png` | Awaiting review | — |
| D07-v1 | Clear black — white, carbon typography, one quiet yellow accent | `dashboard-concepts/D07-v1-clear-black.png` | Awaiting review | — |
| D08-v1 | Evening — warm graphite, soft white, muted mint | `dashboard-concepts/D08-v1-evening.png` | Awaiting review | — |
| D04-v2 | Fresh green / Compact — original palette, smaller typography and cards | `dashboard-concepts/D04-v2-fresh-green-compact.png` | Selected direction | User chose the first variation, noting it matches Fresh green. Use as the reference for other pages. |
| D04-v3 | Fresh green / Soft sage — same composition, deep eucalyptus text and muted mint action | `dashboard-concepts/D04-v3-fresh-green-soft-sage.png` | Awaiting review | Variation of selected D04-v1. |
| D04-v4 | Fresh green / Warm honey — same composition, neutral ink and a soft honey action | `dashboard-concepts/D04-v4-fresh-green-warm-honey.png` | Awaiting review | Variation of selected D04-v1. |
| D09-v1 | Morning stack — the assistant's note on the left, three prepared applications as a card stack (one decision at a time), a deep-green "horizon" band for tomorrow's interview and the week. Unbounded display + Onest body (both support Cyrillic); lime = the assistant, apricot = time, forest = the candidate's actions; no border lines. Built as HTML, not a generated image | `dashboard-concepts/D09-v1-morning-stack.png`; live canvas: https://claude.ai/artifact/KF3mbDvcVMZnRZnsMj1CYj | Liked by user | Made because the user found D04-v1 crowded and wanted a dashboard with its own "soul". User: "it is great"; asked to see more pages in this style. |
| D09-v2 | Morning stack — same as D09-v1 with the date corrected to Monday, 28 September (27 Sep 2026 is a Sunday), "This week" renamed "Last 7 days", and navigation linked to the D09 pages | `dashboard-concepts/D09-v2-morning-stack.png` | Awaiting review | Consistency fix so the dashboard matches the D09 page set. |

## Candidate page concepts

Style reference: **D04-v2 — Fresh green / Compact**. All eight new page images are saved and awaiting user review; generation alone does not mark a page approved.

| ID | Page | Image | Status |
| --- | --- | --- | --- |
| P01-v1 | Job feed | `dashboard-concepts/P01-v1-job-feed.png` | Awaiting review |
| P02-v1 | Job detail | `dashboard-concepts/P02-v1-job-detail.png` | Awaiting review |
| P03-v1 | Application review | `dashboard-concepts/P03-v1-application-review.png` | Awaiting review |
| P04-v1 | Onboarding | `dashboard-concepts/P04-v1-onboarding.png` | Awaiting review |
| P05-v1 | Profile | `dashboard-concepts/P05-v1-profile.png` | Awaiting review |
| P06-v1 | Application tracker | `dashboard-concepts/P06-v1-application-tracker.png` | Awaiting review |
| P07-v1 | Assistant controls | `dashboard-concepts/P07-v1-assistant-controls.png` | Awaiting review |
| P08-v1 | Interview preparation | `dashboard-concepts/P08-v1-interview-preparation.png` | Awaiting review |

## Candidate page concepts — Morning stack (D09)

Style reference: **D09 — Morning stack**. Built as HTML on the live canvas https://claude.ai/artifact/KF3mbDvcVMZnRZnsMj1CYj, where the pages link to each other and can be clicked through. Each page is also rendered as a 2× PNG. Shared rules: the Today top bar on every page; lime = the assistant, apricot = time or "needs you", dark green = the candidate's actions and the assistant's summaries; card stacks for "one at a time" tasks; no border lines.

| ID | Page | Image | Status |
| --- | --- | --- | --- |
| D09-P01-v1 | Jobs — matches with reasons and gaps, the candidate's rules, why the rest were left out | `dashboard-concepts/D09-P01-v1-jobs.png` | Awaiting review |
| D09-P02-v1 | Job detail — original post (Uzbek), salary basis, the assistant's read, safety check | `dashboard-concepts/D09-P02-v1-job-detail.png` | Awaiting review |
| D09-P03-v1 | Review and send — email preview in Uzbek, checks before sending, one question only the candidate can answer | `dashboard-concepts/D09-P03-v1-review-and-send.png` | Awaiting review |
| D09-P04-v1 | Applications — needs you / waiting, status with evidence, uncertain submissions shown honestly | `dashboard-concepts/D09-P04-v1-applications.png` | Awaiting review |
| D09-P05-v1 | Interviews — tomorrow's interview, company brief with sources, practice question stack | `dashboard-concepts/D09-P05-v1-interviews.png` | Awaiting review |
| D09-P06-v1 | Profile — fact bank with sources, unknowns as questions, CVs and saved answers | `dashboard-concepts/D09-P06-v1-profile.png` | Awaiting review |
| D09-P07-v1 | Assistant settings — level per channel, locked levels with reasons, pause, Autopilot unlock, limits | `dashboard-concepts/D09-P07-v1-assistant-settings.png` | Awaiting review |

## Landing page concepts — Morning stack (D09)

Same canvas, on its own "Landing pages" page. The home page opens at "night": every vacancy is a dot, and a few light up. It then moves to "morning", where the three prepared applications arrive as the app's card stack. Telegram is the primary call to action. Copy is illustrative. Pricing is a placeholder, and the privacy and data promises need the owner's confirmation before launch.

| ID | Page | Image | Status |
| --- | --- | --- | --- |
| D09-L01-v1 | Home, desktop — hero, a day with ish (21:40 → 02:15 → 07:30 → interview), built for Uzbekistan (languages, apply channels), control levels and promises, questions, Telegram morning message, footer | `dashboard-concepts/D09-L01-v1-home-desktop.png` | Awaiting review |
| D09-L02-v1 | Home, phone (390 px) — same story stacked for mobile | `dashboard-concepts/D09-L02-v1-home-mobile.png` | Awaiting review |
| D09-L03-v1 | Safety and privacy, desktop — pause, what ish always / never does, four levels, your data, reporting scams | `dashboard-concepts/D09-L03-v1-safety-and-privacy.png` | Awaiting review |

## Animated landing site — Morning stack v2 (D09)

A separate, scrollable web page (not the canvas), so the motion can be seen: https://claude.ai/artifact/LHJgaEnYo9oEVH3EiwQShh. It includes Home and Pricing (Pricing opens with `#pricing` or the menu link). The v1 landing boards on the canvas are unchanged. Built to "less is more": one orchestrated moment (the night-to-morning scroll) and little else.

Motion: the hero dot field is swept once, the counter climbs to 1,284 and the three cards drop in. "A day with ish" is a pinned scroll where the clock runs from Sunday 21:40 to Wednesday 14:00, the background goes from night through dawn to morning, and each moment plays a short scene. The language greeting rotates, a single stream of Uzbek and Russian vacancy posts moves slowly with scams struck out, the level slider springs to the chosen level, and there is a Pause demo. Pricing has a billing toggle whose prices roll to the new values. All motion respects reduced-motion settings.

| ID | Page | Image | Status |
| --- | --- | --- | --- |
| D09-L04-v1 | Home, animated — storyboard of the key frames (hero, four moments of the day, hiring here, control, questions and closing) | `dashboard-concepts/D09-L04-v1-home-animated-storyboard.png` | Awaiting review |
| D09-L05-v1 | Pricing — Free / Plus / Autopilot, monthly or every 3 months, on-every-plan promises, local payment methods, cancelling when hired, questions | `dashboard-concepts/D09-L05-v1-pricing.png` | Awaiting review |

Pricing needs owner decisions: plan names, what each plan includes, prices (49 000 and 99 000 so‘m a month, 20% off for 3 months are placeholders), payment methods (Click, Payme, Uzcard, Humo, Visa) and the cancellation terms are all illustrative.

## Account and onboarding — Morning stack (D09)

Canvas page "Account and onboarding" (same canvas link). Screens link to each other as a prototype: Sign up → Confirm in Telegram → onboarding 1–5 → You're set → Today. One job per screen.

| ID | Screen | Image | Status |
| --- | --- | --- | --- |
| D09-A01-v1 | Sign up — Telegram first, phone as the alternative | `dashboard-concepts/D09-A01-v1-sign-up.png` | Awaiting review |
| D09-A02-v1 | Confirm in Telegram — scan the code or open Telegram on this computer, waiting state | `dashboard-concepts/D09-A02-v1-confirm-in-telegram.png` | Awaiting review |
| D09-A03-v1 | Log in — Telegram or phone number | `dashboard-concepts/D09-A03-v1-log-in.png` | Awaiting review |
| D09-A04-v1 | Enter the code — 6-digit SMS code, resend timer | `dashboard-concepts/D09-A04-v1-enter-code.png` | Awaiting review |
| D09-A05-v1 | Can't get in? — recovery options | `dashboard-concepts/D09-A05-v1-cant-get-in.png` | Awaiting review |
| D09-O01-v1 | Onboarding 1 — language (Uzbek Latin, Uzbek Cyrillic, Russian, English) | `dashboard-concepts/D09-O01-v1-language.png` | Awaiting review |
| D09-O02-v1 | Onboarding 2 — your CV (file, photo, questions instead, or send to the bot) | `dashboard-concepts/D09-O02-v1-your-cv.png` | Awaiting review |
| D09-O03-v1 | Onboarding 3 — check what I found, with what's missing asked as a question | `dashboard-concepts/D09-O03-v1-check-what-i-found.png` | Awaiting review |
| D09-O04-v1 | Onboarding 4 — what to look for (roles, lowest salary, where, work format, never apply to) | `dashboard-concepts/D09-O04-v1-what-to-look-for.png` | Awaiting review |
| D09-O05-v1 | Onboarding 5 — how much I do, optional Gmail connection | `dashboard-concepts/D09-O05-v1-how-much-i-do.png` | Awaiting review |
| D09-O06-v1 | You're set — first results from the last 24 hours, go to the shortlist | `dashboard-concepts/D09-O06-v1-youre-set.png` | Awaiting review |
| D09-S01-v1 | Account settings — log-in methods, messages, connected accounts, your data, plan | `dashboard-concepts/D09-S01-v1-account-settings.png` | Awaiting review |

## Candidate pages and flows

These are design deliverables inferred from the candidate-facing scope in `PLAN.md`. They are not implementation milestones. No employer or internal operations dashboards are included.

| Done | Page / flow | Coverage | Selected image / version | Status |
| --- | --- | --- | --- | --- |
| [x] | Desktop dashboard direction | Daily shortlist, next actions, interview focus, assistant controls | D04-v2 — Fresh green / Compact | Approved; extend this style to candidate pages |
| [ ] | Telegram Mini App dashboard | Mobile daily overview and quick actions | — | Not started |
| [ ] | Sign-up, sign-in, recovery | Telegram entry, web access, recovery | D09-A01–A05 | Generated; awaiting review |
| [ ] | Onboarding: profile creation | Upload CV / photo or guided questions | P04-v1; D09-O01–O02 | Generated; awaiting review |
| [ ] | Onboarding: confirm facts | Extracted information, unknowns, missing answers | D09-O03 | Generated; awaiting review |
| [ ] | Search preferences | Roles, salary floor and period, location, format, schedule, languages, deal-breakers | D09-O04 (onboarding version) | Generated; awaiting review |
| [ ] | Job feed | Filters, match reasons and gaps, source, freshness, save / skip | P01-v1 | Generated; awaiting review |
| [ ] | Job detail | Vacancy, salary basis, original sources, match explanation, missing info, scam flags | P02-v1 | Generated; awaiting review |
| [ ] | Add a vacancy | Forwarding, pasted link / text, screenshot | — | Not started |
| [ ] | Saved jobs | Shortlist management and expiry | — | Not started |
| [ ] | Profile and fact bank | Confirmed experience, skills, education, languages, editing | P05-v1 | Generated; awaiting review |
| [ ] | Saved answers | Confirmed screening answers and unanswered questions | — | Not started |
| [ ] | CV library and versions | Base CV, tailored versions, changes and improvements | — | Not started |
| [ ] | Application preview and approval | Tailored CV, channel-specific message, screening answers, review | P03-v1 | Generated; awaiting review |
| [ ] | Application handover | Telegram / email / phone / browser steps, verification and manual submission | — | Not started |
| [ ] | Browser assistant panel | Fill progress, candidate-required steps, final submit | — | Not started |
| [ ] | Channel levels and connections | Suggest / Prepare / Send on approval / supported Autopilot; connected accounts | P07-v1 | Generated; awaiting review |
| [ ] | Autopilot rules and unlock | Five reviewed applications, thresholds, salary, channels, exclusions, daily limits | — | Not started |
| [ ] | Autopilot activity and controls | Undo window, summary, pause / resume, degraded channels, test mode | — | Not started |
| [ ] | Application tracker | History, next actions, interviews, rejections, offers | P06-v1 | Generated; awaiting review |
| [ ] | Application detail and evidence | Sent materials, channel, confirmed vs unconfirmed status, retry / handover | — | Not started |
| [ ] | Follow-up review | Reminder, draft, candidate approval, manual response updates | — | Not started |
| [ ] | Interview schedule and detail | Calendar, reminders, role and company briefing | — | Not started |
| [ ] | Interview preparation and practice | Likely questions, practice, feedback | P08-v1 | Generated; awaiting review |
| [ ] | Offer comparison | Preferences, observed salary context, negotiation suggestions | — | Not started |
| [ ] | Weekly progress and skill gaps | Matched → applied → responses → interviews, useful changes | — | Not started |
| [ ] | Notification centre and preferences | Strong matches, personal actions, deadlines, confirmed responses | — | Not started |
| [ ] | Privacy and account controls | Data use, disconnect, export, delete, pause | D09-S01; D09-L03 | Generated; awaiting review |
| [ ] | Help and support | Localized help, Telegram support, reporting a suspicious vacancy | — | Not started |
| [ ] | Plans and payments, if enabled | Free / paid offer, limits, payment, cancellation / refund | D09-L05 (pricing page; checkout not designed) | Generated; awaiting review; prices need owner decision |
| [ ] | State coverage across approved pages | New user, empty, loading, error, interrupted, uncertain submission, failed channel | — | Not started |
| [ ] | Localization and accessibility pass | Uzbek Latin / Cyrillic, Russian, English; contrast, scaled text, keyboard | — | Not started |

## Decision log

| Date | Decision |
| --- | --- |
| 2026-09-27 | Start with three candidate desktop dashboard image concepts. All await explicit user selection. |
| 2026-09-27 | User asked to skip Superdesign for now and use image skills only. Three native image concepts generated, visually inspected, and copied unchanged into `dashboard-concepts/`. No selection yet. |
| 2026-09-27 | User rejected D01–D03, singled out D03 as worst and D01 colors/fonts as unsuitable. Requested five new concepts informed by Wise and strong product-design references: less is more, precise colors, avoid border lines. Original images retained. |
| 2026-09-27 | Removed `dashboard-concepts/generation-prompts.md` at the user's request. Native image generation remains the selected tool; Superdesign is not used. |
| 2026-09-27 | Generated D04–D08 with the built-in image tool. All five were visually reviewed and saved unchanged; saved copies verified against the originals. Awaiting user selection. |
| 2026-09-27 | User selected Fresh green (D04-v1) and requested three variations in the same style with different colors or sizes. Keep D04-v1 selected until the user chooses a newer version. |
| 2026-09-27 | Generated D04-v2 Compact, D04-v3 Soft sage, and D04-v4 Warm honey using D04-v1 as the image reference. All three visually reviewed, saved as unique PNGs, and verified against their generated originals. |
| 2026-09-27 | User chose D04-v2 (the first variation) and authorized generating other candidate pages in the same Fresh green style. Starting with job feed, job detail, and application review. |
| 2026-09-27 | User chose the eight-page core journey for this round: job feed, job detail, application review, onboarding, profile, application tracker, assistant controls, and interview preparation. All new concepts will await user review. |
| 2026-09-27 | Generated and visually reviewed P01–P08 using D04-v2 as the shared image reference. All eight unique PNGs are saved in dashboard-concepts and verified unchanged against their originals. Job feed and onboarding completed after retrying temporary connection failures. All eight await user approval. |
| 2026-09-27 | User found D04-v1 crowded and asked for a dashboard-only concept with its own "soul": no AI-template look, no border lines. D09-v1 built as a hand-coded HTML design, published as a live canvas, rendered to a 2× PNG and visually checked. Other pages were not changed. Awaiting user review. |
| 2026-09-28 | User liked D09 ("it is great") and asked for more pages in the same style. Built seven D09 pages (Jobs, Job detail, Review and send, Applications, Interviews, Profile, Assistant settings) on the same canvas, linked as a clickable prototype. Each was rendered, visually checked and saved as a unique 2× PNG. Corrected the mock date (D09-v2). D09-v1 is kept unchanged. All await review. |
| 2026-09-28 | User asked for landing pages. Built home (desktop and phone) and a Safety and privacy page in the D09 style, on a new "Landing pages" page of the same canvas. Each was rendered, visually checked and saved as a unique 2× PNG. Pricing is left as a placeholder; data and privacy promises need owner confirmation. All await review. |
| 2026-09-28 | User asked for a new, more animated landing page with a pricing page, without deleting the current one, and then the account flow. Reminded mid-way: "less is more". Built the animated site (Home and Pricing) as a separate web page and trimmed it before publishing: dropped the channel grid, the promise columns, a second post stream, a repeating hero sweep, the comparison table and a duplicate call to action. Saved a storyboard and a pricing PNG. The v1 landing boards are unchanged. |
| 2026-09-28 | Built the account flow on the canvas's new "Account and onboarding" page: sign up, confirm in Telegram, log in, code, recovery, five onboarding steps, "You're set", and account settings. Each was rendered, checked and saved as a unique 2× PNG. These are designs only; no frontend code, per the standing rule. All await review. |

## References studied for the second round

- [Wise dashboard screenshot](https://assets.bitdegree.org/images/best-way-to-send-money-to-china-click-send-money.jpg): open white canvas, restrained navigation, green action emphasis. A published screenshot, not access to the user's Wise account.
- [Things features and interface](https://culturedcode.com/things/features/): focused daily view, simple list hierarchy, secondary detail kept out of the way.
- [Linear's UI redesign](https://linear.app/now/how-we-redesigned-the-linear-ui): visual alignment, reduced noise, controlled typography and neutral surfaces.

## References studied for D09

- [Wise design system summary (Refero)](https://styles.refero.design/style/367c0c6e-73a7-441c-a8ff-91d139ac60dc): forest green carries the surfaces and bright green is kept for actions. D09 keeps that discipline but uses its own palette and fonts.
- [Granola's new look](https://www.granola.ai/blog/a-new-look-for-granola): an AI assistant that feels calm and human and stays out of the way. D09 borrows the attitude (a short first-person note from the assistant), not the visuals.

These are design references; each generated image is an original concept for the candidate product. D04-v2 is the selected visual reference; product naming and implementation are not finalized.
