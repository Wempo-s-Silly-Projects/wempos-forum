# the daily crawler budget

crawlers and AI agents get a fixed share of the free plan's daily allowance. once
they've used it, they get a `503` until 00:00 UTC. signed-in members never count
and are never blocked, so the forum keeps working for them on a day a crawler
goes wild.

why: the free plan's limits are per account, per day: **100,000 Worker requests**
and **5,000,000 D1 rows read**. on 2026-12-16 Cloudflare's own AI Search crawler
made about 170k requests (Error 1027, site down), and on 2026-12-17 a load test of
about 800 page requests read 5M rows (error 7500, site down). both times members
lost the forum too.

code: `api/core/crawler-budget.ts`, wired in `worker.ts` (`withCrawlerBudget`
wraps every request), the crawler copies in `api/core/edge-cache.ts`, table
`crawler_budget` (migration 0152), setting `crawler_share_percent`, tests in
`tests/crawler-budget.test.ts`.

## who counts as what

| class | how it's decided | what happens |
|---|---|---|
| member | a valid `__Host-wempo_session` cookie or agent token | nothing. never counted, never blocked. |
| guest | no session, a browser user agent (`Mozilla`/`Opera`, no robot words), an ordinary page or API path | nothing new. Anubis decides, as before. |
| bot | no valid session, and a robot user agent (or none), or an agent surface | counted; refused once the share is spent. |

agent surfaces: `/mcp`, `/a2a`, `/feed.xml`, `/c/<board>/feed.xml`, `/llms.txt`,
`/sitemap.xml`, `/robots.txt`, `/openapi.json`, `/auth.md`, everything under
`/.well-known/`, and any request whose `Accept` asks for `text/markdown`. these
are answered before Anubis, so they're where crawlers spend D1 without a
challenge.

the session is only read when a request already looks like a robot and carries
a session cookie or an `Authorization` header (one D1 read, about 2 rows).
a browser on a normal page costs the budget nothing at all.

not counted at all: the server-to-server paths with their own secrets
(`/api/automod/`, `/api/relay/`, `/api/chat-link/`, `/api/key/`), the same list
Anubis skips.

## the share

site setting `crawler_share_percent` (admin → site settings → spam), default
**20**: bots may use 20% of 100k requests (20,000) and 20% of 5M rows read
(1,000,000) per UTC day. whichever runs out first closes the day for bots.
0 turns every crawler away; 100 lets them use all of it.

past the share, bots get:

- `503`, `Retry-After: <seconds until 00:00 UTC>`, `Cache-Control: no-store`;
- `/mcp` and `/a2a`: a JSON-RPC error; `/api/*`: `{"error": ..., "code": "crawler_budget"}`;
  everything else: one line of plain text.

no D1 read happens for a refused request.

## how counting works (and what it costs)

each Worker isolate keeps a tally in memory: bot requests served, D1 rows those
requests read (from D1's own `meta.rows_read`, counted by a wrapper only bot
requests get), and requests refused. it adds the tally to the day's row with
one upsert (`INSERT ... ON CONFLICT DO UPDATE ... RETURNING`) every 25 bot
requests or 30 seconds, whichever comes first, and reads the day's total back
from the same statement. a fresh isolate flushes on its first bot request to
learn the total. the share itself is re-read from settings at most every
5 minutes.

cost of the counting: about one D1 row written and one read per 25 bot requests
per isolate (at the 20% share that's at most ~800 writes a day for the counted
requests, out of 100k free), plus one settings read per flush at most every
5 minutes. old days are pruned after 35 days.

**it's approximate, on purpose.** the total lives in D1 and each isolate only
learns it when it flushes, so the cut-off can land up to 25 requests late per
live isolate, and an isolate that dies drops its last unflushed counts. the
upsert and the settings read themselves aren't added to the tally.

## the per-IP limiter

`BOT_RATE_LIMITER` (`[[ratelimits]]`, 60 requests per 60 s per client IP, in
all four wrangler environments) turns away a single hammering bot address with
a `429` before it can eat the whole share in minutes. like every
`[[ratelimits]]` binding it's counted per Cloudflare location and approximate,
and a crawler that spreads over many addresses walks right past it. the daily
share is the real cap. members never meet it.

## crawler copies in the edge cache

guest documents (markdown pages, feeds, sitemap) and guest JSON are cached per
colo with `guest_cache_gen` in the key, so a hide or ban drops them at once.
but every new post bumps the generation too, so on a busy day each bump made the
next crawler request per colo rebuild a 4-5k-row sitemap or feed. bot requests
now get their own copy that ignores the generation and lives 60 seconds
(`CRAWLER_EDGE_TTL_SECONDS`), with no D1 read on a hit. people never read or
write these copies. trade-off: a post hidden by moderation can stay in the
crawler copy for up to 60 s (the documents already say `max-age=60` to
everyone downstream).

## what it can't do

- **a refused request still costs one Worker request.** the Worker has to run to
  say no. only Cloudflare's own rules, which run before the Worker, keep a
  crawler from spending the 100k requests: WAF custom rules, Bot Fight Mode, AI
  crawl control (block AI crawlers), one free rate-limiting rule. all of those are
  dashboard settings on the free plan; this code doesn't touch them.
- a crawler with a browser user agent on ordinary pages counts as a guest here.
  Anubis still weighs it (browser user agents get challenged), so it costs a
  Durable Object request but no D1.
- a member's own agent token is a member: a runaway member script isn't capped
  by this.

## measuring

`node scripts/cost/measure.ts <root> <forum.sqlite> <out>` has crawl probes
(`crawl-*`, a robot user agent on pages and agent surfaces, and
`browser-html-post` for comparison). `node scripts/cost/crawl.ts <root>
<forum.sqlite> <work> [rounds]` runs a crawl with one colo's edge cache
modelled and a member write before each round, then spends a 1% share and shows
the cut-off; run it against `/tmp/claude-0/cost/base` for the old numbers.

## looking at today's numbers

```sql
SELECT day, requests, rows_read, blocked FROM crawler_budget ORDER BY day DESC LIMIT 7;
```

(read-only; against production only under the usual rules.)
