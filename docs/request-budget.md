# Request budget: what an open tab costs

The free Workers plan allows **100,000 requests a day for the whole account**. Every timer that calls the Worker counts against it, so this page lists them all, what each costs per hour, and what changed on 2026-12-26.

Counted from the code in `public/js/` (timers that end in an `api()` call). One-off requests made when a page loads aren't covered here, only the repeating ones.

## The live connection

With the live connection (`api/live/`, `public/js/core/live.js`; on for beta only, the live site still polls), a visible tab holds **one WebSocket** to one Durable Object, the hub, and the timers below stand still while it's up. The hub tells the tab when a reply or a notification lands, who's online, and which build is running. A signal carries ids and counts, never text: the page then asks the normal routes, which apply every privacy rule again. When the socket can't open or goes quiet, every timer below starts again by itself, so the rest of this page is what the **fallback** costs.

| Viewer, one visible tab | Polling, req/h | Live, Worker req/h |
|---|---|---|
| Guest | 72 | about 0.3 |
| Member | 72 | about 0.3 |

The 0.3 is the socket being renewed every 3 to 4 hours. On top of that come one connect per full page load, one when a tab comes back after more than 5 minutes hidden, one read per tab that has the post open when a reply lands there, and one hub request per write on the forum.

**500 idle tabs, all day**, against the free plan's limits:

| Free limit, per day | Polling | Live |
|---|---|---|
| 100,000 Worker requests | 864,000 | about 3,500 |
| 100,000 Durable Object requests | 0 | about 5,300 (connects, plus a heartbeat every 50 s) |
| 13,000 GB-s of Durable Object time | 0 | at most 11,060, and that's if it never slept |
| 5,000,000 D1 rows read, for the hub | | about 7,000 for heartbeats, at most 1,450,000 for the roster |

With the `lookout` module on, the hub's class gets one more object that is asked once a minute: 1,440 Durable Object requests a day, whether anybody is online or not.

The roster figure is with 500 different members online all day. It's read about every 5 minutes at that size, and more often when fewer are online.

Measured on 2026-12-27 with `scripts/live-soak.js` (local Workers engine, real D1 meter): 500 members connected in 3 s and none dropped. With 249 of them reading one post, each reply had reached every one of them by the time its author heard it was saved. A heartbeat read 4 rows and a new reply 12. In a real browser, on the TypeScript version, the reply was on the other screen 98 to 209 ms after it was saved. Those are local times; the internet adds its own.

## Ready-made pages

With [ready-made pages](ready-pages.md) on, a guest's page asks the Worker nothing, so the guest rows on this page are 0. What it costs instead, per day:

| What | Free limit | Cost |
|---|---|---|
| Durable Object requests | 100,000 | 1,440 for the look every minute, 1 per write, 1 per page or picture made (a new reply is about 10 pages) |
| Durable Object rows written | 100,000 | about 20 per publish, at most one publish every 30 s for new posts. Everything from nothing with 12,000 threads: 43,600 |
| D1 rows read | 5,000,000 | what the forum reads for one guest, once per page made instead of once per visit |

Everything is made again after a release. With 12,000 threads that's about 14,500 pages, so don't release a big forum many times a day.

## Every repeating request

| Timer | Where | Interval | Who | Paused when hidden? | Visible tab, req/h | Hidden tab, req/h |
|---|---|---|---|---|---|---|
| Who's online roster (`GET /api/presence`) | `online/who-online.js` | 60 s | everyone | yes | 60 | 0 |
| Presence heartbeat (`POST /api/presence`) | `online/who-online.js` | 60 s | members | yes | 60 → **0** (folded into the roster call) | 0 |
| Stale-build check (`GET /api/version`) | `core/build.js` | 5 min, stops once the reload banner shows | everyone | yes | 12 | 0 |

Timers that never call the Worker (left alone): the ban countdown (`members/banned.js`, 1 s, text only), draft autosave debounce (`write/draft-store.js`, runs only while typing), search and mention debounces, tooltip and copy-button timers, the Saturday Fools midnight timer.

Hidden tabs were already making no polling requests before this change: every timer checked `document.hidden`. What's new is that a tab coming back **catches up right away** if its data is older than the interval, then keeps the normal rhythm.

## What changed

1. **One request a minute for presence, not two.** A signed-in tab's heartbeat now asks for the roster back (`POST /api/presence` with `{ "roster": true }`). The server reads the roster first, then writes the heartbeat, which is the same order the old GET-then-POST pair ran in. So the list is exactly what the old GET returned: same window, invisible members still hidden, banned members still dropped, blocks still filtered both ways (staff and guests unfiltered). If the heartbeat fails (a 429, or an older Worker that answers without a roster), the tab falls back to the plain GET, so the roster shows whenever it showed before. A plain heartbeat without the flag still answers `{ ok, invisible }`.
2. **All tabs of one browser share each poll** (`public/js/core/poll.js`). Each visible tab sets its next check for "last answer + interval". The check runs inside a Web Lock and re-reads the time of the last answer, which is kept in localStorage (only a timestamp, never the data). Only the first tab to get there makes the request. The answer goes to the other tabs over a BroadcastChannel, which never leaves the device. A tab opened next to a fresh answer asks its peers for it instead of fetching. If the tab that's doing the polling closes or hides, another visible tab takes over within one interval. Without Web Locks, BroadcastChannel or localStorage, every tab polls on its own as before.
3. **Data is as fresh as before.** No interval was made longer, and no visible tab shows an answer older than its interval. The shared poll covers who's online (one per viewer: guests together, each member separately because of blocks) and the stale-build check.

## Requests per hour, before and after

Polling only.

| Viewer, tabs | Before | After |
|---|---|---|
| Guest, 1 visible tab | 72 | 72 |
| Guest, 3 visible tabs | 216 | 72 |
| Member, 1 visible tab | 132 | 72 |
| Member, 3 visible tabs | 396 | 72 |
| Any viewer, hidden tab | 0 | 0 |

The earlier measurement of about 130 requests an hour for a member tab matches the "before" number.

A new tab opened next to a fresh answer also skips its first roster request and heartbeat (2 requests). The boot requests that decide what to show (`/api/session`, the version tag) are unchanged.

Database cost: `GET /api/presence` reads exactly what it read before. The harness probe `presence` gives identical bodies and rows for all five viewers. The roster query was already an index range on `presence(last_seen, invisible)`, so its cost grows with the number of members online, not with the total number of members. The folded heartbeat saves one request's fixed overhead each minute (the maintenance-state, site-settings and session reads).

## For Wempo to decide: longer intervals

Making intervals longer would trade freshness for requests. That's your call, so nothing here is switched on. Per visible member, per hour, after this change:

| Change | Freshness | Saves per visible member-hour |
|---|---|---|
| Who's online 60 s → 120 s (heartbeat too; the 300 s "online" window still covers it) | list up to 2 min old | 30 |
| Stale-build check 5 min → 15 min | reload banner up to 15 min late | 8 |
| Both | | 38 (72 → 34) |

Rough daily total, if each of 500 members has a visible tab open for about 30 minutes a day: polling went from about 33,000 requests to about 18,000. With both longer intervals it would be about 8,500. Those are just the repeating polls, before any page views or crawler traffic.

## One request per page view

The page's document already carries the answers every page asks for on start-up, as JSON in `<script type="application/json" id="boot-data">` (`api/boot-island.js`): setup status, build stamp, session, community emoji, moderation notices, who's online for guests, and on a thread page the thread itself. Each answer goes through the same checks a separate request would, and is handed out once (`public/js/early-fetch.js`).

| Page | Guest | Member |
|---|---|---|
| Home or a board | 7 → **2** | 8 → **3** |
| A thread | 8 → **1** | 10 → **2** |

Counted in Chromium on a local forum. A feed stays its own request, because the document and a feed together would come close to the free plan's 50 database queries per request. A member's extra request is the presence heartbeat, which `online/who-online.js` sends. Robots never run the page's scripts, so they get no answers in the page; a headless browser counts as one unless you give it a normal user agent.

## One download for the scripts

A first visit used to ask for every script on its own. Now `js/boot-loader.js` first has the service worker (`public/sw.js`) fetch `/js/app-pack-start.bin`: the scripts a page starts with, and English, about 160 KB, with only the comments taken out. The browser then gets each file from that. Once the page runs, `/js/app-pack-rest.bin` brings everything else for later pages and for offline. `scripts/app-pack.js` makes both before every deploy and local start, so there's nothing to do by hand. The first one has a limit of 170 KB (`tests/app-pack.test.js`).

- One build never mixes with another: a tab keeps the build that served it, and an old tab that needs a script nobody has any more loads the page again.
- Without a service worker, or without the archives, the same files load one by one.
- A script the app loads on nearly every visit, but only on demand, belongs in `EARLY` in `scripts/app-pack.js`. `tests/e2e/start-up.e2e.js` fails when a home page fetches one on its own. `pnpm e2e:phone` opens the pages listed in `tests/e2e/phone-speed.phone.js` on a slow phone: a first visit has a most for its time, size and number of requests, a return visit for its time.

## Database writes: reading is free

The free plan allows 100,000 rows written a day, so a guest who only reads writes none (`tests/guest-reading.test.js`).

- **Guest sessions aren't stored.** With `PASSWORD_PEPPER` set, a guest cookie carries its own issue time, and its CSRF token is an HMAC of the cookie (`api/core/auth.js`). Signing in stores a used-up marker, so a guest cookie can start one member session only. Without the pepper, guests get a stored session as before.
- **Counts go out in batches.** Views, page views, referrers and web vitals are held in memory and written about once a minute (`api/core/write-behind.js`). A view count can be up to a minute behind on other servers, and counts still in memory are lost when Cloudflare shuts that copy of the Worker down.
- **The minute cron writes only when something changed.** A healthy check on a calm forum only updates its time, every five minutes, and due timers and reminders are found through an index. One question asks for all of them at once whether post timers, reminders, Lookout or an import have work (`WAITING` in `api/scheduled.js`), so a quiet minute runs none of the four.

## What each route may cost

`tests/route-budgets.json` holds a ceiling for every GET route and five kinds of viewer: how many statements it may take and how many rows it may read on two made-up forums, a small one and one with 100,000 posts. The free plan's hard limit is 50 queries in one request (a `batch()` counts as one).

`tests/route-budget.test.js` runs the real Worker on Cloudflare's own local database engine and checks the small forum on every test run. A route that got dearer fails, and so does a new route, page or document without a ceiling.

| To | Run |
|---|---|
| See what every route costs | `node scripts/cost/route-budget.js`, or with `--scale prod` for the big forum |
| Keep new numbers | the same with `--write`, once for each size |
| Add routes that have no ceiling yet | `node scripts/cost/route-budget.js --discover`, then `--write` |
| Show that a change made things cheaper and changed nothing else | `scripts/cost/measure.js` before and after, then `scripts/cost/compare.js` |
| See what a crawl costs | `scripts/cost/crawl.js` ([crawler budget](crawler-budget.md)) |
| Test the live connection with 500 open tabs | `node scripts/live-soak.js`, about two minutes |

| Replay a whole day with 500 members on the big forum | `node scripts/cost/day.js`, about ten minutes |

## Numbers that need every post

The leaderboard, the member list and the about page need counts over every post and reaction (`api/member-counts.js`).

- **A small forum** (up to 750 posts and reactions) counts when somebody asks, and visitors share the result for five minutes.
- **A bigger one** counts in the scheduled job, for all periods at once, and keeps the numbers in `site_settings` (`member_counts.*`). The more there is to count, the longer they stay: about an hour with 9,000 posts and reactions, about 28 hours with 250,000. So on a big forum a new post shows up in those numbers later, sometimes a day later.
- **Who is on a list is never stored.** Bans, hidden profiles, kid accounts, blocks and new names count the moment the page is asked for. Somebody who joined after the count is on the list with zeros, within the hour.

## A whole day, replayed

`scripts/cost/day.js` sends the real Worker everything 500 members, 500 guests and 500 robot visits do in a day, with the scheduled jobs, on the made-up forum with 100,000 posts. Database rows read are what runs out first. On 2026-12-31, with tabs that poll:

| | A day | Free plan |
|---|---|---|
| Rows read | 3.90 million (78%) | 5 million |
| Requests | 25,494 (25%) | 100,000 |
| Rows written | 27,927 (28%) | 100,000 |

- The day before this work read 87.2 million rows. Counting for the leaderboard and the member list was nearly all of it.
- Without `0290_reactions_by_member.sql` it's about 0.75 million more: Rewind then reads 160,000 rows each time.
- With the live connection instead of polling the rows stay about the same, and the requests halve to 13,000.
- The dearest parts are the scheduled job (1.3 million, one count of 1 million), search (0.63 million, mostly words that find nobody), the post list and the threads.
- Every request needs the owner's settings. An isolate keeps them, and after three seconds asks only whether anything was saved (`api/core/owner-config.js`). The replay is one isolate and Cloudflare runs several, so the real day is somewhat dearer.
