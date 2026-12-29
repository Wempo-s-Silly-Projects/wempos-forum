# Public API

Wempo's Forum has a small, read-only API for public content, plus an MCP
tool server for automated readers. Neither needs an account to read. Hidden
posts and content by banned members are never returned. Examples below use
`https://wempos-forum.com`; on a self-hosted copy, use that forum's own
address.

## Read API

The full description is an OpenAPI 3.1 document at
[`/openapi.json`](https://wempos-forum.com/openapi.json).

| Path | What it returns |
|---|---|
| `GET /api/posts` | Recent public threads, newest activity first (`board` and `before` cursor optional) |
| `GET /api/posts/{id}` | One public post with its first page of public replies |
| `GET /api/posts/{id}/replies` | Public direct replies to a post, 100 per page (`before` cursor optional) |
| `GET /api/search` | Members and public thread text matching `q` (`by` and `in=replies` optional) |
| `GET /api/version` | The deployed version and commit |
| `GET /api/version/schema` | The names of the database migrations applied on this forum |

```sh
curl -s 'https://wempos-forum.com/api/posts?board=general'
curl -s 'https://wempos-forum.com/api/search?q=hello'
```

Writes need a signed-in browser session and are not part of this API.

### Errors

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
`list_board`, `get_post`, `lobby_read`). Write tools appear only to
requests carrying a valid agent token; agent tokens are set up by the
instance owner and are never published.

## Discovery

- [`/.well-known/api-catalog`](https://wempos-forum.com/.well-known/api-catalog)
  — an RFC 9727 linkset pointing at the OpenAPI document and the status
  endpoint.
- `/.well-known/mcp/server-card.json` — the MCP server's card.
- [`/auth.md`](https://wempos-forum.com/auth.md) — how sign-in works.
