---
name: wempos-forum-cross-app-signin
description: "Use when anything touches sign-in, sign-up, sessions, cookies, 2FA, passkeys or api/relay.js, or when users report they can't sign in"
metadata:
  version: "2.0.0"
  source: the plain JavaScript forum, read 2026-12-26
---

# Sign-in

Everybody signs in on the forum itself, members and staff alike. There is no other way in.

| Step | Route | Code |
|---|---|---|
| Sign up | `POST /api/auth/register` | `api/session.js` |
| Sign in | `POST /api/auth/login` | `api/session.js` |
| 2FA code | `POST /api/auth/totp` | `api/twofa.js` |
| Passkey | `POST /api/auth/passkey/options`, then `POST /api/auth/passkey` | `api/passkeys.js` |
| Old accounts moving to v2 | Settings | `api/accounts-v2.js` |

The pages (`/signin`, sign-up, settings) are in `public/js/members/`.

## Sessions
- The cookie is `__Host-wempo_session`. A session row stores `sha256(token)` and `csrf_token` (`api/core/auth.js`).
- Writes go through `requireUser` → `requireCsrf` → `assertSameOrigin` (the Origin is checked before the session) and need `X-CSRF-Token`.

## The relay
`api/relay.js` (`/api/relay/…`, behind the shared `RELAY_TOKEN` secret) is still there for one reason: Wempo's Blog signs in through Wempo Accounts, which asks the forum over the relay, until the blog has its own sign-in. The forum's own sign-in doesn't use it. Don't build anything new on it, and don't remove it before the blog has moved. Tests: `tests/other-apps.test.js`.

## Debugging "can't sign in"
1. Is the forum in maintenance mode? Then it's closed on purpose (`api/maintenance.js`).
2. Try `POST /api/auth/login` on a local copy and read the error code.
3. Check the browser check (`api/core/anubis.js`): signed-in `/api` calls skip it, pages never do.
4. `node --check` the browser scripts that changed: one missing quote once broke the sign-in page.
5. Look for edits made on GitHub's website (wempos-forum-owner-web-edits).
