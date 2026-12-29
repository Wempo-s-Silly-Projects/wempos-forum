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

// Shared drafts (module shared-drafts): posts the owner and the admins write
// together before one of them publishes. Nobody else ever sees one.
//
//   GET    /api/shared-drafts              { drafts, max }
//   POST   /api/shared-drafts              { body, board? }
//   PUT    /api/shared-drafts/<id>         { body, board? }
//   POST   /api/shared-drafts/<id>/claim   { id, body, board }
//   DELETE /api/shared-drafts/<id>
//
// Publishing happens in the browser: claim the draft (for two minutes, so two
// admins can't both publish it), send it as a normal post, with every check a
// normal post gets, then delete the draft.
import { requireStaff } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { STAFF_BODY_MAX_CHARS, STAFF_JSON_BYTES } from "./core/roles.js";
import { startWith } from "./core/writers.js";

const PATH = "/api/shared-drafts";
const MOST_DRAFTS = 50;
const CLAIM_SECONDS = 120;
const BOARD = /^[a-z0-9][a-z0-9-]{0,31}$/;
const STAFF_ONLY = "only admins can use shared drafts.";

const startWrite = startWith((request, env) => requireStaff(request, env, true, STAFF_ONLY));
const missing = () => new HttpError(404, "couldn't find that draft.");

async function list(request, env) {
  await requireStaff(request, env, false, STAFF_ONLY);
  await rateLimit(request, env, "read");
  const drafts = await rows(db(env).prepare(
    "SELECT d.id, d.body, d.board, d.updated_at, u.username FROM shared_drafts d LEFT JOIN users u ON u.id = d.author_id " +
      "ORDER BY d.updated_at DESC, d.id DESC LIMIT ?",
  ).bind(MOST_DRAFTS));
  return json({
    drafts: drafts.map((row) => ({
      id: Number(row.id), body: row.body, board: row.board || null, author: row.username, updatedAt: isoTime(row.updated_at),
    })),
    max: MOST_DRAFTS,
  });
}

function readBoard(sent) {
  if (sent === undefined || sent === null || sent === "") return null;
  const board = typeof sent === "string" ? sent.trim().toLowerCase() : "";
  if (!BOARD.test(board)) throw new HttpError(400, "that board name doesn't look right.");
  return board;
}

async function readDraft(request) {
  const sent = await readJson(request, STAFF_JSON_BYTES);
  const body = typeof sent.body === "string" ? sent.body.normalize("NFC").trim() : "";
  if (!body || body.length > STAFF_BODY_MAX_CHARS) {
    throw new HttpError(400, `a draft needs some text, up to ${STAFF_BODY_MAX_CHARS} characters.`);
  }
  return { body, board: readBoard(sent.board) };
}

async function create(request, env) {
  const user = await startWrite(request, env, "shared-drafts:");
  const { body, board } = await readDraft(request);
  const saved = await db(env).prepare(
    "INSERT INTO shared_drafts (author_id, body, board, created_at, updated_at) SELECT ?1, ?2, ?3, ?4, ?4 " +
      "WHERE (SELECT COUNT(*) FROM shared_drafts) < ?5 RETURNING id",
  ).bind(user.id, body, board, nowSeconds(), MOST_DRAFTS).first();
  if (!saved) throw new HttpError(409, `the draft list is full (${MOST_DRAFTS}). publish or delete one first.`);
  return json({ id: Number(saved.id) }, 201);
}

async function update(request, env, id) {
  await startWrite(request, env, "shared-drafts:");
  const { body, board } = await readDraft(request);
  const result = await db(env).prepare("UPDATE shared_drafts SET body = ?, board = ?, updated_at = ? WHERE id = ?")
    .bind(body, board, nowSeconds(), id).run();
  if (!wroteRow(result)) throw missing();
  return json({ ok: true });
}

async function claim(request, env, id) {
  await startWrite(request, env, "shared-drafts:");
  const now = nowSeconds();
  const draft = await db(env).prepare(
    "UPDATE shared_drafts SET claimed_at = ? WHERE id = ? AND (claimed_at IS NULL OR claimed_at < ?) RETURNING id, body, board",
  ).bind(now, id, now - CLAIM_SECONDS).first();
  if (draft) return json({ id: Number(draft.id), body: draft.body, board: draft.board || null });
  if (!(await db(env).prepare("SELECT 1 FROM shared_drafts WHERE id = ?").bind(id).first())) throw missing();
  throw new HttpError(409, "someone else is publishing that draft right now.");
}

async function remove(request, env, id) {
  await startWrite(request, env, "shared-drafts:");
  if (!wroteRow(await db(env).prepare("DELETE FROM shared_drafts WHERE id = ?").bind(id).run())) throw missing();
  return json({ ok: true });
}

const ALL = Object.freeze({ GET: list, POST: create });
const ONE = Object.freeze({ PUT: update, DELETE: remove });
const wrongMethod = () => {
  throw new HttpError(405, "that doesn't work here.");
};

export function handleSharedDraftRoutes(request, env, url, path, method) {
  if (path === PATH) return (ALL[method] ?? wrongMethod)(request, env);
  if (!path.startsWith(PATH + "/")) return null;
  const claiming = path.endsWith("/claim");
  const handler = (claiming ? method === "POST" && claim : ONE[method]) || wrongMethod;
  const id = /^\/([0-9]{1,12})(?:\/claim)?$/.exec(path.slice(PATH.length))?.[1];
  return handler(request, env, Number(id ?? 0));
}
