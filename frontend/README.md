# Frontend

Web app and Telegram Mini App for the Candidate Job Assistant. React 19, TypeScript, Vite, TanStack Router and Query, Tailwind CSS v4, Radix primitives. It talks to the backend only over the HTTP API (`/api/v1`).

Candidate First + Next adds optional-CV setup with an account draft, Explore, validated Jobs URL filters/sorts, evidence/readiness explanations, two/three-job comparison, private saved searches, and the deterministic Today plan with budget, timezone, urgent overflow and snooze/dismiss. It retains D09 and all four interface languages. Public capability/privacy text explains Gmail/handoffs and unresolved operator/legal facts; `VITE_SUPPORT_TELEGRAM` has no invented default. Landing counts and example jobs are explicitly illustrative.

API types come from the registered backend schema. To regenerate without PostgreSQL, export it with `backend/src/scripts/export-api.ts`, set `API_SPEC_FILE=../tmp/candidate-first-next/openapi.json` in the frontend shell, then run `pnpm api:generate`. The export starts no workers or migrations. Use the actual generated schema, not hand edits.

The public landing page also offers a real-job showcase immediately below the hero, separate from its labelled illustrative story. It reads up to six recent summaries from `GET /api/v1/public/jobs` without requesting the candidate feed or matching. Cards show the collected title/company, stated salary/tax basis, location and date; provider badges are omitted and missing fields remain explicit. Clicking opens an accessible sign-up/login dialog that remembers the selected job. The prominent **See more jobs** button uses the same dialog with search/save/tracking benefits and returns to Explore after sign-in. Auth choices close the dialog before navigation so Back returns to the usable board. All four languages have concise copy, including the Uzbek heading **Yangi ish qidiryapsizmi?**. The showcase has a six-second request deadline, retry/empty states and no automatic focus refetch. `pnpm exec playwright test --config playwright.landing.config.ts --workers=1` checks all four languages on desktop/phone, dialog focus, both continuation paths and held/error/empty responses using an isolated fake API on port 5177. The owner approved Git delivery after reviewing the local design on 27 October 2026; actual checks and delivery are recorded in `output/landing-live-jobs-verification-2026-10-27.md` at the repository root.

`pnpm exec playwright test e2e/candidate-first-next.spec.ts --workers=1` uses an isolated fake API for four-language desktop/360px phone journeys, a 320px check, expired/unavailable comparison, saved searches and retryable failures. `pnpm exec playwright test e2e/candidate-keyboard.spec.ts --workers=1` covers native keyboard submission, comparison navigation and focus on desktop and phone. They never send applications or call providers.

For the actual API/PostgreSQL journey, start the guarded generated-data harness described in the backend README, then run `pnpm exec playwright test --config playwright.candidate.config.ts --workers=1`. The dedicated config starts Vite on port 5175 with an explicit local proxy; it does not reuse the owner's dev server or production API URL. Eight cases cover four languages on desktop/360px phone with real account/draft/search/comparison/save/preparation/manual-handoff/Today persistence and cleanup. The normal browser configuration skips this dedicated spec unless the harness config is selected. No live sending/AI is involved. See [actual verification](../output/candidate-first-next-verification-2026-10-25.md) and [tracker](../CANDIDATE_FIRST_NEXT_TRACKER.md); real DB acceptance passed, while runtime remains shadow pending review/release. Long sandboxed Windows runs need persistent task-local `TEMP`/`TMP` and browser loopback access.

## Quick start

```bash
cd backend && pnpm dev            # the API on :4000 (see backend/README.md)
cd frontend
pnpm install
pnpm dev                          # http://localhost:5173 — /api is proxied to the backend
```

| Script              | Purpose                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm dev`          | Dev server with the API proxy                                                                 |
| `pnpm check`        | Typecheck, lint and unit tests — run before every commit                                      |
| `pnpm format`       | Format with Prettier (Tailwind classes sorted)                                                |
| `pnpm build`        | Typecheck and production build to `dist/`                                                     |
| `pnpm e2e`          | Playwright end-to-end tests (desktop and phone) against the running backend                   |
| `pnpm api:generate` | Regenerate `src/api/schema.d.ts` from the backend's OpenAPI (`/docs/json`); commit the result |

Settings (all public, bundled into the app) are in `.env.example`: `VITE_API_URL` (empty = same origin), `VITE_APP_NAME` (defaults to `ISH`).

## How it is organized

```
src/
  api/          typed client (openapi-fetch + generated schema), ApiError, shape aliases
  app/          QueryClient (401 → signed out), router
  components/   D09 primitives: Button, Icon, Menu, States (loading/empty/error/offline), Wordmark, DotField
  features/     session (me, sign-out, language sync), assistant (status, pause), layout (shell, top bar, tab bar),
                landing (public home page), auth (sign-in layout, methods, phone and code, return path),
                onboarding (setup steps, CV upload and reading, facts, preferences, level, Gmail return),
                today (headline, shortlist stack, interview/week band),
                jobs (infinite feed, decisions, salary/note formatting, rules, manual entry, application start),
                applications (review, tailored CV, sending and undo, tracker, follow-up, offers),
                interviews (schedule, calendar, brief, practice), profile (facts, CV review, answers, preferences, weekly report, skill gaps),
                settings (channel levels, Autopilot rules and limits, account controls), notifications (bell, inbox, text and links),
                telegram (bounded boot, native back navigation, browser links, safe downloads and haptics)
  i18n/         typed catalogs (en source; uz-Latn, uz-Cyrl, ru), plurals, rich text (<link>…</link>), locale model
  lib/          config, storage guard, announcements, online state, local dates, motion hooks (reduced motion, in view, count up)
  routes/       file-based routes; _app.tsx guards everything behind sign-in (→ /login?next=…),
                _auth.tsx holds sign-up and log in (/signup, /login, /login/telegram, /login/code, /login/help,
                /login/email), auth.callback.tsx (Google return), auth.magic.tsx (one-time link),
                onboarding.tsx holds setup (/onboarding resumes at the account's step)
  styles/       index.css: D09 design tokens
```

## Rules

- **Design**: D09 "Morning stack" (`track_design.md`, `dashboard-concepts/D09-*.png`; tokens in `src/styles/index.css`, summary in `.superdesign/design-system.md`). Lime = the assistant, apricot = time and "needs you", forest = the candidate. No border lines. Tailwind's default palette is removed; only D09 colours exist.
- **Languages**: every string goes through `t()`; keys and `{placeholders}` are checked at compile time against `i18n/messages/en.ts`. Add a key to all four catalogs (tests check keys, placeholders, plural categories, and that Uzbek Cyrillic has no Latin left). The API returns codes; translate them with `tCode(namespace, code)` and choose a fallback when it returns null. The Uzbek script is remembered on the device; the API stores `uz`.
- **Auth and security**: the session is an httpOnly cookie (`credentials: "include"`); the app never sees or stores session tokens. The client adds `X-Requested-With: fetch` to every non-GET request (the API's CSRF check). Browser storage holds the language choice, the per-tab Gmail return path and the Mini App flag; Telegram launch data is never stored. Sign-out clears every cached query.
- **Every screen** renders through `QueryState` (or equivalent) so loading, empty, error and offline states exist. Errors show translated codes, never the API's English message.
- **Accessibility**: real buttons and links, visible focus, a skip link, focus moves to the page after navigation, a polite live region for changes such as pause, accessible names that contain the visible label, 44 px targets where possible, reduced motion respected.
- **Safety controls are not optimistic**: Pause, levels, Autopilot rules, limits, test mode, account disconnections and deletion change on screen only after the API confirms them. Raising a channel to Autopilot and destructive account actions require a dialog.
- **Assistant settings**: each channel keeps its saved choice even when a disconnected mailbox or degraded channel lowers its effective level. Autopilot unlocks after reviewed applications; its rules, daily limit, undo window and repeat-employer interval come from `/assistant`. The Never list comes from profile preferences.
- **Personal details**: Profile and Account share a name/photo editor; the header uses the same avatar. Names save through `/auth/me`. Photos use authenticated `/auth/me/photo` (POST/GET/DELETE), accept JPG/PNG/WEBP up to 5 MB, and never enter application materials. The editor previews the centre crop and keeps failed uploads available to retry. All four catalogs include the controls and feedback.
- **Profile editing and preferences**: work experience includes editable responsibilities/results; languages have add/edit/remove and proficiency controls, including legacy custom levels. About you can add a headline, summary, location, education, certificate, achievement, project or volunteering. Preferences preserve the selected salary period, expose all six periods and the instant-alert match threshold, show unsaved/saved feedback, and allow discarding a draft. Save sits above the phone tabs. Shared navigation connects job preferences, Assistant and Account.
- **CV contacts**: Profile and onboarding share `ContactDetails`: employer email, phone, LinkedIn, GitHub, portfolio and additional labelled links. `PUT /api/v1/profile/contacts` atomically saves the candidate's contact facts without changing login details. Imports preserve PDF annotations and DOCX hyperlink targets. Contact changes apply to the base CV immediately; prepared application snapshots need regeneration. Onboarding blocks advancing while contact edits are unsaved.
- **CV document**: Profile's `/profile/cv` previews confirmed facts through `GET /api/v1/profile/cv-preview` and downloads `/api/v1/profile/cv.pdf`. `CvDocument` also renders the application preview. Its scoped document CSS follows the owner's original PDF: Inter fonts, black text, compact contacts and a single column; D09 remains the interface design. Browser and PDF embed the same Inter family (license in `public/fonts`). Project titles link to exact confirmed destinations and open in a new tab; repositories do not fill the header. Projects, volunteering, education details and skill groups are preserved. The API's single PDF renderer is shared by base downloads, application downloads, Telegram and email. Document headings use the CV's language. Empty sections are omitted and an empty profile prompts the candidate to add confirmed details.
- **CV language**: `CvLanguageControl` lets candidates choose Automatic, English, Russian or Uzbek Latin/Cyrillic before applying and when regenerating. Automatic follows an explicit employer CV-language instruction, then the vacancy language, source CV and account locale. Manual choices override Automatic; regeneration initially keeps the saved application language. The model translates every section, and incomplete output fails visibly. Regenerate existing prepared applications to replace old wording.
- **Account and inbox**: sign-in methods and sessions use `/auth/me`; Gmail sending is a separate connection. Data export is a direct JSON link on the website, with a browser handoff note in the Mini App. The inbox pages with `before`, renders backend snapshot kinds through translated text, and refreshes the unread bell every minute and on focus.
- **Jobs and Today**: share the `feed` cache and `profileKeys.today`. Decisions patch the vacancy detail from the server and invalidate all feed tabs and Today. Adding a vacancy sends one HTTP(S) URL or at least 30 characters of text. Detail routes use the trailing underscore (`jobs_.$vacancyId.tsx`) so the list is not their layout.
- **Applications from jobs**: start through the idempotent application endpoint, never decision `apply`. Repeat-employer and scam refusals each need explicit confirmation; confirmations carry forward if both are required. Poll preparation every 3 seconds for at most 40 attempts, stopping on any final status. Retry resets that budget. Ready applications open the review screen. Preparation does not approve or send.
- **Review and tracker**: Today’s prepared cards open the application review. The message is editable before sending, while the tailored CV is shown read-only. Approval, Undo, manual confirmation, withdrawal and later status changes appear only after the API confirms them. The detail polls while preparing, approved or sending; the tracker polls while any row is in one of those states. Follow-up drafts are created by the backend on first GET, so the app requests them only when the candidate opens that card.
- **Interviews and Profile**: interview creation and status changes wait for the API; calendar files use direct links on the website and a browser handoff note in the Mini App. Preparing again replaces prior practice after confirmation. Profile facts are edited through the shared onboarding components; only confirmed facts are used. Preferences, CV replacement and saved answers share the same API and query cache as onboarding and application review.
- **Vacancy text and codes**: descriptions and source names are content from the API. Match notes, warning signs, exclusion labels, work formats and errors use translated catalogs with calm fallbacks. Salary formatting never assumes a missing currency, period or tax basis. Source links open in a new tab with `noopener noreferrer`.
- **Hiring workspace** (`features/employer`, `routes/employer.tsx` + `routes/employer/`, `routes/employers.tsx`; EMPLOYER_ADMIN_PLAN.md M1): shown only when `/auth/config` says `employerEnabled`; otherwise `/employer/*` and `/employers` redirect home and no link appears. `EmployerShell` mirrors `AppShell` with the same pieces (wordmark, language, account menu, offline banner, live region, Telegram back button, the floating phone tab bar) and has no candidate setup banner. Places: Overview, Vacancies (M3) and Company (Applicants arrive with applications). A company pill shows the name and state (verified lime, being checked apricot, not verified canvas with a "Verify" link, suspended danger); with more than one company it becomes `CompanySwitcher`, whose choice is a company id in `localStorage` (`employer.company`), falling back to the first company. `homeFor` sends `homeWorkspace: "employer"` to `/employer` (or `/employer/start` with no company); the account menu offers "Switch to hiring" / "Hire with {app}" and, inside the workspace, "Switch to job search", each changing `homeWorkspace` only after `PUT /employer/workspace` succeeds. `/employer/join?code=…` joins only on an explicit tap. `/employers` sends "Post a vacancy" through `/signup?next=/employer/start`. Texts are in `i18n/messages/employer.ts`; employer error codes are translated before the shared `errors` catalog. `e2e/employer-workspace.spec.ts` (desktop and phone) needs the backend with `EMPLOYER_SIDE=on`: landing → employers page → sign-up link → create company → edit → invite link → a second account joins as recruiter → switch to job search and back → Russian at the end; it skips itself when the flag is off. M2 adds `VerificationPanel` on the Company page (what verification means and gives, the state with the refusal reason from its code, and the owners' request form for legal name, STIR and proof; recruiters see the state only), a note on the profile form that editing identity fields removes verification, and a banner with the suspension reason on every workspace page. The spec now also asks for verification and checks the "Being checked" state for the owner and the recruiter (360 px on phone).
- **Admin · Employers** (`features/admin/tabs/Employers.tsx`; EMPLOYER_ADMIN_PLAN.md M2): the "Waiting for verification" queue on an apricot panel (legal name, STIR, proof as plain text, a duplicate-STIR warning, Verify, and Refuse with a reason and an internal note), then the directory with search, verification and suspension filters, and a drawer with the profile, team (masked phones), history, verify, unverify, suspend and restore. Decisions go through the shared `ConfirmDialog`, which now accepts fields and an error. Overview's "Needs attention" counts companies waiting. Texts: `i18n/messages/admin-employers.ts` (Cyrillic transliterated like the rest of the admin catalog). `e2e/admin.spec.ts` covers the journey with a stateful fake API on desktop and at 360 px. The inbox renders `employer_company_reviewed` and `admin_review_needed`.
- **Vacancy postings** (`features/employer/PostingEditor.tsx`, `postings.ts`, `posting-form.ts`, `posting-status.ts`, `routes/employer/vacancies/`; EMPLOYER_ADMIN_PLAN.md M3): Vacancies lists the company's postings with their state in a plain sentence. "Post a vacancy" (also on Overview) opens step 1: paste a post (the API fills the form, or keeps the text as the description) or start blank; either creates a draft and opens the editor. The editor groups the fields (role, pay, place, duties, needs, time and contacts) beside the real job-card header as "What candidates will see" and the API's checks. Drafts save themselves 0.8 s after a change ("Saving…" / "Saved"); live, paused and waiting postings have Save and Discard, and a live one says that changes may need a new check. Publish shows step 3: "Live" (lime) or "Being checked" (apricot, with the reason and, for owners of unverified companies, a link to verification). Pause, resume, extend, close (with a reason) and delete a draft are on the same page. Jobs show "Posted by the employer" and the lime "Verified employer" mark (`JobCardHeader`, shared by the job card, the editor preview and admin moderation); the `platform` apply method is never offered as a contact (`contactMethods`). Texts: `i18n/messages/employer-postings.ts`, Cyrillic by hand. The inbox renders `employer_posting_reviewed` and `employer_posting_expiring` and opens the posting. `e2e/employer-posting.spec.ts` runs against the real API (`EMPLOYER_SIDE=on`, `AI_PROVIDER=none`): paste a channel template → form filled by rules → complete → publish → an admin made with `pnpm admin:grant` approves it in Moderation → the employer sees it live → a new candidate opens it with the employer line.
- **Admin · Moderation** (`features/admin/tabs/Moderation.tsx`; M3): the queue of postings waiting, oldest first, each shown as candidates will see it with why it waits, warning signs and the company's state; Approve and Refuse (with a reason code) go through `ConfirmDialog` and send the version that was read. Overview's "Needs attention" counts postings waiting. Texts: `i18n/messages/admin-moderation.ts`.
- **Motion** is calm and optional: CSS animations defined as tokens in `index.css` (`animate-rise`, `animate-pop`, `animate-glow`, `animate-scan`, …), `useInView` for scroll reveals, and all of it off under `prefers-reduced-motion` (hooks return the end state).
- **Onboarding**: unfinished accounts start at `/onboarding` (`homeFor()`); the server moves the step on (CV read → facts, preferences saved → done), so the app reads `me.onboardingStep` rather than keeping its own. "Finish later" is allowed; app pages then show a setup banner. Nothing from the CV is used until "Looks right". Gmail's return always lands on `/settings/connections`, which forwards to the page that started the connection (kept for this tab only).
- **Sign-in**: which methods show comes from `GET /auth/config`. After any sign-in, `useFinishSignIn()` clears the cache and returns to the page that asked (`?next=`, same-app paths only). The phone number waiting for its SMS code is held in memory, never in the URL or storage.

## Deployment notes

- Serve the app and the API on the same site (for example `app.example.uz` and `api.example.uz`, or the API under `/api`), so the session cookie stays first-party in browsers and the Telegram webview. The app's origin must be in the API's `CORS_ORIGINS`.
- Set a Content-Security-Policy at the host (the app needs `script-src 'self' https://telegram.org`, `style-src 'self' 'unsafe-inline'`, `font-src 'self'`, `img-src 'self' blob:` for avatars and local previews, and `connect-src 'self'`; add the API origin to `img-src` and `connect-src` when separate).

## Telegram Mini App

The bot menu or a `web_app` button opens the same HTTPS frontend URL. Telegram supplies `tgWebAppData` in the launch hash. Boot remembers only the `tg.miniApp` per-tab flag through guarded storage and loads `https://telegram.org/js/telegram-web-app.js` once. The normal website never requests this script. No SRI is pinned because Telegram changes its unversioned script; restrict the host CSP to `script-src 'self' https://telegram.org`.

Before React renders, boot calls ready/expand, applies D09 light chrome, disables vertical swipes where supported, and exchanges `initData` at `/api/v1/auth/telegram` for the ordinary httpOnly cookie. A different Telegram user clears the previous account's query cache. Script loading stops after three seconds and the entire boot is bounded at four seconds, including aborting a slow sign-in request. Failures reach normal login with a translated retry note; the Mini App never shows the marketing landing page. Version guards follow the [Telegram reference](https://core.telegram.org/bots/webapps): custom header colours 6.9, background/back/links/haptics 6.1, bottom bar 7.10, vertical swipes 7.7, activation 8.0.

Mini App differences:

- Native BackButton on inner pages, using app history or the owning tab when opened directly. In-page back links remain available.
- Compact light top bar, Telegram and device safe-area padding, and no overscroll gesture. Theme changes keep the chrome light.
- External HTTP(S) links use Telegram's browser opener; `t.me` links open in Telegram. Same-origin navigation, `mailto:` and `tel:` keep their normal behaviour.
- CV PDF, calendar and account-export controls explain that downloads need a browser login, then offer to open the current page without its launch hash. Signed download URLs need a later backend change.
- The onboarding QR shortcut and Account's Telegram connection row are hidden. Photo upload remains available.
- Gmail shows a browser handoff note before consent. Its consent URL opens externally; connections refetch on Telegram activation (8.0+) or page visibility. Real Google consent requires the owner's OAuth setup.
- Haptics follow confirmed Send, I sent it, Undo and answer saves (or failures), plus advancing a card stack.

Run the real-backend checks with the API already on port 4000:

```bash
pnpm e2e e2e/journey.spec.ts
pnpm e2e e2e/mini-app.spec.ts --project=phone
pnpm e2e
```

Playwright runs one worker across desktop and phone. The Mini App spec is phone-only: it reads the bot token from the environment or `backend/.env`, signs fresh launch data with Node HMAC, and intercepts only Telegram's script with an instrumented stub. It skips with an explicit reason only if no local token exists; it never logs the token. Authentication, preferences and cleanup use the real API. The journey includes phone keyboard, offline and overflow checks at 390 × 844 and 360 × 844.

A stub cannot verify Telegram's actual webview. Before release, open the bot's menu on iOS and Android and check sign-in, native back, top/bottom safe areas, links and downloads, and Gmail consent followed by returning to the Mini App. Dark-theme behaviour is an owner decision; D09 is light only today.

## Jobs and Profile refinement — 25 October 2026

Jobs loads its normal feed immediately. Search and three quick toggles stay visible; the detailed, borderless filter form opens on demand. Active filters can be removed individually and retain the existing URL/cache behavior. On narrow screens the status tabs scroll horizontally instead of pushing the jobs down several rows.

Profile gives projects their own section before experience, with descriptions, dates, source labels and exact project/repository links. Its project editor preserves imported metadata and validates link schemes. Personal contacts stay in the secondary column; matching project links are shown with the project while unassigned links remain accessible and editable. The existing CV preview endpoint recovers older confirmed document anchors when needed; this does not crawl project websites or add an AI request.

All calendar display paths use `lib/date-format.ts`. Uzbek month and weekday names are explicit in both scripts, so a WebView with incomplete locale data cannot substitute `M10`. CV preview dates use the same month names as the backend PDF renderer. `e2e/design-refinement.spec.ts` checks the changed workflows with an isolated fake API in English and Uzbek Cyrillic on desktop and phone; it is not a live provider or production test.

## Update the profile from a newer CV — 25 October 2026

Profile's main **Update CV** action and document shortcuts open `/profile/update-cv`; the CV preview offers the same path above the document. The flow reuses the existing validated PDF/DOCX/image upload and pasted-text endpoints. A document ID in the URL resumes processing or review after reload, and a pending import can be reopened from Profile.

The review shows current and proposed entries, including structured dates, descriptions, project URLs and skill categories. New entries and exact existing CV matches are selected; manually entered replacements and ambiguous matches require a deliberate choice. Unchanged entries are grouped, and confirmed details missing from the import remain available. The final action applies selected changes together, refreshes profile/CV/session/discovery queries and keeps existing prepared application snapshots intact. A stale review must be reloaded before applying changes. The comparison/apply steps make no AI calls.

`e2e/cv-update.spec.ts` exercises file validation, multipart upload, processing/reload, before/after review, manual protection, version-conflict recovery, exact project links, persistence and 320/360 px layouts with an isolated fake API in English and Uzbek Cyrillic on desktop and phone. It does not claim a live AI-provider or physical Telegram test.

## Download current CVs — 27 October 2026

Profile now leads with a prominent CV download panel: download the current ATS PDF directly or choose one of the three illustrated designs. The former Documents and settings sidebar list is replaced by **Profile tools** above the detailed profile sections, grouped into Application materials and Preferences/account. Icon cards show applications/CVs, saved answers, job preferences and account settings; counts describe actual applications/answers rather than implying every application already has a CV. The panel uses already-loaded profile data and adds no preview API request.

The CV page puts a sticky download toolbar ahead of the design chooser and preview. Update CV is a secondary header action. `?template=ats|modern|classic` validates and retains the chosen design across reloads, and Profile's design cards open that choice directly. This page no longer makes a redundant full-profile query. Existing PDF generation, privacy, tailoring and Mini App handoff are unchanged. `e2e/cv-downloads.spec.ts` also checks first-screen discovery, all four tools links, grouping before profile facts, deep links/reload and sticky access across desktop/phone English and both Uzbek scripts.

Profile → Your CV offers three accessible design cards: ATS (the existing application default), Modern (left-aligned green accents) and Classic (bundled DejaVu Serif). The selected design updates the preview and authenticated PDF link using the same current confirmed profile. Templates do not change factual content or request AI. The additional fonts load only when used; their license is in `public/fonts/DejaVu-LICENSE.txt`. Existing Mini App browser-handoff behavior remains in place.

Application review shows a calm notice when the confirmed profile has changed and offers **Use latest profile**. Sending and draft downloads wait for refreshed materials; manually edited wording still uses the existing replacement dialog. Profile edits, accepted CV updates, contacts and display-name saves invalidate application queries. The server checks freshness again at approval and after the undo window.

A previously sent application's **An updated CV for this role** card prepares a separate tailored CV from the current profile, reports progress/retry, and offers the same three designs. The original sent CV and evidence remain accessible under the existing history section. Generation is an explicit background action, does not approve or resend, and uses the server's existing fact-checked writer. Polling is active only while preparation is pending, with a 15-minute recovery window for the separate refresh.

Focused browser commands:

```bash
pnpm exec playwright test --config=playwright.cv.config.ts
# With candidate-test-server.ts running on :4012 using its guarded local test DB:
pnpm exec playwright test --config=playwright.cv-real.config.ts
```

The fake API spec covers English/Uzbek Cyrillic desktop and phone, three previews, stale-draft controls, manual-edit confirmation, refresh failure/retry and sent-history preservation. The real API spec checks desktop/phone profile changes, queue preparation, actual PDF downloads and the original sent snapshot. These checks use generated accounts and no live AI or sending provider.

## Immediate language changes — 26 October 2026

Interface catalogs are bundled locally: choosing a language updates the page immediately while the account preference saves in the background. Device choices remain pending until the last ordered write succeeds, so a slow or failed response cannot restore an earlier language. Uzbek script-only changes need no account request. Failed saves retain the device choice for a later choice, sign-in or reload without an automatic retry loop. Late responses update only the matching account's locale and preserve other account edits.

The desktop language trigger uses a non-shrinking, single-line pill with a dropdown arrow and a 44 px target. Phone language choices remain in the account menu. `e2e/language-switcher.spec.ts` holds account-save responses while checking translated Jobs content and unchanged feed requests, and checks all four languages at desktop 1024/1280/1440 px and phone 320/360/390 px. These browser checks use the isolated fake API; production latency is investigated separately.

## Browse while Jobs refreshes — 26 October 2026

Jobs keeps existing cards and URL filters while the backend refreshes matches. A borderless four-language status notice explains background work or a temporary failure, with a retry action. Refresh status uses `/feed/refresh`: pending work polls every three seconds for at most three minutes, then every 30 seconds; ready/failed states use the slower interval. Polling pauses in hidden tabs/offline. Identical revisions do not refetch the feed; a changed match revision invalidates feed/Today/daily-plan queries and announces the update. A retry also refreshes the feed. The window survives filter changes/remounts through the query cache.

`e2e/catalogue-refresh.spec.ts` passed four fake-API cases in English/Uzbek Cyrillic across desktop/phone, including retained cards, unchanged-revision polling, incoming jobs, preserved filters, failure/retry/CSRF headers and 320 px overflow. The real API/PostgreSQL harness also passed all eight four-language desktop/emulated-phone journeys across the full run and targeted rerun. Its budget persistence check now waits for HTTP 200 before reloading, retaining the saved-value assertion. Frontend types/lint, 132 unit tests and the production build passed. These local tests do not establish production latency or physical Telegram behavior. See [the current verification record](../output/nonblocking-feed-verification-2026-10-26.md).
