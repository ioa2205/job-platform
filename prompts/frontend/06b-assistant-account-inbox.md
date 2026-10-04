# Step 6b: Assistant settings, Account settings, notification inbox

Read `prompts/frontend/00-shared-rules.md` first. Steps 4, 5 and 6a must be committed.

**Goal**: the candidate controls how much the assistant does on each channel (levels, Autopilot and its rules, limits, test mode, pause), manages their account (sign-in methods, where they're signed in, connections, messages, their data), and reads what the assistant told them (the inbox).

These screens change **what can be sent in the candidate's name**. Every change is saved only after the candidate chooses it, shown only after the API confirms it, and explained in plain words. Raising a level, turning Autopilot on, disconnecting, and deleting all need a clear confirmation.

**Designs**: `dashboard-concepts/D09-P07-v1-assistant-settings.png`, `D09-S01-v1-account-settings.png`. No design for the inbox: extend the Applications list style.

**No backend changes in this step.**

---

## 1. Files

```
frontend/src/
  api/types.ts                                 + AssistantChannel, Session, NotificationItem, NotificationsView aliases
  features/assistant/queries.ts                + useSaveAssistant (PUT /assistant)
  features/settings/levels.ts                  pure: levelOptions(channel, view) → per level: state (chosen | allowed | locked-by-channel |
                                                 locked-autopilot) + reason code
  features/settings/settings.test.ts
  features/settings/ChannelLevels.tsx          the channel × level matrix (lg) / cards (phones)
  features/settings/AutopilotBand.tsx          the night band: Autopilot unlock or rules, limits, never contact, test mode
  features/settings/account/*.tsx              sign-in methods, sessions, messages, connections, your data
  features/notifications/queries.ts            list (infinite by `before`), unread count, mark read
  features/notifications/notifications.ts      pure: notificationText(item, i18n), notificationTarget(item), dayGroups(items, now)
  features/notifications/notifications.test.ts
  features/notifications/Bell.tsx             top-bar button with the unread count
  features/layout/TopBar.tsx                   + Bell; AccountMenu gets the settings links
  routes/_app/settings.assistant.tsx           new: /settings/assistant
  routes/_app/settings.account.tsx             new: /settings/account
  routes/_app/settings.connections.tsx         keep the forwarding; otherwise redirect to /settings/account (see §4)
  routes/_app/notifications.tsx                new: /notifications
  routes/auth.callback.tsx                     intent=link → /settings/account (see §4)
  i18n/messages/*.ts                           namespaces: settings (extend), notifications (+ errors)
e2e/settings.spec.ts
```

Also replace the "Change it in assistant settings" sentences you left without a link in step 5 (`applications.lock.level`) with a link to `/settings/assistant`.

## 2. API

| Call | Notes |
| --- | --- |
| `GET /assistant` | `{ paused, testMode, channels[{ channel, chosen, max, effective, lock }], autopilot { unlocked, reviewed, required, rules { minScore, salaryMin, allowUnknownSalary } }, limits { dailyLimit, usedToday, undoMinutes, repeatEmployerDays } }`. Levels: 0 Suggest, 1 Prepare, 2 Send on approval, 3 Autopilot. Channels, in this order: `email`, `hh`, `telegram`, `form`, `url`, `phone` |
| `PUT /assistant` | any of `{ levels: { [channel]: 0–3 }, autopilot { minScore 50–100, salaryMin ≥ 0 \| null, allowUnknownSalary }, dailyLimit 1–50, undoMinutes 1–60, testMode, repeatEmployerDays 14–365 }` → the new view. 409 `level_not_available` (above the channel's max), `autopilot_locked` |
| `POST /assistant/pause { paused }` | already wrapped: `useSetPaused()` |
| `GET /auth/me` | `user { email, phone, displayName, locale, telegram { linked, username }, google { linked }, hasPassword, createdAt }` |
| `GET /auth/config` | `{ botUsername, telegramEnabled, googleEnabled, phoneEnabled, aiEnabled }`: show only methods that are on |
| `POST /auth/me/telegram-link` | `{ url, expiresInMinutes }`: open `url` (the bot links this account); then poll `GET /auth/me` every 3 s (max 2 minutes) until `telegram.linked` |
| `POST /auth/me/phone/start { phone }` → 202 `{ resendAfterSeconds, expiresInSeconds }`; `POST /auth/me/phone/verify { phone, code }` → `{ user }`; `DELETE /auth/me/phone` | add or change the phone. Errors as in sign-in: `invalid_phone`, `too_soon`, `too_many_codes`, `invalid_code`, `too_many_attempts`, `phone_in_use`, `sms_unavailable`; `last_method` on delete |
| `GET /auth/google/start?intent=link` | navigate (a link, not fetch) to add Google; returns to `/auth/callback?provider=google&status=ok\|error&intent=link` |
| `DELETE /auth/me/google` | unlink; `last_method` |
| `POST /auth/me/password { current?, next }` | set or change the password; `invalid_credentials` (wrong current), `weak_password` |
| `GET /auth/me/sessions` | `items[{ id, method, device, createdAt, lastUsedAt, current }]`; `DELETE /auth/me/sessions/{id}`; `POST /auth/me/sessions/revoke-others` → `{ revoked }` |
| `GET /auth/me/export` | a JSON download: a plain link |
| `DELETE /auth/me { confirm: "DELETE", password? }` | deletes everything. `password` is required when `hasPassword` |
| `GET /connections` / `POST /connections/google/start` / `DELETE /connections/{provider}` | Gmail for sending: `items[{ provider, email, status: active \| needs_reconnect, connectedAt, lastUsedAt }]`, `available { google, microsoft }` |
| `PUT /profile/preferences` | the full preferences object (spread the current one); for the morning time and alerts |
| `GET /notifications?limit=20&before=<createdAt>` | `{ items[{ id, kind, data, deliveredVia[], readAt, createdAt }], unread }`, newest first |
| `POST /notifications/read` | `{ ids: [...] }` or `{ all: true }` → `{ marked }` |

**Codes to translate**
- `settings.level.<0-3>` name + description, as in the design: Suggest "I find and explain jobs", Prepare "I write it, you send it", Send on approval "I send after you tap Send", Autopilot "I send within your rules". Reuse the existing `onboarding.level.*` wording where it's the same.
- `settings.channel.<channel>` name + one line: email "Email", hh "HH.uz", telegram "Telegram recruiters" / "I open the chat, you press send", form "Forms" / "You fill them in", url "Company websites", phone "Phone calls" / "You call, I prepare what to say".
- `settings.lock.<code>` (short, next to a locked level): `account_safety` "Keeps your account safe", `awaiting_hh_approval` "Waiting for HH.uz approval", `coming_later` "Coming later", `needs_you` "Needs you to call", `connect_mailbox` "Connect Gmail first", `channel_degraded` "Not working reliably right now". Fallback "Not available".
- `settings.sessionMethod.<method>`: password "Email and password", registration "Email and password", telegram_mini_app "Telegram app", telegram_widget "Telegram", telegram_link "Telegram link", telegram_confirm "Confirmed in Telegram", phone "Phone number", google "Google".
- `notifications.kind.<kind>` (take the meaning from `backend/src/i18n.ts`: `new_match`, `digest_title`, `scheduled_note`, `sent_note`, `failed_note`, `needs_you_note`, `degraded_note`, `mailbox_note`, `followup_note`, `interview_note_day`, `interview_note_soon`, `weekly_note`). Kinds and their `data` (from `backend/src/modules/notifications/types.ts`):
  - `match { matchId, score, vacancyId, title, company }`: "New job that fits: {title} at {company}"
  - `digest { matchIds[], sentApplicationIds[] }`: "{count} jobs for you today" (count = `matchIds.length`); add "{sent} sent in the last day" when `sentApplicationIds` isn't empty
  - `application_scheduled { applicationId, sendAt, origin, vacancyId, title, company }`: origin candidate: "I’ll send your application for {title} at {time}." autopilot: "Autopilot: I’ll send an application for {title} at {time}. You can undo it."
  - `application_sent { applicationId, test, … }`: "Sent: {title}." / test: "Test mode: {title} recorded, not sent."
  - `application_failed { applicationId, code, … }`: "I couldn’t send your application for {title}." + `applications.failure.<code>`
  - `application_needs_you { applicationId, reasons[], … }`: "Your application for {title} needs you:" + the reasons (`applications.needs.*`) joined
  - `channel_degraded { channel }`: "Sending by {channel} isn’t working reliably. I’ve switched it to Prepare."
  - `mailbox_disconnected { provider }`: "Your Gmail connection stopped working. Reconnect it to keep sending."
  - `follow_up_due { applicationId, days, … }`: "No reply about {title} for {days} days."
  - `interview_reminder { interviewId, startsAt, when: day_before \| soon, title, company }`: "Interview tomorrow at {time}: {title}" / "Interview at {time}: {title}"
  - `weekly_report { matched, applied, responses, interviews }`: "Your week: {matched} matches, {applied} applications, {responses} replies, {interviews} interviews."
  - Unknown kind: "Something new from me" (fallback; never the raw kind).
- `errors.<code>`: `level_not_available` "That level isn’t available for this channel yet.", `autopilot_locked` "Autopilot unlocks after you review a few applications yourself." (no placeholders in `errors.*`: `errorMessage()` passes no params, and a missing param would show as "{required}"), `last_method` "This is your only way to log in. Add another one first.", `weak_password` "Choose a stronger password: at least 10 characters, not a common one, and not your email name." (the rule is `validatePassword` in `backend/src/modules/auth/service.ts`). Show the same rule as a hint under the new-password field.

## 3. Assistant settings (`/settings/assistant`, design P07)

**Header**: title "How much I do on my own", lead "Pick a level for each channel. Anything sensitive, like a salary outside your range, ID numbers or payments, always comes to you first." On the right (under it on phones): **"Pause everything"** (primary, `xl`, with a pause icon in lime) → `useSetPaused(true)`; when paused, an apricot-soft panel "I’m paused. Nothing is prepared or sent." + **"Resume"**. Under the button, with the bot known: "Or send /pause to @{bot}". Test mode on: an apricot-soft line "Test mode is on: I record applications but don’t send them." with a link to the switch below.

**ChannelLevels**, lg (design): a header row with the channel column label "Channel" and the four levels (name + description, centred). One white row card per channel (`rounded-card`, `px-6 py-4`, gap-3 between rows):
- Left: icon tile (`mail`, `briefcase`, `telegram`, `form`, a link/globe icon, `phone`), the channel name and one line: email: "Gmail connected" (lime dot) or "Connect Gmail to let me send" (an apricot link that starts the Gmail connection, as in step 5); the other channels: their `settings.channel.*` line.
- Right: the level control, a `fieldset` with `legend` = channel name (visually hidden) and **four native radio inputs** (visually hidden) with styled labels across a track. The track (`bg-lime-soft rounded-full h-12`) is filled up to the chosen level; the chosen level is an ink pill with its name (`bg-ink text-white`); lower levels are small lime-deep dots; allowed higher levels are `bg-ink/20` dots; locked levels show a lock icon + the short reason (`settings.lock.<lock>`) in `text-ink-3` and their radio is `disabled` with `aria-describedby` pointing at the reason. Autopilot while locked: "After {required} reviews" for email; a plain lock for others.
- Use `levelOptions(channel, view)` (tested): a level is **allowed** if `level <= max` and (level < 3 or `autopilot.unlocked`); otherwise locked, with the reason `lock` (channel) or `"autopilot"`.
- The checked radio is always `chosen`, even when that level is currently locked. This is normal: new accounts start at `chosen: 2` on Email while Gmail isn't connected (`max: 1`, lock `connect_mailbox`). Then the checked radio is also disabled and shows its lock reason. When `effective < chosen`, add a line under the row: "Running at {effective level} for now: {reason}." (for Email without Gmail: "Running at Prepare for now: connect Gmail first.").

Phones: each channel is a white card with its name and line, then the four levels as a vertical list of radio rows (name, description, lock reason when locked, a check circle on the chosen one).

**Changing a level**: on radio change → if the new level is **3 (Autopilot)**: AlertDialog first: "Turn on Autopilot for {channel}?" + "I’ll send applications on my own when a job fits your rules: a match of at least {minScore}, pay of at least {salary} (or {unknown rule}), never to companies on your “Never” list, and at most {dailyLimit} a day. Each one waits {undoMinutes} minutes so you can undo it." [Turn on Autopilot] [Cancel]. If the new level is 2 on a channel that was lower: no dialog (the candidate still taps Send each time). Then `PUT /assistant { levels: { [channel]: level } }`: disable that fieldset while saving (`aria-busy`), keep showing the **old** level until the response arrives, then show the server's `chosen`. Announce "Email: Send on approval." Errors show under the row.

**AutopilotBand** (night band like Today's, three columns on lg, stacked on phones):
1. **Autopilot**: locked: "Unlocks after you review {required} applications", dots (`reviewed` lime of `required`) and "{reviewed} of {required} reviewed". Unlocked: "Your rules" with, on night inputs: minimum match (select 50–100 in steps of 5: "At least {n}"), lowest pay (the salary input style from onboarding, in the preferences' currency and period, with "Same as my search ({amount})" when `salaryMin` is null), a toggle "Send even when the salary isn’t stated" (`allowUnknownSalary`), and "Save rules" (lime).
2. **Limits**: "Daily limit": `{dailyLimit}` in `font-display text-[3rem]` + "applications a day", "{usedToday} sent today", and a lime "Change" link that turns it into a number input (1–50) with Save. "Undo window": "{undoMinutes} minutes" + Change (1–60). "Don’t apply to the same company twice within": "{repeatEmployerDays} days" + Change (14–365).
3. **Never contact**: the `blockedCompanies` from preferences as lines, plus "Anyone who asks you to pay" (always true: the scam rules), and a lime link "Edit" → `/profile/preferences`.
4. Under the band, a white card: **Test mode** switch (a real `role="switch"` button with `aria-checked`): "Test mode: I prepare and record applications but don’t send anything." Not optimistic.

**Leave out**: LinkedIn (not a channel in the API), "Account connected" for HH.uz (there's no HH.uz account connection).

## 4. Account settings (`/settings/account`, design S01)

**Header**: title "Account", lead "{name} · with {app} since {date}" (`createdAt`, day and month; with the year if it's not this year).

Two columns of sections on lg (`grid lg:grid-cols-2 gap-x-8 gap-y-12`); each section = a label (section-label style) and one white card with rows (`py-4` rows, no dividers: space only). Row = title (semibold) + one line (`text-ink-3`) + an action on the right (quiet text button, or `text-apricot-deep` for destructive ones).

**How you log in**
- Telegram (when `telegramEnabled`): linked → "Telegram · @{username}" / "Connected. Your shortlist arrives here." (lime dot). Not linked → "Telegram" / "Get your shortlist and approve applications in Telegram." + "Connect" → `POST /auth/me/telegram-link` → open `url` in a new tab (in the Telegram Mini App: `openTelegramLink`, step 7) → show "Waiting for Telegram…" and poll `me` until linked, then announce "Telegram connected." (Unlinking Telegram isn't in the API: no action for linked.)
- Phone (when `phoneEnabled` or the account has one): "Phone · {formatted}" / "Verified. Use it if you can’t reach Telegram." + "Change" and "Remove" (confirm; `last_method`). Adding or changing: an inline flow: number field (reuse `PhoneForm`'s look and `features/auth/phone.ts` helpers) → `POST /auth/me/phone/start` → `CodeInput` (from `features/auth/parts.tsx`) with the resend timer → `POST /auth/me/phone/verify` → update `me` from the response.
- Google (when `googleEnabled` or linked): linked → "Google" / "You can log in with Google." + "Unlink" (`last_method`). Not linked → "Link Google" as a link to `${config.apiUrl}/api/v1/auth/google/start?intent=link` (see `googleStartUrl` in `features/auth/queries.ts`).
- Email and password (when `email`): "Email · {email}" + `hasPassword` ? "Change password" : "Set a password" → an inline form: current password (only when `hasPassword`) and new password (`autocomplete="new-password"`), Save → `POST /auth/me/password` → "Password saved."

**Where you’re logged in** (below "How you log in"): the sessions: method name, device (`device` or "Unknown device"), "Active {ago}" (`lastUsedAt`); the current one says "This device" and has no action; others have "Log out" (DELETE). At the end, when there are others: "Log out everywhere else" → `POST revoke-others` → "Logged out on {count} devices."

**Messages**
- "Language · {name}" / "Applications still follow each vacancy’s language." + "Change" (a Menu with the four languages, using `useChangeLocale` from `features/session/locale.ts`, like `LanguageMenu`).
- "Morning shortlist · {HH:00}" or "Morning shortlist · Off" / telegram linked ? "In Telegram. Strong matches can come sooner." : "Connect Telegram to get it." + "Change" → `MorningTime` (moved in 6a).
- "Strong matches right away" switch (`instantAlerts`) → `PUT /profile/preferences` with the full current preferences and the change.

**Connected accounts**
- Gmail: connected → "Gmail · {email}" / "Sends your email applications after you approve." + "Disconnect" (AlertDialog: "Disconnect Gmail? I won’t be able to send emails for you. Applications you approved and that haven’t been sent will wait for you." → `DELETE /connections/google`). `needs_reconnect` → an apricot line "The connection stopped working." + "Reconnect". Not connected and `available.google` → "Gmail" / "Let me send email applications from your address, only after you approve." + "Connect" (`useConnectGmail` + `rememberConnectReturn("/settings/account")`).
- Leave out HH.uz (no connection API).

**Your data**
- "Download everything" / "Profile, CVs, saved answers and application history." + "Download" (a link to `/api/v1/auth/me/export` with the `download` attribute).
- "Delete your account" / "Removes everything. This can’t be undone." + "Delete" (`text-apricot-deep`) → AlertDialog: explains what is deleted, asks to type DELETE (and the password when `hasPassword`), the confirm button stays disabled until it matches; → `DELETE /auth/me` → clear the query cache (`queryClient.clear()`, as sign-out does in `features/session/queries.ts`) → navigate to `/` → the landing shows nothing special; that's fine.

**Leave out** the plan/pricing band (pricing isn't decided; it's an owner item).

**Returns to this page**
- `routes/_app/settings.connections.tsx`: keep the `beforeLoad` that forwards to a remembered return path. When nothing is remembered, `redirect` to `/settings/account` with the same `connected` / `error` search params. `/settings/account` validates `{ connected?: "google"; error?: string }`, announces "Gmail connected." or shows the translated error once, then clears the params with `navigate({ search: {}, replace: true })`.
- `routes/auth.callback.tsx`: for `intent === "link"`, navigate to `/settings/account` instead of `/today`, and announce "Google linked." (or show the translated error there).

## 5. Notification inbox (`/notifications`)

**Bell** in the top bar (`features/notifications/Bell.tsx`): an icon link (add a `bell` icon) to `/notifications` with `aria-label` "Notifications, {count} unread" (plural; "Notifications" at 0). When `unread > 0`, an apricot badge with the number (max "9+"). The count comes from `GET /notifications?limit=1` (`unread`), `refetchInterval: 60_000` and on window focus. Desktop: between the assistant status and the language menu. Phones: left of the avatar. It must not make the top bar overflow at 360 px (the status pill already shortens itself; check).

**Page**: title "What I told you", lead "Everything I sent you in Telegram, and what needs you." Items newest first, grouped by day (`dayGroups`: "Today", "Yesterday", then `formatDay`), each group a label and white rows: an icon by kind (lime for the assistant's news, apricot for `application_needs_you`, `application_failed`, `follow_up_due`, `interview_reminder`, `mailbox_disconnected`, `channel_degraded`), the sentence (`notificationText`, tested with a few kinds and an unknown one), the time (`formatTime`), and an unread marker (a small lime dot + `font-semibold`). The row is a link to `notificationTarget(item)` (tested): `match` → `/jobs/{vacancyId}`; `application_*` and `follow_up_due` → `/applications/{applicationId}`; `interview_reminder` → `/interviews/{interviewId}`; `channel_degraded` → `/settings/assistant`; `mailbox_disconnected` → `/settings/account`; `weekly_report` → `/applications`; `digest` → `/jobs`. Opening a row marks it read (`POST read { ids: [id] }`, fire and forget is fine here: reading isn't a safety action). "Mark all as read" (quiet, top right) → `{ all: true }`. "Show older" loads the next page with `before` = the last item's `createdAt` (`useInfiniteQuery`). Empty: "Nothing yet." + "When I find a job that fits or something needs you, it shows here and in Telegram."

**AccountMenu** (`features/layout/AccountMenu.tsx`): after "Profile", add "Assistant settings" (→ `/settings/assistant`) and "Account" (→ `/settings/account`), and in a second group "Help" → `supportLink` (from `lib/config.ts`, new tab). Keep "Sign out" last. Use `MenuGap` between groups.

## 6. E2E: `e2e/settings.spec.ts` (desktop)

Setup: register, preferences via API.
1. `/settings/assistant`: defaults are `chosen = min(2, max)`. The Email row: "Send on approval" is checked **and** disabled (Gmail isn't connected) and the row says "Running at Prepare for now". The Telegram row: "Prepare" is checked (its max is 1). Choose "Suggest" for Telegram → after the save, `GET /api/v1/assistant` returns `chosen: 0` for telegram and the radio shows it.
2. "Pause everything" → the panel "I’m paused" appears and the top bar status says paused → "Resume".
3. Test mode switch on → `GET /assistant` has `testMode: true`.
4. `/settings/account`: "Download everything" has the export href; "Where you’re logged in" shows "This device".
5. `/notifications`: the empty state renders.

Run: `pnpm e2e e2e/settings.spec.ts --project=desktop`, and once `pnpm e2e --project=desktop` (all specs) because the top bar changed.

## 7. Done when

- [ ] Assistant settings (levels with locks, Autopilot confirm and rules, limits, never contact, test mode, pause), Account (log-in methods incl. phone and Google linking, sessions, messages, Gmail, export, delete), inbox with bell and unread count: against the real backend, in D09, at 1440 and 390 px (the top bar still fits at 360 px).
- [ ] No level, Autopilot, test-mode, pause, disconnect or delete change shows before the API confirms it.
- [ ] Four catalogs complete; `pnpm check` green; `pnpm format` run; all e2e specs pass on desktop.
- [ ] PROGRESS.md, PLAN.md notes (levels per channel, Autopilot rules and unlock, undo window, pause, test mode, notifications, privacy and account controls), frontend/README.md updated.
- [ ] Commit: `Frontend step 6b: assistant settings, account settings, notifications`.
