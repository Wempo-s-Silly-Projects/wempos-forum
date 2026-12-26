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

// Bulk actions (Discourse-parity A26; Discourse's topic bulk actions, rebuilt
// with no Discourse code). Module bulk-actions, off by default, admin/owner
// only. Staff pick up to 50 post ids in the desk:
//   POST /api/admin/bulk-hide  { ids, reason?, memberReason?, rule?, law? }
//     -> { hidden, postIds, skipped }  (reason is for the admin log only;
//     memberReason/rule/law go into the author's statement of reasons)
// RESTORE is not new: the existing /api/admin/posts/unhide already takes up to
// 50 ids and follows v4's "who releases which hold" (a case hold is never
// released there). Hiding goes through v4 holds only: each hide writes its
// `staff` hold in the same batch, open reports on those posts close as
// actioned, and the action is logged to mod_staff_events. Staff authors' posts
// and non-public rows are skipped (counted, never touched).
import { postStatements } from "./core/statements.ts";
import { readStatementReason } from "./statements.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { forumDb } from "./core/forum-db.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { postHoldStatement } from "./cases.ts";
import { syncSearchPosts } from "./search-index.ts";

export const BULK_MODULE = "bulk-actions";
export const BULK_HIDE_PATH = "/api/admin/bulk-hide";
export const BULK_MAX = 50;

const marks = (count: number): string => new Array(count).fill("?").join(", ");

export function parseBulkIds(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > BULK_MAX) return null;
  if (!raw.every((id) => typeof id === "number" && Number.isSafeInteger(id) && id >= 1)) return null;
  return [...new Set(raw as number[])];
}

export async function handleBulkRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname !== BULK_HIDE_PATH) return null;
  if (request.method !== "POST") throw new HttpError(405, "that doesn't work here.");
  const session = await requireStaff(request, env);
  const me = Number(session.user.id);
  await assertNotBanned(env, me);
  await rateLimit(request, env, "write", "bulk:" + me);
  const body = ((await readJson(request)) ?? {}) as { ids?: unknown; reason?: unknown };
  const ids = parseBulkIds(body.ids);
  if (!ids) throw new HttpError(400, `send between 1 and ${BULK_MAX} post ids.`);
  const reason = typeof body.reason === "string" ? body.reason.normalize("NFC").trim().substring(0, 500) : "";
  const told = readStatementReason(body, env);
  const db = forumDb(env);
  const { results = [] } = await db.prepare(
    `SELECT p.id FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id IN (${marks(ids.length)}) ` +
    "AND p.visibility = 'public' AND p.staged_at IS NULL AND u.role = 'member'",
  ).bind(...ids).all<{ id: number }>();
  const eligible = results.map((row) => Number(row.id));
  if (!eligible.length) throw new HttpError(409, "none of those posts can be hidden here.");
  const now = nowSeconds();
  const inList = marks(eligible.length);
  const statements = postStatements(db, "bulk_hide", eligible, { ...told, decidedBy: me, now }, "public");
  const out = await db.batch([
    ...statements,
    // The visibility guard keeps a concurrent hide from being double-counted.
    db.prepare(`UPDATE posts SET visibility = 'hidden' WHERE id IN (${inList}) AND visibility = 'public' RETURNING id`).bind(...eligible),
    ...eligible.map((id) => postHoldStatement(db, id, "staff", me, now)),
    db.prepare(`UPDATE reports SET status = 'actioned', resolved_at = ?, resolved_by = ? WHERE post_id IN (${inList}) AND status = 'open'`)
      .bind(now, me, ...eligible),
    db.prepare(`DELETE FROM report_claims WHERE report_id IN (SELECT id FROM reports WHERE post_id IN (${inList}) AND status <> 'open')`)
      .bind(...eligible),
  ]);
  // RETURNING, not meta.changes: D1 also counts the guest-cache trigger rows.
  const hidden = out[statements.length]?.results?.length ?? 0;
  if (!hidden) throw new HttpError(409, "another admin already hid those posts.");
  await db.prepare(
    "INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) VALUES (?, 'bulk_hide', ?, ?, ?, ?)",
  ).bind(me, reason || null, JSON.stringify({ asked: ids.length }), JSON.stringify({ postIds: eligible }), now).run();
  void syncSearchPosts(env, request, eligible);
  return json({ ok: true, hidden, postIds: eligible, skipped: ids.length - eligible.length });
}
