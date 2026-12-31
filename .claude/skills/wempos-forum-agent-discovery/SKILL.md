---
name: wempos-forum-agent-discovery
description: "Use when touching robots.txt, sitemap.xml, markdown-for-agents (Accept: text/markdown), /.well-known/api-catalog, openapi.json, auth.md, llms.txt, feeds, Link headers or the MCP server card — or when an agent-readiness scanner (isitagentready) reports failures"
metadata:
  version: "1.1.0"
  source: local-git-analysis + session (re-verified 2026-11-21 at v5.0.0)
---

# Agent discovery surface

`answerAgents` in `worker.js` answers `/mcp`, `/a2a` and `answerDocument` (`api/discovery.js`) BEFORE the browser check and the `env.ASSETS` fallback — otherwise the page shell comes back with 200 (the original bug).

| Path | Source | Type |
|---|---|---|
| `/robots.txt` | `robotsText`, `api/agent-docs.js` | text/plain |
| `/sitemap.xml`, `/feed.xml`, `/c/<slug>/feed.xml`, `/llms.txt` | `api/feeds.js`, built from D1 | XML, RSS, text |
| `/`, `/c/<slug>`, `/posts/<id>` with `Accept: text/markdown` | `api/markdown-pages.js` | text/markdown + `Vary: Accept` |
| `/.well-known/api-catalog` | `api/agent-docs.js` | application/linkset+json (RFC 9727) |
| `/openapi.json` | `api/openapi.js` | OpenAPI 3.1, every endpoint a guest or an API key can reach, made from `api/public-api/operations.js`; tests hold real answers against it (`tests/helpers/contract.js`) |
| `/auth.md` | `api/agent-docs.js` | honest auth description (no OAuth) |
| `/.well-known/mcp/server-card.json` | `api/agent-docs.js` | card for `/mcp` |
| `/.well-known/agent-skills/index.json` | `api/agent-docs.js` | the forum's agent skill |
| `/a2a` + `/.well-known/agent-card.json` | `api/a2a.js` | A2A v1.0 JSON-RPC (+ v0.3 `message/send`), read-only, guest reads via `readAsGuest` (`api/mcp/read-tools.js`); no tasks/streaming/push, no auth schemes |
| Link header on HTML | `withDiscoveryHeaders` (`api/discovery.js`), applied in `worker.js` | api-catalog, service-desc, service-doc, describedby |

## Rules
- robots.txt policy (owner): search yes, AI training no. RFC 9309: a crawler follows ONE best-matching group, so every group repeats the private-path Disallows.
- Sitemap, markdown and MCP obey the visibility law (wempos-forum-visibility-law) and spoiler masking (`maskedExcerpt`/`maskSpoilers`, `api/core/spoilers.js`). `tests/documents.test.js` checks all of these pages at once.
- Honesty: describe only what exists. NO OAuth server, so never publish oauth-authorization-server / openid-configuration / oauth-protected-resource. Web Bot Auth doesn't apply (the forum sends no bot traffic; Wempo picked "skip it for now" 12-17, add it only if the forum ever starts calling other sites).
- Anubis: never let a client header skip `anubisCheck` (`tests/anubis.test.js` guards it; a Sec-Fetch-Mode exemption was reverted 12-17). Scanners fetch `/` as HTML, follow the 307 and grade `/.within.website/`, so that page carries the discovery Link header and a markdown request to it 303s to the same-origin markdown page in `redir` (`challengeMarkdownRedirect`, `api/discovery.js`).
- A new tool or public route → update the server card, auth.md and `api/public-api/operations.js` (openapi.json follows from it) in the same commit.
- Re-check with `POST https://isitagentready.com/api/scan {"url":"https://wempos-forum.com"}`; quick local check `curl -sI https://wempos-forum.com/ | grep -i ^link`.
