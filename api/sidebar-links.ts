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

// Custom menu links (Discourse-parity G4, module custom-sidebar-sections;
// Discourse's custom sidebar sections, rebuilt for this forum, no Discourse
// code). The forum has no sidebar: its one nav list is drawn as the header's
// Browse menu and the phone's More menu, so the links go there, in two
// groups:
//   community links  kept by the owner and admins, shown to everyone
//   my links         each member's own, shown only to them
// A link is a short label plus a forum path ("/c/game-dev") or an https URL.
// Caps live inside the INSERT (Discourse GHSA-gxqx-3q2p-37gm was unlimited
// sidebar links as a DoS).
//
//   GET    /api/sidebar-links       -> { community, mine (null signed out), canManageCommunity, max }
//   POST   /api/sidebar-links       { scope: "community" | "mine", label, href } -> 201 { id }
//   DELETE /api/sidebar-links/<id>  (your own link, or a community one if you're staff)
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { isAdminOrOwner } from "./core/roles.ts";
import { wroteRow } from "./core/write-result.ts";

export const SIDEBAR_LINKS_MODULE = "custom-sidebar-sections";
export const SIDEBAR_LINKS_PATH = "/api/sidebar-links";
export const MAX_COMMUNITY_LINKS = 20;
export const MAX_MY_LINKS = 10;
export const MAX_LINK_LABEL_CHARS = 40;
export const MAX_LINK_HREF_CHARS = 300;
export const LINK_SCOPES = Object.freeze(["community", "mine"] as const);
export type LinkScope = (typeof LINK_SCOPES)[number];
export interface SidebarLink { id: number; label: string; href: string }

const NO_STORE = { "Cache-Control": "no-store" };
const NOT_FOUND = "couldn't find that link.";
// Whitespace, controls, quotes, angle brackets, backticks and backslashes
// never belong in a link we paint (and "\" can turn "/\host" into a host).
const UNSAFE_HREF = /[\s\p{Cc}"'<>`\\]/u;
const LOCAL_BASE = "https://forum.invalid";

export function parseLinkLabel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const label = raw.normalize("NFC").trim().replace(/\s+/gu, " ");
  return label && label.length <= MAX_LINK_LABEL_CHARS && !/\p{Cc}/u.test(label) ? label : null;
}

// parseLinkHref(raw) -> a forum path ("/c/x?y#z") or an https URL, else null.
// "//host", "javascript:", "http:" and anything with credentials are refused.
export function parseLinkHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > MAX_LINK_HREF_CHARS || UNSAFE_HREF.test(value)) return null;
  try {
    if (value.startsWith("/")) {
      if (value.startsWith("//")) return null;
      const url = new URL(value, LOCAL_BASE);
      return url.origin === LOCAL_BASE ? url.pathname + url.search + url.hash : null;
    }
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export const isLinkScope = (value: unknown): value is LinkScope =>
  typeof value === "string" && (LINK_SCOPES as readonly string[]).includes(value);

async function linksOf(db: ForumDb, userId: number | null, cap: number): Promise<SidebarLink[]> {
  const { results = [] } = await db.prepare(
    "SELECT id, label, href FROM sidebar_links WHERE user_id IS ? ORDER BY position, id LIMIT ?",
  ).bind(userId, cap).all<{ id: number; label: string; href: string }>();
  return results.flatMap((row) => {
    const label = parseLinkLabel(row.label);
    const href = parseLinkHref(row.href);
    return label && href ? [{ id: Number(row.id), label, href }] : [];
  });
}

async function viewerOf(request: Request, env: Env): Promise<{ id: number; role: string } | null> {
  try {
    const session = await readSession(request, env);
    return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
  } catch {
    return null;
  }
}

async function readLinks(request: Request, env: Env): Promise<Response> {
  await rateLimit(request, env, "read");
  const viewer = await viewerOf(request, env);
  const community = await linksOf(forumDb(env), null, MAX_COMMUNITY_LINKS);
  const mine = viewer ? await linksOf(forumDb(env), viewer.id, MAX_MY_LINKS) : null;
  return json({
    community, mine, canManageCommunity: Boolean(viewer && isAdminOrOwner(viewer.role)),
    max: { community: MAX_COMMUNITY_LINKS, mine: MAX_MY_LINKS },
  }, 200, NO_STORE);
}

const CREATE_SQL =
  "INSERT INTO sidebar_links (user_id, label, href, position, created_at) " +
  "SELECT ?, ?, ?, COALESCE((SELECT MAX(position) FROM sidebar_links WHERE user_id IS ?), 0) + 1, ? " +
  "WHERE (SELECT COUNT(*) FROM sidebar_links WHERE user_id IS ?) < ?";

async function writer(request: Request, env: Env): Promise<{ id: number; role: string }> {
  const session = await requireUser(request, env);
  const id = Number(session.user.id);
  await assertNotBanned(env, id);
  await rateLimit(request, env, "write", "sidebar-links:" + id);
  return { id, role: String(session.user.role) };
}

async function createLink(request: Request, env: Env): Promise<Response> {
  const viewer = await writer(request, env);
  const body = ((await readJson(request)) ?? {}) as { scope?: unknown; label?: unknown; href?: unknown };
  const scope = isLinkScope(body.scope) ? body.scope : null;
  if (!scope) throw new HttpError(400, "pick where the link goes: community links or my links.");
  if (scope === "community" && !isAdminOrOwner(viewer.role)) throw new HttpError(403, "only admins can change the community links.");
  const label = parseLinkLabel(body.label);
  const href = parseLinkHref(body.href);
  if (!label) throw new HttpError(400, `a link needs a name, up to ${MAX_LINK_LABEL_CHARS} characters.`);
  if (!href) throw new HttpError(400, "the link has to be a forum path like /c/general or an https:// address.");
  const owner = scope === "community" ? null : viewer.id;
  const cap = scope === "community" ? MAX_COMMUNITY_LINKS : MAX_MY_LINKS;
  const result = await forumDb(env).prepare(CREATE_SQL).bind(owner, label, href, owner, nowSeconds(), owner, cap).run();
  if (!wroteRow(result)) throw new HttpError(409, `that list is full (${cap} links). remove one first.`);
  return json({ id: Number(result.meta.last_row_id), label, href }, 201, NO_STORE);
}

async function deleteLink(request: Request, env: Env, path: string): Promise<Response> {
  const viewer = await writer(request, env);
  const id = Number(path.slice(SIDEBAR_LINKS_PATH.length + 1));
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, NOT_FOUND);
  // Your own link, or a community link when you're staff. Nobody (staff
  // included) can touch another member's private links.
  const result = await forumDb(env).prepare(
    "DELETE FROM sidebar_links WHERE id = ? AND (user_id = ? OR (user_id IS NULL AND ? = 1))",
  ).bind(id, viewer.id, isAdminOrOwner(viewer.role) ? 1 : 0).run();
  if (!wroteRow(result)) throw new HttpError(404, NOT_FOUND);
  return json({ ok: true }, 200, NO_STORE);
}

export async function handleSidebarLinkRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;
  if (path === SIDEBAR_LINKS_PATH) {
    if (request.method === "GET") return readLinks(request, env);
    if (request.method === "POST") return createLink(request, env);
    throw new HttpError(405, "that doesn't work here.");
  }
  if (path.startsWith(SIDEBAR_LINKS_PATH + "/")) {
    if (request.method === "DELETE") return deleteLink(request, env, path);
    throw new HttpError(405, "that doesn't work here.");
  }
  return null;
}
