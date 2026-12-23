# Vercel deployment

**https://ishlaa.vercel.app** is one Vercel **Hobby** project, `palonchi/ishlaa`, deployed from GitHub `main`. It replaces Railway ([RAILWAY_DEPLOYMENT.md](RAILWAY_DEPLOYMENT.md)), whose subscription ended in December 2026. The database and uploaded files were not moved: everyone signs up again.

## How it runs

| Part | Where |
| --- | --- |
| Web app | Static files from `frontend/dist`. `vercel.json` holds the rules Nginx had: security headers, the API's addresses, link-preview crawlers |
| API and Telegram webhook | One function, `api/index.mjs`, which loads `backend/src/vercel.ts` (region `fra1`) |
| Background jobs | The same function, after the answer (`backend/src/jobs/burst.ts`), up to about 200 seconds of new jobs per request |
| Database | Postgres on Neon, in Frankfurt |
| CVs and photos | A **private** Vercel Blob store, encrypted with `DATA_ENCRYPTION_KEY` as before |

`vercel.json` builds both apps and then runs `backend/src/scripts/vercel-release.ts`: migrations, sources, job queues and the bot's webhook. It does this for production builds only. Other branches are not deployed.

## What is different from Railway

- **Nothing runs while nobody uses the site**, except three calls a day at about 09:00, 14:00 and 18:00 Tashkent time (Hobby allows a schedule once a day and picks the minute within the hour). They send digests, reminders and reports, and never start collection, which costs AI money.
- A digest goes out only when its chosen hour is one of those, or someone is using the site in that hour. The default hour, 9, works.
- An interview reminder two hours ahead can be missed, and an approved application whose undo window ends later is sent at the next visit or scheduled call.
- **One upload may weigh 4 MB** (Vercel refuses requests over 4.5 MB). The browser makes larger photos smaller before sending.
- The per-minute request limit is counted per running instance. Limits kept in the database (sign-in failures, codes, daily limits) are unaffected.
- Hobby is for personal, non-commercial use, and Vercel pauses the project for up to 30 days when a limit is passed. Active CPU (4 hours a month) is the one to watch: Vercel → Usage.

## Vercel CLI

The project belongs to a separate Vercel account, so every command needs its own login folder:

```powershell
vercel ls ishlaa --global-config "$HOME\.vercel-ishlaa"
```

`logs`, `env ls` and `crons run /api/cron/morning` work the same way.

## Variables (Production only)

Copied from Railway unchanged: `AI_*`, `GEMINI_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `HH_*`, `MAIL_*`, `SMTP_*`, `SMS_PROVIDER`, `EMPLOYER_SIDE`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `DATA_ENCRYPTION_KEY`, the limits, and the web app's `VITE_APP_NAME` and `VITE_SUPPORT_TELEGRAM`.

Different on Vercel:

```dotenv
NODE_ENV=production
PROCESS_ROLES=api
STORAGE=vercel-blob
COOKIE_SECURE=true
TRUST_PROXY_HOPS=1
MAX_UPLOAD_MB=4
CRON_SECRET=<32+ random characters>
WEB_APP_URL=https://<domain>
CORS_ORIGINS=https://<domain>
GOOGLE_REDIRECT_URL=https://<domain>/api/v1/connections/google/callback
GOOGLE_LOGIN_REDIRECT_URL=https://<domain>/api/v1/auth/google/callback
TELEGRAM_WEBHOOK_URL=https://<domain>/telegram/webhook
```

`DATABASE_URL` comes from Neon and the Blob credentials from the connected store. Leave out `WORKER_IDLE_MINUTES`, `PROXY_SHARED_SECRET`, `HOST`, `PORT`, `UPLOAD_DIR` and `AUTO_MIGRATE`.

## Google sign-in and Gmail

In the Google Cloud project that owns `GOOGLE_CLIENT_ID`, add the two `https://<domain>/…/callback` addresses above to the Web client's **Authorized redirect URIs**. Without them Google sign-in and connecting Gmail fail.

## The Telegram bot

A bot has one webhook. Every production build points it at `TELEGRAM_WEBHOOK_URL`; if the Railway backend ever starts again, it takes the bot back until the next Vercel build.
