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

// The rules page: GET /api/rules for everyone, POST /api/rules for staff. The
// text is markdown, shown through the same safe subset as posts.
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, isoTime, nowSeconds } from "./core/db.js";
import { HttpError, json, parseContentType, parseJsonSafely, rateLimit, readLimitedBody } from "./core/http.js";
import { routesFrom } from "./core/routes.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";

const KEY = "rules";
const MAX_BYTES = 20 * 1024;
const ROOM_FOR_JSON = 1024;

async function read(request, env) {
  const row = await db(env).prepare("SELECT value, updated_at FROM site_settings WHERE key = ?").bind(KEY).first();
  return json({ rules: row?.value ?? "", updatedAt: isoTime(row?.updated_at) });
}

// The body is { rules }, a JSON string, or simply the text. Text that only
// looks like JSON stays as it was typed.
function rulesIn(text, type) {
  const quoted = text.length > 1 && text.startsWith('"') && text.endsWith('"');
  if (type !== "application/json" && !quoted) return text;
  try {
    const sent = parseJsonSafely(text);
    return typeof sent === "string" ? sent : String(sent?.rules ?? text);
  } catch {
    return text;
  }
}

async function save(request, env) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write");
  const text = new TextDecoder().decode(await readLimitedBody(request, MAX_BYTES + ROOM_FOR_JSON)).trim();
  const typed = rulesIn(text, parseContentType(request.headers.get("Content-Type"))?.type).trim();
  const rules = applyWordFilter(typed, filterWords(env));
  if (rules.length > MAX_BYTES) throw new HttpError(413, "the rules have to be 20 KiB or smaller.");
  await db(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(KEY, rules, nowSeconds()).run();
  return json({ saved: true, rules });
}

export const handleRulesRoutes = routesFrom([{ path: /^\/api\/rules$/, GET: read, POST: save }]);
