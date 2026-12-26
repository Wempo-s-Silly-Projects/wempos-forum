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

// The little status line on a profile: up to 60 characters and/or one emoji,
// clearing after an hour, four hours, today (in the member's time zone), a
// week, or never. A banned member's status isn't shown.
import { db, nowSeconds } from "./core/db.js";
import { HttpError } from "./core/errors.js";
import { json, readJson } from "./core/http.js";
import { requireProfileWriter } from "./core/profile-write.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";

export const STATUS_TEXT_MAX = 60;
export const STATUS_EXPIRIES = new Set(["never", "1h", "4h", "today", "week"]);
const STATUS_EMOJI_MAX_UNITS = 16;
const HOUR = 3600;
const DAY_MS = 86400 * 1000;
const MAX_TZ_OFFSET_MINUTES = 840; // UTC-14 … UTC+14

const EMOJI_PARTS = /^(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|[\u{1F3FB}-\u{1F3FF}]|\u200d|\ufe0f)+$/u;
const EMOJI_CORE = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]{2}/u;
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

// C0/C1 controls, line/paragraph separators and bidi overrides/isolates.
function isControlChar(ch) {
  const code = ch.codePointAt(0) ?? 0;
  return code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029 ||
    (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
}

/** "" for none, the emoji when it's exactly one, or null. */
export function normalizeStatusEmoji(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return null;
  const emoji = value.trim();
  if (emoji === "") return "";
  if (emoji.length > STATUS_EMOJI_MAX_UNITS || !EMOJI_PARTS.test(emoji) || !EMOJI_CORE.test(emoji)) return null;
  return [...segmenter.segment(emoji)].length === 1 ? emoji : null;
}

/** The trimmed text, or null when it's too long or has control characters. */
export function normalizeStatusText(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return null;
  const text = value.trim();
  const chars = [...text];
  if (chars.some(isControlChar) || chars.length > STATUS_TEXT_MAX) return null;
  return text;
}

/** Seconds when the status clears, null for never, undefined for an unknown choice. */
export function statusExpiresAt(expiry, nowSec, tzOffsetMinutes = 0) {
  if (expiry === "never") return null;
  if (expiry === "1h") return nowSec + HOUR;
  if (expiry === "4h") return nowSec + 4 * HOUR;
  if (expiry === "week") return nowSec + 7 * 24 * HOUR;
  if (expiry === "today") {
    // tzOffsetMinutes is the browser's getTimezoneOffset(): minutes behind UTC.
    const offsetMs = tzOffsetMinutes * 60 * 1000;
    const localMs = nowSec * 1000 - offsetMs;
    return (Math.floor(localMs / DAY_MS + 1) * DAY_MS + offsetMs) / 1000;
  }
  return undefined;
}

function tzOffsetFrom(value) {
  if (value === undefined || value === null) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || Math.abs(value) > MAX_TZ_OFFSET_MINUTES) {
    throw new HttpError(400, "that time zone doesn't look right.");
  }
  return value;
}

const isoOrNull = (seconds) => (seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString());

/** The live status for a profile, or null (none, expired, or banned). */
export async function readStatus(env, userId) {
  const row = await db(env).prepare(
    "SELECT s.text, s.emoji, s.expires_at FROM user_status s WHERE s.user_id = ? " +
      "AND (s.expires_at IS NULL OR s.expires_at > ?) AND NOT " + ACTIVE_BAN_SQL("s.user_id") + " LIMIT 1",
  ).bind(Number(userId), nowSeconds()).first();
  if (!row) return null;
  return { text: applyWordFilter(String(row.text ?? ""), filterWords(env)), emoji: String(row.emoji ?? ""), expiresAt: isoOrNull(row.expires_at) };
}

function parseStatusBody(env, body) {
  const text = normalizeStatusText(body?.text);
  if (text === null) throw new HttpError(400, "a status can be up to " + STATUS_TEXT_MAX + " characters on one line.");
  const emoji = normalizeStatusEmoji(body?.emoji);
  if (emoji === null) throw new HttpError(400, "pick a single emoji, or leave it empty.");
  if (text === "" && emoji === "") throw new HttpError(400, "add some status text or an emoji!");
  if (typeof body?.expiry !== "string" || !STATUS_EXPIRIES.has(body.expiry)) throw new HttpError(400, "pick when the status clears.");
  if (text !== "" && applyWordFilter(text, filterWords(env)) !== text) throw new HttpError(400, "that status can't be used here.");
  return { text, emoji, expiry: body.expiry, tzOffset: tzOffsetFrom(body?.tzOffset) };
}

async function saveStatus(request, env) {
  const userId = await requireProfileWriter(request, env);
  const { text, emoji, expiry, tzOffset } = parseStatusBody(env, await readJson(request));
  const at = nowSeconds();
  const expiresAt = statusExpiresAt(expiry, at, tzOffset);
  await db(env).prepare(
    "INSERT INTO user_status (user_id, text, emoji, expires_at, updated_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET text = excluded.text, emoji = excluded.emoji, expires_at = excluded.expires_at, updated_at = excluded.updated_at",
  ).bind(userId, text, emoji, expiresAt, at).run();
  return json({ status: { text, emoji, expiresAt: isoOrNull(expiresAt) } });
}

async function clearStatus(request, env) {
  const userId = await requireProfileWriter(request, env);
  await db(env).prepare("DELETE FROM user_status WHERE user_id = ?").bind(userId).run();
  return json({ ok: true });
}

/** PUT and DELETE /api/me/status. */
export function handleStatusRoutes(request, env, url, path, method) {
  if (path !== "/api/me/status") return null;
  if (method === "PUT") return saveStatus(request, env);
  if (method === "DELETE") return clearStatus(request, env);
  return null;
}
