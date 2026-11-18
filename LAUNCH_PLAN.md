# Launch plan — two doors, safer sign-in, employer side live

Written 18 November 2026 and approved by the owner the same day. Status: **L1 done** (PR #23); **L2 and L3 built** (PR #24 email codes, PR #25 admin second step), real mail waits for the Gmail App Password; **L4 built** (PR #26); L5 checklist written, the switch itself waits for the owner.

The employer side (EMPLOYER_ADMIN_PLAN.md, M1–M8) is built and merged, but a company cannot reach it in practice: the
site has one door (for job seekers), sign-up speaks only to candidates, and production has `EMPLOYER_SIDE=off`. This
plan opens a second door on the same site, makes sign-in safer, and ends with the employer side switched on in
production.

## 1. What we found (18 November 2026)

| # | Finding | Where |
|---|---|---|
| F1 | Production answers `employerEnabled: false`, so `/employers` and `/employer` quietly redirect to the home page. That is the "link does not work" on Railway. | `GET /api/v1/auth/config` on the frontend domain; `routes/employers.tsx`, `routes/employer.tsx` |
| F2 | An admin account always lands on `/admin` and the admin menu has no way into the hiring side, so the owner cannot try it with their own account. | `homeFor` in `features/auth/session.ts` |
| F3 | Sign-up and sign-in pages are written for candidates only ("ten minutes to your first shortlist", "your morning shortlist arrives in Telegram"), even when the person came from the employer page. | `routes/_auth/signup.tsx`, `AuthLayout.tsx`, `auth.*` messages |
| F4 | Email + password exists in the API, but the web offers it only for sign-in (hidden under "Can't get in?"), never for sign-up. The address is never confirmed, and a forgotten password can be recovered only through Telegram. | `auth/service.ts` → `register`, `routes/_auth/login_.email.tsx` |
| F5 | The backend has no way to send email to people (only Gmail sending on a candidate's own behalf). | `backend/src` |
| F6 | Admin accounts are protected by a password or a sign-in method only; there is no second step. | `auth/` |
| F7 | "Log in" on `/employers` sends an employer who already has a company to `/employer/start`, the "create a company" form, instead of their workspace. | `features/employer/EmployersLanding.tsx`, `routes/employer/start.tsx` |
| F8 | On phones the main landing has no employer link in the header (it is `md:` only); only the footer has one. `/employers` is a single screen. | `features/landing/Hero.tsx`, `EmployersLanding.tsx` |
| F9 | Google sign-in is already safe: accounts are matched by Google's account id, and the email is used only when Google says it verified it. Google proves the person owns the account, so a code on top would add nothing. | `auth/google-signin.ts`, `connections/google.ts` → `claimsFromIdToken` |

## 2. Decisions (made by the agent at the owner's request)

1. **One account per person, two doors.** The same Telegram, Google or email account can hire and look for work (as
   built). The door someone enters by decides where they land: the employer door sets `homeWorkspace = "employer"` at
   sign-up. Reason: already built and tested; many HR people also use Telegram personally; no duplicate accounts.
2. **Sign-in methods per door.**
   - Job seekers: unchanged — Telegram first, then Google, then phone (when SMS is on).
   - Employers: Google first, then **work email + password confirmed by a 6-digit code**, then Telegram, then phone.
3. **Confirmation codes where they help** (the owner asked for stronger sign-in):
   - Email sign-up: a 6-digit code to the address before the account is created; password reset by email code too.
   - Admins: a second step with an authenticator app (TOTP), required for the admin role.
   - Google and Telegram: no extra code (F9; Telegram signs its own login data).
4. **Free during the pilot.** The existing limits stay: 3 live vacancies before verification, 20 after. The pages say
   "Free during the pilot" and nothing about later prices.
5. **One site, two clear doors.** A "Job seekers / Employers" switch in the header on every screen size, a short
   "Hiring?" band on the main landing, and a full `/employers` page with its own sign-up and sign-in.
6. **Owner preview in production.** `EMPLOYER_SIDE` gains a third value, `admins`: the employer side works for admin
   accounts only, so the owner can try everything on Railway before companies see it. Values: `off | admins | on`.

## 3. Milestones

Each milestone is one branch and one pull request, with tests, `pnpm check` in each changed app, PROGRESS.md updated,
then merged (per the owner's standing rule). Order matters: L1 unblocks testing, L5 is last.

### L1 — The owner can open the employer side (small)

- `EMPLOYER_SIDE=admins` (F1): config, `employerSideEnabled(user)` for routes, `/auth/config` per viewer, bot `/start hire`.
- Admins: "Hiring workspace" in the admin account menu; `homeFor` keeps `/admin` as the default (F2).
- "Log in" from `/employers` goes to `/employer`; `/employer/start` sends someone who already has a company to their
  workspace unless they chose "Add another company" (F7).
- Local: `EMPLOYER_SIDE=on` in `backend/.env.example` comments and the run notes.
- Done when: with `admins`, the owner's account reaches the whole hiring side on desktop and at 360 px, a candidate
  account gets 404/redirects exactly as with `off`, and tests cover all three values.
- [x] Done 18 Nov 2026: `backend/test/employer-preview.test.ts`, the bot case in `employer-companies.test.ts`, the
  start-page redirect in `e2e/employer-workspace.spec.ts`, and a browser check with an admin and a normal account.
  The admin menu already offered "Hire with …" once the side is open to the viewer, so no new menu item was needed.

### L2 — Email that reaches people (needs the owner: an email provider, see section 4)

- `backend/src/lib/mail/`: one small `MailSender` interface, a provider implementation (chosen by the owner) and a
  `log` provider for development and tests (no test sends real mail). Texts in uz, ru, en.
- One-time 6-digit codes reuse the phone-code rules: 10 minutes, 5 tries, rate limits per address and IP, stored hashed.
- Admin Costs: email sends join the SMS ledger if the provider charges per message.
- Done when: a code reaches a real inbox in staging, and tests prove expiry, retries, limits and that codes never
  appear in logs or admin responses.
- [x] Built 18 Nov 2026 (decided by the owner: send from the owner's Gmail for the pilot). `backend/src/lib/mail.ts`
  is SMTP (Gmail with an App Password today; any transactional service that speaks SMTP later, or a new
  `MailProvider`) plus `log` for development; production refuses `log` and incomplete SMTP settings. Sends are
  counted in usage meters (`service: "email"`, no price: Gmail is free). Gmail allows about 500 messages a day, which
  is enough for the pilot; move to a transactional service with its own domain (SPF, DKIM) before that is close.
  Tests: `backend/test/email-codes.test.ts`. Still open: a code in a real inbox, once the App Password is set.

### L3 — Safer sign-in

- Email sign-up with a code (F4): enter email → code → set password → account. The address is stored as verified.
  Existing unverified email accounts are asked to confirm on their next sign-in.
- Password reset by email code, next to the existing Telegram link.
- [x] Email parts built 18 Nov 2026: `/signup/email` and `/login/reset` (code, then password; 4 languages), "Log in with
  email" on `/login`, `POST /auth/email/start|signup|reset`. Changed from the plan: existing unconfirmed accounts
  are not asked to confirm at sign-in; instead their first email reset confirms the address and removes ways in that
  someone else could have added (SECURITY.md). A security review during the work also made code tries atomic for
  SMS and email codes, and a reset now ends unused sign-in links and pending Telegram sign-ins.
- [x] Admin second step (F6): set up an authenticator app (QR + 10 backup codes); admin endpoints refuse a session without
  the second step; `pnpm admin:grant` warns until it is set up. Recovery: another admin or a CLI command.
  Built 18 Nov 2026: `/api/v1/auth/second-step` (status, setup, enable, verify), the setup and code screens before
  `/admin` (4 languages), `ADMIN_SECOND_STEP` (on by default). Changed from the plan: recovery is the server command
  `pnpm admin:second-step-reset <email>` only; another admin cannot remove it, so one stolen admin session cannot
  switch off the second step of the others.
- Optional, later: a Telegram notice "New sign-in from <device>".
- Done when: tests cover every path above, including wrong and expired codes, and the security notes in SECURITY.md
  describe them.

### L4 — Two doors: auth pages and landing

- Employer auth pages `/employers/signup` and `/employers/login`: their own heading, text and night panel (what a
  company gets, not the morning shortlist), methods in the employer order, and `next` kept to the workspace (F3).
- Employer setup as one guided flow: account → company → verification request (can skip) → first vacancy.
- Header switch "Job seekers / Employers" on all screen sizes, on the main landing and `/employers` (F8).
- Main landing: a short "Hiring?" band before the questions, linking to `/employers`.
- `/employers` as a full page: hero; how it works (post → we check → applications arrive → invite to interviews);
  who you reach (real counts from the catalogue, never invented); why companies are verified; "Free during the pilot";
  questions; closing call to action.
- Four languages, D09 style, desktop and 360 px, Playwright for both doors.
- Done when: a new person can go from the home page to a posted vacancy through the employer door, and a job seeker
  never meets employer text on their way to the shortlist.
- [x] Built 19 Nov 2026 (PR #26). `/employers/signup` and `/employers/login` (night panel, Google → email → Telegram, `next`
  defaults to `/employer/start` or `/employer` and an invite link survives moving between the two); the workspace sends
  signed-out visitors to `/employers/login`; the job seeker doors forget a stale hiring destination. Guided setup with
  a 3-step bar: company → `/employer/welcome` (verification request, "Skip for now") → `/employer/vacancies/new`.
  Header switch, "Hiring?" band, and the full `/employers` page; its counts come from `GET /api/v1/public/reach`
  (rounded down, hidden below 100 profiles / 50 vacancies, cached 10 minutes, 404 unless the employer side is open
  to the visitor). Checked in four languages at 360 px and desktop; `e2e/employer-workspace.spec.ts` covers both doors
  and the setup on desktop and phone. Changed from the plan: the "Free during the pilot" card sits with the questions.

### L5 — Go live

- Production with `EMPLOYER_SIDE=admins`: the owner runs the whole flow on Railway with a test company.
- One friendly company tries it with the owner watching.
- Fix what the trial shows, then the owner sets `EMPLOYER_SIDE=on` in Railway.
- A short production checklist in RAILWAY_DEPLOYMENT.md: variables, rollback (set `off`), what to watch in the admin
  Overview during the first week.
- [x] Checklist written 19 Nov 2026: RAILWAY_DEPLOYMENT.md → "Opening the employer side — production checklist"
  (before the preview, owner preview, one friendly company, open to everyone, rollback, first week). The preview, the
  trial and the switch are the owner's steps in Railway.

## 4. Needs the owner

| What | Why | Blocks |
|---|---|---|
| A Gmail App Password for the owner's Gmail (Google account → Security → 2-Step Verification → App passwords), set as `SMTP_PASSWORD` in Railway; later a transactional service with your own domain (SPF, DKIM) | Codes for email sign-up and password reset | L2 in production |
| The final name and domain (PROGRESS.md → Needs the owner, item 5) | Mail is sent from that domain; changing it later means new DNS work | L2 in production |
| Legal texts: privacy policy, terms, employer terms | Companies will read candidates' applications | L5 |
| Support contact (`VITE_SUPPORT_TELEGRAM`) | Shown on employer pages and errors | L4 |
| A friendly company for the trial | Real feedback before opening | L5 |
| Eskiz account (optional) | Phone sign-in | nothing above |

Everything else in L1–L4 can be built without the owner; L2 can be built and tested with the `log` provider before the
account exists.

## 5. Not in this plan

Payments, separate employer-only accounts, a second website, a CAPTCHA on sign-up (add one if spam appears; the
existing rate limits stay), the Gmail sending verification for candidates.
