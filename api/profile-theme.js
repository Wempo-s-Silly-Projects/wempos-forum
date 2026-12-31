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

// Profile themes: a member's own CSS. A new sheet waits for an admin while the
// last approved one keeps showing; admins and the owner skip the queue. Only
// approved CSS is ever served, scoped by the sandbox in profile-css.js.
import { assertCanPublish, assertNotBanned, readSession, requireStaff, requireUser } from "./core/auth.js";
import { blockPairExists } from "./core/blocks.js";
import { db, wroteRow } from "./core/db.js";
import { HttpError } from "./core/errors.js";
import { json, parseContentType, parseJsonSafely, rateLimit, readLimitedBody } from "./core/http.js";
import { PRIVATE_PICTURE } from "./core/images.js";
import { NOT_KID_SQL, assertNotKidAccount } from "./core/kid-limits.js";
import { hiddenProfileSql, profileHiddenFrom } from "./core/post-flags.js";
import { isAdminOrOwner, isStaffViewer } from "./core/roles.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { CUSTOM_CSS_MAX_BYTES, scopeProfileCss } from "./profile-css.js";

const QUEUE_LIMIT = 100;
const VERSION_PATTERN = /^(?:[0-9a-f]{32}|[0-9a-f-]{36})$/i;
const NOT_FOUND = "couldn't find that.";
const REFRESH = " refresh the moderation queue.";

// The page may send the sheet as plain text or as one JSON string.
async function readSheet(request) {
  const text = new TextDecoder().decode(await readLimitedBody(request, CUSTOM_CSS_MAX_BYTES + 1024)).trim();
  const quoted = text.length > 1 && text.startsWith('"') && text.endsWith('"');
  if (!quoted && parseContentType(request.headers.get("Content-Type"))?.type !== "application/json") return text;
  try {
    const parsed = parseJsonSafely(text);
    return (typeof parsed === "string" ? parsed : JSON.stringify(parsed)).trim();
  } catch {
    return text; // CSS that only looks quoted
  }
}

async function saveTheme(request, env) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await assertNotKidAccount(env, user.id);
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "avatar-upload", String(user.id));
  const css = applyWordFilter(await readSheet(request), filterWords(env));
  if (css.length > CUSTOM_CSS_MAX_BYTES) throw new HttpError(413, "custom CSS has to be 20 KiB or smaller.");
  if (isAdminOrOwner(user.role)) {
    await db(env).prepare("UPDATE users SET approved_css = ?, pending_css = NULL, pending_css_version = NULL, css_status = 'approved' WHERE id = ?")
      .bind(css, user.id).run();
    return json({ pending: null, approved: true, serving: "approved" });
  }
  const saved = await db(env).prepare("UPDATE users SET pending_css = ?, pending_css_version = ?, css_status = 'pending' WHERE id = ? RETURNING approved_css")
    .bind(css, crypto.randomUUID(), user.id).first();
  return json({ pending: css, serving: saved?.approved_css ? "previous-approved" : "none" });
}

async function clearTheme(request, env) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write");
  await db(env).prepare("UPDATE users SET pending_css = NULL, pending_css_version = NULL, approved_css = '', css_status = 'none' WHERE id = ?")
    .bind(user.id).run();
  return json({ cleared: true });
}

// The approved theme as a stylesheet of our own, so style-src 'self' covers
// it. Blocked and hidden profiles answer the same 404 as "no theme".
async function serveTheme(request, env, userId) {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(404, NOT_FOUND);
  const viewer = (await readSession(request, env))?.user ?? null;
  const other = viewer && Number(viewer.id) !== userId && !isStaffViewer(viewer);
  if (other && (await blockPairExists(env, viewer.id, userId))) throw new HttpError(404, NOT_FOUND);
  if (await profileHiddenFrom(env, viewer, userId)) throw new HttpError(404, NOT_FOUND);
  const row = await db(env).prepare(`SELECT approved_css, NOT ${NOT_KID_SQL("users")} AS is_kid, ${hiddenProfileSql("users.id")} AS is_hidden FROM users WHERE id = ? LIMIT 1`)
    .bind(userId).first();
  if (row && Number(row.is_kid) === 1 && !(viewer && (Number(viewer.id) === userId || isStaffViewer(viewer)))) throw new HttpError(404, NOT_FOUND);
  const forFew = Number(row?.is_kid) === 1 || Number(row?.is_hidden) === 1;
  const css = scopeProfileCss(row?.approved_css || "");
  if (!css) throw new HttpError(404, NOT_FOUND);
  return new Response(css, {
    headers: { "Content-Type": "text/css", "Cache-Control": forFew ? PRIVATE_PICTURE : "public, max-age=60", "X-Content-Type-Options": "nosniff" },
  });
}

async function listThemes(request, env) {
  await requireStaff(request, env, false);
  const { results } = await db(env).prepare(
    "SELECT id, username, pending_css, pending_css_version FROM users " +
      `WHERE css_status = 'pending' AND pending_css IS NOT NULL ORDER BY id LIMIT ${QUEUE_LIMIT}`,
  ).bind().all();
  return json({
    cssSubmissions: (results || []).map((row) => ({
      userId: Number(row.id),
      username: row.username,
      css: String(row.pending_css),
      bytes: String(row.pending_css).length,
      version: String(row.pending_css_version ?? ""),
    })),
  });
}

// Every decision names the version the admin looked at, and the write only
// lands on that exact sheet, so nobody approves CSS they haven't seen.
async function reviewTheme(request, env, url, userId, approve) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(404, NOT_FOUND);
  const version = url.searchParams.get("version") || "";
  if (!VERSION_PATTERN.test(version)) throw new HttpError(409, "this CSS submission is out of date." + REFRESH);
  const seen = await db(env).prepare("SELECT pending_css FROM users WHERE id = ? AND css_status = 'pending' AND pending_css IS NOT NULL AND pending_css_version = ? LIMIT 1")
    .bind(userId, version).first();
  if (!seen) throw new HttpError(409, "this CSS submission changed after it loaded." + REFRESH);
  const result = await db(env).prepare(
    `UPDATE users SET ${approve ? "approved_css = pending_css, css_status = 'approved'" : "css_status = 'none'"}, ` +
      "pending_css = NULL, pending_css_version = NULL " +
      "WHERE id = ? AND css_status = 'pending' AND pending_css = ? AND pending_css_version = ?",
  ).bind(userId, seen.pending_css, version).run();
  if (!wroteRow(result)) {
    throw new HttpError(409, `this CSS submission changed while you were ${approve ? "approving" : "rejecting"} it.` + REFRESH);
  }
  return json({ [approve ? "approved" : "rejected"]: true, id: userId });
}

/** /api/me/css, /api/users/:id/profile.css and the /api/admin/css queue. */
export function handleProfileThemeRoutes(request, env, url, path, method) {
  if (path === "/api/me/css" && method === "POST") return saveTheme(request, env);
  if (path === "/api/me/css" && method === "DELETE") return clearTheme(request, env);
  if (path === "/api/admin/css" && method === "GET") return listThemes(request, env);
  const sheet = path.match(/^\/api\/users\/([0-9]+)\/profile\.css$/);
  if (sheet && method === "GET") return serveTheme(request, env, Number(sheet[1]));
  const review = path.match(/^\/api\/admin\/css\/([0-9]+)\/(approve|reject)$/);
  if (review && method === "POST") return reviewTheme(request, env, url, Number(review[1]), review[2] === "approve");
  return null;
}
