# Request budget: what an open tab costs

The free Workers plan allows **100,000 requests a day for the whole account**, and Wempo Chat uses the same allowance. Every timer that calls the Worker counts against it, so this page lists them all, what each costs per hour, and what changed on 2026-12-26.

Counted from the code in `src/client/` (timers with `setInterval`/`setTimeout` that end in an `api()` call). One-off requests made when a page loads aren't covered here, only the repeating ones.

## The live connection

With the live connection (`api/live/`, `src/client/live.ts`; on for beta only, the live site still polls), a visible tab holds **one WebSocket** to one Durable Object, the hub, and the timers below stand still while it's up. The hub tells the tab when a reply, a notification or a chat message lands, who's online, and which build is running. A signal carries ids and counts, never text: the page then asks the normal routes, which apply every privacy rule again. When the socket can't open or goes quiet, every timer below starts again by itself, so the rest of this page is what the **fallback** costs.

| Viewer, one visible tab | Polling, req/h | Live, Worker req/h |
|---|---|---|
| Guest | 72 | about 0.3 |
| Member, chat off | 72 | about 0.3 |
| Member, chat on, panel closed | 192 | about 0.3 |

The 0.3 is the socket being renewed every 3 to 4 hours. On top of that come one connect per full page load, one when a tab comes back after more than 5 minutes hidden, one read per tab that has the post open when a reply lands there, and one hub request per write on the forum. With the chat panel open it still checks now and then: conversations every 30 s and the lobby every 60 s, instead of 5 s and 15 s.

**500 idle tabs, all day**, against the free plan's limits:

| Free limit, per day | Polling (chat off) | Live |
|---|---|---|
| 100,000 Worker requests | 864,000 | about 3,500 |
| 100,000 Durable Object requests | 0 | about 5,300 (connects, plus a heartbeat every 50 s) |
| 13,000 GB-s of Durable Object time | 0 | at most 11,060, and that's if it never slept |
| 5,000,000 D1 rows read, for the hub | | about 17,000 for heartbeats, at most 1,450,000 for the roster |

The roster figure is with 500 different members online all day. It's read about every 5 minutes at that size, and more often when fewer are online.

Measured on 2026-12-26 with `node scripts/live-soak.ts` (local Workers engine, real D1 meter): 500 members connected in 3 s and none dropped. With 249 of them reading one post, each reply reached every one of them within 8 ms of being saved. A heartbeat read 10 rows and a new reply 18. In a real browser the reply was on the other screen 98 to 209 ms after it was saved (`tests/e2e/live.e2e.ts`). Those are local times; the internet adds its own.

## Every repeating request

| Timer | Where | Interval | Who | Paused when hidden? | Visible tab, req/h | Hidden tab, req/h |
|---|---|---|---|---|---|---|
| Who's online roster (`GET /api/presence`) | `who-online.ts` | 60 s | everyone | yes | 60 | 0 |
| Presence heartbeat (`POST /api/presence`) | `who-online.ts` | 60 s | members | yes | 60 → **0** (folded into the roster call) | 0 |
| Stale-build check (`GET /api/version`) | `app.ts` (`fillVersionTag`) | 5 min, stops once the reload banner shows | everyone | yes | 12 | 0 |
| Chat unread badge (`GET /api/dm/threads`) | `chat-widget.ts` | 30 s while the chat panel is closed | members, with the `chat` module on | yes | 120 | 0 |
| Chat panel refresh (`GET /api/dm/threads`, plus the open thread) | `chat-widget.ts` | 5 s while the panel is open | members | yes | 720 to 1,440 | 0 |
| Lobby stream (`GET /api/chat`) | `chat-widget.ts` | 15 s while the panel is open | members | yes | 240 | 0 |

Timers that never call the Worker (left alone): the ban countdown (`banned.ts`, 1 s, text only), draft autosave debounce (`server-drafts.ts`, runs only while typing), search and mention debounces, tooltip and copy-button timers, the Saturday Fools midnight timer.

Hidden tabs were already making no polling requests before this change: every timer checked `document.hidden`. What's new is that a tab coming back **catches up right away** if its data is older than the interval, then keeps the normal rhythm.

## What changed

1. **One request a minute for presence, not two.** A signed-in tab's heartbeat now asks for the roster back (`POST /api/presence` with `{ "roster": true }`). The server reads the roster first, then writes the heartbeat, which is the same order the old GET-then-POST pair ran in. So the list is exactly what the old GET returned: same window, invisible members still hidden, banned members still dropped, blocks still filtered both ways (staff and guests unfiltered). If the heartbeat fails (a 429, or an older Worker that answers without a roster), the tab falls back to the plain GET, so the roster shows whenever it showed before. A plain heartbeat without the flag still answers `{ ok, invisible }`. Tests: `tests/presence-fold.test.ts`.
2. **All tabs of one browser share each poll** (`src/client/shared-poll.ts`). Each visible tab sets its next check for "last answer + interval". The check runs inside a Web Lock and re-reads the time of the last answer, which is kept in localStorage (only a timestamp, never the data). Only the first tab to get there makes the request. The answer goes to the other tabs over a BroadcastChannel, which never leaves the device. A tab opened next to a fresh answer asks its peers for it instead of fetching. If the tab that's doing the polling closes or hides, another visible tab takes over within one interval. Without Web Locks, BroadcastChannel or localStorage, every tab polls on its own as before. Tests: `tests/shared-poll.test.ts`.
3. **Data is as fresh as before.** No interval was made longer, and no visible tab shows an answer older than its interval. The shared poll covers who's online (one per viewer: guests together, each member separately because of blocks), the chat unread badge (one per member, skipped while that tab's panel is open, like before) and the stale-build check.

The chat panel's own 5 s and 15 s polls aren't shared. They only run while someone has the panel open and is chatting.

## Requests per hour, before and after

Polling only (panel closed). "Chat on" is for when the owner has the `chat` module switched on.

| Viewer, tabs | Before | After |
|---|---|---|
| Guest, 1 visible tab | 72 | 72 |
| Guest, 3 visible tabs | 216 | 72 |
| Member, 1 visible tab (chat off) | 132 | 72 |
| Member, 1 visible tab (chat on) | 252 | 192 |
| Member, 3 visible tabs (chat off) | 396 | 72 |
| Member, 3 visible tabs (chat on) | 756 | 192 |
| Any viewer, hidden tab | 0 | 0 |

The earlier measurement of about 130 requests an hour for a member tab matches the "chat off" row.

A new tab opened next to a fresh answer also skips its first roster request and heartbeat (2 requests). The boot requests that decide what to show (`/api/session`, the version tag, the chat widget's first `/api/dm/threads` and `/api/chat`) are unchanged.

Database cost: `GET /api/presence` reads exactly what it read before. The harness probe `presence` gives identical bodies and rows for all five viewers. The roster query was already an index range on `presence(last_seen, invisible)`, so its cost grows with the number of members online, not with the total number of members. The folded heartbeat saves one request's fixed overhead each minute (the maintenance-state, site-settings and session reads).

## For Wempo to decide: longer intervals

Making intervals longer would trade freshness for requests. That's your call, so nothing here is switched on. Per visible member, per hour, after this change:

| Change | Freshness | Saves per visible member-hour |
|---|---|---|
| Who's online 60 s → 120 s (heartbeat too; the 300 s "online" window still covers it) | list up to 2 min old | 30 |
| Chat unread badge 30 s → 60 s | badge up to 1 min late | 60 |
| Stale-build check 5 min → 15 min | reload banner up to 15 min late | 8 |
| All three | | 98 (192 → 94 with chat on, 72 → 34 with chat off) |

Rough daily total, if each of 500 members has a visible tab open for about 30 minutes a day: polling went from about 63,000 requests (chat on) or 33,000 (chat off) to about 48,000 or 18,000. With all three longer intervals it would be about 23,500 or 8,500. Those are just the repeating polls, before any page views or crawler traffic.

## One request per page view

The page's document already carries the answers every page asks for on start-up, as JSON in `<script type="application/json" id="boot-data">` (`api/boot-island.ts`): setup status, build stamp, session, community emoji, moderation notices, who's online for guests, and on a thread page the thread itself. Each answer goes through the same checks a separate request would, and is handed out once (`src/client/early-fetch.ts`).

| Page | Guest | Member |
|---|---|---|
| Home or a board | 7 → **2** | 8 → **3** |
| A thread | 8 → **1** | 10 → **2** |

The first posts are also painted in the HTML (`api/first-screen.ts`). A thread is painted from the island's own answer, so it's read once. A feed is read once for the paint and once by the page: with 100,000 posts, a member's home view reads about 1,830 rows, up from about 1,240 (2026-12-26). Guests' feeds come from the shared copy both times. The painted feed leaves out reply previews for members, which cost one query per card. A member's page takes 30 to 35 database queries, counting each statement of a batch (2026-12-26); `tests/boot-island.test.ts` stops at 45.

Counted in Chromium on a local forum. A feed stays its own request, so the page always gets a fresh one and the document stays small. A member's extra request is the presence heartbeat, which `who-online.ts` sends. Robots never run the page's scripts, so they get no answers in the page; a headless browser counts as one unless you give it a normal user agent.

## Database writes: reading is free

The free plan allows 100,000 rows written a day, so a guest who only reads writes none (`tests/guest-zero-writes.test.ts`).

- **Guest sessions aren't stored.** With `PASSWORD_PEPPER` set, a guest cookie carries its own issue time, and its CSRF token is an HMAC of the cookie (`api/core/auth.ts`). Signing in stores a used-up marker, so a guest cookie can start one member session only. Without the pepper, guests get a stored session as before.
- **Counts go out in batches.** Views, page views, referrers and web vitals are held in memory and written about once a minute (`api/core/write-behind.ts`). A view count can be up to a minute behind on other servers, and counts still in memory are lost when Cloudflare shuts that copy of the Worker down.
- **The minute cron writes only when something changed.** A healthy check on a calm forum only updates its time, every five minutes, and due timers and reminders are found through an index.

## The budget test: every route has a ceiling

`tests/route-budget.test.ts` seeds a made-up forum, asks the real worker for every GET route as five kinds of viewer, and compares D1's own numbers with `tests/route-budgets.json`. It fails when a route takes more statements or rows than its budget, passes 50 queries in one request (a `batch()` counts as one), starts more requests per page view, or has no budget at all.

- Made a route cheaper, or more expensive on purpose? `node scripts/cost/route-budget.ts --scale ci --write`, then the same with `--scale prod`, and look at the diff.
- `--scale prod` seeds 100,000 posts, to show which routes grow with the forum. The budgets are for a cold cache, so the shared copies described next don't show up in them.

The routes that read every post (leaderboard, member list, the about page's counts) share one five-minute copy between everyone who would get the guests' answer. Members with a block pair or a hidden profile, and staff on the member list, get their own.
