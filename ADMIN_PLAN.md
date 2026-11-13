# Admin analytics build plan

## Goal
Provide a private `/admin` workspace matching the existing D09 design. Admin access uses the existing server-enforced role, never an email check in the browser. The owner account is `ioa22052005@gmail.com`; grant access only after it is registered.

## Build sequence
1. Extend the database with minimal first-party page-view events and the collection start timestamp. Generate a versioned migration. Collect normalized page categories, random browser session identifiers and authenticated account IDs; no query strings, full URLs, IP addresses, message contents or credentials. Ignore admin traffic and respect browser privacy preferences. Expire raw traffic after 90 days.
2. Add validated, admin-only analytics and paginated user-directory endpoints. Aggregate in PostgreSQL. Support 7, 30 and 90 calendar days in the configured reporting timezone, including the current partial day. Fill missing daily buckets.
3. Build the admin dashboard with overview, traffic, AI usage, users and operations views. Reuse existing tokens, menus, query states and all four language catalogs. Include accessible charts, table alternatives, empty/error/offline states, date selection, refresh and CSV export of aggregate daily data.
4. Verify permission boundaries, tracking deduplication, date boundaries, aggregates and sensitive-field exclusion. Run frontend checks and backend integration tests. Inspect desktop and mobile rendering.
5. Deploy backend first (release migration), then frontend. Check live health and protected endpoints. Grant the registered owner account through the existing audited server command.

## Metric definitions
- Visits are distinct browser session IDs seen during the selected period; rotate after 30 minutes without tracked navigation. They are not unique people. Browser blocking, privacy preferences and bots affect coverage. Historic traffic before this release is unavailable.
- Active accounts are distinct signed-in candidate accounts with tracked page views in the period. Registrations are surviving candidate records created in the period; deleted accounts are excluded. Admin accounts are excluded from candidate metrics.
- Onboarding and connection counts describe current state. Registration-cohort completion means accounts registered in the period that are complete now; it is not a time-to-completion measure.
- AI calls and provider-reported input/output tokens come from existing usage records and include background tasks. Failed attempts may report no tokens. Cost is an estimate using the local pricing schedule at the call date; unknown models remain explicitly unpriced. It is not a provider invoice.
- Applications are grouped by their current status and creation date; sent counts use submission timestamps. Source and channel health are current snapshots, independent of the date selector.
- No fabricated historical visitors, inferred revenue or unsupported conversion rate. Every section states its time scope and data limits.

## Delivery checkpoints
- [x] Backend migration, collection and protected aggregates
- [x] Dashboard and translations
- [x] Tests, builds and visual checks
- [x] Railway deployment and owner access

## Using the dashboard
- Open `/admin` after signing in. Admins also get an Admin entry in their account menu and land here after signing in.
- Overview combines selected-period activity and explicitly labeled current counts. Traffic shows daily visits, registrations, page sections and onboarding stages. AI usage separates input/output tokens, failed calls and estimated costs per task/model. People supports paginated search and lifetime token totals. Operations shows source collection and sending-channel health.
- Use 7, 30 or 90 days. Reports use `TIMEZONE` (Asia/Tashkent in this deployment), refresh every minute while visible, and have a manual refresh. CSV exports contain daily aggregates only, with blank traffic cells before collection started.
- Reports are server protected and have `Cache-Control: no-store`. The user directory never includes password hashes, session tokens, OAuth credentials, CV content or provider error payloads.
- Grant another registered administrator with `railway ssh --service backend -- node dist/scripts/admin-grant.js <email>`. Append `--revoke` to remove the role. There is no self-service role escalation endpoint.

## Verification
- Backend: authentication/Gmail/admin regression tests passed; dedicated analytics coverage includes permission revocation, escaped user search, exact response fields, event deduplication, privacy signals, retention, timezone boundaries, missing days and unpriced models.
- Frontend: 108 unit tests passed. Desktop and phone browser checks cover all five views, filters, CSV download, empty search results, candidate rejection, API errors and page overflow. Screenshots were inspected and large-number wrapping corrected.
- Production: backend deployment `4f351b74-a45b-433e-8ec6-542fd82d3792` and frontend deployment `6cfbb74c-8ba6-496b-9760-a9bc27047fe0` succeeded. Live checks confirmed 7/30/90-day reports, owner admin role, authenticated directory/source/report responses, anonymous rejection, no-store report headers and the browser login redirect without JavaScript errors. The temporary verification account and session were deleted.
- Traffic collection began on 30 September 2026 at 17:48 Asia/Tashkent. The owner account `ioa22052005@gmail.com` has admin access.

## Admin Insights v2 (implemented)

- **Schema & telemetry (`backend/src/db/0020_admin_insights.sql`)**:
  - `admin_cost_items` for owner-entered fixed/amortized costs (`USD` or `UZS`, `monthly`/`yearly`/`one_time`, active date range, notes), `sms_usage` for phone verification OTP volume and pricing state (`SMS_PRICE_UZS`, `0` = unpriced), and `admin_audit_logs` for audited admin reads (`admin.user_viewed`) and mutations.
  - Additive `ai_usage` columns (`cached_input_tokens`, `visible_output_tokens`, `thinking_tokens`, `latency_ms`, `error_kind`, `prompt_version`, `trigger_reason`) and in-process HTTP route metrics in `src/http/metrics.ts`.
- **Backend API (`backend/src/modules/admin/`)**:
  - `GET /api/v1/admin/analytics` (enriched with `previous` period deltas), `GET /api/v1/admin/costs`, full CRUD on `/api/v1/admin/cost-items`, `GET /api/v1/admin/ai`, `GET /api/v1/admin/growth`, `GET /api/v1/admin/marketplace`, `GET /api/v1/admin/system`, `GET /api/v1/admin/audit`, filtered/sorted `GET /api/v1/admin/directory`, read-only audited `GET /api/v1/admin/users/:id/detail` (phone masked, no secrets/raw UAs/raw CVs), plus `GET /api/v1/admin/listings`, `POST /api/v1/admin/listings/:id/retry`, and `GET /api/v1/admin/channels`.
- **Frontend `/admin` console (`frontend/src/features/admin/`)**:
  - Nine URL-persisted tabs (`?tab=...&days=1|7|30|90`): **Overview**, **Costs**, **AI usage**, **Growth**, **Traffic**, **Marketplace**, **People** (filters/sort + audited Candidate summary drawer), **Operations**, and **System**.
  - Accessible custom SVG/HTML charts (`Charts.tsx`), CRUD dialogs (`Costs` item modal + channel reset confirmation), formula-safe CSV export on aggregate tables (never on People directory), and full four-script i18n catalogs (`admin-insights.ts`).
