# Step 7: Telegram Mini App polish, and the main journey end to end

Read `prompts/frontend/00-shared-rules.md` first. Steps 4–6b must be committed.

**Goal**: the same app runs well inside Telegram as a Mini App (signs in with Telegram, feels native: back button, colours, safe areas, links), and one Playwright run proves the main journey works across screens on desktop and phone.

There's no design for this step: the Mini App is the phone layout you already built, inside Telegram's frame.

**No backend changes in this step.** You can't open a real Telegram client from here; the Mini App is tested with a stub of Telegram's script (see §4). Say so in PROGRESS.md, and list the manual check the owner has to do in real Telegram.

---

## 1. How Telegram opens the app

- The bot's menu button (or a `web_app` button) opens the web app URL inside Telegram. Telegram adds its launch data to the URL **hash**: `#tgWebAppData=<url-encoded initData>&tgWebAppVersion=8.0&tgWebAppPlatform=ios|android|tdesktop|…&tgWebAppThemeParams=…`.
- Telegram's script `https://telegram.org/js/telegram-web-app.js` reads that hash and exposes `window.Telegram.WebApp` (`initData`, `ready()`, `expand()`, `BackButton`, `openLink()`, `openTelegramLink()`, `HapticFeedback`, `setHeaderColor()`, `setBackgroundColor()`, `setBottomBarColor()` (8.0+), `disableVerticalSwipes()` (7.7+), `isVersionAtLeast()`, `onEvent()`, and the CSS variables `--tg-safe-area-inset-*` / `--tg-content-safe-area-inset-*` (8.0+)). Check the current reference at https://core.telegram.org/bots/webapps before relying on a method, and always guard with `isVersionAtLeast`.
- The backend signs in a Mini App user with `POST /api/v1/auth/telegram { initData }`: it verifies the HMAC with the bot token and freshness (`auth_date`), creates the account on first use, sets the session cookie, and returns `{ user }`. Errors: `invalid_telegram_data`, `telegram_unavailable`.

## 2. Files

```
frontend/src/
  features/telegram/webApp.ts        types for the parts of Telegram.WebApp we use (no new dependency), isMiniApp(), webApp()
  features/telegram/boot.ts          loadTelegramScript(), bootMiniApp(queryClient): script, sign-in, chrome, events
  features/telegram/useBackButton.ts shows Telegram's BackButton on inner pages
  features/telegram/links.ts         openExternal(url), a capture-phase click handler for links in the Mini App
  features/telegram/haptics.ts       haptic("success" | "error" | "selection"): no-op outside Telegram
  features/telegram/telegram.test.ts
  main.tsx                           await bootMiniApp before rendering (with a timeout)
  styles/index.css                   safe-area variables for the Mini App
  features/layout/TopBar.tsx         tab bar bottom padding uses the Telegram safe area when present
  + small changes listed in §3
e2e/journey.spec.ts                  the main journey (desktop and phone)
e2e/mini-app.spec.ts                 the Mini App boot with a Telegram stub (phone)
```

## 3. What to build

### 3.1 Detect and load (`webApp.ts`, `boot.ts`)

- `isMiniApp()`: true when `location.hash` contains `tgWebAppData=`, **or** when `sessionStorage` has the flag `tg.miniApp` (Telegram keeps the hash only on the first load; set the flag then, through `lib/storage.ts`'s guarded helpers). Pure, tested with a few hashes.
- `loadTelegramScript()`: only when `isMiniApp()`. Inject `<script src="https://telegram.org/js/telegram-web-app.js">` once and resolve on `load`; reject on `error` or after 3 s. **Never load it on the normal website.** Don't add an `integrity` (SRI) hash: Telegram serves this file from an unversioned URL and changes it in place, so a pinned hash would break the Mini App on their next update. The mitigations are: load it only inside Telegram, only from `https://telegram.org`, and allow only that origin in the CSP. Write this reasoning in a short comment above the loader. Update the CSP note in `frontend/README.md` (Deployment notes already mention `https://telegram.org`; make it precise: `script-src 'self' https://telegram.org`).
- `bootMiniApp(queryClient)` (called in `main.tsx` before `createRoot(...).render`, raced against a 4 s timeout so a slow Telegram never blocks the app):
  1. Load the script. Then `WebApp.ready()`, `WebApp.expand()`, `disableVerticalSwipes()` when available (so scrolling doesn't close the app).
  2. Chrome colours: `setHeaderColor("#f1f3ee")`, `setBackgroundColor("#f1f3ee")`, and `setBottomBarColor("#f1f3ee")` when available. D09 stays light in Telegram's dark mode too: a dark D09 theme is a later decision (write it in PROGRESS.md "Needs the owner": "Should the Mini App follow Telegram's dark theme? D09 is light only today.").
  3. Sign in: if `WebApp.initData` isn't empty, `POST /api/v1/auth/telegram { initData }` via `unwrap(api.POST(...))`. On success, if the returned user's id differs from the cached `me`, `queryClient.clear()` first; then `queryClient.setQueryData(sessionKeys.me, user)`. This makes the Telegram account win over an old browser session inside the webview. On failure, do nothing here: the normal sign-in screens appear, and `/login` shows an apricot note in the Mini App: "I couldn’t sign you in through Telegram. Close and open the app again, or log in another way."
  4. Mark `<html data-mini-app>` so CSS can adapt (see 3.3).
- Types in `webApp.ts`: a small hand-written interface for exactly the members you call, and `declare global { interface Window { Telegram?: { WebApp?: TelegramWebApp } } }`. No `any`.

### 3.2 Navigation inside Telegram

- **Landing**: in the Mini App, `/` never shows the marketing page: after boot, the `index` route already redirects signed-in users with `homeFor(me)`; check it does so inside the Mini App, and that `/login` → `homeFor(me)` works right after the Telegram sign-in.
- **BackButton** (`useBackButton`, used once in `AppShell` and in the onboarding layout): show Telegram's BackButton on every page **except** the five tab pages (`/today`, `/jobs`, `/applications`, `/interviews`, `/profile`) and the first onboarding step; on click, `router.history.back()` when there's history in this session, otherwise navigate to the tab the page belongs to (`/jobs/…` → `/jobs`, `/applications/…` → `/applications`, `/interviews/…` → `/interviews`, `/profile/…` and `/settings/…` → `/profile`). Remove the listener on cleanup (`offClick`). Keep the in-page back links; they're harmless and help on the web.
- **External links** (`links.ts`): in the Mini App, a capture-phase `click` listener on `document` catches clicks on `<a>` whose URL is on another origin (or has `target="_blank"`): `t.me/…` → `WebApp.openTelegramLink(url)`, anything else → `WebApp.openLink(url)`; `preventDefault()`. `mailto:` and `tel:` links are left alone. Same-origin links and the router's links are untouched.
- **Files that need the session** (CV PDF, `.ics`, data export): Telegram opens external links in another browser without our cookie, and in-app webviews on Android don't show PDFs. For now, in the Mini App, replace these links' behaviour with a small note: "Downloads open in your browser. Log in there to download." + "Open in browser" (`openLink` to the same page's web URL). Add to PROGRESS.md "Next steps": "Mini App downloads need short-lived signed links from the backend (CV PDF, calendar file, export)." Don't build signed links.
- **Onboarding in the Mini App**: hide the "It’s on your phone?" QR option (the candidate is already on their phone); "Take a photo" stays.
- **Connect Telegram** (Account settings) is hidden in the Mini App: the account is already the Telegram one.
- **Gmail connection** in the Mini App: Google refuses sign-in inside embedded webviews. Before starting it, show: "Google opens in your browser. Come back here when it’s done." and open the consent URL with `openLink`. After it finishes, the browser shows `/settings/connections` there; in the Mini App, refetch `GET /connections` when Telegram fires `activated` (`WebApp.onEvent("activated", …)`, 8.0+) or on `visibilitychange`.

### 3.3 Look and feel inside Telegram

- Safe areas: in `index.css`, define `--safe-bottom: max(env(safe-area-inset-bottom), var(--tg-content-safe-area-inset-bottom, 0px) + var(--tg-safe-area-inset-bottom, 0px))` and `--safe-top` the same way, and use them in the tab bar (`pb-[max(0.75rem,var(--safe-bottom))]`), the sticky step footers and the top bar (`pt-[var(--safe-top)]` only under `[data-mini-app]`). Check that nothing sits under Telegram's own header or the home indicator.
- The top bar in the Mini App: Telegram shows the bot's name above the app, so keep the wordmark but make the top bar compact (`h-14`) under `[data-mini-app]`.
- `html[data-mini-app] body { overscroll-behavior: none; }` so pull-to-refresh doesn't fight Telegram's gestures.
- **Haptics** (`haptic()`): `success` after "Send", "I sent it", "Undo" and saving an answer; `error` when one of those fails; `selection` when the stack moves to the next card. Only these; no haptics on plain taps.

### 3.4 A last pass over every screen (phone, in the browser at 390 × 844 and at 360 px)

Go through Today, Jobs, Job detail, Review and send, Applications, Interviews, Profile and its pages, the two settings pages and the inbox with the keyboard only, and with the network off once (DevTools offline). Fix what's broken: focus visible and in order, nothing hidden under the tab bar or sticky footers, no horizontal scroll, the offline banner shows and screens keep their data, long Russian and Uzbek words wrap (`break-words` / `hyphens-auto` where needed). Keep this pass short: fix, don't redesign.

## 4. Tests

### Unit (`telegram.test.ts`)

`isMiniApp()` with and without `tgWebAppData` in the hash and with the session flag; the BackButton's "parent tab" mapping; `links.ts`'s choice between `openTelegramLink`, `openLink` and "leave alone" for `https://t.me/x`, `https://example.com`, `mailto:`, `/jobs`.

### `e2e/mini-app.spec.ts` (phone project only)

Simulate Telegram without Telegram:
1. Get the bot token from `process.env.TELEGRAM_BOT_TOKEN`; if it's missing, read the `TELEGRAM_BOT_TOKEN=` line from `../backend/.env`. If there's none, `test.skip()` with a clear reason. **Never print or log the token.**
2. Build `initData` exactly as Telegram does: fields `auth_date` (now, in seconds), `query_id` (any string), `user` (JSON: `{ "id": <random 9-digit number>, "first_name": "Aziza", "username": "aziza_e2e", "language_code": "uz" }`). `data_check_string` = the fields as `key=value`, sorted by key, joined with `\n`. `secret = HMAC_SHA256(key = "WebAppData", message = botToken)`; `hash = hex(HMAC_SHA256(key = secret, message = data_check_string))`. `initData` = the URL-encoded fields plus `hash`. Use `node:crypto`. (The backend's check is `verifyMiniAppInitData` in `backend/src/modules/auth/telegram.ts`.)
3. `page.route("https://telegram.org/js/telegram-web-app.js", …)` fulfils a small stub script that defines `window.Telegram.WebApp` with `initData` read from `location.hash`, `version: "8.0"`, `isVersionAtLeast`, no-op `ready`/`expand`/colour setters, and a `BackButton` whose `show`/`hide` set `window.__tgBackVisible` so the test can read it.
4. Go to `/#tgWebAppData=${encodeURIComponent(initData)}&tgWebAppVersion=8.0&tgWebAppPlatform=android`. Expect: the app lands in onboarding (a new account) without showing the landing or log-in page; `GET /api/v1/auth/me` returns the user with `telegram.linked: true`. Finish onboarding through the API (preferences), go to `/jobs` → `__tgBackVisible` is false; open `/settings/account` → it's true, and the "Connect Telegram" row isn't there.
5. `afterEach`: `DELETE /api/v1/auth/me { confirm: "DELETE" }` (a Telegram account has no password).

### `e2e/journey.spec.ts` (desktop **and** phone)

The main journey in one test, with data set up through the API where the step isn't the point (see §7 of the shared rules):
1. Register (API), finish onboarding (API preferences), add a confirmed experience fact and a skill (API), add a vacancy with an email apply address (`POST /vacancies/manual`, 60 s timeout).
2. `/today` renders its heading; go to Jobs (tab bar on phone, top nav on desktop: use the link by its accessible name "Jobs", which works for both).
3. Open the job → "Apply" → wait for "ready to review" (up to 90 s) → open the application.
4. "I sent it" → "Sent" is shown.
5. Applications → the row is under "Waiting for employers" → open → "They invited me to an interview" → "Add the date" → fill the interview form (2 days ahead, 14:00) → Save → "Interview with …" shows.
6. Profile → "What I know about you" shows the experience.
7. Assistant settings → "Pause everything" → the top bar says the assistant is paused → "Resume".
8. The inbox opens (its empty state or items).

Delete the account in `afterEach`. Run: `pnpm e2e e2e/journey.spec.ts` (both projects), `pnpm e2e e2e/mini-app.spec.ts --project=phone`, then the whole suite once: `pnpm e2e`.

## 5. Done when

- [ ] Inside the (stubbed) Mini App: no landing, automatic Telegram sign-in, BackButton on inner pages, light D09 chrome colours, safe areas respected, external links through Telegram, downloads explained honestly, Gmail through the browser.
- [ ] The normal website never loads Telegram's script.
- [ ] The phone pass (keyboard, offline, 360 px, long words) is done.
- [ ] `pnpm check` green, `pnpm format` run, the whole e2e suite passes on desktop and phone (the Mini App spec may skip only when no bot token exists locally, and says so).
- [ ] PROGRESS.md: status "Frontend steps 1–7 done", what exists, what the owner must check in real Telegram (open the bot's menu button on iOS and Android, sign in, back button, safe areas, a Gmail connection from the Mini App), the open items (dark theme decision, signed download links, Safety page L03, pricing, final name, support handle). PLAN.md: update the notes on the design-system item (Telegram theme done: light chrome) and the web/Mini App screens item; tick only what was verified. frontend/README.md: a "Telegram Mini App" section (how it boots, what differs, how to test with the stub).
- [ ] Commit: `Frontend step 7: Telegram Mini App and the main journey end to end`.
