# Connecting BQ FLEET (Google Sheets) — one-time setup

Decided 1 Dec 2026: the application reads the **BQ FLEET** Google Sheet (tab **BQFLEET FULL**) with **your Google account**, read-only, after you approve it once. Google needs a small *Google Cloud project* that identifies the application on the "Sign in with Google" screen. You create it once (or IT does, if your company account does not allow it).

Nothing here gives anyone else access to the sheet. The application stores the approval (a *refresh token*) **encrypted** in its own local database, reads only the BQ FLEET spreadsheet configured below, and never writes to Google. You can revoke it at any time (§5).

## 1. Create the Google Cloud project

1. Open https://console.cloud.google.com/ and sign in with the Google account that can open BQ FLEET.
2. Top bar → project selector → **New project**. Name: `Installations Tracking`. Create, then select it.
3. **APIs & Services → Library** → search **Google Sheets API** → **Enable**.

## 2. Consent screen

**APIs & Services → OAuth consent screen** (or *Google Auth Platform → Branding / Audience*):

- **User type: Internal** if your account is a company (Google Workspace) account — only people in the company can use it and no Google review is needed. If *Internal* is not offered, choose *External*, keep the app in **Testing**, and add your own email under **Test users**.
- App name: `Installations Tracking`; support email: yours.
- **Scopes / Data access:** add `https://www.googleapis.com/auth/spreadsheets.readonly` (read-only Sheets).

## 3. Create the OAuth client

**APIs & Services → Credentials → Create credentials → OAuth client ID**

- Application type: **Web application**; name: `Installations Tracking (local)`.
- **Authorized redirect URIs** → add exactly:
  `http://127.0.0.1:3100/api/admin/integrations/google/callback`
- Create. Google shows a **Client ID** and a **Client secret**.

## 4. Put the values in `.env` (yourself — do not send them to anyone)

Open `.env` in the project folder (Notepad is fine) and fill in:

```
GOOGLE_CLIENT_ID=<the Client ID>
GOOGLE_CLIENT_SECRET=<the Client secret>
```

The spreadsheet, tab and redirect address are already set in `.env`. `.env` is git-ignored and never uploaded. Restart the app (`Ctrl+C`, then `npm.cmd run dev`).

Then in the application: **Administration → Google Sheets Sync → Connect Google account**, sign in, approve read-only access, and press **Sync now**.

## 5. Disconnect / revoke

- In the application: **Google Sheets Sync → Disconnect** (deletes the stored token).
- At Google: https://myaccount.google.com/permissions → *Installations Tracking* → Remove access.

## Notes

- The read-only scope lets the token read any spreadsheet your account can open; the application only ever requests the BQ FLEET spreadsheet ID from `.env`.
- Open the application at `http://127.0.0.1:3100` (not `localhost`) so the sign-in returns to the same address.
- Until the connection is set up, the sync can be tested with fictional data only; no real data is needed.
