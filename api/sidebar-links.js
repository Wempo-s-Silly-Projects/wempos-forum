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

// Extra links in the Browse and More menus: /api/sidebar-links.
//
//   GET     the community's links, your own links (null for guests) and the caps
//   POST    { scope: "community" | "mine", label, href } adds one
//   DELETE  /api/sidebar-links/<id> removes one
//
// Admins keep the community's links; a member's own links are theirs alone,
// staff can't see or remove them. A link is a label and a path on the forum or
// an https address. The "custom-sidebar-sections" module 404s the path.
import { actAsStaff, readSession } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { isStaffViewer } from "./core/roles.js";
import { startMemberWrite } from "./core/writers.js";

const PATH = "/api/sidebar-links";
const CAPS = Object.freeze({ community: 20, mine: 10 });
const LABEL_MAX = 40;
const HREF_MAX = 300;
// Never part of a link we show. A "\" could turn "/\host" into another site.
const UNSAFE_HREF = /[\s\p{Cc}"'<>`\\]/u;
const FORUM = "https://forum.invalid";

/** The label tidied up, or null when it can't be one. */
export function cleanLabel(raw) {
  if (typeof raw !== "string") return null;
  const label = raw.normalize("NFC").trim().replace(/\s+/gu, " ");
  return label && label.length <= LABEL_MAX && !/\p{Cc}/u.test(label) ? label : null;
}

/** A path on the forum ("/c/games?x#y") or an https address without a login in it; else null. */
export function cleanHref(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value || value.length > HREF_MAX || UNSAFE_HREF.test(value) || value.startsWith("//")) return null;
  const isPath = value.startsWith("/");
  const url = URL.parse(value, isPath ? FORUM : undefined);
  if (!url) return null;
  if (isPath) return url.origin === FORUM ? url.pathname + url.search + url.hash : null;
  return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
}

// A null owner is the community. Saved links are checked again on the way out.
async function linksOf(env, owner, cap) {
  const found = await rows(db(env).prepare(
    "SELECT id, label, href FROM sidebar_links WHERE user_id IS ? ORDER BY position, id LIMIT ?",
  ).bind(owner, cap));
  return found
    .map((row) => ({ id: Number(row.id), label: cleanLabel(row.label), href: cleanHref(row.href) }))
    .filter(({ label, href }) => label && href);
}

async function list(request, env) {
  await rateLimit(request, env, "read");
  // A broken session reads the menu as a guest.
  const viewer = (await readSession(request, env).catch(() => null))?.user ?? null;
  return json({
    community: await linksOf(env, null, CAPS.community),
    mine: viewer ? await linksOf(env, viewer.id, CAPS.mine) : null,
    canManageCommunity: isStaffViewer(viewer),
    max: CAPS,
  });
}

async function add(request, env) {
  const user = await startMemberWrite(request, env, "sidebar-links:");
  const { scope, ...sent } = (await readJson(request)) ?? {};
  if (!Object.hasOwn(CAPS, scope ?? "")) throw new HttpError(400, "pick where the link goes: community links or my links.");
  const isCommunity = scope === "community";
  if (isCommunity && !isStaffViewer(user)) throw new HttpError(403, "only admins can change the community links.");
  if (isCommunity) actAsStaff(request, user);
  const label = cleanLabel(sent.label);
  const href = cleanHref(sent.href);
  if (!label) throw new HttpError(400, `a link needs a name, up to ${LABEL_MAX} characters.`);
  if (!href) throw new HttpError(400, "the link has to be a forum path like /c/general or an https:// address.");
  // The cap is part of the insert, so two at once can't both take the last place.
  const saved = await db(env).prepare(
    "INSERT INTO sidebar_links (user_id, label, href, position, created_at) " +
      "SELECT ?1, ?2, ?3, COALESCE(MAX(position), 0) + 1, ?4 FROM sidebar_links WHERE user_id IS ?1 HAVING COUNT(*) < ?5 RETURNING id",
  ).bind(isCommunity ? null : user.id, label, href, nowSeconds(), CAPS[scope]).first();
  if (!saved) throw new HttpError(409, `that list is full (${CAPS[scope]} links). remove one first.`);
  return json({ id: Number(saved.id), label, href }, 201);
}

async function remove(request, env, rawId) {
  const user = await startMemberWrite(request, env, "sidebar-links:");
  const id = Number(rawId);
  if (isStaffViewer(user) && await db(env).prepare("SELECT 1 FROM sidebar_links WHERE id = ? AND user_id IS NULL").bind(Number.isSafeInteger(id) ? id : 0).first()) {
    actAsStaff(request, user);
  }
  const removed = Number.isSafeInteger(id) && id > 0 && wroteRow(await db(env).prepare(
    "DELETE FROM sidebar_links WHERE id = ? AND (user_id = ? OR (user_id IS NULL AND ? = 1))",
  ).bind(id, user.id, isStaffViewer(user) ? 1 : 0).run());
  if (!removed) throw new HttpError(404, "couldn't find that link.");
  return json({ ok: true });
}

export function handleSidebarLinkRoutes(request, env, url, path, method) {
  if (path !== PATH && !path.startsWith(PATH + "/")) return null;
  if (path === PATH && method === "GET") return list(request, env);
  if (path === PATH && method === "POST") return add(request, env);
  if (path !== PATH && method === "DELETE") return remove(request, env, path.slice(PATH.length + 1));
  throw new HttpError(405, "that doesn't work here.");
}
