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

// Where automated readers find their way: the documents at fixed addresses,
// the markdown versions of the pages, and the headers that point there. All of
// it is public, and only GET and HEAD are answered.
import { agentCard } from "./a2a.js";
import {
  README_URL, SKILL_MARKDOWN, SKILL_PATH, apiCatalog, authMarkdown, mcpServerCard, mcpSetupMarkdown, robotsText, skillsIndex,
} from "./agent-docs.js";
import { siteName } from "./branding.js";
import { ANUBIS_RESERVED_PREFIX as CHALLENGE_PAGE } from "./core/anubis.js";
import { MARKDOWN, PLAIN_TEXT, documentReply, jsonDocument } from "./core/documents.js";
import { boundDb } from "./core/db.js";
import { siteOrigin } from "./core/site.js";
import { answerFeed } from "./feeds.js";
import { answerMarkdownPage, markdownPageAt, markdownReply, wantsMarkdown } from "./markdown-pages.js";
import { hasPackedForums } from "./packed/store.js";
import { openApiDocument } from "./openapi.js";
import { MCP_SETUP_PATH } from "../public/js/shared/routes.js";

const HOME_LINKS = '</.well-known/api-catalog>; rel="api-catalog", ' +
  '</openapi.json>; rel="service-desc"; type="application/openapi+json", ' +
  `<${README_URL}>; rel="service-doc", ` +
  '</auth.md>; rel="describedby"; type="text/markdown"';

// The crawler rules have to come even when the database doesn't.
const hasOldThreads = async (env) => Boolean(boundDb(env)) && hasPackedForums(env).catch((error) => {
  console.error("couldn't ask for old forums:", error?.name ?? "error");
  return false;
});

const DOCUMENTS = Object.freeze({
  "/robots.txt": async (request, env, origin) => documentReply(request, robotsText(origin, { oldThreads: await hasOldThreads(env) }), PLAIN_TEXT),
  "/auth.md": (request, env, origin) => documentReply(request, authMarkdown(origin), MARKDOWN),
  "/openapi.json": async (request, env, origin) =>
    jsonDocument(request, openApiDocument(env, origin, await siteName(env)), "application/openapi+json"),
  "/.well-known/api-catalog": (request, env, origin) => jsonDocument(request, apiCatalog(origin), "application/linkset+json"),
  "/.well-known/mcp/server-card.json": (request, env, origin) => jsonDocument(request, mcpServerCard(env, origin)),
  "/.well-known/agent-card.json": (request, env, origin) => jsonDocument(request, agentCard(env, origin)),
  "/.well-known/agent-skills/index.json": async (request) => jsonDocument(request, await skillsIndex()),
  [SKILL_PATH]: (request) => documentReply(request, SKILL_MARKDOWN, MARKDOWN),
});

/** The answer for one of these addresses, or null when it is a page or a file. */
export async function answerDocument(request, env, path) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const feed = answerFeed(request, env, path);
  if (feed) return feed;
  if (Object.hasOwn(DOCUMENTS, path)) return DOCUMENTS[path](request, env, siteOrigin(env, request));
  if (!wantsMarkdown(request)) return null;
  if (path === MCP_SETUP_PATH) return markdownReply(request, mcpSetupMarkdown(siteOrigin(env, request)));
  return answerMarkdownPage(request, env, path, { Link: HOME_LINKS });
}

function withHeaders(response, extra) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(extra)) headers.append(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** A page that has a markdown version says so; the home page also names the documents. */
export function withDiscoveryHeaders(response, path) {
  if (!markdownPageAt(path)) return response;
  return withHeaders(response, path === "/" ? { Vary: "Accept", Link: HOME_LINKS } : { Vary: "Accept" });
}

/** An agent without a pass sees the browser check instead of the home page, so the check names the documents too. */
export const withChallengeLinks = (response, path) => (path === CHALLENGE_PAGE ? withHeaders(response, { Link: HOME_LINKS }) : response);

/**
 * An agent that wants markdown and was sent to the browser check goes on to
 * the markdown version of the page it asked for. Those are answered before the
 * check anyway, so this skips nothing. Only pages on this site.
 */
export function challengeMarkdownRedirect(request, url) {
  const wanted = url.searchParams.get("redir");
  if (url.pathname !== CHALLENGE_PAGE || (request.method !== "GET" && request.method !== "HEAD") || !wanted || !wantsMarkdown(request)) return null;
  const target = URL.canParse(wanted, url.origin) ? new URL(wanted, url.origin) : null;
  if (target?.origin !== url.origin || !markdownPageAt(target.pathname)) return null;
  return new Response(null, { status: 303, headers: { Location: target.pathname, Vary: "Accept", "Cache-Control": "no-store" } });
}
