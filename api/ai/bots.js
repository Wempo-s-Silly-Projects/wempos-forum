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

// WemposClaude, the AI bot members can tag under a post: how many answers it
// gives a day, and what an answer has to go through before it's posted.
import { nowSeconds, db, wroteRow } from "../core/db.js";
import { HttpError, rateLimit } from "../core/http.js";
import { normalizeBodyText } from "../core/text.js";
import { AI_AGENT_USERNAMES } from "../core/username-rules.js";
import { ACTIVE_BAN_SQL } from "../core/visibility.js";
import { applyWordFilter } from "../filter.js";
import { ensureFilterWords, filterWords } from "../filterstore.js";
import { mentionedNames } from "../mentions.js";

const DAY = 86400;
export const MAX_EXCERPT_CHARS = 1500;
export const MAX_ANSWER_CHARS = 1000;

export const WEMPOSCLAUDE = Object.freeze({
  /** The bot's module and its rate limit. */
  key: "wemposclaude",
  username: "WemposClaude",
  // An answer costs about 6 neurons, 20 at the very most, so all of them
  // together stay near half of the day's budget (quota.js).
  answersPerDay: 150,
  answersPerMember: 10,
});

/** The accounts of the AI helpers. WempoGPT only sorts new posts for staff (clef-sorter.js). */
export const BOT_NAMES_SQL = AI_AGENT_USERNAMES.map((username) => `'${username.toLowerCase()}'`).join(", ");

export const isTagged = (bot, text) => mentionedNames(text).includes(bot.username.toLowerCase());

/** The bot's account, as a plain member whatever its role is, or null when it's missing or banned. */
export async function botAccount(env, bot) {
  const row = await db(env).prepare(`SELECT id, username FROM users WHERE username_key = ? AND NOT ${ACTIVE_BAN_SQL("users.id")}`)
    .bind(bot.username.toLowerCase()).first();
  return row && { id: Number(row.id), username: row.username, role: "member" };
}

export const today = () => Math.floor(nowSeconds() / DAY);

// Ids below zero are posts it looked at for AutoMod, not answers.
const ANSWERS_TODAY = "SELECT COUNT(*) FROM wemposclaude_replies WHERE source_id > 0 AND day = ?1";

/**
 * Takes one of today's answers for a member: false when they or the bot have
 * none left, or when this post already got its answer.
 */
export async function claimAnswer(env, request, memberId, postId) {
  try {
    await rateLimit(request, env, WEMPOSCLAUDE.key, String(memberId));
  } catch (error) {
    if (error instanceof HttpError) return false;
    throw error;
  }
  return wroteRow(await db(env).prepare(
    "INSERT OR IGNORE INTO wemposclaude_replies (day, requester_id, source_kind, source_id) SELECT ?1, ?2, 'post', ?3 " +
      `WHERE (${ANSWERS_TODAY}) < ${WEMPOSCLAUDE.answersPerDay} AND (${ANSWERS_TODAY} AND requester_id = ?2) < ${WEMPOSCLAUDE.answersPerMember}`,
  ).bind(today(), memberId, postId).run());
}

/** An answer as a bot may post it. The invisible space after an @ means it can ping nobody. */
export async function cleanAnswer(env, answer, maximum) {
  await ensureFilterWords(env);
  const pingless = normalizeBodyText(answer).trim().replace(/@(?=[A-Za-z0-9_])/g, "@\u200b");
  return applyWordFilter(pingless, filterWords(env)).slice(0, maximum).trim();
}
