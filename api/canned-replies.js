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

// Canned replies (module discourse-templates): a shared list of ready-made
// texts for the composer. Staff write them; canned_replies_groups says whether
// members may pick from them too.
//
//   GET    /api/canned-replies              { replies, canManage }
//   POST   /api/canned-replies/<id>/use     counts a pick, so popular ones come first
//   GET    /api/admin/canned-replies        with counts and dates
//   POST   /api/admin/canned-replies        { title, body }
//   PUT    /api/admin/canned-replies?id=    { title, body }
//   DELETE /api/admin/canned-replies?id=
//
// Each is a site_settings row, "canned_reply.<id>" = { title, body, uses,
// createdAt, updatedAt }. The text is Markdown for the composer and never
// goes out as HTML.
import { requireSignedInRead, requireStaff } from "./core/auth.js";
import { hex } from "./core/crypto.js";
import { db, isoTime, nowSeconds, parsedRow, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, readJson } from "./core/http.js";
import { isStaffViewer } from "./core/roles.js";
import { getSetting } from "./core/settings.js";
import { cleanComposerText } from "./core/text.js";
import { startMemberWrite, startStaffWrite } from "./core/writers.js";

const PATH = "/api/canned-replies";
const ADMIN_PATH = "/api/admin/canned-replies";
const PREFIX = "canned_reply.";
const ID = /^[a-f0-9]{12}$/;
const MOST_REPLIES = 200;
const MAX_TITLE = 100;
const MAX_BODY = 5000;

const goneError = () => new HttpError(404, "that reply is gone.");

/** The reply in a row, or null when the row can't be read. */
function readReply({ key, value }) {
  const id = String(key).slice(PREFIX.length);
  const { title, body, uses, createdAt, updatedAt } = parsedRow(value);
  if (!ID.test(id) || typeof title !== "string" || typeof body !== "string") return null;
  return { id, title, body, uses: Math.max(0, Number(uses) || 0), createdAt: isoTime(createdAt), updatedAt: isoTime(updatedAt) };
}

async function readReplies(env) {
  const found = await rows(db(env).prepare(
    `SELECT key, value FROM site_settings WHERE substr(key, 1, ${PREFIX.length}) = '${PREFIX}' ORDER BY key LIMIT ?`,
  ).bind(MOST_REPLIES));
  return found.map(readReply).filter(Boolean).sort((a, b) =>
    b.uses - a.uses || a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id));
}

async function requirePicker(env, user, request) {
  if (isStaffViewer(user) || (await getSetting(env, "canned_replies_groups", request)) === "members") return;
  throw new HttpError(403, "canned replies are for admins here.");
}

async function listForPicking(request, env) {
  const { user } = await requireSignedInRead(request, env);
  await requirePicker(env, user, request);
  const replies = await readReplies(env);
  return json({ replies: replies.map(({ id, title, body }) => ({ id, title, body })), canManage: isStaffViewer(user) });
}

async function countPick(request, env, id) {
  const user = await startMemberWrite(request, env, "canned-replies-use:");
  await requirePicker(env, user, request);
  const result = await db(env).prepare(
    "UPDATE site_settings SET value = json_set(value, '$.uses', COALESCE(json_extract(value, '$.uses'), 0) + 1) WHERE key = ? AND json_valid(value)",
  ).bind(PREFIX + id).run();
  if (!wroteRow(result)) throw goneError();
  return json({ ok: true });
}

async function listForStaff(request, env) {
  await requireStaff(request, env, false);
  return json({ replies: await readReplies(env) });
}

async function readFields(request) {
  const sent = await readJson(request);
  const title = String(sent.title ?? "").replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TITLE);
  const body = cleanComposerText(sent.body);
  if (!title) throw new HttpError(400, "give the reply a title.");
  if (!body) throw new HttpError(400, "the reply needs some text.");
  if (body.length > MAX_BODY) throw new HttpError(400, `that's too long (${MAX_BODY} characters max).`);
  return { title, body };
}

function sentId(url) {
  const id = url.searchParams.get("id") ?? "";
  if (!ID.test(id)) throw new HttpError(400, "send the reply's id.");
  return id;
}

async function create(request, env) {
  await startStaffWrite(request, env, "canned-replies:");
  const fields = await readFields(request);
  const now = nowSeconds();
  const key = PREFIX + hex(crypto.getRandomValues(new Uint8Array(6)));
  const saved = await db(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) SELECT ?, ?, ? " +
      `WHERE (SELECT COUNT(*) FROM site_settings WHERE substr(key, 1, ${PREFIX.length}) = '${PREFIX}') < ? RETURNING key, value`,
  ).bind(key, JSON.stringify({ ...fields, uses: 0, createdAt: now, updatedAt: now }), now, MOST_REPLIES).first();
  if (!saved) throw new HttpError(400, `that's the most canned replies (${MOST_REPLIES}). delete some first.`);
  return json({ ok: true, reply: readReply(saved) }, 201);
}

async function update(request, env, url) {
  await startStaffWrite(request, env, "canned-replies:");
  const id = sentId(url);
  const { title, body } = await readFields(request);
  // Written into the stored row, so a pick counted at the same moment isn't lost.
  const saved = await db(env).prepare(
    "UPDATE site_settings SET value = json_set(value, '$.title', ?1, '$.body', ?2, '$.updatedAt', CAST(?3 AS INTEGER)), updated_at = ?3 " +
      "WHERE key = ?4 AND CASE WHEN json_valid(value) THEN json_type(value, '$.title') = 'text' AND json_type(value, '$.body') = 'text' END " +
      "RETURNING key, value",
  ).bind(title, body, nowSeconds(), PREFIX + id).first();
  if (!saved) throw goneError();
  return json({ ok: true, reply: readReply(saved) });
}

async function remove(request, env, url) {
  await startStaffWrite(request, env, "canned-replies:");
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(PREFIX + sentId(url)).run();
  return json({ ok: true });
}

const STAFF_METHODS = Object.freeze({ GET: listForStaff, POST: create, PUT: update, DELETE: remove });

export function handleCannedReplyRoutes(request, env, url, path, method) {
  if (path === PATH) return method === "GET" ? listForPicking(request, env) : fail(405, "method_not_supported");
  if (path === ADMIN_PATH) return (STAFF_METHODS[method] ?? fail(405, "method_not_supported"))(request, env, url);
  const picked = /^\/([a-f0-9]{12})\/use$/.exec(path.startsWith(PATH) ? path.slice(PATH.length) : "");
  if (!picked) return null;
  return method === "POST" ? countPick(request, env, picked[1]) : fail(405, "method_not_supported");
}
