# Shared rules for every frontend step

Read this file completely before you start any step (04–07). The step file tells you **what** to build; this file tells you **how** to build it so it looks and reads like the code that already exists. Steps 1–3 are done (foundation, landing + sign-in, onboarding). The owner has checked them and wants the rest built to the same standard.

When a step file and this file disagree, the step file wins for that step. When either one disagrees with the code, trust the code: read it before you change anything.

---

## 1. The project in one minute

- **Product**: a job-search assistant for candidates in Uzbekistan. It reads vacancies from Telegram channels and job sites, picks the ones that fit, prepares tailored applications, and sends them **only as far as the candidate allows**. Brand name for now: **"ish"**. Never hard-code it; use `config.appName`.
- **Repo**: `backend/` (Fastify + PostgreSQL, finished for all designed screens) and `frontend/` (React app you are building). They are separate apps and talk **only over HTTP** (`/api/v1`).
- **Read first, in this order**: `CLAUDE.md`, `PROGRESS.md` (sections "What exists (frontend)" and "Next steps"), `FRONTEND_PROMPT.md`, `frontend/README.md`, then the step file.
- **Run it**: `cd backend && pnpm dev` (API on :4000; needs local PostgreSQL, already set up), then `cd frontend && pnpm dev` (http://localhost:5173, proxies `/api`). The frontend dev server may already be running on 5173; don't start a second one. If you start the backend, stop it when you finish.

## 2. Hard rules (never break these)

1. **Frontend only**, except for the backend changes a step file explicitly allows. Never edit backend code for convenience. If the API lacks something a design shows, leave that part out and write it down in PROGRESS.md under "Needs the owner" or "Next steps". **Never fake or hard-code data** to fill a design.
2. **Safety**: nothing is sent to an employer without the candidate's action, unless their assistant level allows it. Anything that sends, schedules, undoes, pauses or changes levels is **never optimistic**: show the new state only after the API confirms it.
3. **Auth**: the session is an httpOnly cookie. Use the existing `api` client (`src/api/client.ts`); it already sends `credentials: "include"` and `X-Requested-With: fetch` on non-GET requests. Never read, store or log tokens. Browser storage holds only the language choice and small per-tab conveniences (`sessionStorage`, guarded by `src/lib/storage.ts`).
4. **Languages**: every visible string goes through `t()`. Four catalogs: `en` (source), `uz-latn` (default), `uz-cyrl`, `ru`. Add every key to **all four**, with real translations (see §6).
5. **API codes are translated in the frontend** (match notes, lock reasons, flags, error codes, notification kinds, review items). Never show a raw code or the API's English `message`.
6. **Design**: D09 "Morning stack" only (§4). Tailwind's default palette is removed; only D09 tokens exist. No border or divider lines, ever.
7. **Git**: stage only files you created or changed for this step (`git add <paths>`). Never use `git add -A` or `git add .`. The working tree has the owner's uncommitted design files (`dashboard-concepts/`, `track_design.md`, `standalone-preview/`); never stage, move or delete them. Commit with the configured git identity. Don't add a Claude co-author trailer.
8. Don't add dependencies unless the step file allows it. Everything needed is installed: React 19, TanStack Router + Query, openapi-fetch, Radix (`radix-ui`), Tailwind v4, `uqr` (QR codes), Vitest, Playwright.

## 3. How the code is organized

```
frontend/src/
  api/          client.ts (api, unwrap), errors.ts (ApiError), schema.d.ts (generated; don't edit), types.ts (shape aliases)
  app/          queryClient.ts, router.ts (StaticDataRouteOption: setupStep)
  components/   Button, buttonStyles (buttonClass), Icon, Menu (Radix dropdown), States (QueryState, Skeleton, EmptyState,
                ErrorState, OfflineState, LoadingState), Wordmark, DotField
  features/     one folder per area: session, assistant, layout, landing, auth, onboarding  → you add: today, jobs,
                applications, interviews, profile, settings, notifications, telegram
  i18n/         catalogs in messages/, t(), tCode(), rich(), plurals
  lib/          config, cn, announce (live region), useOnline, useNow, motion (useReducedMotion, useInView, useCountUp),
                useDocumentTitle, errorMessage, storage
  routes/       file routes. _app.tsx = signed-in shell. _app/<page>.tsx = pages. onboarding/ = setup steps
  styles/       index.css = D09 tokens and animations
```

**Study these files before writing code**: they are the house style.

| Pattern | Look at |
| --- | --- |
| Query module (keys, `queryOptions`, hooks, mutations that patch the cache) | `src/features/onboarding/queries.ts`, `src/features/assistant/queries.ts` |
| Page with loading/empty/error/offline | `src/routes/onboarding/facts.tsx`, `src/routes/onboarding/preferences.tsx` |
| Inline editing, chips, add-chip, toggle-chip, form rows | `src/features/onboarding/FactsParts.tsx`, `src/features/onboarding/parts.tsx` |
| D09 card stack (one thing at a time) | `src/features/onboarding/MatchStack.tsx`, `src/features/landing/JobStack.tsx` |
| Night (dark green) panel with lime accents | `src/routes/onboarding/done.tsx`, `src/features/landing/Closing.tsx` |
| Top bar, tab bar, account menu, status + Pause | `src/features/layout/*`, `src/features/assistant/AssistantStatus.tsx` |
| Pure helpers kept out of components, with unit tests | `src/features/onboarding/facts.ts`, `preferences.ts`, `onboarding.test.ts` |
| E2E against the real backend | `frontend/e2e/onboarding.spec.ts` |

### API calls

```ts
// GET with a path param
unwrap(api.GET("/api/v1/vacancies/{id}", { params: { path: { id } } }))
// GET with query params
unwrap(api.GET("/api/v1/feed", { params: { query: { tab, limit: 20, offset } } }))
// POST with a body
unwrap(api.POST("/api/v1/matches/{id}/decision", { params: { path: { id } }, body: { decision: "save" } }))
```

- Always wrap calls in `unwrap()` inside `queryFn`/`mutationFn`; it throws `ApiError` (with `.code`, `.status`, `.details`).
- Add shape aliases to `src/api/types.ts` with the existing `JsonResponse<path, method>` helper (for example `export type FeedView = JsonResponse<"/api/v1/feed", "get">;`). For a 202-only response write a tiny local helper in that file, don't loosen the types.
- `pnpm api:generate` regenerates `schema.d.ts` from the running backend (`/docs/json`). Run it only after a backend change the step allows, and commit the regenerated file.
- Files the API serves (CV PDF, `.ics`, data export) are plain links: `<a href={`${config.apiUrl}/api/v1/...`}>`. The cookie rides along. Don't fetch them into blobs.

### Queries and mutations

- One `queries.ts` per feature: a `xxxKeys` object, `queryOptions(...)` exports, `useXxx()` hooks, mutations.
- After a mutation, **put the server's response into the cache** (`setQueryData`) when the response contains the new object; otherwise invalidate exactly the keys affected. Also invalidate `profileKeys.today` (`["today"]`, in onboarding/queries.ts) when an action changes what Today shows. Reuse the existing keys; don't create a second key for the same endpoint.
- Default `staleTime` is 30 s (see `app/queryClient.ts`). 4xx errors are not retried. A 401 anywhere signs the user out automatically.
- Polling: use `refetchInterval` as a function of the data (see `useDocument` in onboarding/queries.ts). Stop polling when the state is final. Never poll faster than every 2 s.
- **Lesson from step 3**: a component that copies query data into `useState` must get a `key` that changes when the underlying object changes (for example `key={application.id}`), or it shows stale data after navigation.

### Routes (TanStack Router, file-based)

- Pages live in `src/routes/_app/`. The file name is the path: `_app/jobs.tsx` → `/jobs`.
- **A detail page next to a list page uses the trailing-underscore form so it is not nested**: `_app/jobs_.$vacancyId.tsx` → `/jobs/$vacancyId` (the codebase already does this with `_auth/login_.code.tsx`). Without the underscore, `jobs.tsx` becomes a layout and needs an `<Outlet />`.
- Search params: `validateSearch` returning a typed object (see `routes/_app/settings.connections.tsx` and `routes/onboarding/assistant.tsx`). Redirects in `beforeLoad` via `throw redirect({ to, search })`.
- The route tree (`routeTree.gen.ts`) regenerates when the dev server is running. If `pnpm typecheck` says a new route path doesn't exist, run `pnpm exec vite build` once to regenerate it.
- Each page calls `useDocumentTitle(title)`.
- `AppShell` already moves focus to `<main>` after navigation, shows the offline banner, the setup banner and the live region. Pages render only their content.

## 4. Design system: D09 "Morning stack"

Open the design PNGs in `dashboard-concepts/` (2880×1800, drawn at 1440 px wide) before building a screen. **They are approximate**: keep their structure, hierarchy, feel, colours and type; don't copy pixel sizes or sample text. Sample names (Aziza, Meridian, 14–18M UZS) are illustrative; all real content comes from the API.

**Colour means something. Use it only for that meaning.**

| Token (Tailwind class) | Meaning | Typical use |
| --- | --- | --- |
| `bg-canvas` #F1F3EE | page | body background |
| `bg-surface` white | content | cards, chips on canvas |
| `text-ink` / `bg-ink` #0F2519 (forest) | the candidate | primary buttons (`buttonClass()` primary), headings, active tab pill |
| `text-ink-2`, `text-ink-3`, `text-ink-4` | secondary text | leads, meta lines, placeholders (ink-4 is decorative only, not for text people must read) |
| `bg-lime`, `bg-lime-soft`, `text-lime-deep`, `text-lime-ink` | **the assistant** | its status, its checks (lime check dots), what it prepared, its suggestions |
| `bg-apricot`, `bg-apricot-soft`, `text-apricot-ink`, `text-apricot-deep` | **time and "needs you"** | times, deadlines, gaps, questions only the candidate can answer, warnings that aren't errors |
| `bg-night` (= ink), `bg-night-card`, `bg-night-raised`, `text-on-night[-2/-3]` | dark "horizon" surfaces | interview band, the assistant's read of a job, summary bands; add class `on-night` to the container so focus rings turn lime |
| `text-danger`, `bg-danger-soft` | real errors and scams only | "Looked like a scam", failed sending |

**Type**: `font-display` (Unbounded) for page titles and big numbers only; everything else is Onest (`font-sans`, the default). Page title: `font-display font-medium text-display-md lg:text-display-lg` (Today's hero may use `lg:text-display-xl`). Section label (like "Ready for your review", "Needs you"): `text-[0.9375rem] font-semibold text-ink-3`. Body: `text-base`/`text-[0.9375rem]`, leads `text-lg leading-relaxed text-ink-2`. Numbers use `tabular-nums`.

**Shape**: cards `rounded-card bg-surface p-6 sm:p-8` (big) or `rounded-panel` (smaller); company/icon tiles `rounded-tile`; the night band `rounded-horizon`; buttons and chips are pills (`rounded-full`). Shadows: `shadow-card` only on the front card of a stack or a floating card; `shadow-soft` sparingly; lists of cards on canvas need **no** shadow.

**Grouping without lines**: space (`gap-3` between cards in a list, `mt-10`/`mt-14` between sections), surfaces (white on canvas), and radius. Never `border`, `divide-*`, `<hr>`, or outline boxes. The Menu uses `MenuGap` (space) instead of separators.

**Buttons**: `<Button variant size>` or `buttonClass({ variant, size })` on a `<Link>`/`<a>`. Variants: `primary` (ink: the candidate's main action), `secondary` (white), `quiet` (text-weight, for "Skip"), `lime` (the main action on a night surface), `night` (secondary on night). One primary action per card. Icon-only buttons (save, skip) are `size-11 rounded-full bg-canvas` (on white) with an `aria-label`.

**Status dots** (as in the designs): lime-deep = good/done, apricot = needs you, ink-4 = waiting/neutral, hollow apricot ring = not confirmed. Always pair a dot with words; colour alone never carries meaning.

**Company tile**: the first letter of the company in a `size-11 rounded-tile bg-canvas font-display font-semibold` square (see MatchStack). The designs show coloured logos; we don't have logos, and there are no other colours. Extract this into `src/components/CompanyTile.tsx` the first time you need it and reuse it.

**Card stack** (one decision at a time): the front card is white with `shadow-card`; the next two peek out above it, the second as `bg-lime` and the third as `bg-night-card text-lime`, each slightly scaled and rotated, with a one-line label (see MatchStack and the Today and Interviews designs). Use it only where the candidate handles items **one at a time** (prepared applications on Today, practice questions). Lists use cards.

**Screens without a design**: extend the closest designed screen. Same page title style, same section labels, white cards on canvas, same buttons. When unsure, choose less: fewer elements, more space.

**Phones** (390 px) come first. Every screen must work at 360 px with no horizontal scroll. The tab bar is fixed at the bottom on phones (pages already get `pb-32`). Two-column desktop layouts become one column below `lg`; the right column (rules, "my read", "before I send") moves **below** the main content unless the step file says otherwise. Sticky bottom actions on phones: copy `StepFooter` from `OnboardingLayout.tsx`.

**Motion** is calm and optional: `animate-rise`, `animate-pop`, `animate-fade-in`, `animate-glow` from `index.css`; `useCountUp` for numbers; everything is off under reduced motion (already handled globally and by the hooks). No new keyframes unless needed; if you add one, define it in `@theme` in `index.css` like the others.

## 5. States, accessibility, and the voice

**Every data view renders through `QueryState`** (`components/States.tsx`): it handles loading (pass a `loading` skeleton shaped like the page), error (translated, with retry), offline (with retry), and empty (`isEmpty` + `empty`). Write a real empty state for each list: say what the assistant is doing and what the candidate can do, not "No data".

**Mutation errors** show next to the control that failed, via `errorMessage(i18n, error)` (never `error.message`). Specific codes the step lists get their own sentence in the `errors` namespace. Messages in `errors.*` must have **no `{placeholders}`**: `errorMessage` passes no params, and a missing param shows up literally.

**Accessibility** (the lint config enforces part of it):
- Real `<button>` and `<a>`/`<Link>`. No click handlers on `div`/`li`/`label` (jsx-a11y fails the lint). A whole-card link: put the `<Link>` on the title and stretch it with `after:absolute after:inset-0` on a `relative` card; keep other buttons in the card above it (`relative z-10`).
- No `autoFocus` (lint error). Focus a field in a `useEffect` with a ref (see `AddChip` in onboarding/parts.tsx).
- Radio-like choices: native `<input type="radio">` inside labels (see `routes/onboarding/assistant.tsx`), or Radix. Toggles: `aria-pressed` buttons (see `ToggleChip`). Tabs that change the list: links with search params and `aria-current="page"`, not ARIA tabs.
- Accessible names contain the visible label. Icon-only buttons get `aria-label` with the job name ("Save Product Designer at Meridian").
- Announce changes that happen without navigation with `announce(t("…"))` (saved, skipped, sent, undone).
- 44 px minimum targets (`min-h-11`, `size-11`). Text scales (use rem, not px, for font sizes). Contrast: ink-3 on canvas/white is the lowest you may use for text.
- Dialogs (confirm delete, confirm autopilot, skip reason): Radix Dialog / AlertDialog from `radix-ui`, styled like `MenuContent` (white, `rounded-card`, `shadow-menu`, no borders), with a title and focus return.

**Voice** (English source; the other languages follow the same tone):
- The assistant speaks in the first person, to "you": "I read 1,284 new vacancies overnight." "Nothing goes out until you approve it."
- Short, plain, calm. No exclamation marks (except greetings), no jargon, no "AI", no "successfully".
- Say what happens next and who does it. "I'll send it at 10:42. You can undo until then."
- Be honest about uncertainty: "I'm not sure it was sent. Please check." Unknown means unknown ("Salary not stated"), never a guess.
- Buttons are verbs: "Review", "Send to Meridian", "I sent it", "Undo", "Try again".
- Use typographic apostrophes and quotes in English (’ “ ”), en dash for ranges (14–18), and a non-breaking space where the catalogs already do.

## 6. Languages (i18n)

- Catalogs: `src/i18n/messages/en.ts` (source; its shape types the others), `uz-latn.ts`, `uz-cyrl.ts`, `ru.ts`. One top-level namespace per feature (`today`, `jobs`, `applications`, `interviews`, `profile`, `settings`, `notifications`, …). Shared code texts get their own namespaces (see step 4: `notes`, `flags`, `channels`, `money`).
- `t("ns.key", { param })`: keys and `{placeholders}` are type-checked against `en.ts`. Template-literal keys over a union work (`t(\`jobs.tabs.${tab}\`)`), but if any member has placeholders you must pass them.
- **Plurals** are objects: `{ one: "…", other: "…" }` in en and uz; Russian needs `{ one, few, many, other }`. The value must include `{count}` where the number shows, and you pass `{ count }`. The tests check plural categories per language.
- **Never use a key named `other`** unless the object is a plural: the catalog treats any object with an `other` string as a plural form (step 3 had to rename a key to `misc`).
- Rich text: `rich(t("…"), { b: (s) => <strong>{s}</strong>, link: (s) => <Link …>{s}</Link> })` with `<b>…</b>` / `<link>…</link>` tags in the message. Tags don't nest.
- `tCode("namespace", code, params)` returns `string | null` for API codes. **Always provide a fallback** when it returns null (a general sentence, never the raw code). Codes must match `^[\w-]+$`.
- Numbers: `i18n.formatNumber(n)` or pass numbers as params (formatted per locale: "1 284" in uz/ru, "1,284" in en). Dates and times: `Intl.DateTimeFormat(localeInfo[i18n.locale].tag, …)` (`localeInfo` from `@/i18n`). Put shared formatters in `src/lib/dates.ts` (step 4 creates it).
- **Uzbek Latin**: o‘ and g‘ use U+2018 (‘); the tutuq belgisi uses U+2019 (’), as stated at the top of `uz-latn.ts`. Use the polite "siz". Natural Uzbek, not word-for-word English.
- **Uzbek Cyrillic**: a real transliteration of your uz-Latn text (ў, қ, ғ, ҳ). The test fails if Latin letters remain, except names listed in `latinNames` in `src/i18n/i18n.test.ts` (brand and file names such as Gmail, HH.uz, PDF). Add a name there only when it must stay Latin.
- **Russian**: natural Russian, "вы" lowercase, correct plural forms.
- Existing terms to stay consistent with (read the catalogs): Today = Bugun / Бугун / Сегодня, Jobs = Ishlar / Ишлар / Вакансии, Applications = Arizalar / Аризалар / Отклики, Interviews = Suhbatlar / Суҳбатлар / Интервью, Profile = Profil / Профил / Профиль. Levels: Suggest / Prepare / Send on approval / Autopilot: reuse the wording already in the `onboarding.level` and `assistant.detail` keys.

## 7. Quality gates, verification, commit

Before each commit, from `frontend/`:

1. `pnpm check` (typecheck, lint, unit tests) must pass. Fix the cause; don't disable rules. Don't add `eslint-disable` comments except the existing patterns.
2. `pnpm format` (Prettier with Tailwind class sorting).
3. The step's e2e spec passes against the running backend: `pnpm e2e e2e/<spec>.ts --project=desktop` (the phone project only if the step says so).
4. If you changed the backend (only where allowed): `cd backend && pnpm check && pnpm format`, plus a test for the change.

**Verification budget** (the owner pays for tokens): one e2e spec per step, and at most one screenshot per new screen at 1440×900 and one at 390×844, English only. Don't screenshot each language: the i18n tests cover keys, placeholders, plurals and Cyrillic. Compare the screenshots with the design once, fix what's clearly off, move on.

**Unit tests**: every pure helper you write (formatting, grouping, mapping codes, choosing actions from status) goes in a `.ts` file with tests in `src/features/<area>/<area>.test.ts`. Components don't need unit tests.

**E2E pattern** (see `e2e/onboarding.spec.ts`): register a fresh user through the API in `beforeEach` (unique email), set up data through the API (it's faster and deterministic), do the few important clicks in the UI, assert with role-based locators (`getByRole`, `getByLabel`), delete the account in `afterEach` (`DELETE /api/v1/auth/me` with `{ confirm: "DELETE", password }`). Every API call from the test sends `X-Requested-With: fetch` for non-GET. How to get a finished onboarding and a job to work with, without AI:

```ts
// Finish onboarding (PUT preferences moves onboardingStep to "done"; the body must be complete)
await page.request.put("/api/v1/profile/preferences", { headers: csrf, data: {
  targetRoles: ["Product designer"], salaryMin: null, salaryCurrency: "UZS", salaryPeriod: "month",
  locations: ["Tashkent"], workFormats: [], schedules: [], dealBreakers: [], blockedCompanies: [],
  alertMinScore: 60, instantAlerts: true, digestHour: 9 } });
// A job the assistant "found": paste a vacancy text; returns { vacancyId, matchId }
const job = await (await page.request.post("/api/v1/vacancies/manual", { headers: csrf, data: { text: VACANCY_TEXT } })).json();
```

Use a realistic vacancy text (title, company, city, salary, requirements, and an apply email such as `hr@example.uz`). Reading it may call the AI provider configured in `backend/.env` (Gemini Flash) and take several seconds; give that call a timeout of 60 s.

**After the step works**:
- Update `PROGRESS.md`: the date line and "Status at a glance", a row in "What exists (frontend)", "Next steps" (move to the next step; list anything you left out and why), and a short entry at the top of "Log". Match the existing style: plain sentences, no marketing.
- Update `PLAN.md`: edit the italic note on the matching checklist items (for example "*(Backend done and tested 28 Sep 2026; web screens built <date>)*"). **Tick a checkbox only if the whole item is done and verified**; most items also need Telegram or real-user checks, so usually you only update the note.
- Update `frontend/README.md` ("How it is organized" and "Rules") when you add a feature folder or a rule others must follow.
- Commit: `git add <your paths>` then `git commit -m "Frontend step N: <what, in plain words>"` with a short body listing the screens and anything left out.

## 8. When you're unsure

- The API is the truth for data and behaviour. Find the route in `backend/src/modules/<area>/routes.ts`; the OpenAPI description (in `schema.d.ts` comments) explains intent.
- The design is the truth for structure and feel, **only where the API supports it**.
- If something needs a product decision (prices, legal texts, a new channel), don't decide it. Leave it out and add a line to PROGRESS.md "Needs the owner".
- Prefer fewer, well-finished pieces over many half-finished ones. A screen with correct states in four languages beats two screens without.
