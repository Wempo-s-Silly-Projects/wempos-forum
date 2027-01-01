# Public API

Reading what's public needs nothing. With an API key, a program does what its
member can: post, reply, react, save posts and read notifications. Webhooks
call your program when something new happens. There is also an MCP tool server
for AI tools. Hidden posts and content by banned members are never returned.

Examples use `https://wempos-forum.com`; on a self-hosted copy, use that
forum's own address. API keys and webhooks are off until the owner switches
them on (modules `user-api-keys`, `member-api` and `webhooks`, see
[modules.md](modules.md)).

Want a bot? [clients/bot](../clients/bot/README.md) is one that works, with a
client that has every call in it.

## The full description

[`/openapi.json`](https://wempos-forum.com/openapi.json) (OpenAPI 3.1) lists
every address a guest or a key can reach, what goes in, every answer and the
scope a key needs. It is made from `api/public-api/operations.js`, and the
tests hold every answer the real Worker gives against it, so it can't fall
behind. The webhook calls are in it too.

```sh
curl -s 'https://wempos-forum.com/api/posts?board=general'
curl -s 'https://wempos-forum.com/api/search?q=hello'
```

Left out on purpose, because they aren't for you to build on: `/api/relay/`
and `/api/automod/` (the owner's own programs, with their own secrets),
`/api/admin/` (the desk) and `/api/live` (a WebSocket, described below).

## API keys

A member makes a key in Settings, under security: up to 5, each with a name and
the things it may do. The key shows once. Send it on every request:

```sh
curl -s https://wempos-forum.com/api/key/whoami -H 'Authorization: Bearer wk_...'
curl -s https://wempos-forum.com/api/posts/1/replies -H 'Authorization: Bearer wk_...' \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: 7c1f6a0e-one-per-reply' \
  -d '{"body":"hello from a script"}'
```

| Scope | What it opens |
|---|---|
| `whoami` | `GET /api/key/whoami`: whose key it is and what it may do |
| `unread` | `GET /api/key/unread`: how many unread notifications, the same number as the bell on the website. For an admin that can be more than `notifications` lists |
| `read` | Everything a member can read |
| `post` | Make, change, tag and delete your own posts, and their polls |
| `reply` | Reply, and change or delete your own replies |
| `react` | Likes, emoji reactions, help board votes and poll votes |
| `notifications` | Read notifications and mark them as read |
| `saves` | Saved posts, following and muting posts |

What a key can't do:

- It is always a plain member, an admin's or the owner's key too. It never sees
  hidden posts and never reaches the desk.
- It can't touch the account: no password, email, sessions, profile, or other
  keys. Any address without a scope in `/openapi.json` answers 403
  `key_not_allowed`. That includes `GET /api/session`; use `/api/key/whoami`.
- It sends JSON only, so no pictures.
- A kid account's key only has `whoami` and `unread`.
- It has to run on a server or your own computer. Other websites can't use it
  from a browser (the forum sends no CORS headers).

A cookie sent next to a key counts for nothing. A key stops working when its
member is banned, and is deleted when the password changes or is reset, or when
the account is deleted. Only a fingerprint (SHA-256) of it is stored.

`Idempotency-Key` (16 to 128 letters, digits, `-` or `_`) on a new post or reply
means a second try never posts twice: it answers 200 with the first one's id.

### Limits

| Limit | How much |
|---|---|
| One key | 180 requests a minute, and as many for all keys on one internet address |
| Writing | 45 a minute for each kind of write, but 20 for posts and replies together and 30 for likes |
| One member's keys together | 5,000 requests a day |
| Everybody's keys together | 20,000 requests a day |

Days are UTC. The last one is there because the whole forum runs on a free plan
of 100,000 requests a day. Past a limit you get a 429 with `Retry-After` in
seconds; `key_day_limit` as the code means the day is used up. Counting is a
little loose: a few requests more can get through.

| Code | Status | What it means |
|---|---|---|
| `bad_key` | 401 | It starts with `wk_`, but it's no key of this forum, or not anymore |
| `key_scope_missing` | 403 | The key hasn't got the scope for this |
| `key_not_allowed` | 403 | No key can do this here, or the owner has it switched off |
| `key_json_only` | 415 | A key can't send files |
| `key_day_limit` | 429 | Out of requests until 00:00 UTC |

## Webhooks

In Settings, under security, a member can give an `https://` address and pick
what to hear about. At most 2 per member and 12 on the whole forum. Not for kid
accounts. A new one is off until your address has answered "send a test" with a
2xx, and you can test one every 10 seconds.

| Event | When | Who can pick it |
|---|---|---|
| `post.created` | Somebody made a post | everybody |
| `reply.created` | Somebody replied, anywhere | everybody |
| `mention.created` | Somebody wrote your @name | everybody |
| `report.created` | Somebody reported a post or a profile | admins with 2FA |
| `ping` | You pressed "send a test" | everybody |

```json
{"type": "reply.created", "timestamp": "2026-12-31T12:00:00.000Z",
 "data": {"id": 42, "threadId": 7, "parentId": 7, "board": "general", "author": "Wempo", "path": "/posts/42"}}
```

A call never has the words in it, only where to find them, so a post that's
hidden or deleted later doesn't live on in your program. Read it with your key.
You're told about what you could open yourself: nothing hidden, waiting for
review or unlisted, nobody you blocked or who blocked you, and not your own
posts. That's checked again before every try.

Calls are signed the [Standard Webhooks](https://www.standardwebhooks.com) way,
so its libraries work. `webhook-signature` is `v1,` and the base64
HMAC-SHA256 of `<webhook-id>.<webhook-timestamp>.<body>`, with the part of your
secret after `whsec_`, decoded from base64, as the key. Check it, and refuse
calls with an old timestamp. The same `webhook-id` can come more than once.

Answer with a 2xx within 5 seconds. Anything else is tried again after 1, 4 and
16 minutes, but not after 5 failures in a row. 410 switches the webhook off, and so do 20 failed tries in
a row; "send a test" switches it back on. Redirects aren't followed. A changed
or reset password, and signing out everywhere else, delete your webhooks and
your keys.

## Signing in through the browser

The forum's own apps can send people to the website to sign in, and get a
session of their own back. That's only for those apps; a script of yours uses an
API key. How it works is in
[native-clients.md](native-clients.md#signing-in-through-the-browser).

## Signing in without a browser

Apps that sign people in themselves use the same addresses as the website.

1. `GET /api/session` gives a `csrfToken` and a cookie. Keep both, and send the
   token as `X-CSRF-Token` and the forum's own address as `Origin` on every
   write.
2. `POST /api/auth/login` with `username` and `password` answers with the user
   and a new `csrfToken`, or with `{"totpRequired": true, "challenge": "..."}`.
3. In that case, `POST /api/auth/totp` with the challenge and the six digits.

The check that keeps bots out can answer first. On a forum that runs Anubis
(wempos-forum.com does), that needs a browser. A forum with Altcha gives apps a
puzzle instead: send `X-Wempo-Client: <app>/<version>`, solve the challenge in
the 403 and ask again with `X-Altcha-Solution`. See
[native-clients.md](native-clients.md). Requests with an API key skip this.

## Live updates

`GET /api/live` with `Upgrade: websocket` and the forum's address as `Origin`
opens a connection that says when something changed. It works for guests and
for a session cookie, not for keys. It can be missing (404) or resting (503);
poll in that case. Messages are JSON, `t` says which kind:

| Message | What it means |
|---|---|
| `{"t":"hello","gap","online"?,"unread"?,"build"}` | Connected. `gap` is true when you may have missed something, so ask again |
| `{"t":"reply","id","parent","root","n"}` | A new reply on the post you watch |
| `{"t":"unread","count"}` | Your unread notifications |
| `{"t":"roster","online"}` | Who's online |
| `{"t":"hb","build"}` | Every 50 seconds: the line is alive |

To watch a post, send `{"watch": 42}` with its id; `{"watch": 0}` stops.
Close code 4000 means connect again, 1008 means you sent too much (60 messages
a minute).

## Errors

Errors answer JSON like `{"error": "couldn't find that.", "code": "..."}`
(`code` only when the message has one). Send
`Accept: application/problem+json` (ranked at least as high as
`application/json`) to get an [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)
problem document instead. It adds `type` (`about:blank`), `title` (the HTTP
status phrase), `status`, `detail` and `retryable`, plus `retry_after` in
seconds when the server sent `Retry-After` (the same name Cloudflare's own
error pages use). `retryable` and `retry_after` are separate: an error can
be retryable with no known delay, so check `retryable` first. The old fields (`error`, `code`
and any others) stay in it as extension members. Error responses say
`Vary: Accept`.

```json
{"error": "slow down", "code": "rate_limited",
 "type": "about:blank", "title": "Too Many Requests", "status": 429,
 "detail": "slow down", "retryable": true, "retry_after": 30}
```

```sh
curl -s -H 'Accept: application/problem+json' 'https://wempos-forum.com/api/posts/0'
```

## MCP tool server

`/mcp` speaks MCP over stateless streamable HTTP: POST one JSON-RPC message
(or a batch) per request. To see the available tools, send the standard
`tools/list` call:

```sh
curl -s https://wempos-forum.com/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Anyone can use the public read tools (`search_posts`, `recent_posts`,
`list_board`, `get_post`). Write tools appear only to
requests carrying a valid agent token; agent tokens are set up by the
instance owner and are never published.

## Discovery

- [`/.well-known/api-catalog`](https://wempos-forum.com/.well-known/api-catalog)
  — an RFC 9727 linkset pointing at the OpenAPI document and the status
  endpoint.
- `/.well-known/mcp/server-card.json` — the MCP server's card.
- [`/auth.md`](https://wempos-forum.com/auth.md) — how sign-in works.
