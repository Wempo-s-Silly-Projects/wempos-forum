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

// Lookout: the round-the-clock, report-only reader. The every-minute job
// (api/scheduled.js, through own-run.js) reads each new post and reply by a member once, in id
// order, if a signed-out visitor can see it:
//   1. free rule checks (detectors.js): personal details, spam, threats;
//   2. the Clef-flash screen, a batch at a time (ai.js);
//   3. the Clef judge, for the risky ones only;
// and files ONE AutoMod report when it's sure enough. With the module
// wemposclaude-automod on it works as WemposClaude: what it's very sure about
// is hidden until an admin decides. It never bans, warns or deletes.
//
// Off unless the owner switches the module on. When the AI's money for the day
// is gone the rules still read everything and the AI part catches up later. A
// pasted copy of a text it already judged reuses that answer for free.
import { hasAi } from "../ai/model.js";
import { db, nowSeconds, saveSettingRow, scalar } from "../core/db.js";
import { hex } from "../core/crypto.js";
import { isModuleOn } from "../core/modules.js";
import { updateSearchIndex } from "../search-index.js";
import { askAi, loadBudget } from "./ask.js";
import { decide } from "./decide.js";
import { detect } from "./detectors.js";
import { detectLanguage } from "./lang.js";
import * as store from "./store.js";

const MODULE = "lookout";
export const AUTOMOD_MODULE = "wemposclaude-automod";
/** Is there a row that says Lookout is on? It starts off, so no row means off. */
export const LOOKOUT_ON_SQL = `FROM instance_modules WHERE id = '${MODULE}' AND enabled = 1`;
const DAY = 86400;
export const TICK_MAX_POSTS = 40;
const QUEUE_MAX_POSTS = 10;
export const CATCH_UP_MAX_POSTS = 24;
// A read whose AI call broke is tried again for this long, then left as
// failed, so one bad post can't eat the daily cap.
export const FAILED_RETRY_SECONDS = 600;
// No catch-up with less than this left today: enough for a screen and a judge
// call, so posts are never screened again just to find no money for the judge.
const CATCH_UP_MIN_NEURONS = 100;
// Guessing the language costs about 0.5 ms of CPU a post, ten times the rule
// checks, and without a hub (own-run.js) the free plan gives a run 10 ms. It only
// feeds the per-language counts, so a busy minute guesses this many; the rest say "und".
const LANG_GUESSES_PER_TICK = 6;
// More unread posts than this is a raid: shorter AI input, one heads-up an hour.
const RAID_BACKLOG = 120;
const RAID_COUNT_LIMIT = RAID_BACKLOG * 20;
const RAID_ALERT_EVERY_SECONDS = 3600;
const FIRST_RUN_LOOKBACK_SECONDS = DAY;
const MIN_TEXT_CHARS = 8;
const MIN_RULE_SCORE = 0.3;
const HASH_BYTES = 16;

const CURSOR_KEY = "lookout.cursor";
const ATTEMPT_KEY = "lookout.attempt";
const RAID_KEY = "lookout.raid_alert_at";

const readSetting = (database, key) => scalar(database.prepare("SELECT value FROM site_settings WHERE key = ?").bind(key));
const writeSetting = (database, key, value, at) => saveSettingRow(database, key, String(value), at).run();

// ---- one post -------------------------------------------------------------------------

async function hashOf(text) {
  const normalized = text.toLowerCase().replace(/\s+/g, " ").trim();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return hex(new Uint8Array(digest).slice(0, HASH_BYTES));
}

/** What the free checks say about a post; the AI's part is still to come. */
async function firstVerdict(row, { raid = false, guessLanguage = false, at }) {
  const text = String(row.body ?? "");
  const joined = Number(row.user_created ?? NaN);
  const rules = detect({ text, authorAgeDays: Number.isFinite(joined) ? Math.max(0, (at - joined) / DAY) : undefined })
    .filter(({ score }) => score >= MIN_RULE_SCORE);
  const plain = text.replace(/:[a-z0-9_+-]{1,40}:/gi, " ").replace(/\s+/g, " ").trim();
  return {
    postId: Number(row.id), authorId: Number(row.author_id), lang: guessLanguage ? detectLanguage(text) : "und",
    hash: await hashOf(text), rules, screen: null, judge: null,
    aiStatus: [...plain].length < MIN_TEXT_CHARS && !rules.length ? "skipped" : "pending",
    postedAt: Number(row.created_at) || at, text, raid,
  };
}

function savedAnswer({ screen, judge }) {
  const score = screen === null ? null : Number(screen);
  try {
    const { top, p } = JSON.parse(judge ?? "null") ?? {};
    if (top) return { screen: score, judge: { top, probabilities: p }, aiStatus: "judged" };
  } catch {
    // Unreadable: go by the screen alone.
  }
  return { screen: score, judge: null, aiStatus: "done" };
}

/** Copy-paste raids: a text that already has its answers gets the same ones, at no cost. */
async function reuseKnown(database, verdicts) {
  const hashes = [...new Set(verdicts.filter(({ aiStatus }) => aiStatus === "pending").map(({ hash }) => hash))];
  if (!hashes.length) return verdicts;
  const known = new Map((await store.knownTexts(database, hashes)).map((row) => [row.text_hash, savedAnswer(row)]));
  return verdicts.map((verdict) => (verdict.aiStatus === "pending" ? { ...verdict, ...known.get(verdict.hash) } : verdict));
}

// ---- where it left off ------------------------------------------------------------------

async function startCursor(database, at) {
  const start = await scalar(database.prepare("SELECT COALESCE(MIN(id) - 1, (SELECT COALESCE(MAX(id), 0) FROM posts)) AS start " +
    "FROM posts WHERE created_at >= ?").bind(at - FIRST_RUN_LOOKBACK_SECONDS));
  return Math.max(0, Number(start) || 0);
}

/**
 * { cursor, size } of the next read. An attempt that still names this cursor
 * means the last run died before it finished (out of CPU, most likely): try
 * half as many. One post that kills a run by itself is skipped, so it can't
 * stop the reading for good.
 */
async function nextRead(database, at) {
  const stored = await readSetting(database, CURSOR_KEY);
  const cursor = stored === null ? await startCursor(database, at) : Number(stored) || 0;
  const [from, size] = String(await readSetting(database, ATTEMPT_KEY) ?? "").split(":").map(Number);
  if (from !== cursor || !size) return { cursor, size: TICK_MAX_POSTS };
  if (size > 1) return { cursor, size: Math.floor(size / 2) };
  const skipped = Number(await scalar(database.prepare("SELECT MIN(id) AS id FROM posts WHERE id > ?").bind(cursor))) || cursor;
  console.error("lookout: skipped a post that kept stopping the run", skipped);
  return { cursor: skipped, size: TICK_MAX_POSTS };
}

// ---- the minute's work --------------------------------------------------------------------

/** One heads-up an hour, on the first post of the flood, before the reports about single posts catch up. */
async function raidHeadsUp(database, first, waiting, at) {
  const last = Number(await readSetting(database, RAID_KEY)) || 0;
  if (!first || at - last < RAID_ALERT_EVERY_SECONDS) return;
  await store.headsUp(database, first.id, `Lookout: raid? ${waiting}+ new posts are waiting to be read. Every post still gets the free rule checks; ` +
    "AI checks are shortened and may run out today. Report only, an admin decides.", at);
  await writeSetting(database, RAID_KEY, at, at);
}

/** Posts whose AI part waited or broke, now that there's budget and a quiet minute. */
async function catchUp(env, budget, justRead, at) {
  const database = db(env);
  const waiting = [
    ...await store.pendingPosts(database, CATCH_UP_MAX_POSTS),
    ...await store.failedPosts(database, at - FAILED_RETRY_SECONDS, CATCH_UP_MAX_POSTS),
  ].filter(({ id }) => !justRead.has(Number(id))).slice(0, CATCH_UP_MAX_POSTS);
  const verdicts = await Promise.all(waiting.map(async (row) => {
    const verdict = await firstVerdict(row, { at });
    // Screened already, only the judge is missing: don't pay for the screen again.
    const screened = row.saved_screen !== null && row.saved_hash === verdict.hash;
    return screened ? { ...verdict, screen: Number(row.saved_screen), aiStatus: "done" } : verdict;
  }));
  return (await askAi(env, budget, verdicts)).filter(({ aiStatus }) => aiStatus !== "pending");
}

async function readPosts(env, at) {
  const database = db(env);
  const { cursor, size } = await nextRead(database, at);
  const fresh = await store.freshPosts(database, cursor, size);
  if (fresh.length) await writeSetting(database, ATTEMPT_KEY, `${cursor}:${size}`, at);
  const queued = await store.queuedPosts(database, QUEUE_MAX_POSTS);
  const waiting = fresh.length >= size ? await store.countWaiting(database, cursor, RAID_COUNT_LIMIT) : 0;
  const raid = waiting > RAID_BACKLOG;

  // An edited new post can be in both lists: read it once, as the later query saw it.
  const readable = [...new Map([...fresh, ...queued].map((row) => [Number(row.id), row])).values()].filter((row) => row.readable);
  await store.queueStaged(database, fresh.filter((row) => row.staged_at !== null).map(({ id }) => Number(id)), at);
  const first = await Promise.all(readable.map((row, index) => firstVerdict(row, { raid, guessLanguage: index < LANG_GUESSES_PER_TICK, at })));

  const budget = await loadBudget(env, at);
  const before = budget.spent();
  const read = await askAi(env, budget, await reuseKnown(database, first));
  const isQuiet = !raid && read.length < TICK_MAX_POSTS / 2;
  const caughtUp = hasAi(env) && isQuiet && budget.allows(CATCH_UP_MIN_NEURONS)
    ? await catchUp(env, budget, new Set(read.map(({ postId }) => postId)), at) : [];

  const verdicts = [...read, ...caughtUp];
  const { reported, hidden } = await store.settle(database, verdicts.map((verdict) => ({ verdict, decision: decide(verdict) })), at, await isModuleOn(env, AUTOMOD_MODULE));
  if (hidden.length) await updateSearchIndex(env, null, null, hidden);
  await store.unqueue(database, queued.map(({ id }) => Number(id)), at);
  await writeSetting(database, CURSOR_KEY, Math.max(cursor, ...fresh.map(({ id }) => Number(id))), at);
  if (raid) await raidHeadsUp(database, fresh.find((row) => row.readable), waiting, at);
  return { read: verdicts.length, reported, hidden: hidden.length, pending: verdicts.filter(({ aiStatus }) => aiStatus === "pending").length, raid, neurons: budget.spent() - before };
}

/**
 * Asked every minute, day and night: while Lookout is off (it starts off, so
 * no row means off) this reads one row by its key, not every module's.
 */
export async function isLookoutOn(env) {
  const enabled = await scalar(db(env).prepare("SELECT enabled FROM instance_modules WHERE id = ?").bind(MODULE));
  return Number(enabled) === 1 && isModuleOn(env, MODULE);
}

/** One minute's reading: { read, reported, hidden, pending, raid, neurons }, or null while it's off. */
export async function runLookoutTick(env, at = nowSeconds()) {
  if (!(await isLookoutOn(env))) return null;
  const result = await readPosts(env, at);
  if (result.read || result.raid) console.info("lookout:", result);
  return result;
}

/** For a post whose text changed: Lookout reads it again. Does nothing while it's off. */
export async function lookAgain(env, request, postId, at = nowSeconds()) {
  if (await isModuleOn(env, MODULE, request)) await store.queueEdited(db(env), postId, at);
}
