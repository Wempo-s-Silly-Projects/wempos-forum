# Native clients: Wempo's Forum Desktop and Mobile

The forum as a real native app, the way Discord is doing it with Phoenix: one
shared Rust core, a GPU-rendered desktop UI, and mobile apps that inherit the
same core instead of embedding a browser. No Electron, no webview, no web
stack in the client. Everything here came out of the December 2026 design
sessions; decisions are listed so a future session can't quietly unmake them.

## Why this shape

Discord shipped Phoenix in December 2026: Electron gone on desktop, React
Native gone on mobile, one Rust core underneath, GPUI for rendering. Public
measurements put RAM at roughly a tenth of the Electron build and startup
around one second. The forum's client needs are a strict subset of Discord's
(chat, feed, notifications, moderation), so the same architecture fits
without the parts that made Phoenix hard for them (voice, video, calls).

## Decisions (all made, order of the sessions)

| # | decision | the call |
|---|----------|----------|
| 1 | Framework | Rust shared core + GPUI on desktop. **No Electron, no webview, no Tauri.** |
| 2 | Challenge | Desktop clients self-declare with a header and get an **Altcha proof-of-work** instead of Anubis. Browsers keep Anubis untouched. |
| 3 | Auth | **Through the browser** (Wempo, 2026-12-31): the app opens the website, the person signs in there, and the website hands the app its own session. The app still holds it in a cookie jar, like a browser. Forums without that page keep username + password (+ Altcha PoW). API keys stay a later option, not v1. |
| 4 | Scope | **Full parity v1**: read, write (composer), uploads, settings, moderation views. No chat or DMs: the forum doesn't have them anymore. |
| 5 | Mobile | **Rust core first.** iOS (SwiftUI) and Android (Kotlin) come later through UniFFI bindings of the same core. The Capacitor scaffold is parked, not shipped. |
| 6 | GPUI tracking | **Track releases**, not a pin. The crate is pre-1.0 with breaking changes between versions; bump deliberately, eat the churn consciously. |
| 7 | Screens | **Written once, in JavaScript and CSS**, and translated to Rust, Kotlin and Swift source. No JavaScript engine in the app. The translator, Wempiler, is its own project (`clients/wempiler`, no forum code inside) and moves to its own repo later. |

## Architecture

```
wempos-forum-core (Rust crate)
  reqwest + cookie jar    — all /api traffic, session, CSRF from the API
  tokio-tungstenite       — /api/live websocket (the live hub)
  altcha solver           — sha2 + hmac, solves the PoW at sign-in
  serde models            — one type per API shape, shared everywhere
  state machine           — feed, threads, moderation state; the only
                            place that talks to the network

wempos-forum-desktop (GPUI binary)
  feed / thread / composer / settings / moderation views
  tray, unread badge, deep links, notifications — see "desktop-only" below
  GPUI for every pixel: Metal (macOS), DirectX 11 + DirectWrite (Windows),
  Vulkan (Linux)

wempos-forum-mobile (later)
  UniFFI bindings of the core
  SwiftUI (iOS) and Kotlin (Android) UIs, thin: rendering + native chrome only
```

The core never imports UI. The UI never does networking. That line is the
whole point of the Phoenix pattern: desktop and mobile ship the same core
once, and mobile never becomes a rewrite.

## One screen, every app

A screen is a plain function in `clients/screens/`: state in, a tree of `el()`
pieces out, with a CSS file next to it. It never touches a page, the clock or
the network, so the same file runs in a browser and as Rust, Kotlin or Swift.

```
clients/screens/posts.js + posts.css
   │  node clients/screens/build.js   (clients/wempiler does the work)
   ├─▶ desktop/src/screens/posts.rs          drawn by wempiler/runtime/gpui
   ├─▶ mobile/android/screens/.../Posts.kt   drawn by wempiler/runtime/compose
   └─▶ mobile/ios/Screens/Posts.swift        drawn by wempiler/runtime/swiftui
```

- `core/src/app.rs` is the whole app without a window: it keeps what was opened,
  answers `view()` with the state a screen draws, and takes a click as a name
  and some values, like `openBoard "help"`. It answers with steps only a window
  can do (ask the forum, open a browser, copy, scroll up, save the settings).
- Every text comes from the website's own languages: `node clients/core/words.js`
  writes the ones the app uses to `core/src/words.json`. Run it after a screen or
  the core uses a new one. Post text goes through `core/src/text.rs`, a port of
  `public/js/shared/markdown-core.js`; a test compares the two on 4,000 texts.
- `screens/posts.example.json` is what the core makes of `posts.made-up.json`
  (the command is at the top of `core/examples/show_posts.rs`). The tests and
  the Android pictures use it.
- The made files are committed, so building an app needs no Node. A test fails
  when they are older than the screen.
- `node --test clients/core/*.native.js clients/screens/*.native.js clients/wempiler/tests/*.native.js`
  (not part of `pnpm test`) builds real Rust, Kotlin and Swift programs and compares their answers with
  JavaScript's. A language whose compiler isn't installed is skipped.
- What works in the apps: reading, searching, signing in with the second
  step, liking, voting, sharing, quoting, the alerts, and writing posts and replies
  with pictures, GIFs, a poll, @names and the website's smaller tools: the emoji
  picker, the note about capitals, link previews, hints, a board's starting text and
  saved replies (`src/tools.rs`, `src/app/tools.rs`). Tags, the leaderboard, top posts,
  the filter, the member list, folders for saved posts and the last searches, which stay on
  the device (`src/lists.rs`, `src/app/lists.rs`). Profiles too, with the wall, the
  summary and the small card behind a name (`src/profile.rs`, `src/app/profiles.rs`); a
  member's own CSS and header pattern stay on the website. The settings and making an
  account open in the browser.
- The emoji in the picker are the website's: `node clients/core/emoji.js` writes
  `core/src/emoji.json`. They're drawn with the device's own emoji font. On Linux only
  one made of pictures (CBDT, like Noto Color Emoji) has colours, because GPUI can't draw
  the newer layered ones; `desktop/src/emoji.rs` says why it gets a name of its own.
- Pictures: `src/picture.rs` makes them smaller and keeps only the parts that say
  how one looks, so where a photo was taken never leaves the device. Whatever it
  can't read isn't sent. `src/compose.rs` and `src/app/extras.rs` are what goes
  along with a text.
- Who's signed in: `src/session/account.rs` has the requests, `src/member.rs` what
  a member can change. The session goes where the computer keeps passwords (the
  macOS keychain, Windows Credential Manager, or the Secret Service on Linux) and
  never in a plain file; without one of those you sign in again each time, and the app
  says so. Texts you didn't send yet are in `settings.json` until you send them or
  sign out.
- The questions about age and country before a first post are only asked on the
  website. The app sends people there.
- `clients/mobile/android/forum/` is the member app for Android phones and tablets:
  `gradle :forum:assembleDebug`. It's a window around `Forum` in `clients/uniffi`, which
  is `core/src/app.rs` with a session for every forum, encrypted by `Vault`. It does what
  the desktop app does. `TEST_FORUM=http://localhost:8787 gradle :forum:testDebugUnitTest`
  signs in on a local forum as `TEST_MEMBER`, who needs an alert to read, and posts,
  replies and shares. It leaves pictures in `/tmp/forum`.
  The browser brings a sign-in back to `wempos-forum://app-signin`, which any app on the
  phone can claim, so a release needs the checked https link here too.
  It has not been on a real phone yet.
- iOS: the translated Swift is compiled and tested on Linux, but SwiftUI needs
  a Mac, so `runtime/swiftui` has never been built or seen on a screen.

Try the desktop: `cd clients && WEMPO_FORUM=http://localhost:8787 cargo run -p
wempos-forum-desktop` next to `pnpm dev`. Linux needs `libxkbcommon-dev`,
`libxkbcommon-x11-dev`, `libasound2-dev` (sounds) and Vulkan. The pictures of the Android version:
`cd clients/mobile/android && gradle :screens:recordPaparazziDebug`.

## The moderation desk

The desk (`/admin`) is an app of its own for phones, built from the same parts:

- `clients/admin/` is the desk without a window: `src/pages.rs` has every page,
  `src/forms.rs` every sheet that asks something first, `src/lib.rs` the flow.
  It keeps no rules of its own: the forum decides who may do what. It opens for
  staff with two-step sign-in only, like the website.
- `clients/admin/desk.js` + `desk.css` is the screen. The CSS starts with the
  member apps' own (`@import`), so both look the same.
- `clients/uniffi/` is the way from Kotlin and Swift into Rust. One `Desk` takes
  taps and hands back whole screens as JSON; `Forum` does that for the member app.
- `clients/mobile/android/shell/` is what every Android app of ours needs around
  its screens: it builds the Rust side, has the fonts, and `Vault` keeps the
  session encrypted with a key from the Android Keystore, out of every backup.
- `clients/mobile/android/admin/` is the app: `gradle :admin:assembleDebug`, with
  the Rust targets `aarch64-linux-android` and `x86_64-linux-android`.
- Media, shared drafts, site texts, user fields, experiments, the import and the
  settings open on the website.
- Signing in happens in the reader's browser when the forum has that switched on
  (see below), and with a password and a code in the app when it doesn't. The
  password way needs a forum whose captcha an app can solve, `CAPTCHA=altcha`.
- The browser comes back to `wempos-forum-admin://app-signin`. Any app on the
  phone can claim that address and start a sign-in of its own that looks like
  ours, so before the app is given out it has to move to a checked https link,
  which needs a signing key.

Try it on a local forum (`pnpm dev`): `node scripts/desk-test-forum.js` makes the
people, then `DESK_FORUM=http://localhost:8787 DESK_CODE=<the code it says> cargo
test -p wempos-forum-admin --test forum` goes through every page and sheet, and
`DESK_FORUM=http://localhost:8787 gradle :admin:testDebugUnitTest` uses the real
app, with pictures in `/tmp/desk`.

## Signing in through the browser

`clients/core/src/session/browser.rs` is the app's half for every client. A
`BrowserTry` makes the address of the forum's `/app-signin` page and reads the
address the browser comes back with; `ForumClient::redeem` trades the code in it
for a session. The try's secret (PKCE) and state stay in memory, so an app that
was closed in the meantime starts over. `has_browser_sign_in` says whether a
forum can do it. An app without a session hears 401 "captcha required" from a
forum with Anubis, on every address: that means signed out, not broken.

`src/app/browser.rs` is the member app around it: the password boxes only show on a
forum that can't do this. The desktop waits for the answer on a port of its own
(`src/listen.rs`, only this computer can reach it, for a few minutes), the phone app
gets opened with the address. Everything the website doesn't let an app session do
(the password, two-step, passkeys, API keys, deleting the account) opens there.

## The Altcha flow (desktop instead of Anubis)

Anubis's browser flow assumes a page can reload and run JavaScript. A native
client can't, so it declares itself and gets a challenge it *can* solve:

```
client  ── X-Wempo-Client: desktop-rust/<version> ──▶  /api/...
                                                      │
                             already verified? ── yes ─▶ normal response
                                                      │ no
                             403 JSON: altcha challenge
                             {salt, target-hash, maxnumber, HMAC signature}

client brute-forces the number locally (milliseconds on real hardware)

client  ── retry with X-Altcha-Solution: <base64 JSON answer> ──▶
        server re-checks HMAC + hash + the salt's embedded expiry ──▶ proceed
```

The solved payload also rides in the sign-in/sign-up body as `altcha`,
which the routes verify in front of any username oracle. The mode needs
`ALTCHA_SECRET`; `ALTCHA_DIFFICULTY` (default 200 000) tunes the bound.

Properties that make this hold:

- The header is never trusted. It selects the challenge format; a liar gets
  Altcha instead of Anubis — still a PoW, still gated.
- Proof-of-work has no solver discount. The captcha-solver market (2captcha
  and friends at ~$0.2–3 per 1000) monetizes human labor and perception AI;
  PoW is pure CPU the bot already owns. Altcha's HMAC signature kills
  precomputation farms.
- Verify is stateless: HMAC check + hash recompute. No challenge table in
  D1, no cleanup job. Challenge issuance rides the existing rate limiters.
- hCaptcha was rejected: proprietary, third-party data flow, widget a native
  client can't run, and it breaks the repo's free-software and F-Droid rules.
  PrivateCaptcha is the acceptable fallback in the same class; Altcha won on
  protocol simplicity (two HTTP calls, WebCrypto both sides).

Server-side changes are small and confined:

- `api/core/captcha.js` grows a third mode: `CAPTCHA_MODES.ALTCHA = "altcha"`.
- One challenge-issuance hook where Anubis currently returns its JSON 403
  for `/api` callers, keyed on the client header.
- One verify hook at the sign-in/sign-up entry points.
- `ALTCHA_SECRET` (HMAC key) — owner-held Worker secret, stdin only, never
  printed or committed.
- Anubis, the page gate, and every browser path stay byte-for-byte as they
  are.

## Auth

Cookie jar, exactly like a browser. The forum's session cookie is
`__Host-` (Secure, HttpOnly, SameSite=Lax); a native cookie jar stores and
sends it, SameSite is a browser concept the server never sees. The CSRF
token arrives inside the session API response — no HTML scraping anywhere.

A native client that signs in once holds its session like a browser tab
does: it expires, it gets re-login. API keys (`/api/key/`, exempt from
Anubis by path) stay available as the headless-client door for scripts and
bots; the desktop app doesn't need them in v1.

### Signing in through the browser

Module `app-sign-in` (off until the owner switches it on, needs migration
0300). `GET /api/app-signin` answers `{ "version": 1 }` where it works and 404
where it doesn't; there the app asks for the username and password itself.

1. The app makes a secret `verifier` (32 random bytes, base64url), its SHA-256
   as `challenge`, and a random `state`. New ones for every try.
2. It opens the system browser, never a web view of its own, at
   `/app-signin?app=<cli|desktop|mobile|admin>&challenge=…&state=…`, with
   `port` (it listens on 127.0.0.1), `device` (what the person calls this
   machine) and `desk=1` (the admin tools) where they apply.
3. The person signs in on the website if they have to, with whatever they use
   there: password, two-step code or passkey. Then the page asks.
4. The answer goes to `http://127.0.0.1:<port>/`, `wempos-forum://app-signin`
   or `wempos-forum-admin://app-signin`, and nowhere else: `code` and `state`
   for yes, `error=denied` and `state` for no. The app drops an answer with
   another `state`. A command line without a browser gives no port, and the
   person types the code from the page into it.
5. `POST /api/app-signin/redeem` with `X-Wempo-Client` and
   `{ "verifier", "code" }` gives `{ user, csrfToken, app }` and the cookie.
   `api/core/anubis.js` lets this address through, because an app has no
   browser to solve a challenge with. A signed-in app is let through like
   everybody who is signed in.

What keeps it safe:

- The code is useless without the verifier, works once, and runs out after 2
  minutes (typed: 5 minutes and 5 tries). Only its hash is stored.
- An app's session is a member's session, for staff too. `desk` takes an admin
  or the owner, two-step sign-in, and the password and a code on the page. It
  lasts 7 days instead of 30, goes in the staff log, and never works with a
  typed code.
- An app can't change the password, two-step sign-in, passkeys or the recovery
  email, move ownership, delete the account, sign everything else out, make API
  keys or webhooks, make somebody an admin, or let another app in. `WEBSITE_ONLY` in `api/core/app-sessions.js` is the list; the
  answer is 403 `app_session_not_allowed`.
- Every new app sends its owner a notification. Settings > security lists them,
  and signing one out works at once. So do a new password, signing out
  everywhere and a ban, and the first two take back a yes no app has picked up
  yet. While the module is off no app gets in; phone notifications an app turned
  on go on until its session runs out.
- Kid accounts can't use the typed code, the one part somebody could be talked
  into passing on.

Known limits:

Somebody can send a link with a `port` nothing listens on, and ask for the
address of the page that then doesn't open: the code is in it. The page warns
about that, and it only works for 2 minutes.

Until the phone apps have a signing key, another app on the phone
can claim the `wempos-forum:` or `wempos-forum-admin:` address. It can't use a
code from our app's try, but it could start a try of its own and hope for a
yes. So the page says to go on only if you pressed "sign in" yourself, and the
admin app isn't given out before it uses verified https links.

## Desktop-only features (the web can't have these)

- Notifications while the window is closed: the core's poller reads
  `GET /api/me/notifications` with the session cookie and posts native
  notifications (label + spoiler-masked preview from the API, server-written
  copy only). Click opens `/posts/<id>`.
- Tray with unread badge, run-at-login, check-now, mute toggle.
- Dock badge (macOS) / taskbar flash (Windows) / tray title count (Linux).
- `wempos-forum://posts/123` deep links, registered by the installers.
- One global shortcut to summon the window.
- GPUI renders at native resolution with the site's identity (navy #131b27,
  bubble glyph) but its own layout — this is not a screenshot of the website.

## Scope: full parity v1

In order of build:

1. Feed and thread reading, live updates via `/api/live`.
2. Reply composer: markdown, spoilers, drafts.
3. DMs/chat: conversations, send, live delivery.
4. Uploads: attachments through the existing intake endpoints.
5. Settings: notification prefs (mirrors `/api/me/push/prefs` shape),
   theme, account security.
6. Moderation views: reports queue, cases, hide/unhide — staff-only UI
   behind the same role checks the API enforces (the client renders state;
   the server owns every rule).

## Packaging

| OS | artifacts |
|----|-----------|
| macOS | .dmg, code-signed when certs exist; Notification permission prompt on first run |
| Windows | .exe (NSIS) |
| Linux | .AppImage + .deb + .rpm |

**Trying the phone and the tablet on a Mac.** `clients/desktop/mac-app.sh`
builds "Phone and Tablet Test.app". It's for testing only and doesn't replace the
desktop app: the same code with the cargo feature `phone-test`, in the sizes of a
phone and a tablet, upright and sideways (the Size menu, or Command 1 to 4). It
has its own id (`com.wempos-forum.phone-test`), settings and sign-in. What needs
a real phone isn't in it: the keyboard, sharing, the camera, swiping with a
finger. It needs a Mac; the "Mac app" workflow does it on GitHub's and keeps the
zip with the run. The app has no Apple certificate. A Mac that downloads it says
it couldn't check it for malware, with only "Done" and "Move to Trash". To open
it anyway: press Done, go to System Settings > Privacy & Security, scroll down
to Security, press "Open Anyway" and type the Mac's password. That's once per
download ([Apple's page](https://support.apple.com/en-us/102445), read
2026-12-31). A build made on the same Mac opens right away.

Icons derive from the forum's own bubble glyph; the tray template is the
black-on-transparent variant. Release builds pin the API surface they were
tested against and show the site's stale-build warning if versions drift.

## Repo layout and the old scaffolds

- The Electron scaffold in `desktop/` and the Capacitor scaffold in
  `mobile/` are **removed** when the Rust workspace lands. They were
  research builds; both are dead ends by decisions 1 and 5.
- New workspace lives in `clients/`:
  `clients/core/`, `clients/desktop/`, `clients/mobile/`, `clients/screens/`,
  `clients/wempiler/`, `clients/fonts/`, later `clients/uniffi/` (bindings
  crate).
- The root repo stays Node/pnpm for the server, scripts and tests. The Rust
  workspace is separate toolchain, separate lockfile, own CI job.
- Everything is AGPL-3.0-or-later. GPUI is Apache-2.0 (compatible), every
  crate picked must be too — checked at review, same as the npm side.

## Rules that ride along

- Secrets (`ALTCHA_SECRET`) go in over stdin, never printed, never committed.
- No telemetry, no analytics SDK in the client. Errors stay local; the site
  already has client-error reporting for the web.
- The client never renders post bodies as rich HTML it doesn't understand:
  markdown rendering follows the spoiler-masking law (v4.20) the web
  follows — masks first, render second.
- Every API behavior (visibility law, bans, rate limits, removal clock) is
  owned by the server. The client renders state; it never decides who may
  see what.

## Milestones

1. **Core crate** — reqwest session + Altcha solver + models + live WS, with
   integration tests against `pnpm dev`.
2. **Desktop read** — GPUI feed/threads/notifications, tray, badge, deep
   links. First thing that ships.
3. **Desktop write** — composer, uploads.
4. **Server Altcha mode** — lands before the first packaged release (the
   packaged client must not depend on the desktop header being exempt).
5. **Settings + moderation views.**
6. **Packaging** — dmg/nsis/AppImage+deb+rpm, CI builds.
7. **Mobile** — UniFFI bindings, SwiftUI, then Kotlin.

## Open items noted during design (not decisions)

- GPUI's tray/notification coverage is thinner than Electron's; the client
  leans on `tray-icon` and `notify-rust` crates where GPUI stops. Verified
  per-platform during milestone 2.
- GPUI's iOS target is experimental; milestone 7 starts from the desktop
  core and treats mobile UIs as consumers, which sidesteps it.
- macOS login-item and notification entitlements need a signed build; the
  unsigned dev build runs with a one-time permission prompt.
