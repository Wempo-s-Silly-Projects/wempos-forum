---
name: wempos-forum-cross-app-signin
description: "Use when anything touches sign-in, Wempo Accounts (accounts.wempos-forum.com), api/relay.ts, SSO redeem, sessions, cookies, or when users report they can't sign in"
metadata:
  version: "1.1.0"
  source: local-git-analysis + session (re-verified 2026-11-21 at v5.0.0)
---

# Cross-app sign-in

Members and staff (Accounts v2, since 2026-12-15): forum `/signin` → `POST /api/auth/login` (→ `/api/auth/totp` with 2FA) or `POST /api/auth/register`; legacy v1 accounts upgrade in Settings (`api/accounts-v2.ts`). Wempo Accounts is employee-only SSO.

Employee SSO flow: forum → `https://accounts.wempos-forum.com/?return=https://wempos-forum.com` → Accounts verifies the password by calling the FORUM over its `FORUM_WORKER` service binding → mints a one-time ticket → back to the forum with `?wt=` → forum `POST /api/auth/sso/redeem` (`api/accounts.ts`, calls Accounts' `/api/sso/redeem` over the `ACCOUNTS_WORKER` binding) → `__Host-wempo_session` cookie.

## The relay is load-bearing
- Accounts never holds `PASSWORD_PEPPER` or sees hashes; it calls the forum's `SignInRelay` entrypoint (`api/internal-entrypoints.ts`, handlers in `api/relay.ts`): `/password-verify`, `/totp-verify`, `/sessions-end`. The binding's `props.caller` names the caller and each caller has its own key (`RELAY_KEYS_ACCOUNTS` is a space-separated list, so keys rotate). Tests: `tests/relay.test.ts`, `tests/service-entrypoints.test.ts`, and the local lab in `lab/sign-in/`.
- Dropping the `SignInRelay` export from worker.ts breaks ALL Accounts sign-ins (the relay went missing once, 2026-11-20). It is never on the internet: `curl -X POST https://wempos-forum.com/api/relay/password-verify` must be a 404.

## Sessions
- Session rows store `sha256(token)` + `csrf_token` (`api/core/auth.ts`). Writes go through `requireUser` → `requireCsrf` → `assertSameOrigin` (Origin checked before the session) + `X-CSRF-Token`.

## Allowlists that must match the domains
- Accounts `~/wempo-accounts/constants.mjs`: return allowlist and ticket site map (`"wempos-forum": "https://wempos-forum.com"`).
- Forum `public/js/sso.js`: `WEMPO_ACCOUNTS_ORIGIN = "https://accounts.wempos-forum.com"`.
- Turnstile: each app's `TURNSTILE_HOSTNAMES` var (forum: `wempos-forum.com`) + the dashboard widget hostnames must cover both domains.

## Debugging "can't sign in"
1. Probe the relay (above). 2. `node --check` the live Accounts client JS (a missing quote once broke the sign-in page). 3. Check the captcha hostnames. 4. Check the allowlists. 5. Check owner web edits on either repo (wempos-forum-owner-web-edits).
