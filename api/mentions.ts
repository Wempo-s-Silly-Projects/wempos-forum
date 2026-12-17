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

// @mentions (C2): the body scan, user resolution, and the deduped notification
// fan-out for post + reply creation. The scan runs AFTER the word filter (the
// masked body is what gets scanned and stored — a filtered token cannot
// mention). Resolution is by username_key (usernames are stored lowercase), so
// "@itswempo" and "@ItsWempo" are the same member; an unknown name is a silent
// no-op, and the author never notifies themselves. The fan-out rides
// notifications.mjs's fanOutStatements — the same dedupe-guarded INSERT +
// cap-pruning DELETE pair the subscriptions use — so a member is notified at
// most once per reply no matter how many notification paths reach them.
import { type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { fanOutStatements } from "./notifications.ts";

// The brief's exact token pattern: an "@" preceded by the string start or a
// non-word character, then a word-only handle. An address-shaped "hi@example"
// is therefore NOT a mention (the "i" before "@" is a word character).
export const MENTION_SCAN_PATTERN = /(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_]+)/g;

// Notification fan-out cap: at most 10 members per body, first-come.
export const MAX_MENTIONS_PER_BODY = 10;

const USER_BY_NAME_SQL = "SELECT id, username FROM users WHERE username_key = ? LIMIT 1";

// Unique, case-folded mention keys in order of appearance, capped at 10.
export function scanMentions(body: unknown): string[] {
  const text = typeof body === "string" ? body : "";
  const names: string[] = [];
  const seen = new Set<string>();
  MENTION_SCAN_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MENTION_SCAN_PATTERN.exec(text)) !== null) {
    const key = (match[1] ?? "").toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      names.push(key);
      if (names.length >= MAX_MENTIONS_PER_BODY) break;
    }
  }
  return names;
}

// Builds the READY statements for one body's mentions ([] when nobody is
// notified): the scan, the per-name resolution, and the exclusions (the actor,
// any ids the caller already notified — the ordinary reply target — the
// subscription fan-out's recipients via the INSERT's own NOT EXISTS guard, and
// block pairs (v4.4): a mention is an interaction channel, so a pair in
// EITHER direction never receives one).
export interface MentionFanOut {
  actorId: unknown;
  targetPostId?: unknown;
  replyId?: unknown;
  now: number;
  excludeIds?: readonly unknown[] | undefined;
  actorUsername?: unknown;
  label?: string | null | undefined;
  kind?: string | undefined;
}

export async function mentionFanOutStatements(db: ForumDb, body: unknown, {
  actorId, targetPostId = null, replyId = null, now, excludeIds = [], actorUsername,
  label, kind = "mention",
}: MentionFanOut): Promise<ForumStatement[]> {
  const names = scanMentions(body);
  if (names.length === 0) return [];
  const excluded = new Set(
    [actorId, ...excludeIds]
      .filter((id) => id !== null && id !== undefined)
      .map(Number),
  );
  const recipients = new Set<number>();
  for (const key of names) {
    let user: Record<string, unknown> | null;
    try {
      user = await db.prepare(USER_BY_NAME_SQL).bind(key).first();
    } catch {
      // Resolution failing is a silent no-op — never a write failure.
      return [];
    }
    if (!user) continue; // Unknown name: silent no-op.
    const id = Number(user.id);
    if (excluded.has(id) || recipients.has(id)) continue;
    // Blocks (v4.4): the mention ping stays closed between a pair — one
    // query per recipient, capped at MAX_MENTIONS_PER_BODY (10), so the
    // cost is bounded like the mention scan itself.
    const paired = await db.prepare(
      "SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) " +
      "OR (blocker_id = ? AND blocked_id = ?) LIMIT 1",
    ).bind(Number(actorId), id, id, Number(actorId)).first();
    if (paired) continue;
    recipients.add(id);
  }
  // Statement assembly: the shared notify idiom (insert + prune per recipient),
  // self-labelled so a mention never renders as a plain "New reply" row.
  return fanOutStatements(db, [...recipients], {
    targetPostId, replyId, now,
    // v5.40.0: the mute kind — "mention" for posts/replies, "chat_mention"
    // from the lobby (chat.mjs passes it).
    kind,
    // Post/reply mentions keep their label; other surfaces (the chat, v4.2)
    // pass their own so the bell says where the ping came from.
    label: label || ("You were mentioned by " + String(actorUsername ?? "a member")),
  });
}
