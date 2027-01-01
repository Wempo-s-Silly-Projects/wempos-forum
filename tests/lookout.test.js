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

// Lookout (api/lookout/): the minute-by-minute, report-only reader. Made-up
// posts only; a pretend Workers AI answers like Clef-flash and Clef.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { reviewNew } from "../api/ai/post-review.js";
import { JUDGE_MODEL, SCREEN_MODEL, buildJudgeInput, buildScreenInput, clipForAi } from "../api/lookout/ai.js";
import { LINES, decide, isSureEnoughToHide, needsJudge } from "../api/lookout/decide.js";
import { CATCH_UP_MAX_POSTS, FAILED_RETRY_SECONDS, TICK_MAX_POSTS, lookAgain, runLookoutTick } from "../api/lookout/lookout.js";
import { runLookoutJob } from "../api/lookout/own-run.js";
import { PENDING_SQL, QUEUED_SQL, RETRY_SQL } from "../api/lookout/store.js";
import { runScheduledJobs } from "../api/scheduled.js";
import { ADMIN, ANN, BANNED, NOW, forum } from "./helpers/forum.js";
import { hubRuntime, liveBinding } from "./helpers/live.js";

const FINE = { ok: 0.95, spam: 0.01, abuse: 0.02, threat: 0.01, personal_info: 0.01 };
const SCAM = "free robux scam click here for your prize";
const RUDE = "you are such an idiot, nobody likes you";
const screenOf = (text) => (/scam|idiot/.test(text) ? 0.9 : 0.05);
const judgeOf = (text) => {
  if (/scam/.test(text)) return { ...FINE, ok: 0.05, spam: 0.92 };
  return /idiot/.test(text) ? { ...FINE, ok: 0.2, abuse: 0.75 } : FINE;
};

let f;
let calls;
let nextId;

async function pretendAi(model, input) {
  const { posts } = input.state;
  calls.push({ model, posts: posts.length, texts: posts.map(({ text }) => text) });
  const answers = Object.fromEntries(posts.map(({ id, text }) => [id, model === SCREEN_MODEL
    ? { type: "noul", noul: screenOf(text) }
    : { type: "choice", probabilities: judgeOf(text) }]));
  return { answers, usage: { input_tokens: 100 * posts.length } };
}

const write = (body, { by = ANN, ...rest } = {}) => {
  nextId += 1;
  f.post(nextId, by, { body, at: NOW - 100, ...rest });
  return nextId;
};
const reports = (id) => f.run("SELECT reason, target_user_id FROM automod_actions WHERE target_type = 'post' AND target_id = ?", id);
const verdict = (id) => f.run("SELECT * FROM lookout_verdicts WHERE post_id = ?", id)[0];
const queueLength = () => f.run("SELECT COUNT(*) AS n FROM lookout_queue")[0].n;
const changeBody = (id, body, at = null) => f.run("UPDATE posts SET body = ?, edited_at = ? WHERE id = ?", body, at, id);
const headsUps = () => f.run("SELECT * FROM automod_actions WHERE reason LIKE 'Lookout: raid?%'").length;

beforeEach(async () => {
  f = await forum();
  calls = [];
  nextId = 100;
  f.env.AI = { run: pretendAi };
  f.switchOn("lookout");
});

test("off by default: reads one row, nothing else", async () => {
  f.run("DELETE FROM instance_modules");
  write(SCAM);
  assert.equal(await runLookoutTick(f.env), null);
  assert.equal(calls.length, 0);
  assert.equal(f.run("SELECT * FROM lookout_verdicts").length, 0);
});

test("the minute job runs it, the daily one doesn't", async () => {
  const id = write(SCAM);
  const api = async () => Response.json({});
  await runScheduledJobs("17 3 * * *", f.env, api);
  assert.equal(verdict(id), undefined);
  await runScheduledJobs("* * * * *", f.env, api);
  assert.equal(reports(id).length, 1);
});

const minute = () => runScheduledJobs("* * * * *", f.env, async () => Response.json({}));

/** Gives the forum a live hub; `calls` lists what the hub was asked. */
function withHub() {
  const runtime = hubRuntime(f.env);
  const { seen, LIVE_HUB } = liveBinding(runtime);
  const names = [];
  f.env.LIVE_HUB = { getByName: (name) => { names.push(name); return LIVE_HUB.getByName(name); } };
  return { seen, names, runtime };
}

test("with a live hub, Lookout reads in an object of its own, not in the minute's run", async () => {
  const { seen, names } = withHub();
  const id = write(SCAM);
  await minute();
  assert.deepEqual([names, seen.calls], [["lookout"], ["/lookout"]]);
  assert.equal(reports(id).length, 1);
});

test("while it's off the hub isn't asked at all", async () => {
  f.run("DELETE FROM instance_modules");
  const { names } = withHub();
  write(SCAM);
  await minute();
  assert.deepEqual(names, []);
});

test("a hub that can't answer costs that minute, and the next one reads the post", async (t) => {
  t.mock.method(console, "error", () => {});
  const { seen } = withHub();
  const id = write(SCAM);
  seen.broken = true;
  await minute();
  assert.equal(verdict(id), undefined);
  seen.broken = false;
  await minute();
  assert.equal(reports(id).length, 1);
});

test("a read that is still going isn't started twice", async () => {
  const { runtime } = withHub();
  write(SCAM);
  const ask = () => runtime.hub.fetch(new Request("https://live.internal/lookout", { method: "POST" }));
  const answers = await Promise.all([ask(), ask()]);
  assert.deepEqual(answers.map(({ status }) => status), [204, 204]);
  assert.deepEqual(calls.map(({ model }) => model), [SCREEN_MODEL, JUDGE_MODEL]);
  write(RUDE);
  await ask();
  assert.equal(calls.length, 4, "the next minute reads again");
});

test("a read that breaks says so, and the next one still runs", async (t) => {
  const complaints = [];
  t.mock.method(console, "error", (...words) => complaints.push(words.join(" ")));
  const { runtime } = withHub();
  const id = write(SCAM);
  const ask = () => runtime.hub.fetch(new Request("https://live.internal/lookout", { method: "POST" }));
  f.run("ALTER TABLE lookout_queue RENAME TO away");
  assert.equal((await ask()).status, 500);
  assert.match(complaints.join("\n"), /lookout/);
  f.run("ALTER TABLE away RENAME TO lookout_queue");
  assert.equal((await ask()).status, 204);
  assert.equal(reports(id).length, 1);
});

/** Counts the database calls from here on. A batch counts as one, like on D1. */
function countDatabaseCalls() {
  const real = f.env.FORUM_DB;
  const counted = { calls: 0 };
  const inner = new WeakMap();
  const wrap = (statement) => {
    const call = (how) => (...values) => { counted.calls += 1; return statement[how](...values); };
    const wrapped = { sql: statement.sql, bind: (...values) => wrap(statement.bind(...values)), first: call("first"), all: call("all"), run: call("run") };
    inner.set(wrapped, statement);
    return wrapped;
  };
  f.env.FORUM_DB = {
    prepare: (sql) => wrap(real.prepare(sql)),
    batch: (statements) => { counted.calls += 1; return real.batch(statements.map((statement) => inner.get(statement))); },
  };
  return counted;
}

test("the busiest minute stays under the free plan's 50 database calls", async () => {
  for (let index = 0; index < TICK_MAX_POSTS; index += 1) write(`${SCAM} number ${index}`);
  for (let index = 0; index < 10; index += 1) f.run("INSERT INTO lookout_queue (post_id, queued_at) VALUES (?, ?)", nextId - index, NOW - 5);
  const busy = countDatabaseCalls();
  assert.equal((await runLookoutTick(f.env)).reported, TICK_MAX_POSTS);
  assert.ok(busy.calls <= 45, `${busy.calls} calls for a full minute`);
});

test("a minute that catches up stays under 50 database calls too", async () => {
  f.env.LOOKOUT_DAILY_NEURONS = "0";
  for (let index = 0; index < CATCH_UP_MAX_POSTS; index += 1) write(`${SCAM} number ${index}`);
  await runLookoutTick(f.env);
  delete f.env.LOOKOUT_DAILY_NEURONS;
  for (let index = 0; index < TICK_MAX_POSTS / 2 - 1; index += 1) write(`${RUDE} number ${index}`);
  const catching = countDatabaseCalls();
  assert.equal((await runLookoutTick(f.env)).read, CATCH_UP_MAX_POSTS + TICK_MAX_POSTS / 2 - 1);
  assert.ok(catching.calls <= 45, `${catching.calls} calls for a minute that catches up`);
});

test("while it's off, a site without a hub pays one database call and no reading", async () => {
  f.run("DELETE FROM instance_modules");
  write(SCAM);
  const off = countDatabaseCalls();
  await runLookoutJob(f.env);
  assert.deepEqual([off.calls, calls.length], [1, 0]);
});

/** The database refuses this post's verdict, every time. */
const refuseVerdict = (id) => f.run(`CREATE TRIGGER refuse_${id} BEFORE INSERT ON lookout_verdicts WHEN NEW.post_id = ${id} ` +
  "BEGIN SELECT RAISE(ABORT, 'refused'); END");

test("one post that can't be saved doesn't take the full minute's others with it", async (t) => {
  const complaints = [];
  t.mock.method(console, "error", (...words) => complaints.push(words.join(" ")));
  const ids = Array.from({ length: TICK_MAX_POSTS }, (_, index) => write(`${SCAM} number ${index}`));
  refuseVerdict(ids[17]);
  const real = f.env.FORUM_DB;
  const saving = countDatabaseCalls();
  assert.equal((await runLookoutTick(f.env)).reported, TICK_MAX_POSTS - 1);
  assert.ok(saving.calls <= 45, `${saving.calls} calls for a minute with a post that can't be saved`);
  f.env.FORUM_DB = real;
  assert.deepEqual(ids.filter((id) => !verdict(id)), [ids[17]]);
  assert.match(complaints.join("\n"), new RegExp(`lookout: .*${ids[17]}`));
  assert.equal((await runLookoutTick(f.env)).read, 0, "nothing is read or paid for again");
});

test("an edited post that can't be saved leaves the queue, and new posts are still read", async (t) => {
  t.mock.method(console, "error", () => {});
  const id = write("nice clip, well played");
  await runLookoutTick(f.env, NOW - 60);
  refuseVerdict(id);
  changeBody(id, SCAM, NOW - 50);
  await lookAgain(f.env, null, id, NOW - 50);
  await runLookoutTick(f.env, NOW - 30);
  assert.equal(queueLength(), 0);
  const next = write(RUDE);
  await runLookoutTick(f.env);
  assert.equal(reports(next).length, 1);
});

test("a waiting post that can't be saved isn't paid for every minute", async (t) => {
  t.mock.method(console, "error", () => {});
  f.env.LOOKOUT_DAILY_NEURONS = "0";
  const id = write(SCAM);
  const longAgo = NOW - FAILED_RETRY_SECONDS - 60;
  await runLookoutTick(f.env, longAgo);
  delete f.env.LOOKOUT_DAILY_NEURONS;
  refuseVerdict(id);
  await runLookoutTick(f.env);
  assert.equal(verdict(id).ai_status, "failed");
  calls = [];
  await runLookoutTick(f.env);
  assert.equal(calls.length, 0);
});

test("a save that breaks once is tried again, and a database that's down loses nothing", async (t) => {
  t.mock.method(console, "error", () => {});
  const real = f.env.FORUM_DB;
  const breakBatches = (times) => {
    let left = times;
    f.env.FORUM_DB = { prepare: (sql) => real.prepare(sql), batch: (statements) => {
      left -= 1;
      return left >= 0 ? Promise.reject(new Error("storage reset")) : real.batch(statements);
    } };
  };
  const first = write(SCAM);
  breakBatches(1);
  await runLookoutTick(f.env);
  assert.equal(reports(first).length, 1);
  const many = Array.from({ length: 30 }, (_, index) => write(`${SCAM} number ${index}`));
  breakBatches(Infinity);
  await assert.rejects(runLookoutTick(f.env), /storage reset/);
  f.env.FORUM_DB = real;
  await runLookoutTick(f.env);
  await runLookoutTick(f.env);
  assert.deepEqual(many.filter((id) => reports(id).length !== 1), []);
});

test("a post hidden, deleted or put under a hidden one while the AI reads it leaves no report and no note", async () => {
  const [hidden, gone, reply, stays] = [write(SCAM), write(`${SCAM} two`), write(RUDE), write(`${RUDE} two`)];
  f.env.AI = { run: async (model, input) => {
    f.run("UPDATE posts SET visibility = 'hidden' WHERE id = ?", hidden);
    f.run("DELETE FROM posts WHERE id = ?", gone);
    f.run("UPDATE posts SET parent_id = ? WHERE id = ?", hidden, reply);
    return pretendAi(model, input);
  } };
  assert.equal((await runLookoutTick(f.env)).reported, 1);
  assert.deepEqual([hidden, gone, reply, stays].map((id) => [reports(id).length, Boolean(verdict(id))]),
    [[0, false], [0, false], [0, false], [1, true]]);
});

test("reads every new public post once and reports only what the judge is sure of", async () => {
  const [fine, spam, rude] = [write("anyone up for a match tonight? new map looks great"), write(SCAM), write(RUDE)];
  const { read, reported } = await runLookoutTick(f.env);
  assert.deepEqual({ read, reported }, { read: 3, reported: 2 });
  assert.deepEqual(calls.map(({ model, posts }) => [model, posts]), [[SCREEN_MODEL, 3], [JUDGE_MODEL, 2]]);
  assert.equal(reports(fine).length, 0);
  assert.match(reports(spam)[0].reason, /^Lookout: spam 92% via AI judge/);
  assert.match(reports(rude)[0].reason, /abuse 75%.*report only, an admin decides/);
  assert.equal(reports(rude)[0].target_user_id, ANN);
  assert.equal(verdict(spam).flagged_kind, "spam");
  assert.deepEqual([verdict(fine).ai_status, verdict(spam).ai_status], ["done", "judged"]);
  assert.equal((await runLookoutTick(f.env)).read, 0);
  assert.equal(calls.length, 2, "nothing is read twice");
});

test("it changes nothing but its own notes and the report", async () => {
  const id = write(SCAM);
  const before = f.run("SELECT * FROM posts WHERE id = ?", id);
  const bans = f.run("SELECT * FROM bans").length;
  await runLookoutTick(f.env);
  assert.deepEqual(f.run("SELECT * FROM posts WHERE id = ?", id), before);
  assert.equal(f.run("SELECT * FROM bans").length, bans);
  assert.equal(f.run("SELECT * FROM notifications WHERE user_id = ?", ANN).length, 0);
});

test("never reads staff, banned members, hidden posts or replies under them", async () => {
  write("staff note: scam warning for everyone", { by: ADMIN });
  write(SCAM, { by: BANNED });
  const hidden = write("hidden scam post", { visibility: "hidden" });
  write("reply scam under hidden", { parent: hidden });
  assert.equal((await runLookoutTick(f.env)).read, 0);
  assert.equal(calls.length, 0);
});

test("spoilers are masked before a post goes to the AI", async () => {
  write("the ending is ||everyone moves to the moon|| and it was so good");
  await runLookoutTick(f.env);
  assert.doesNotMatch(calls[0].texts[0], /moon/);
});

test("a valid card number is reported with no AI at all", async () => {
  delete f.env.AI;
  const card = write("lol his card is 4111 1111 1111 1111 exp 09/29 go wild");
  const plain = write("this patch broke my favourite build, so sad");
  assert.equal((await runLookoutTick(f.env)).read, 2);
  assert.match(reports(card)[0].reason, /personal info .*rule payment-card/);
  assert.doesNotMatch(reports(card)[0].reason, /4111/);
  assert.equal(reports(plain).length, 0);
  assert.equal(verdict(plain).ai_status, "pending");
});

test("out of its daily neurons: the rules still read, the AI part catches up later", async () => {
  f.env.LOOKOUT_DAILY_NEURONS = "0";
  const id = write(SCAM);
  await runLookoutTick(f.env);
  assert.equal(calls.length, 0);
  assert.equal(verdict(id).ai_status, "pending");
  f.env.LOOKOUT_DAILY_NEURONS = "3000";
  await runLookoutTick(f.env);
  assert.equal(verdict(id).ai_status, "judged");
  assert.equal(reports(id).length, 1);
});

test("what it spends counts for its own cap and the whole forum's", async () => {
  for (let index = 0; index < 20; index += 1) write(`${SCAM} number ${index}`);
  const { neurons } = await runLookoutTick(f.env);
  const spent = (key) => Number(f.run("SELECT value FROM site_settings WHERE key LIKE ?", key + "%")[0].value);
  // 2,000 tokens at 3,455 and 2 x 1,000 at 21,818 neurons a million, each call rounded up.
  assert.equal(neurons, 7 + 22 + 22);
  assert.equal(spent("lookout.neurons_day."), neurons);
  assert.equal(spent("ai.neurons_day."), neurons);
});

test("a pasted copy of a judged text reuses the answer for free", async () => {
  const first = write(SCAM);
  await runLookoutTick(f.env);
  calls = [];
  const copy = write("FREE ROBUX scam   click here for your prize");
  await runLookoutTick(f.env);
  assert.equal(calls.length, 0);
  assert.deepEqual([reports(first).length, reports(copy).length], [1, 1]);
});

test("a raid gets shorter AI input and one heads-up an hour", async () => {
  write("4111 1111 1111 1111 is my card number, use it");
  for (let index = 0; index < 130; index += 1) write(`join my server ${index} pls pls`);
  const { raid, read } = await runLookoutTick(f.env);
  assert.deepEqual({ raid, read }, { raid: true, read: TICK_MAX_POSTS });
  assert.equal(headsUps(), 1);
  await runLookoutTick(f.env);
  assert.equal(headsUps(), 1);
});

test("staff posts never count towards a raid", async () => {
  for (let index = 0; index < 130; index += 1) write(`announcement number ${index}`, { by: ADMIN });
  assert.equal((await runLookoutTick(f.env)).raid, false);
});

test("an edit over HTTP is read again", async () => {
  const id = write("nice clip, well played");
  await runLookoutTick(f.env, NOW - 30);
  assert.equal(reports(id).length, 0);
  assert.equal((await f.ann(`posts/${id}`, "PATCH", { body: SCAM })).status, 200);
  assert.equal(queueLength(), 1);
  await runLookoutTick(f.env, NOW + 60);
  assert.equal(reports(id).length, 1);
  assert.equal(queueLength(), 0);
});

test("while it's off an edit queues nothing", async () => {
  f.run("DELETE FROM instance_modules");
  f.setting("x", 1);
  await lookAgain(f.env, null, write("nice clip, well played"));
  assert.equal(queueLength(), 0);
});

test("without its two tables, a forum with Lookout off never notices", async (t) => {
  f.run("DELETE FROM instance_modules WHERE id = 'lookout'");
  f.run("DROP TABLE lookout_queue");
  f.run("DROP TABLE lookout_verdicts");
  const complaints = [];
  t.mock.method(console, "error", (...words) => complaints.push(words.join(" ")));
  const id = write("nice clip, well played");
  assert.equal((await f.ann(`posts/${id}`, "PATCH", { body: SCAM })).status, 200);
  await runScheduledJobs("* * * * *", f.env, async () => Response.json({}));
  await runScheduledJobs("17 3 * * *", f.env, async () => Response.json({}));
  assert.deepEqual(complaints.filter((line) => /lookout/i.test(line)), []);
  assert.equal(calls.length, 0);
});

test("a new post edited before its first read is read once", async () => {
  await lookAgain(f.env, null, write("nice clip, well played"), NOW - 1);
  assert.equal((await runLookoutTick(f.env)).read, 1);
  assert.deepEqual(calls.map(({ posts }) => posts), [1]);
});

test("an edit made while the AI reads the old text is read next time", async () => {
  const id = write("nice clip, well played");
  await runLookoutTick(f.env, NOW - 60);
  await lookAgain(f.env, null, id, NOW - 50);
  changeBody(id, "nice clip, really well played");
  f.env.AI = { run: async (model, input) => {
    changeBody(id, SCAM);
    await lookAgain(f.env, null, id, NOW - 20);
    return pretendAi(model, input);
  } };
  await runLookoutTick(f.env, NOW - 30);
  assert.equal(reports(id).length, 0);
  f.env.AI = { run: pretendAi };
  await runLookoutTick(f.env, NOW);
  assert.equal(reports(id).length, 1);
});

test("an edit with a different kind of problem is reported again, the same kind isn't", async () => {
  const id = write(SCAM);
  await runLookoutTick(f.env, NOW - 60);
  const edit = async (body, at) => {
    changeBody(id, body, at);
    await lookAgain(f.env, null, id, at);
    await runLookoutTick(f.env, at + 5);
  };
  await edit(`${SCAM} now`, NOW - 50);
  assert.equal(reports(id).length, 1);
  await edit(RUDE, NOW - 30);
  assert.equal(reports(id).length, 2);
});

test("a post still uploading its picture is read once it's public", async () => {
  const id = write(SCAM, { visibility: "hidden" });
  f.run("UPDATE posts SET staged_at = ? WHERE id = ?", NOW, id);
  await runLookoutTick(f.env, NOW - 60);
  await runLookoutTick(f.env, NOW - 30);
  assert.equal(verdict(id), undefined);
  f.run("UPDATE posts SET visibility = 'public', staged_at = NULL WHERE id = ?", id);
  await runLookoutTick(f.env);
  assert.equal(reports(id).length, 1);
  assert.equal(queueLength(), 0);
});

test("waiting posts that got hidden never block the catch-up", async () => {
  f.env.LOOKOUT_DAILY_NEURONS = "0";
  const hidden = Array.from({ length: CATCH_UP_MAX_POSTS }, (_, index) => write(`waiting post number ${index}`));
  const id = write(SCAM);
  await runLookoutTick(f.env);
  for (const post of hidden) f.run("UPDATE posts SET visibility = 'hidden' WHERE id = ?", post);
  f.env.LOOKOUT_DAILY_NEURONS = "3000";
  await runLookoutTick(f.env);
  assert.equal(verdict(id).ai_status, "judged");
});

test("a failed AI read is tried again for a few minutes, then left as failed", async () => {
  f.env.AI = { run: async () => { throw new Error("upstream broke"); } };
  const [id, old] = [write(SCAM), write("another scam, totally different words")];
  await runLookoutTick(f.env);
  assert.equal(verdict(id).ai_status, "failed");
  f.run("UPDATE lookout_verdicts SET read_at = read_at - ? WHERE post_id = ?", FAILED_RETRY_SECONDS + 1, old);
  f.env.AI = { run: pretendAi };
  await runLookoutTick(f.env);
  assert.deepEqual([verdict(id).ai_status, verdict(old).ai_status], ["judged", "failed"]);
  assert.equal(reports(id).length, 1);
});

test("risky with no judge answer is never done, and the saved screen score is reused", async () => {
  f.env.AI = { run: async (model, input) => {
    if (model === JUDGE_MODEL) throw new Error("judge broke");
    return pretendAi(model, input);
  } };
  const id = write(SCAM);
  await runLookoutTick(f.env);
  assert.equal(verdict(id).ai_status, "failed");
  f.env.AI = { run: pretendAi };
  calls = [];
  await runLookoutTick(f.env);
  assert.equal(verdict(id).ai_status, "judged");
  assert.deepEqual(calls.map(({ model }) => model), [JUDGE_MODEL]);
});

test("an AI that refuses is asked once, and the posts wait instead of failing", async (t) => {
  t.mock.method(console, "warn", () => {});
  let asked = 0;
  f.env.AI = { run: async () => { asked += 1; throw new Error("2021: Insufficient unified billing credits."); } };
  const id = write(SCAM);
  for (const minutesAgo of [300, 299, 298]) await runLookoutTick(f.env, NOW - minutesAgo * 60);
  assert.equal(asked, 1);
  assert.equal(verdict(id).ai_status, "pending");
  assert.equal(f.run("SELECT 1 FROM site_settings WHERE key LIKE 'lookout.neurons_day.%'").length, 0, "a refusal costs nothing");
});

test("a broken answer means not checked, never fine", async () => {
  f.env.AI = { run: async () => ({ answers: {} }) };
  const id = write(SCAM);
  await runLookoutTick(f.env);
  assert.equal(verdict(id).ai_status, "failed");
  assert.equal(reports(id).length, 0);
});

test("a run that died is tried with half the posts, and one bad post can't stop it", async () => {
  const start = write("hello there") - 1;
  for (let index = 1; index < 30; index += 1) write(`hello there number ${index}`);
  f.setting("lookout.cursor", start);
  f.setting("lookout.attempt", `${start}:${TICK_MAX_POSTS}`);
  assert.equal((await runLookoutTick(f.env)).read, TICK_MAX_POSTS / 2);
  assert.equal((await runLookoutTick(f.env)).read, 30 - TICK_MAX_POSTS / 2);
  f.setting("lookout.cursor", start);
  f.setting("lookout.attempt", `${start}:1`);
  assert.equal((await runLookoutTick(f.env)).read, 29);
});

test("the every-minute queries never read the whole posts table", () => {
  for (const [sql, binds] of [[QUEUED_SQL, [10]], [PENDING_SQL, [10]], [RETRY_SQL, [0, 10]]]) {
    const plan = f.run("EXPLAIN QUERY PLAN " + sql, ...binds).map(({ detail }) => detail);
    assert.ok(!plan.some((step) => /^SCAN (p|u|v)\b(?!.*USING)/.test(step)), plan.join("\n"));
  }
});

test("the judge can overrule a rule, except on hard numbers", () => {
  const judge = { top: "ok", probabilities: { ok: 0.9, spam: 0, abuse: 0.05, threat: 0.05, personal_info: 0 } };
  const threat = { kind: "threat", rule: "violence-threat", score: 0.86, evidence: "i will" };
  const card = { kind: "personal_info", rule: "payment-card", score: 0.95, evidence: "****1111" };
  assert.equal(decide({ rules: [threat], judge }), null);
  assert.equal(decide({ rules: [threat], judge: null }).kind, "threat");
  assert.equal(decide({ rules: [card], judge }).kind, "personal_info");
  assert.equal(needsJudge({ rules: [], screen: LINES.screenEscalate }), true);
  assert.equal(needsJudge({ rules: [], screen: LINES.screenEscalate - 0.01 }), false);
});

test("a long post keeps its head and tail, and no emoji is split", () => {
  const clipped = clipForAi("😀".repeat(1000), 100);
  assert.ok(clipped.includes(" [...] "));
  assert.ok([...clipped.replace(" [...] ", "")].every((char) => char === "😀"));
});

// ---- WemposClaude as the automod: hiding what it's very sure about ------------------------

const post = (id) => f.run("SELECT visibility FROM posts WHERE id = ?", id)[0].visibility;
const holds = (id) => f.run("SELECT * FROM mod_holds WHERE target_id = ? AND released_at IS NULL", id);
const actions = (id) => f.run("SELECT action FROM automod_actions WHERE target_type = 'post' AND target_id = ? ORDER BY id", id).map(({ action }) => action);
const bells = (label) => f.run("SELECT user_id, target_post_id FROM notifications WHERE label = ?", label).map((row) => ({ ...row }));
const asAutomod = () => f.switchOn("wemposclaude-automod");

test("hiding is off by default: Lookout alone only reports", async () => {
  const id = write(SCAM);
  await runLookoutTick(f.env);
  assert.deepEqual([post(id), actions(id), holds(id).length], ["public", ["report"], 0]);
});

test("it needs Lookout: without it nothing is read or hidden", async () => {
  asAutomod();
  f.run("UPDATE instance_modules SET enabled = 0 WHERE id = 'lookout'");
  const id = write(SCAM);
  assert.equal(await runLookoutTick(f.env), null);
  assert.equal(post(id), "public");
});

test("a post it's very sure about is hidden, held, logged, and its author told", async () => {
  asAutomod();
  const id = write(SCAM);
  const result = await runLookoutTick(f.env);
  assert.deepEqual([result.hidden, result.reported], [1, 0]);
  assert.deepEqual([post(id), actions(id)], ["hidden", ["hide"]]);
  assert.deepEqual(holds(id).map(({ holder_kind: kind }) => kind), ["wemposclaude"]);
  assert.match(reports(id)[0].reason, /^WemposClaude: spam 92%/);
  assert.deepEqual(bells("wemposclaude:hidden"), [{ user_id: ANN, target_post_id: null }]);
  assert.deepEqual([verdict(id).ai_status, verdict(id).reported], ["judged", 1]);
  assert.equal(f.run("SELECT * FROM bans WHERE user_id = ?", ANN).length, 0);
});

test("a post it's only fairly sure about stays up and is reported", async () => {
  asAutomod();
  const id = write(RUDE);
  const { hidden, reported } = await runLookoutTick(f.env);
  assert.deepEqual([hidden, reported], [0, 1]);
  assert.deepEqual([post(id), actions(id)], ["public", ["report"]]);
  assert.match(reports(id)[0].reason, /^WemposClaude: abuse 75%/);
});

test("fine posts and staff posts stay up", async () => {
  asAutomod();
  const ids = [write("nice clip, well played"), write(SCAM, { by: ADMIN })];
  await runLookoutTick(f.env);
  assert.deepEqual(ids.map(post), ["public", "public"]);
});

test("a card number is hidden even when the AI is out of money", async () => {
  asAutomod();
  f.env.LOOKOUT_DAILY_NEURONS = "0";
  const id = write("4111 1111 1111 1111 is my card number, use it");
  await runLookoutTick(f.env);
  assert.equal(post(id), "hidden");
});

test("an admin can bring it back, and then it stays back until the words change", async () => {
  asAutomod();
  const id = write(SCAM);
  await runLookoutTick(f.env, NOW - 60);
  const [{ id: hold }] = holds(id);
  const answer = await f.admin("admin/posts/unhide", "POST", { ids: [id], release: [hold], reason: "it's a joke about scams" });
  assert.deepEqual([answer.status, post(id)], [200, "public"]);
  await lookAgain(f.env, null, id, NOW + 1);
  await runLookoutTick(f.env, NOW + 60);
  assert.deepEqual([post(id), actions(id)], ["public", ["hide", "report"]]);
  changeBody(id, SCAM + " now", NOW + 90);
  await lookAgain(f.env, null, id, NOW + 90);
  await runLookoutTick(f.env, NOW + 120);
  assert.equal(post(id), "hidden");
});

test("words an admin approved aren't hidden again, only reported", async () => {
  asAutomod();
  const id = write(SCAM);
  f.run("INSERT INTO post_approvals (post_id, status, created_at, decided_by, decided_at) VALUES (?, 'approved', ?, ?, ?)", id, NOW - 90, ADMIN, NOW - 80);
  await runLookoutTick(f.env);
  assert.deepEqual([post(id), actions(id)], ["public", ["report"]]);
});

test("words changed while the AI was reading aren't hidden for the old ones", async () => {
  asAutomod();
  const id = write(SCAM);
  f.env.AI = { run: async (model, input) => {
    changeBody(id, "nice clip, well played");
    return pretendAi(model, input);
  } };
  await runLookoutTick(f.env);
  assert.equal(post(id), "public");
});

test("a hidden reply no longer keeps its thread at the top", async () => {
  asAutomod();
  const root = write("what is everyone playing", { at: NOW - 500 });
  write(SCAM, { parent: root, at: NOW - 50 });
  f.run("UPDATE posts SET last_activity_at = ? WHERE id = ?", NOW - 50, root);
  await runLookoutTick(f.env);
  assert.equal(f.run("SELECT last_activity_at AS at FROM posts WHERE id = ?", root)[0].at, NOW - 500);
});

test("bad replies under a post it hides in the same go are dealt with too", async () => {
  asAutomod();
  const top = write(SCAM);
  const [rude, scam] = [write(RUDE, { parent: top }), write(`${SCAM} two`, { parent: top })];
  await runLookoutTick(f.env);
  assert.deepEqual([top, rude, scam].map(actions), [["hide"], ["report"], ["hide"]]);
  assert.ok([top, rude, scam].every(verdict));
});

test("words an admin brought back aren't hidden, whoever hid them before", async () => {
  asAutomod();
  const id = write(SCAM);
  f.run("INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at, released_at, released_by, release_reason) VALUES ('post', ?, 'staff', ?, 1, ?, ?, 'restore')", id, ADMIN, NOW, ADMIN);
  await runLookoutTick(f.env);
  assert.deepEqual(actions(id), ["report"]);
});

test("a number the judge calls fine is only reported", () => {
  const rules = [{ kind: "personal_info", rule: "payment-card", score: 0.95 }];
  assert.equal(isSureEnoughToHide({ judge: null, rules }), true);
  assert.equal(isSureEnoughToHide({ judge: { top: "ok", probabilities: { ok: 0.95 } }, rules }), false);
});

test("WemposClaude's older, weaker check rests while it's the automod", async () => {
  asAutomod();
  f.switchOn("wemposclaude");
  f.env.AUTOMOD_ENABLED = "true";
  await reviewNew(f.env, null, write(SCAM));
  assert.equal(calls.length, 0);
});

test("each call names the model it goes to: Cloudflare refuses a mismatch", () => {
  const posts = [{ key: "post:1", text: "hi" }];
  assert.equal(JUDGE_MODEL, "@cf/cloudflare/clef-2");
  assert.equal(`@cf/cloudflare/${buildJudgeInput(posts).model}`, JUDGE_MODEL);
  assert.equal(`@cf/cloudflare/${buildScreenInput(posts).model}`, SCREEN_MODEL);
});
