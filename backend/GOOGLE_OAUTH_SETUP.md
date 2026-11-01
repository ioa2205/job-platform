# Google sign-in and Gmail setup

This app uses one **Web application OAuth client** for Google sign-in and Gmail sending. The client ID and secret live in `backend/.env`; the frontend does not need Google credentials. This is separate from the Gemini API key used by the assistant.

## 1. Create credentials for this app

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a separate project for Kasbim. A separate project gives this app its own consent screen instead of showing the other platform's name.
2. Under **APIs & Services → Library**, enable **Gmail API** if you want to test sending applications through Gmail. Basic Google sign-in does not need Gmail API.
3. Go to **Google Auth Platform → Branding → Get started**. Set the app name to **Kasbim**, your support email, and your contact email.
4. Choose **External** audience for personal Gmail accounts. Keep the publishing status **Testing**, then add your Google email and any other testers under **Audience → Test users**.
5. Under **Data Access → Add or remove scopes**, select:
   - `openid`
   - `https://www.googleapis.com/auth/userinfo.email`
   - `https://www.googleapis.com/auth/userinfo.profile`
   - `https://www.googleapis.com/auth/gmail.send` (for sending applications)

The app asks for name/email/profile when signing in and separately asks for Gmail sending when connecting a mailbox. It does not request access to read your inbox. Google classifies `gmail.send` as a sensitive scope.

Sources: [Google consent setup](https://developers.google.com/workspace/guides/configure-oauth-consent), [Gmail API setup](https://developers.google.com/workspace/gmail/api/quickstart/nodejs), [Gmail scope reference](https://developers.google.com/workspace/gmail/api/auth/scopes).

## 2. Create the OAuth client

Go to **Google Auth Platform → Clients → Create client**:

- Application type: **Web application**.
- Name: **Kasbim local development**.
- Authorized JavaScript origins: this app uses server-side redirects, so this field can remain empty.
- Authorized redirect URIs: add **both** URLs below, exactly, without trailing slashes.

```text
http://localhost:4000/api/v1/auth/google/callback
http://localhost:4000/api/v1/connections/google/callback
```

Create the client and save its **client ID** and **client secret**, or download the OAuth client JSON. Preserve the other platform's existing client.

Sources: [Create an OAuth client](https://developers.google.com/workspace/guides/create-credentials), [Server-side OAuth and redirect matching](https://developers.google.com/identity/protocols/oauth2/web-server).

## 3. Install locally

Replace the two credential values in `backend/.env` with the pair from the **same new client**. Keep these development URLs:

```dotenv
GOOGLE_CLIENT_ID=YOUR_NEW_CLIENT_ID
GOOGLE_CLIENT_SECRET=YOUR_NEW_CLIENT_SECRET
GOOGLE_LOGIN_REDIRECT_URL=http://localhost:4000/api/v1/auth/google/callback
GOOGLE_REDIRECT_URL=http://localhost:4000/api/v1/connections/google/callback
WEB_APP_URL=http://localhost:5173
CORS_ORIGINS=http://localhost:5173
```

Keep the secret in the ignored `.env` file. Do not put it in frontend variables, source code, or screenshots. If using downloaded JSON, its `web.client_id` and `web.client_secret` are the two values above; keep that JSON outside the repository.

Restart the backend after saving `.env`. In a terminal running the backend, stop it with **Ctrl+C**, then run `pnpm dev` from the `backend` directory. If Codex started it in the background, ask Codex to restart it after you save the file or provide the downloaded JSON's local path for configuration.

## 4. Test both flows

1. Open **http://localhost:5173** using `localhost` consistently, rather than switching to `127.0.0.1`.
2. Test **Continue with Google**. The consent screen should identify Kasbim. If your Google email already belongs to an email/password account, sign in with that account first and link Google under **Settings → Account → Login methods**.
3. Open **Settings → Account** and connect Gmail separately. Grant sending permission using an email listed as a test user. Existing Gmail connections made with the old client need a fresh connection under the new client; refresh tokens do not transfer between clients.
4. For a real sending test, use a vacancy addressed to an inbox you control and review the application before sending. The assistant's **test mode** records a send without delivering mail; turn it off only when you intend to test delivery.

Local Google consent must run in a regular browser. Google can refuse OAuth inside embedded webviews such as Telegram's. Localhost testing covers the web app; actual Telegram Mini App testing also needs a publicly reachable HTTPS frontend/API setup.

## Common problems

| Symptom                                            | Fix                                                                                                                                        |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| The consent screen shows the other platform        | Check the selected Cloud project and replace the local credentials with this app's new client. Consent branding belongs to the project.    |
| `redirect_uri_mismatch`                            | Add the exact callback above to the client whose ID is in `.env`. Check the port, path, scheme, hostname and trailing slash.               |
| Access blocked / tester denied                     | Add the exact Google email under **Audience → Test users**. Use External audience for personal Gmail accounts.                             |
| `invalid_client`                                   | Confirm the client ID and secret are from the same Web application client, then restart the backend.                                       |
| `account_exists`                                   | Sign in to the existing account normally, then link Google in Account settings. The app does not merge accounts just because emails match. |
| Gmail send fails despite successful Google sign-in | Sign-in is separate from mailbox consent. Enable Gmail API in the new project and connect Gmail with sending permission.                   |
| Gmail needs reconnecting after about a week        | With External audience in Testing, Gmail refresh tokens expire after seven days. Reconnect while testing.                                  |
| `disallowed_useragent`                             | Complete Google authorization in a regular browser instead of an embedded webview.                                                         |

Sources: [Google OAuth errors](https://developers.google.com/identity/protocols/oauth2/web-server), [Refresh token expiry](https://developers.google.com/identity/protocols/oauth2#expiration).

For public launch, register the real HTTPS callback URLs, update the backend URLs, and complete Google's applicable branding and sensitive-scope verification requirements before offering Gmail access broadly. A dedicated production OAuth client keeps local callbacks separate.
