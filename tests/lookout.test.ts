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

// Lookout (api/lookout/lookout.ts): the minute-cron reader. Made-up posts
// only; a fake AI binding answers like Clef / Clef-flash.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { now, seedPost, seedUser } from "./helpers/seed.ts";
import { JUDGE_MODEL, SCREEN_MODEL, clipForAi } from "../api/lookout/ai.ts";
import { CATCH_UP_MAX_POSTS, FAILED_RETRY_SECONDS, LINES, PENDING_SQL, QUEUED_SQL, RETRY_SQL, TICK_MAX_POSTS, decide, needsJudge, queueLookoutRead, runLookoutTick } from "../api/lookout/lookout.ts";

type Questions = Record<string, { type: string }>;
type Call = { model: string; ids: string[] };
let env: TestEnv;
let db: DatabaseSync;
let member: number;
let calls: Call[];
// Per-post screen / judge answers by a word in the text.
let screenFor: (text: string) => number;
let judgeFor: (text: string) => Record<string, number>;

function fakeAi() {
  env.AI = {
    run: async (model: string, input: { state: { posts: { id: string; text: string }[] }; questions: Questions }) => {
      const posts = input.state.posts;
      calls.push({ model, ids: posts.map((post) => post.id) });
      const answers: Record<string, unknown> = {};
      for (const post of posts) {
        if (model === SCREEN_MODEL) answers[post.id] = { type: "noul", noul: screenFor(post.text) };
        else {
          const probabilities = judgeFor(post.text);
          const choice = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "ok";
          answers[post.id] = { type: "choice", choice, probabilities, confidence: 0.9 };
        }
      }
      return { model, answers, usage: { input_tokens: 100 * posts.length, output_tokens: 0 } };
    },
  } as never;
}

const switchOn = () => db.prepare("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES ('lookout', 1, ?, NULL)").run(now());
const reports = (id: number) => db.prepare("SELECT reason, target_user_id FROM automod_actions WHERE target_type = 'post' AND target_id = ?").all(id) as { reason: string; target_user_id: number | null }[];
const verdict = (id: number) => db.prepare("SELECT * FROM lookout_verdicts WHERE post_id = ?").get(id) as Record<string, unknown> | undefined;
const OK = { ok: 0.95, spam: 0.01, abuse: 0.02, threat: 0.01, personal_info: 0.01 };

beforeEach(async () => {
  env = makeEnv();
  db = env.__sqlite;
  calls = [];
  member = await seedUser(db, { username: "member1" });
  screenFor = (text) => (/scam|idiot|kill/.test(text) ? 0.9 : 0.05);
  judgeFor = (text) => (/scam/.test(text) ? { ...OK, ok: 0.05, spam: 0.92 } : /idiot/.test(text) ? { ...OK, ok: 0.2, abuse: 0.75 } : OK);
  fakeAi();
});

test("off by default: reads nothing, no AI call, no cursor", async () => {
  seedPost(db, { authorId: member, body: "totally a scam link here" });
  const result = await runLookoutTick(env);
  assert.equal(result.status, "off");
  assert.equal(calls.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lookout_verdicts").get()?.n, 0);
});

test("reads every new public post once, reports only what the judge is sure of", async () => {
  switchOn();
  const fine = seedPost(db, { authorId: member, body: "anyone up for a match tonight? new map looks great" });
  const spam = seedPost(db, { authorId: member, body: "free robux scam click here for your prize" });
  const rude = seedPost(db, { authorId: member, body: "you are such an idiot, nobody likes you" });

  const first = await runLookoutTick(env);
  assert.equal(first.read, 3);
  assert.equal(first.reported, 2);
  assert.deepEqual(calls.map((call) => call.model), [SCREEN_MODEL, JUDGE_MODEL]);
  assert.equal(calls[0]?.ids.length, 3, "one batched screen call");
  assert.equal(calls[1]?.ids.length, 2, "only risky posts go to the judge");
  assert.equal(reports(fine).length, 0);
  assert.match(reports(spam)[0]?.reason ?? "", /^Lookout: spam 92% via AI judge/);
  assert.match(reports(rude)[0]?.reason ?? "", /abuse 75%.*report only, an admin decides/);
  assert.equal(reports(rude)[0]?.target_user_id, member);
  assert.equal(verdict(spam)?.flagged_kind, "spam");
  assert.equal(verdict(fine)?.ai_status, "done");
  assert.equal(verdict(spam)?.ai_status, "judged");

  calls = [];
  const second = await runLookoutTick(env);
  assert.equal(second.read, 0, "cursor moved on: nothing read twice");
  assert.equal(calls.length, 0);
});

test("never reads staff posts, hidden posts or replies under hidden posts", async () => {
  switchOn();
  const admin = await seedUser(db, { username: "admin1", role: "moderator" });
  seedPost(db, { authorId: admin, body: "staff note: scam warning for everyone" });
  seedPost(db, { authorId: member, body: "hidden scam post", visibility: "hidden" });
  const root = seedPost(db, { authorId: member, body: "secret thread", visibility: "hidden" });
  seedPost(db, { authorId: member, body: "reply scam under hidden", parentId: root });
  const result = await runLookoutTick(env);
  assert.equal(result.read, 0);
  assert.equal(calls.length, 0);
});

test("rule hits alone: a Luhn-valid card is reported even with no AI", async () => {
  switchOn();
  Reflect.deleteProperty(env, "AI");
  const card = seedPost(db, { authorId: member, body: "lol his card is 4111 1111 1111 1111 exp 09/29 go wild" });
  const plain = seedPost(db, { authorId: member, body: "this patch broke my favourite build, so sad" });
  const result = await runLookoutTick(env);
  assert.equal(result.read, 2);
  assert.match(reports(card)[0]?.reason ?? "", /personal info .*rule payment-card/);
  assert.equal(reports(plain).length, 0);
  assert.equal(verdict(plain)?.ai_status, "pending", "AI part waits for later");
});

test("budget cap: rules still run on everything, AI waits, then catches up", async () => {
  switchOn();
  Reflect.set(env, "LOOKOUT_DAILY_NEURONS", "0");
  const id = seedPost(db, { authorId: member, body: "free robux scam click here for your prize" });
  await runLookoutTick(env);
  assert.equal(calls.length, 0);
  assert.equal(verdict(id)?.ai_status, "pending");
  assert.equal(reports(id).length, 0);
  Reflect.set(env, "LOOKOUT_DAILY_NEURONS", "3000");
  await runLookoutTick(env);
  assert.equal(verdict(id)?.ai_status, "judged");
  assert.equal(reports(id).length, 1);
});

test("copy-paste raid: the same text is judged once, then reused for free", async () => {
  switchOn();
  const first = seedPost(db, { authorId: member, body: "free robux scam click here for your prize" });
  await runLookoutTick(env);
  calls = [];
  const copy = seedPost(db, { authorId: member, body: "FREE ROBUX scam   click here for your prize" });
  await runLookoutTick(env);
  assert.equal(calls.length, 0);
  assert.equal(reports(first).length, 1);
  assert.equal(reports(copy).length, 1);
});

test("raid mode: big backlog gets shortened AI input and one heads-up", async () => {
  switchOn();
  seedPost(db, { authorId: member, body: "4111 1111 1111 1111 is my card number, use it" });
  for (let index = 0; index < 130; index += 1) seedPost(db, { authorId: member, body: "join my server " + index + " pls pls" });
  const result = await runLookoutTick(env);
  assert.equal(result.raid, true);
  assert.equal(result.read, TICK_MAX_POSTS);
  const headsUp = db.prepare("SELECT COUNT(*) AS n FROM automod_actions WHERE reason LIKE 'Lookout: raid?%'").get();
  assert.equal(headsUp?.n, 1, "sent even when the first post already has a report");
  await runLookoutTick(env);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM automod_actions WHERE reason LIKE 'Lookout: raid?%'").get()?.n, 1, "once an hour");
});

test("an edit is read again through the queue", async () => {
  switchOn();
  const id = seedPost(db, { authorId: member, body: "nice clip, well played" });
  await runLookoutTick(env);
  assert.equal(reports(id).length, 0);
  db.prepare("UPDATE posts SET body = ? WHERE id = ?").run("edited: free robux scam click here", id);
  await queueLookoutRead(env, null, id, now() - 1);
  await runLookoutTick(env);
  assert.equal(reports(id).length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lookout_queue").get()?.n, 0);
});

test("off: an edit queues nothing", async () => {
  const id = seedPost(db, { authorId: member, body: "nice clip, well played" });
  await queueLookoutRead(env, null, id);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lookout_queue").get()?.n, 0);
});

test("a post still uploading its image is read once it goes public", async () => {
  switchOn();
  const id = seedPost(db, { authorId: member, body: "free robux scam click here", visibility: "hidden" });
  db.prepare("UPDATE posts SET staged_at = ? WHERE id = ?").run(now(), id);
  await runLookoutTick(env, now() - 60);
  await runLookoutTick(env, now() - 30);
  assert.equal(verdict(id), undefined, "not public yet: not read");
  db.prepare("UPDATE posts SET visibility = 'public', staged_at = NULL WHERE id = ?").run(id);
  await runLookoutTick(env);
  assert.equal(reports(id).length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lookout_queue").get()?.n, 0);
});

test("waiting posts that got hidden never block the catch-up", async () => {
  switchOn();
  Reflect.set(env, "LOOKOUT_DAILY_NEURONS", "0");
  const hidden = Array.from({ length: CATCH_UP_MAX_POSTS }, (_, index) =>
    seedPost(db, { authorId: member, body: "waiting post number " + index }));
  const id = seedPost(db, { authorId: member, body: "free robux scam click here for your prize" });
  await runLookoutTick(env);
  for (const post of hidden) db.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  Reflect.set(env, "LOOKOUT_DAILY_NEURONS", "3000");
  await runLookoutTick(env);
  assert.equal(verdict(id)?.ai_status, "judged");
});

test("a failed AI read is tried again for a few minutes, then left as failed", async () => {
  switchOn();
  const working = env.AI;
  env.AI = { run: async () => { throw new Error("upstream broke"); } } as never;
  const id = seedPost(db, { authorId: member, body: "free robux scam click here for your prize" });
  const old = seedPost(db, { authorId: member, body: "another scam, totally different words" });
  await runLookoutTick(env);
  assert.equal(verdict(id)?.ai_status, "failed");
  db.prepare("UPDATE lookout_verdicts SET read_at = read_at - ? WHERE post_id = ?").run(FAILED_RETRY_SECONDS + 1, old);
  env.AI = working as never;
  await runLookoutTick(env);
  assert.equal(verdict(id)?.ai_status, "judged");
  assert.equal(reports(id).length, 1);
  assert.equal(verdict(old)?.ai_status, "failed");
});

test("an edit made while the AI reads the old text is read next time", async () => {
  switchOn();
  const id = seedPost(db, { authorId: member, body: "nice clip, well played" });
  await runLookoutTick(env, now() - 60);
  await queueLookoutRead(env, null, id, now() - 50);
  const plain = env.AI as unknown as { run: (model: string, input: unknown) => Promise<unknown> };
  env.AI = { run: async (model: string, input: unknown) => {
    db.prepare("UPDATE posts SET body = ? WHERE id = ?").run("free robux scam click here", id);
    await queueLookoutRead(env, null, id, now() - 20);
    return plain.run(model, input);
  } } as never;
  db.prepare("UPDATE posts SET body = ? WHERE id = ?").run("nice clip, really well played", id);
  await runLookoutTick(env, now() - 30);
  assert.equal(reports(id).length, 0);
  env.AI = plain as never;
  await runLookoutTick(env, now());
  assert.equal(reports(id).length, 1);
});

test("a new post edited before its first read is read once", async () => {
  switchOn();
  const id = seedPost(db, { authorId: member, body: "nice clip, well played" });
  await queueLookoutRead(env, null, id, now() - 1);
  assert.equal((await runLookoutTick(env)).read, 1);
  assert.deepEqual(calls.map((call) => call.ids.length), [1]);
});

test("an upload that finishes while Lookout is reading is still read", async () => {
  switchOn();
  const id = seedPost(db, { authorId: member, body: "free robux scam click here", visibility: "hidden" });
  db.prepare("UPDATE posts SET staged_at = ? WHERE id = ?").run(now(), id);
  // The attempt note is written right after the fresh read: publish then.
  db.exec("CREATE TRIGGER publish_mid_run AFTER INSERT ON site_settings WHEN NEW.key = 'lookout.attempt' BEGIN " +
    "UPDATE posts SET visibility = 'public', staged_at = NULL; END");
  await runLookoutTick(env, now() - 30);
  await runLookoutTick(env);
  assert.equal(reports(id).length, 1);
});

test("staff posts never count towards a raid", async () => {
  switchOn();
  const admin = await seedUser(db, { username: "boss", role: "admin" });
  for (let index = 0; index < 130; index += 1) seedPost(db, { authorId: admin, body: "announcement number " + index });
  assert.equal((await runLookoutTick(env)).raid, false);
});

test("risky but no judge answer yet: waits, never counts as done", async () => {
  switchOn();
  const plain = env.AI as unknown as { run: (model: string, input: unknown) => Promise<unknown> };
  env.AI = { run: async (model: string, input: unknown) => {
    if (model === JUDGE_MODEL) throw new Error("judge broke");
    return plain.run(model, input);
  } } as never;
  const id = seedPost(db, { authorId: member, body: "free robux scam click here for your prize" });
  await runLookoutTick(env);
  assert.equal(verdict(id)?.ai_status, "failed");
  env.AI = plain as never;
  calls = [];
  await runLookoutTick(env);
  assert.equal(verdict(id)?.ai_status, "judged");
  assert.deepEqual(calls.map((call) => call.model), [JUDGE_MODEL], "the saved screen score is reused");
  assert.equal(reports(id).length, 1);
});

test("a run that died is tried again with half the posts, and one bad post can't stop it", async () => {
  switchOn();
  const ids = Array.from({ length: 30 }, (_, index) => seedPost(db, { authorId: member, body: "hello there number " + index }));
  const attempt = (size: number) => db.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('lookout.attempt', ?, 1)")
    .run(((ids[0] ?? 0) - 1) + ":" + size);
  db.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('lookout.cursor', ?, 1)").run(String((ids[0] ?? 0) - 1));
  attempt(TICK_MAX_POSTS);
  assert.equal((await runLookoutTick(env)).read, TICK_MAX_POSTS / 2);
  assert.equal((await runLookoutTick(env)).read, 30 - TICK_MAX_POSTS / 2);
  db.prepare("UPDATE site_settings SET value = ? WHERE key = 'lookout.cursor'").run(String((ids[0] ?? 0) - 1));
  attempt(1);
  assert.equal((await runLookoutTick(env)).read, 29);
});

test("an edit that adds a different kind of problem is reported again, the same kind is not", async () => {
  switchOn();
  const id = seedPost(db, { authorId: member, body: "free robux scam click here for your prize" });
  await runLookoutTick(env, now() - 60);
  const edit = async (body: string, at: number) => {
    db.prepare("UPDATE posts SET body = ?, edited_at = ? WHERE id = ?").run(body, at, id);
    await queueLookoutRead(env, null, id, at);
    await runLookoutTick(env, at + 5);
  };
  await edit("free robux scam click here for your big prize", now() - 50);
  assert.equal(reports(id).length, 1);
  await edit("you are such an idiot, nobody likes you", now() - 30);
  assert.equal(reports(id).length, 2);
});

test("the every-minute queries never read the whole posts table", () => {
  for (const [sql, binds] of [[QUEUED_SQL, [10]], [PENDING_SQL, [10]], [RETRY_SQL, [0, 10]]] as const) {
    const plan = db.prepare("EXPLAIN QUERY PLAN " + sql).all(...binds).map((step) => String(step.detail));
    assert.ok(!plan.some((step) => /^SCAN (p|u|v)\b(?!.*USING)/.test(step)), plan.join("\n"));
  }
});

test("a broken model answer means not checked, never fine", async () => {
  switchOn();
  env.AI = { run: async () => ({ answers: {} }) } as never;
  const id = seedPost(db, { authorId: member, body: "free robux scam click here for your prize" });
  await runLookoutTick(env);
  assert.equal(verdict(id)?.ai_status, "failed");
  assert.equal(reports(id).length, 0);
});

test("decide(): game trash talk judged ok overrides a weak threat rule", () => {
  const judge = { top: "ok" as const, probabilities: { ok: 0.9, spam: 0, abuse: 0.05, threat: 0.05, personal_info: 0 } };
  assert.equal(decide({ rules: [{ kind: "threat", rule: "violence-threat", score: 0.86, evidence: "i will…" }], judge, screen: 0.4 }), null);
  const card = decide({ rules: [{ kind: "personal_info", rule: "payment-card", score: 0.95, evidence: "4111…1111" }], judge, screen: 0.1 });
  assert.equal(card?.kind, "personal_info");
  assert.equal(needsJudge({ rules: [], screen: LINES.screenEscalate }), true);
  assert.equal(needsJudge({ rules: [], screen: LINES.screenEscalate - 0.01 }), false);
});

test("clipForAi keeps head and tail, never splits an emoji", () => {
  const text = "😀".repeat(1000);
  const clipped = clipForAi(text, 100);
  assert.ok(clipped.includes(" [...] "));
  assert.equal([...clipped.replace(" [...] ", "")].every((char) => char === "😀"), true);
});
