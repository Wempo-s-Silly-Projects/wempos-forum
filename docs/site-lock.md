<!-- SPDX-FileCopyrightText: 2026 ItsWempo -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
# the site lock

one shared code in front of all of beta (`beta.wempos-forum.com` and its admin
host). it isn't an invite code and has nothing to do with accounts: until a
visitor types it, there is nothing to see. the code is in
[`api/site-lock.js`](../api/site-lock.js), the tests are in
`tests/site-lock.test.js`.

## using it

- sign in as the owner and open **`https://beta.wempos-forum.com/site-lock`**
  (there's a "site lock" link in `/admin/settings` too). type a code, save.
- friends open beta, type the code once, and stay in for 30 days in that browser.
- a new code locks everybody out until they type it. saving the same code again
  does that too. the browser that changed it stays in.
- "take the lock off" opens beta to everybody. no code set means no lock, which
  is also how a fresh, empty beta starts, so `/setup` works.
- **forgot the code?** any browser that's still in, signed in as the owner, can
  set a new one. if there is none, delete the `site_lock` row from beta's
  `site_settings` table (a remote database write, so it needs Wempo's OK).

## what a locked site answers

| request | answer |
|---|---|
| any page, feed, picture, `robots.txt` | 403, the lock page, with `<meta name="site-lock" content="1">` and the usual `app-build` meta |
| `/api/*`, `/mcp`, `/a2a` | 403 JSON, `code: "site_locked"` |
| the lock can't be read (database down, damaged row, no pepper) | 503 JSON, `code: "site_lock_unavailable"`: it stays shut |
| `/js/*`, `/locales/*`, `/icons/*`, `/img/*`, `/fonts/*`, stylesheets | the file. these skip the Worker, are the public source code, and hold nothing anybody posted |

the maintenance page still comes first. nothing gets past the lock: no header,
no token, no signed-in account. the release train checks a locked beta by the
answers above (`scripts/release/smoke/checks-locked.js`). it can't look at posts,
migrations or secrets then, and its report says so.

## how it holds

- the code is hashed like a password (salt, `PASSWORD_PEPPER`, PBKDF2) and only
  the hash is stored. there is no way to read it back.
- the cookie is signed over the stored hash, so it dies with the code.
- about five tries a minute for one network (a whole IPv6 /64 counts as one), at
  each Cloudflare location.
- only a site whose `SITE_ORIGIN` is beta's can be locked. the live site and
  self-hosted copies ignore the row.
- a changed code reaches every server within about 2 seconds. tabs that were
  already open keep what they show, and their live connection (ids and "there's
  news" signals, never text) can last up to 4 hours.
- **rolling beta back to a build from before the lock opens beta**, because that
  build doesn't know the lock.
- worker previews (`*.workers.dev`) have no `SITE_ORIGIN`, so no lock.
  Cloudflare Access guards those.
