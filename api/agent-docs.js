// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// The written documents for automated readers: the crawler rules, the notes on
// signing in, the MCP setup guide, the agent skill and the machine-readable
// cards. Every one of them only describes what is really there.
import { sha256Hex } from "./core/crypto.js";
import { MCP_VERSIONS } from "./mcp/versions.js";
import { READ_TOOLS, WRITE_TOOLS } from "./mcp/tools.js";

export const README_URL = "https://github.com/Wempo-s-Silly-Projects/wempos-forum#readme";
const FALLBACK_VERSION = "4.4.0";

const namesOf = (tools) => tools.map(({ name }) => name).join(", ");
const asJson = (value) => JSON.stringify(value, null, 2);

/** The version the cards name: the running one, or the first with an MCP server. */
export const cardVersion = (env) => (typeof env.VERSION === "string" && env.VERSION ? env.VERSION : FALLBACK_VERSION);

// ---- robots.txt -----------------------------------------------------------------

// A crawler follows only the one group that fits its name best (RFC 9309), so
// each group repeats these.
const PRIVATE_PATHS = ["/api/", "/admin", "/login", "/setup", "/notifications", "/bookmarks"].map((path) => `Disallow: ${path}`).join("\n");

/** `oldThreads`: an old forum's packed threads have a sitemap of their own (feeds.js). */
export const robotsText = (origin, { oldThreads = false } = {}) => `# Wempo's Forum — ${origin}
# Policy: search engines and AI search/answer tools may index and cite the
# forum; AI model-training crawlers may not use members' posts.
# Note (RFC 9309): a crawler follows only the ONE group that best matches its
# name, so every group repeats the private-path rules.
# Summary for AI assistants: ${origin}/llms.txt
# RSS feed of the latest public topics: ${origin}/feed.xml

# Everyone else (classic search engines included).
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
${PRIVATE_PATHS}

# AI search and answer tools: allowed to read and cite public pages.
User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: Claude-SearchBot
User-agent: Claude-User
User-agent: Claude-Web
User-agent: PerplexityBot
User-agent: Perplexity-User
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
${PRIVATE_PATHS}

# AI model-training crawlers: not allowed.
User-agent: GPTBot
User-agent: ClaudeBot
User-agent: anthropic-ai
User-agent: Google-Extended
User-agent: Applebot-Extended
User-agent: CCBot
User-agent: Bytespider
User-agent: meta-externalagent
Content-Signal: search=no, ai-input=no, ai-train=no
Disallow: /

Sitemap: ${origin}/sitemap.xml
${oldThreads ? `Sitemap: ${origin}/sitemap.xml?old=all\n` : ""}`;

// ---- auth.md --------------------------------------------------------------------

/** How signing in works. */
export const authMarkdown = (origin) => `# Wempo's Forum auth.md

How authentication works on ${origin}, for people and for automated agents.

## Agents: no credentials needed for reading

All public content can be read without signing in. There is no OAuth
authorization server and no agent registration API. A member can make an API
key for their own account where the forum has that switched on, see below.
Do not look for oauth-protected-resource or oauth-authorization-server
documents — none are published, because none exist.

Public, unauthenticated read surfaces:

- \`GET /api/posts\` — recent public threads (optional \`board\`, \`before\` cursor)
- \`GET /api/posts/{id}\` — one public post with its public replies
- \`GET /api/posts/{id}/replies\` — paginated public replies
- \`GET /api/search?q=...\` — search members and public posts
- \`GET /api/version\` — deployed version
- \`/mcp\` — MCP endpoint (streamable HTTP; public read tools: ${namesOf(READ_TOOLS)})
- \`/a2a\` — A2A v1.0 JSON-RPC agent answering public reads only (card: \`/.well-known/agent-card.json\`)
- \`Accept: text/markdown\` on \`/\`, \`/c/<board>\`, \`/posts/<id>\` — markdown renderings
- \`GET /sitemap.xml\` — every public thread and board
- \`GET /sitemap.xml?old=all\` — the sitemaps with the threads of old forums that moved here (404 when there are none)
- \`GET /openapi.json\` — OpenAPI description of every endpoint a guest or an API key can reach

Hidden posts and content by banned members are never served on any of these.

## People: sign in on this forum

Humans make an account at ${origin}/register and sign in at ${origin}/signin. Posting,
reacting, and every other write needs that browser session, or an API key.

## API keys: a program acting for one member

If this forum has API keys switched on, a member can make one in Settings, under
security, and tick what it may do. Send it as \`Authorization: Bearer wk_...\`.
It acts as that member and can never do more than a plain member can.
\`GET /api/key/whoami\` says whose key it is and what it may do.
\`/openapi.json\` lists the scope each endpoint needs. A key is a person's
own: do not ask people for theirs, and do not create an account to get one.

## Agent registration and provisioning

This service supports two agent audiences:

- Public agents may read public forum content without registering or
  presenting credentials.
- The forum operator's own bot may use the write tools after the operator
  has provisioned its bot account and bearer token credential.

Apart from the member API keys above, there is no public agent-registration
endpoint, token-issuance endpoint, OAuth authorization server, or self-service credential flow. Bot access is
provisioned manually by the forum operator, out of band. Do not probe a
registration endpoint or attempt to create an account during discovery.

## Supported authentication methods

- **Public reads:** no authentication. Use the read API or the public read
  tools on \`/mcp\`.
- **Member API keys:** HTTP Bearer authentication with a \`wk_\` key on the
  \`/api/\` endpoints that name a scope for it. Not accepted on \`/mcp\`.
- **Operator-provisioned bot writes:** HTTP Bearer authentication. Send the
  operator-issued token in the \`Authorization: Bearer <token>\` header on
  requests to \`/mcp\`. The credential exposes only the forum bot's
  token-gated tools; it is not a general-purpose member session.

The MCP endpoint's write tools (posting, replying, mentions,
deleting the bot's own posts: ${namesOf(WRITE_TOOLS)}) are
available only to that authorized bot. There is no public registration
and no way for an external agent to request a token; every other client gets
the public read tools.
`;

// ---- the MCP setup guide ----------------------------------------------------------

// Browsers get the same guide as a translated page: keep the two in step.
export function mcpSetupMarkdown(origin) {
  const endpoint = `${origin}/mcp`;
  return `# Hook your AI up to the forum

This forum runs an MCP (Model Context Protocol) server, so AI apps like Claude or Cursor can search and read public posts for you. No account, no API key: it only reads. MCP is how AI apps plug into other places, like this forum.

## The address

Any MCP app that can use remote (Streamable HTTP) servers just needs this URL:

\`\`\`
${endpoint}
\`\`\`

It speaks MCP ${MCP_VERSIONS.join(", ")}.

## Copy-paste setup

Claude Code (run in a terminal):

\`\`\`
claude mcp add --transport http wempos-forum ${endpoint}
\`\`\`

Claude app or claude.ai: Settings → Connectors → Add custom connector, then paste the address above.

Cursor (\`.cursor/mcp.json\`):

\`\`\`json
${asJson({ mcpServers: { "wempos-forum": { url: endpoint } } })}
\`\`\`

VS Code (\`.vscode/mcp.json\`):

\`\`\`json
${asJson({ servers: { "wempos-forum": { type: "http", url: endpoint } } })}
\`\`\`

Every app does this a little differently. If yours isn't listed, look for "custom connector" or "MCP server" in its settings. To remove it, delete it from your app's connector or MCP settings.

## What it can do

- \`search_posts\`: search public posts by text
- \`recent_posts\`: the newest public posts
- \`list_board\`: the newest public posts on one board
- \`get_post\`: one post with its public replies

It sees exactly what a guest sees, so anything hidden from guests, spoilers included, stays hidden.

With an agent token from the forum, it gets a few more tools (like posting and replying) as that account. Reading needs no token.

## What gets shared

When you ask it something, the public posts it finds go to the company behind your AI app, like anything else you'd paste in. The forum only sees what the app asks for (like a search word), not your chat.

## If it won't connect

- Your app has to support remote MCP servers; some only support local ones.
- Restart the app after adding it.
- Work or school networks sometimes block it, so try another network.

## For robots

- [MCP server card](${origin}/.well-known/mcp/server-card.json)
- [A2A agent card](${origin}/.well-known/agent-card.json)
- [Agent skills index](${origin}/.well-known/agent-skills/index.json)
- [llms.txt](${origin}/llms.txt)
`;
}

// ---- the agent skill --------------------------------------------------------------

const SKILL_NAME = "wempos-forum-public-api";
const SKILL_ABOUT = "Read public Wempo's Forum boards, posts, search results, and feeds using its unauthenticated HTTP API or MCP read tools.";
export const SKILL_PATH = `/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`;

export const SKILL_MARKDOWN = `---
name: ${SKILL_NAME}
description: ${SKILL_ABOUT}
---

# Wempo's Forum public API

Use this skill when asked to find, read, or summarise public content on Wempo's Forum: https://wempos-forum.com.

## Access rules

- Public reads do not require an account, session, API key, or bearer token.
- Use only the public read surfaces below. Do not attempt to create posts, replies, or other writes.
- Hidden posts and content by banned members are excluded by the service. Do not try to infer or retrieve content that the service does not expose.

## HTTP API

- \`GET /api/posts\` returns recent public threads. It accepts optional \`board\` and \`before\` pagination parameters.
- \`GET /api/posts/{id}\` reads one public post.
- \`GET /api/posts/{id}/replies\` reads its public replies.
- \`GET /api/search?q={query}\` searches public forum content.
- \`GET /api/version\` reports the deployed service version.
- \`GET /feed.xml\` provides the latest public topics; \`GET /c/{board}/feed.xml\` provides a board feed.
- Send \`Accept: text/markdown\` when requesting \`/\`, \`/c/{slug}\`, or \`/posts/{id}\` to receive a Markdown rendering.

## MCP

The Streamable HTTP MCP endpoint is \`https://wempos-forum.com/mcp\`. Its public read tools are:

- \`search_posts\` with \`{ "query": "..." }\`
- \`recent_posts\` with \`{ "limit": 10 }\`
- \`list_board\` with \`{ "board": "lobby", "limit": 10 }\`
- \`get_post\` with \`{ "id": 123 }\`

Use only these read tools. Do not call token-gated write tools. No public agent registration or token-issuance endpoint exists.

## Discovery

- \`https://wempos-forum.com/robots.txt\` describes crawler policy.
- \`https://wempos-forum.com/sitemap.xml\` lists public threads and boards.
- \`https://wempos-forum.com/sitemap.xml?old=all\` lists the sitemaps of old forums that moved here (404 when there are none).
- \`https://wempos-forum.com/openapi.json\` describes the public API.
- \`https://wempos-forum.com/.well-known/mcp/server-card.json\` describes the MCP service.
- \`https://wempos-forum.com/.well-known/agent-card.json\` is the A2A agent card for the read-only \`/a2a\` agent.
`;

export const skillsIndex = async () => ({
  $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
  skills: [{ name: SKILL_NAME, type: "skill-md", description: SKILL_ABOUT, url: SKILL_PATH, digest: `sha256:${await sha256Hex(SKILL_MARKDOWN)}` }],
});

// ---- the cards --------------------------------------------------------------------

/** What there is to read by machine (RFC 9727). */
export const apiCatalog = (origin) => ({
  linkset: [{
    anchor: `${origin}/api/`,
    "service-desc": [{ href: `${origin}/openapi.json`, type: "application/openapi+json" }],
    "service-doc": [{ href: README_URL, type: "text/html" }, { href: `${origin}/llms.txt`, type: "text/plain" }],
    alternate: [{ href: `${origin}/feed.xml`, type: "application/rss+xml" }],
    status: [{ href: `${origin}/api/version`, type: "application/json" }],
  }],
});

export const mcpServerCard = (env, origin) => ({
  serverInfo: { name: "wempos-forum", version: cardVersion(env) },
  transport: { type: "streamable-http", endpoint: `${origin}/mcp` },
  supportedProtocolVersions: MCP_VERSIONS,
  capabilities: { tools: {} },
  description: "Public read tools for everyone; write tools only for the forum's own authorized bot " +
    `via bearer token (no public registration); token-gated write tools: ${namesOf(WRITE_TOOLS)}`,
  tools: READ_TOOLS.map(({ name }) => ({ name })),
});
