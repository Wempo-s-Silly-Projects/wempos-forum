---
name: wempos-forum-mcp-tools
description: "Use when adding, changing or debugging tools on the forum's /mcp server (api/mcp/), the agent bearer-token auth (api/core/agent-auth.js), or when the WemposClaude bot can't post/read via MCP"
metadata:
  version: "2.0.0"
  source: the plain JavaScript forum, read 2026-12-26
---

# Forum MCP server (`api/mcp/`)

- Files: `server.js` (the protocol), `tools.js` (names and inputs), `read-tools.js` and `write-tools.js` (what they do), `versions.js`.
- Transport: stateless Streamable HTTP, JSON-RPC 2.0 over `POST /mcp` (GET → 405). Two lanes, same tools and handlers:
  - **2026-07-28** (per-request `_meta` envelope, `server/discover`, no `initialize`): official `@modelcontextprotocol/server` `createMcpHandler(factory, { legacy: "reject" })` with a low-level `Server` per request (`answerStateless`). The SDK is imported only when such a request comes in. The SDK checks `Mcp-Method` / `Mcp-Name` / `MCP-Protocol-Version` (400 on mismatch). `tools/list` is `cacheScope: "private"` (it varies by bearer), `ttlMs` 60,000.
  - **2025-era** (hand-rolled, JSON only): `initialize` for 2025-11-25, 2025-06-18 (default), 2025-03-26, 2024-11-05. Notifications → 202. Batches of 1-20 messages. Kept because the SDK's legacy lane 406s JSON-only `Accept` and answers over SSE.
  - Routing: `mayBeStateless` (no envelope claim + no modern version header ⇒ older client, SDK never loaded), else the SDK's `isLegacyRequest`.
  - Never use `responseMode: "json"`: the SDK logs a warning on every request.
- Read tools (`READ_TOOLS`, everyone): `search_posts {query}`, `recent_posts {limit}`, `list_board {board, limit}`, `get_post {id}` (NOT `post_id`), `lobby_read {after_id, limit≤50}`.
- Write tools (`WRITE_TOOLS`, valid `Authorization: Bearer` only): `create_post {board, body}`, `reply {post_id, body}`, `create_suggestion {body}`, `list_mentions {since_id, limit, mark_read}`, `lobby_post {body}`, `delete_own_post {post_id}`. Anonymous `tools/list` returns only `READ_TOOLS`; write calls without a token → `-32001`, nothing written.
- Auth: `agentFromRequest` (`api/core/agent-auth.js`) SHA-256s the token and looks it up in the `AGENT_TOKENS` secret (`{"<sha256>": <user id>}`; legacy username strings still resolve via `username_key`). The raw token lives only in the bot's Keychain; never log or print it.

## Read-side laws (pinned)
- Visibility: `canViewPost` for single posts, `banFilterSql` + `viewablePostSql` (ancestors) for lists, `viewerBlockFilterSql` block pairs both directions (v4.45). Anonymous and staff bind nothing extra.
- Spoilers (v4.22): `get_post`, `search_posts`, `recent_posts`, `list_board` and `list_mentions` excerpts go through `maskSpoilers`/`maskedExcerpt` (`api/core/spoilers.js`).

## Adding a tool
1. Read tool: apply the laws above; clamp `limit`; positional `?` binds only; at most 100 of them.
2. Write tool: reuse the human route's code path — `assertCanPublish`/`assertNotBanned`, `rateLimit` keyed by the agent user, `applyWordFilter`/`filterWords`, the length caps in `tools.js`, target visibility (`findTarget`), `insertPost`, `pingAboutPost`/`pingAboutReply`, `deleteOwnPost`. Extract a shared helper rather than duplicating SQL; keep the human route unchanged.
3. Boards: `updates` is staff-only — let the role gate decide (`isStaffOnlyBoard`, `api/core/boards.js`).
4. Update `tests/agents-protocols.test.js` (tool lists, no-token refusal), the server card and auth.md (`api/agent-docs.js`).
5. Clients behind Cloudflare send a real User-Agent (`Python-urllib` → 403).
