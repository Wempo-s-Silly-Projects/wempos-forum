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

// What Lookout reads from and writes to the database (migrations/0153_lookout.sql).
import { BOT_NAMES_SQL } from "../ai/bots.js";
import { rows, wroteRow } from "../core/db.js";
import { ROLE_MEMBER_DB } from "../core/roles.js";
import { settleActivity, thesePosts } from "../core/holds.js";
import { publicChainSql } from "../core/visibility.js";
import { isSureEnoughToHide, reportReason } from "./decide.js";

const VERSION = "lookout/v1";
const HIDDEN_LABEL = "wemposclaude:hidden";
const RULES_KEPT = 8;
const EVIDENCE_KEPT = 60;
const MAX_RULES_CHARS = 2000;
// Enough to find one bad post among a full minute's and still stay under the
// free plan's 50 database calls a run.
const MAX_SAVE_TRIES = 16;

// ---- reading ------------------------------------------------------------------------

/** By a member (not staff, not an AI helper), and something a guest can read right now. */
const READABLE_SQL = `u.role = '${ROLE_MEMBER_DB}' AND u.username_key NOT IN (${BOT_NAMES_SQL}) AND ${publicChainSql("p")}`;
const COLUMNS = "SELECT p.id, p.body, p.author_id, p.created_at, p.staged_at, u.created_at AS user_created, " +
  `CASE WHEN ${READABLE_SQL} THEN 1 ELSE 0 END AS readable `;
const FRESH_SQL = COLUMNS + "FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id > ? ORDER BY p.id LIMIT ?";
// CROSS JOIN pins the join order: start from the small table and look each
// post up by id. SQLite otherwise reads every post, every minute.
export const QUEUED_SQL = COLUMNS + "FROM lookout_queue q CROSS JOIN posts p ON p.id = q.post_id " +
  "JOIN users u ON u.id = p.author_id WHERE p.staged_at IS NULL ORDER BY q.queued_at LIMIT ?";
const FROM_VERDICTS = COLUMNS + ", v.screen AS saved_screen, v.text_hash AS saved_hash FROM lookout_verdicts v CROSS JOIN posts p ON p.id = v.post_id " +
  `JOIN users u ON u.id = p.author_id WHERE ${READABLE_SQL} AND `;
export const PENDING_SQL = FROM_VERDICTS + "v.ai_status = 'pending' ORDER BY v.post_id LIMIT ?";
export const RETRY_SQL = FROM_VERDICTS + "v.read_at >= ? AND +v.ai_status = 'failed' ORDER BY v.read_at LIMIT ?";
const BACKLOG_SQL = `SELECT COUNT(*) AS n FROM (SELECT p.id FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id > ? AND ${READABLE_SQL} LIMIT ?)`;

const marks = (list) => list.map(() => "?").join(", ");

export const freshPosts = (database, cursor, limit) => rows(database.prepare(FRESH_SQL).bind(cursor, limit));
export const queuedPosts = (database, limit) => rows(database.prepare(QUEUED_SQL).bind(limit));
export const pendingPosts = (database, limit) => rows(database.prepare(PENDING_SQL).bind(limit));
export const failedPosts = (database, since, limit) => rows(database.prepare(RETRY_SQL).bind(since, limit));
export const countWaiting = async (database, cursor, limit) => Number((await database.prepare(BACKLOG_SQL).bind(cursor, limit).first())?.n) || 0;

/** Rows with an AI answer for any of these text hashes. */
export const knownTexts = (database, hashes) => rows(database.prepare(
  `SELECT text_hash, screen, judge FROM lookout_verdicts WHERE ai_status IN ('done', 'judged') AND text_hash IN (${marks(hashes)}) GROUP BY text_hash LIMIT ${hashes.length}`,
).bind(...hashes));

// ---- the queue ----------------------------------------------------------------------

export const queueEdited = (database, postId, at) => database.prepare("INSERT INTO lookout_queue (post_id, queued_at) VALUES (?, ?) " +
  "ON CONFLICT(post_id) DO UPDATE SET queued_at = excluded.queued_at").bind(postId, at).run();

/**
 * A post stays hidden while its attachment uploads (staged_at is set), so the
 * cursor can pass it before anyone could see it. It waits here and is read
 * once it's up. Goes by what the read saw: the upload may be done by now.
 */
export async function queueStaged(database, ids, at) {
  if (!ids.length) return;
  await database.prepare(`INSERT INTO lookout_queue (post_id, queued_at) SELECT id, ? FROM posts WHERE id IN (${marks(ids)}) ON CONFLICT(post_id) DO NOTHING`)
    .bind(at, ...ids).run();
}

/** Only rows from before this run: an edit made while the AI read the old text stays, and is read next time. */
export async function unqueue(database, ids, at) {
  if (!ids.length) return;
  await database.prepare(`DELETE FROM lookout_queue WHERE queued_at < ? AND post_id IN (${marks(ids)})`).bind(at, ...ids).run();
}

// ---- reports and verdicts -----------------------------------------------------------

// The AI takes seconds, and a post can be hidden or deleted in that time.
// Whoever did that has dealt with it: no report and no note comes after.
const stillReadableSql = (id) => `EXISTS (SELECT 1 FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = ${id} AND ${READABLE_SQL})`;
const STILL_READABLE_SQL = stillReadableSql("?");
// Only the words the AI read, and not when an admin let those same words
// stand: by letting go of a hold on it before, or by approving the post.
const HIDE_SQL = `UPDATE posts SET visibility = 'hidden' WHERE id = ? AND body = ? AND staged_at IS NULL AND ${stillReadableSql("posts.id")} ` +
  "AND NOT EXISTS (SELECT 1 FROM mod_holds h WHERE h.target_kind IN ('post', 'reply') AND h.target_id = posts.id AND h.released_by IS NOT NULL " +
  "AND h.released_at >= COALESCE(posts.edited_at, 0)) " +
  "AND NOT EXISTS (SELECT 1 FROM post_approvals pa WHERE pa.post_id = posts.id AND pa.status = 'approved' AND pa.decided_at >= COALESCE(posts.edited_at, 0))";
const HOLD_SQL = "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, holder_kind, created_at) " +
  "SELECT CASE WHEN parent_id IS NULL THEN 'post' ELSE 'reply' END, id, 'wemposclaude', ? FROM posts WHERE id = ? AND changes() = 1";
const JUST_HIDDEN_SQL = "EXISTS (SELECT 1 FROM mod_holds WHERE target_kind IN ('post', 'reply') AND target_id = ? AND holder_kind = 'wemposclaude' " +
  "AND created_at = ? AND released_at IS NULL)";
const REPORT_COLUMNS = "INSERT INTO automod_actions (actor, action, target_type, target_id, target_user_id, reason, created_at) ";
// One report per post, except when an edit made since then brings a different
// kind of problem than Lookout already flagged.
const REPORT_SQL = REPORT_COLUMNS +
  `SELECT 'AutoMod', 'report', 'post', ?, ?, ?, ? WHERE ${STILL_READABLE_SQL} AND NOT EXISTS (` +
  "SELECT 1 FROM automod_actions WHERE action = 'report' AND target_type = 'post' AND target_id = ? AND NOT (" +
  "created_at < COALESCE((SELECT edited_at FROM posts WHERE id = automod_actions.target_id), 0) AND NOT EXISTS (" +
  "SELECT 1 FROM lookout_verdicts v WHERE v.post_id = automod_actions.target_id AND v.flagged_kind = ?)))";
const VERDICT_SQL =
  "INSERT INTO lookout_verdicts (post_id, author_id, lang, text_hash, rules, screen, judge, ai_status, flagged_kind, " +
  "flag_score, reported, raid, version, posted_at, read_at, flagged_at) " +
  `SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (${STILL_READABLE_SQL} OR ${JUST_HIDDEN_SQL}) ` +
  "ON CONFLICT(post_id) DO UPDATE SET " +
  "lang = CASE WHEN excluded.lang = 'und' THEN lookout_verdicts.lang ELSE excluded.lang END, text_hash = excluded.text_hash, rules = excluded.rules, " +
  "screen = excluded.screen, judge = excluded.judge, ai_status = excluded.ai_status, " +
  "flagged_kind = COALESCE(excluded.flagged_kind, lookout_verdicts.flagged_kind), " +
  "flag_score = COALESCE(excluded.flag_score, lookout_verdicts.flag_score), " +
  "reported = MAX(excluded.reported, lookout_verdicts.reported), version = excluded.version, " +
  // New text gets its own retry window; a repeat read of the same text doesn't.
  "read_at = CASE WHEN lookout_verdicts.text_hash = excluded.text_hash THEN lookout_verdicts.read_at ELSE excluded.read_at END, " +
  "flagged_at = COALESCE(lookout_verdicts.flagged_at, excluded.flagged_at)";

const rounded = (value, digits) => Number(value.toFixed(digits));

function rulesJson(rules) {
  const kept = JSON.stringify(rules.slice(0, RULES_KEPT)
    .map(({ kind, rule, score, evidence }) => ({ k: kind, r: rule, s: rounded(score, 2), e: evidence.slice(0, EVIDENCE_KEPT) })));
  return kept.length <= MAX_RULES_CHARS ? kept : "[]";
}

const judgeJson = (judge) => judge && JSON.stringify({
  top: judge.top, p: Object.fromEntries(Object.entries(judge.probabilities).map(([kind, value]) => [kind, rounded(value, 3)])),
});

/** Hides one post for WemposClaude. Each statement after the first only if the one before it did something. */
const hideStatements = (database, { verdict, decision }, at) => [
  database.prepare(HIDE_SQL).bind(verdict.postId, verdict.text),
  database.prepare(HOLD_SQL).bind(at, verdict.postId),
  database.prepare(REPORT_COLUMNS + "SELECT 'AutoMod', 'hide', 'post', ?, ?, ?, ? WHERE changes() = 1")
    .bind(verdict.postId, verdict.authorId, reportReason(verdict, decision, at, { asWemposClaude: true, hides: true }), at),
  database.prepare("INSERT INTO notifications (user_id, created_at, label) SELECT ?, ?, ? WHERE changes() = 1").bind(verdict.authorId, at, HIDDEN_LABEL),
  settleActivity(database, thesePosts([verdict.postId])),
];

const reportStatement = (database, { verdict, decision }, at, asWemposClaude) => database.prepare(REPORT_SQL)
  .bind(verdict.postId, verdict.authorId, reportReason(verdict, decision, at, { asWemposClaude }), at, verdict.postId, verdict.postId, decision.kind);

const verdictStatement = (database, { verdict, decision }, at) => database.prepare(VERDICT_SQL).bind(
  verdict.postId, verdict.authorId, verdict.lang, verdict.hash, rulesJson(verdict.rules), verdict.screen, judgeJson(verdict.judge),
  verdict.aiStatus, decision?.kind ?? null, decision ? Math.min(1, Math.max(0, decision.score)) : null, decision ? 1 : 0,
  verdict.raid ? 1 : 0, VERSION, verdict.postedAt, at, decision ? at : null, verdict.postId, verdict.postId, at,
);

/**
 * One batch, so all of it or nothing. Newest post first: a reply is always
 * newer than what it's under, and once that is hidden nothing is done about the
 * reply. For each post hiding goes first, so a hidden one gets no report on
 * top, and the report goes before the verdict: it looks at what was flagged
 * last time.
 */
async function saveTogether(database, items, at, mayHide) {
  const hides = ({ verdict, decision }) => Boolean(mayHide && decision && isSureEnoughToHide(verdict));
  const steps = [...items].sort((one, other) => other.verdict.postId - one.verdict.postId).flatMap((item) => [
    ...(hides(item) ? hideStatements(database, item, at).map((statement, index) => ({ statement, hid: index === 0 && item.verdict.postId })) : []),
    ...(item.decision ? [{ statement: reportStatement(database, item, at, mayHide), reports: true }] : []),
    { statement: verdictStatement(database, item, at) },
  ]);
  const results = await database.batch(steps.map(({ statement }) => statement));
  const done = steps.filter((step, index) => wroteRow(results[index]));
  return { hidden: done.filter(({ hid }) => hid).map(({ hid }) => hid), reported: done.filter(({ reports }) => reports).length };
}

/**
 * Posts that can't be saved are let go, or they'd be read and paid for every
 * minute. If the database is down this fails too, and then the whole read is
 * done again. "failed" is tried again for a few minutes only (lookout.js).
 */
async function letGo(database, ids, error) {
  await database.prepare(`UPDATE lookout_verdicts SET ai_status = 'failed' WHERE post_id IN (${marks(ids)})`).bind(...ids).run();
  console.error("lookout: couldn't save what it read about", ids.join(", "), error);
}

/**
 * Files a report for each { verdict, decision } that has a decision, and keeps
 * every verdict. With `mayHide` it hides the very sure ones instead. Answers
 * { reported, hidden }: how many reports are new, and the ids it hid. All in one batch, because
 * the free plan gives a run 50 database calls and a batch counts as one. When
 * that breaks it halves the batch until the post it breaks on is alone, tries
 * that one twice, and saves the rest.
 */
export async function settle(database, items, at, mayHide = false) {
  let groups = items.length ? [items] : [];
  let reported = 0;
  const hidden = [];
  let triedAlone = null;
  let problem = null;
  const stuck = [];
  for (let tries = 0; groups.length; tries += 1) {
    if (tries === MAX_SAVE_TRIES) throw problem;
    const [group, ...rest] = groups;
    try {
      const saved = await saveTogether(database, group, at, mayHide);
      reported += saved.reported;
      hidden.push(...saved.hidden);
      groups = rest;
    } catch (error) {
      problem = error;
      const half = Math.ceil(group.length / 2);
      if (group.length > 1) {
        groups = [group.slice(0, half), group.slice(half), ...rest];
      } else if (triedAlone === group) {
        stuck.push(group[0].verdict.postId);
        groups = rest;
      } else {
        triedAlone = group;
      }
    }
  }
  if (stuck.length) await letGo(database, stuck, problem);
  return { reported, hidden };
}

/** Tells staff about something bigger than one post. On nobody's record. */
export const headsUp = (database, postId, reason, at) => database.prepare(
  REPORT_COLUMNS + "VALUES ('AutoMod', 'report', 'post', ?, NULL, ?, ?)",
).bind(postId, reason, at).run();
