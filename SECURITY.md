# Security

## Reporting a vulnerability

Please report security issues privately to the project owner rather than in a public issue. Include steps to reproduce and the impact you expect. We aim to acknowledge reports within three working days.

## How the service protects candidates

This summarizes the current backend controls. Keep it accurate when behavior changes.

**Accounts and sessions**
- Passwords: scrypt hashing with per-password salt; at least 10 characters; common passwords and passwords containing the email name are refused.
- Sign-in throttling per IP and per account (by a hash of the email, applied to unknown emails the same way so it reveals nothing). Identical responses and timing for wrong passwords and unknown accounts.
- Sessions are random 256-bit tokens in an `httpOnly`, `SameSite=Lax` cookie (`__Host-` prefixed and `Secure` in production). Only a SHA-256 hash is stored. Changing the password revokes all other sessions.
- Telegram sign-in data (Mini App and Login Widget) is verified with the bot token's HMAC and must be less than 24 hours old.
- Admin rights can only be granted from the server command line.
- Deleting an account requires re-entering the password.

**Requests**
- CSRF: state-changing requests need a custom header (forcing a CORS preflight) and an allowed `Origin`.
- CORS allowlist, security headers (strict CSP for the JSON API, HSTS in production, `nosniff`, frame denial), global and per-route rate limits, 1 MB JSON body limit.
- All input validated by schemas; errors never expose internals (unknown errors return a generic message with a request ID).

**Data**
- Uploaded documents are encrypted at rest with AES-256-GCM (random IV per file); file types are identified by content, not name; size-limited.
- Emails, phone numbers and ID-like numbers are removed from CV text before it is sent to an AI provider.
- Logs redact cookies, authorization headers, passwords and tokens.
- Candidates can export all their data and permanently delete their account.
- Each candidate can only read and change their own data (tested).

**Outbound requests and AI**
- Links submitted by users are fetched with SSRF protection: only http/https on standard ports, no credentials in URLs, and every connection's resolved address is checked against private, loopback and link-local ranges (including after redirects, closing DNS rebinding).
- Posts and CVs are treated as untrusted input to AI models: no tool access, schema-constrained output, prompts instruct the model to ignore embedded instructions.

**Supply chain and operations**
- CI runs typecheck, lint, tests and `pnpm audit` (high severity fails the build). Lockfile installs only.
- The container runs as a non-root user. Production refuses to start without an encryption key, secure cookies and https origins.

## Known limitations

- Email addresses are not verified yet (no email provider). Recovery works through a linked Telegram account.
- Documents are stored on the local disk; an S3-compatible adapter is planned.
- Personal-data law review (storage location in Uzbekistan, cross-border processing by AI providers) is pending — see PLAN.md M0.
