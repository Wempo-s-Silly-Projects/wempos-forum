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

// Clef-flash first-pass sorter (WempoGPT, beta trial 2026-12-17): one cheap
// Workers AI decision call per public post, reply or chatroom message that
// sorts it into fine / spam / abuse with probabilities. Report-only: a
// confident spam/abuse verdict files one AutoMod report for admins; nothing
// is ever hidden or banned by it. Off by default (module "clef-sorter").
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { now, seedPost, seedUser } from "./helpers/seed.ts";
import {
  CLEF_MODEL, CLEF_SORTER_DAILY_CAP, CLEF_MAX_INPUT_CHARS, CLEF_REPORT_THRESHOLDS, CLEF_SORTER_VERSION,
  hasQuotedText, ownWords, runClefSort, scheduleClefSort, tooShortToSort,
} from "../api/ai/clef-sorter.ts";

type AiInput = {
  model: string;
  questions: { verdict: { type: string; criteria: Record<string, string> } };
  state: { content_type: string; text: string };
};
type AiCall = { model: string; input: AiInput };
const need = <T>(value: T | null | undefined, what = "value"): T => value ?? assert.fail(what);
let env: TestEnv;
let db: DatabaseSync;
let member: number;
let calls: AiCall[];

type Verdict = "fine" | "spam" | "abuse";
function answer(probabilities: Record<Verdict, number>, inputTokens = 120) {
  const ranked = (Object.entries(probabilities) as [Verdict, number][]).sort((a, b) => b[1] - a[1]);
  const choice = (ranked[0] ?? assert.fail("no verdicts"))[0];
  return {
    model: "clef-flash",
    answers: { verdict: { type: "choice", choice, probabilities, confidence: probabilities[choice] } },
    usage: { input_tokens: inputTokens, output_tokens: 0 },
  };
}

function useModel(result: unknown) {
  const ai = { run: async (model: string, input: AiCall["input"]) => { calls.push({ model, input }); return result; } };
  env.AI = ai as never;
}

function switchOn(...ids: string[]) {
  for (const id of ids) {
    db.prepare("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES (?, 1, ?, NULL)")
      .run(id, now());
  }
}

const reports = (id: number) => db.prepare(
  "SELECT actor, action, target_type, reason FROM automod_actions WHERE target_id = ?").all(id);
const sortRow = (id: number) => db.prepare("SELECT * FROM clef_sorts WHERE source_kind = 'post' AND source_id = ?").get(id);

beforeEach(async () => {
  env = makeEnv({ AUTOMOD_ENABLED: "true" });
  db = env.__sqlite;
  calls = [];
  member = await seedUser(db, { username: "member1" });
  useModel(answer({ fine: 0.98, spam: 0.01, abuse: 0.01 }));
});

test("off by default: no switch, no model call", async () => {
  const postId = seedPost(db, { authorId: member, body: "buy cheap watches now" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: postId }), "off");
  assert.equal(calls.length, 0);
});

test("needs WempoGPT on and AUTOMOD_ENABLED exactly 'true'", async () => {
  const postId = seedPost(db, { authorId: member, body: "hello" });
  switchOn("clef-sorter");
  assert.equal(await runClefSort(env, null, { kind: "post", id: postId }), "off");
  switchOn("wempogpt");
  Reflect.set(env, "AUTOMOD_ENABLED", "TRUE");
  assert.equal(await runClefSort(env, null, { kind: "post", id: postId }), "off");
  assert.equal(calls.length, 0);
});

test("confident spam files one AutoMod report and stores the probabilities", async () => {
  // Arrange
  switchOn("clef-sorter", "wempogpt");
  useModel(answer({ fine: 0.02, spam: 0.97, abuse: 0.01 }, 211));
  const postId = seedPost(db, { authorId: member, body: "CHEAP WATCHES visit my shop now!!!" });

  // Act
  const status = await runClefSort(env, null, { kind: "post", id: postId });

  // Assert
  assert.equal(status, "reported");
  const report = need(reports(postId)[0], "report");
  assert.equal(report.actor, "AutoMod");
  assert.equal(report.action, "report");
  assert.equal(report.target_type, "post");
  assert.match(String(report.reason), /WempoGPT first pass \(Clef-flash\): spam 97%/);
  const row = need(sortRow(postId), "sort row");
  assert.equal(row.verdict, "spam");
  assert.equal(row.spam, 0.97);
  assert.equal(row.input_tokens, 211);
  assert.equal(Number(row.author_id), member);
  assert.equal(row.sorter_version, CLEF_SORTER_VERSION);
});

test("abuse reports at 0.90, spam at 0.85 (tuned on tests/helpers/clef-samples.ts), and not below", async () => {
  assert.equal(CLEF_REPORT_THRESHOLDS.spam, 0.85);
  assert.equal(CLEF_REPORT_THRESHOLDS.abuse, 0.9);
  switchOn("clef-sorter", "wempogpt");
  useModel(answer({ fine: 0.0298, spam: 0.0256, abuse: 0.9446 }));
  const caught = seedPost(db, { authorId: member, body: "you are a disgusting waste of space" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: caught }), "reported");
  useModel(answer({ fine: 0.5859, spam: 0.0213, abuse: 0.3928 }));
  const quoted = seedPost(db, { authorId: member, body: "someone called me a \"worthless idiot\", is that allowed?" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: quoted }), "sorted");
  assert.equal(reports(quoted).length, 0);
});

test("abuse is reported for chatroom messages as a lobby target", async () => {
  switchOn("clef-sorter", "wempogpt");
  useModel(answer({ fine: 0.05, spam: 0.0, abuse: 0.95 }));
  const chatId = Number(db.prepare("INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, ?, ?)")
    .run(member, "a targeted threat", now()).lastInsertRowid);
  assert.equal(await runClefSort(env, null, { kind: "chat", id: chatId }), "reported");
  const row = need(db.prepare("SELECT target_type, reason FROM automod_actions WHERE target_id = ?").get(chatId), "report");
  assert.equal(row.target_type, "lobby");
  assert.match(String(row.reason), /abuse 95%/);
});

test("fine and unsure verdicts are stored but never reported", async () => {
  switchOn("clef-sorter", "wempogpt");
  const fine = seedPost(db, { authorId: member, body: "i disagree with this take lol" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: fine }), "sorted");
  assert.equal(need(sortRow(fine)).verdict, "fine");

  useModel(answer({ fine: 0.3, spam: CLEF_REPORT_THRESHOLDS.spam - 0.01, abuse: 0.01 }));
  const unsure = seedPost(db, { authorId: member, body: "check out my channel" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: unsure }), "sorted");
  assert.equal(reports(fine).length + reports(unsure).length, 0);
});

test("staff, AI bots and posts a logged-out reader can't see are skipped without a call", async () => {
  switchOn("clef-sorter", "wempogpt");
  const admin = await seedUser(db, { username: "adminy", role: "moderator" });
  const bot = await seedUser(db, { username: "WempoGPT" });
  const staffPost = seedPost(db, { authorId: admin, body: "staff post" });
  const botPost = seedPost(db, { authorId: bot, body: "bot post" });
  const hidden = seedPost(db, { authorId: member, body: "hidden", visibility: "hidden" });
  for (const id of [staffPost, botPost, hidden]) {
    assert.equal(await runClefSort(env, null, { kind: "post", id }), "not-eligible");
  }
  assert.equal(await runClefSort(env, null, { kind: "dm", id: 1 }), "not-eligible");
  assert.equal(calls.length, 0);
});

test("each item is sorted at most once", async () => {
  switchOn("clef-sorter", "wempogpt");
  const postId = seedPost(db, { authorId: member, body: "hello there" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: postId }), "sorted");
  assert.equal(await runClefSort(env, null, { kind: "post", id: postId }), "capped-or-seen");
  assert.equal(calls.length, 1);
});

test("the daily cap stops calls once reached", async () => {
  switchOn("clef-sorter", "wempogpt");
  const day = Math.floor(Date.now() / 1000 / 86400);
  const insert = db.prepare(
    "INSERT INTO clef_sorts (source_kind, source_id, author_id, day, created_at) VALUES ('chat', ?, ?, ?, ?)");
  for (let i = 1; i <= CLEF_SORTER_DAILY_CAP; i += 1) insert.run(100000 + i, member, day, now());
  const postId = seedPost(db, { authorId: member, body: "one more post for the cap" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: postId }), "capped-or-seen");
  assert.equal(calls.length, 0);
});

test("an unreadable model answer is kept as a spent call with no verdict", async () => {
  switchOn("clef-sorter", "wempogpt");
  useModel({ answers: { verdict: { type: "choice", probabilities: { spam: 7 } } } });
  const postId = seedPost(db, { authorId: member, body: "hmm, not sure about this" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: postId }), "unreadable");
  assert.equal(need(sortRow(postId)).verdict, null);
  assert.equal(reports(postId).length, 0);
});

test("a model error keeps the claim (counts toward the cap, no retry loop)", async () => {
  switchOn("clef-sorter", "wempogpt");
  env.AI = { run: async () => { calls.push(1 as never); throw new Error("network down"); } } as never;
  const postId = seedPost(db, { authorId: member, body: "hi everyone, new here" });
  await assert.rejects(runClefSort(env, null, { kind: "post", id: postId }));
  assert.ok(sortRow(postId));
  assert.equal(await runClefSort(env, null, { kind: "post", id: postId }), "capped-or-seen");
});

test("request shape: clef-flash, one choice question, masked and trimmed text", async () => {
  switchOn("clef-sorter", "wempogpt");
  const body = "||secret spoiler||\n" + "x".repeat(4700);
  const postId = seedPost(db, { authorId: member, body });
  await runClefSort(env, null, { kind: "post", id: postId });
  const { model, input } = need(calls[0], "model call");
  assert.equal(model, CLEF_MODEL);
  assert.equal(model, "@cf/cloudflare/clef-flash");
  assert.equal(input.model, "clef-flash");
  assert.deepEqual(Object.keys(input.questions), ["verdict"]);
  assert.equal(input.questions.verdict.type, "choice");
  assert.deepEqual(Object.keys(input.questions.verdict.criteria).sort(), ["abuse", "fine", "spam"]);
  assert.equal(input.state.content_type, "post");
  assert.ok(input.state.text.length <= CLEF_MAX_INPUT_CHARS + 1);
  assert.ok(!input.state.text.includes("secret spoiler"));
});

test("scheduleClefSort hands the work to waitUntil and never throws", async () => {
  switchOn("clef-sorter", "wempogpt");
  const postId = seedPost(db, { authorId: member, body: "hello everyone, new here" });
  env.AI = { run: async () => { throw new Error("boom"); } } as never;
  const task = scheduleClefSort(env, null, { kind: "post", id: postId });
  assert.equal(await task, "failed");
  Reflect.set(env, "AUTOMOD_ENABLED", undefined);
  assert.equal(scheduleClefSort(env, null, { kind: "post", id: postId }), null);
});

test("tiny messages are skipped before any write or call, unless they carry a link or two words", async () => {
  // Under 10 meaningful characters (emoji, :shortcodes: and spaces don't count) and one word at most.
  for (const text of ["lol", "ok 👍", "💀💀💀💀💀💀💀💀💀💀💀", ":3 :smile: :heart:", "  lmao!!!  ", "x y z"]) {
    assert.equal(tooShortToSort(text), true, text);
  }
  for (const text of ["bit.ly/x", "t.me/abc", "https://a.b", "www.x.shop", "this one is long enough", "kys loser", "die loser", "  hi there  "]) {
    assert.equal(tooShortToSort(text), false, text);
  }
  switchOn("clef-sorter", "wempogpt");
  const postId = seedPost(db, { authorId: member, body: "lmao 💀" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: postId }), "too-short");
  assert.equal(calls.length, 0);
  assert.equal(sortRow(postId), undefined);
});

// The fake model calls quoted abuse abusive, and anything else fine.
function useQuoteAwareModel() {
  const ai = { run: async (model: string, input: AiCall["input"]) => {
    calls.push({ model, input });
    const text = String((input as { state?: { text?: unknown } }).state?.text ?? "");
    return /worthless/.test(text) ? answer({ fine: 0.05, spam: 0.01, abuse: 0.94 }) : answer({ fine: 0.95, spam: 0.03, abuse: 0.02 });
  } };
  env.AI = ai as never;
}
const reportRow = (id: number) => db.prepare(
  "SELECT target_user_id, reason FROM automod_actions WHERE action = 'report' AND target_id = ?").get(id);

test("quoted text is found and swapped out of the author's own words", () => {
  assert.equal(hasQuotedText('they said "you are worthless" to me'), true);
  assert.equal(hasQuotedText("\u201cgo away\u201d is what I got"), true);
  assert.equal(hasQuotedText("> you are worthless\nis this allowed?"), true);
  assert.equal(hasQuotedText("you are worthless, leave"), false);
  assert.equal(ownWords('they said "you are worthless" to me'), "they said [quoted text] to me");
  assert.equal(ownWords("> you are worthless\nis this allowed?"), "[quoted text]\nis this allowed?");
});

test("quoting abuse to report it never lands on the quoter's record, but admins still see it", async () => {
  switchOn("clef-sorter", "wempogpt");
  useQuoteAwareModel();
  const reporter = seedPost(db, { authorId: member, body: 'mods, someone DMed me "you are worthless, leave the forum" and I want it gone' });
  assert.equal(await runClefSort(env, null, { kind: "post", id: reporter }), "reported");
  assert.equal(calls.length, 2, "own words, then the full text");
  assert.match(String(calls[0]?.input.state.text), /\[quoted text\]/);
  const row = reportRow(reporter);
  assert.equal(row?.target_user_id, null);
  assert.match(String(row?.reason), /quoted material scored abuse 94%.*not added to the author's record/);
  const stored = sortRow(reporter);
  assert.equal(stored?.verdict, "fine", "clef_sorts keeps the author's own words");
  assert.equal(stored?.sorter_version, CLEF_SORTER_VERSION);
});

test("abuse in the author's own words is reported on the author, quotes or not", async () => {
  switchOn("clef-sorter", "wempogpt");
  useQuoteAwareModel();
  const own = seedPost(db, { authorId: member, body: 'you are worthless, and as you said "leave me alone" so leave' });
  assert.equal(await runClefSort(env, null, { kind: "post", id: own }), "reported");
  assert.equal(calls.length, 1, "own words were enough");
  assert.equal(reportRow(own)?.target_user_id, member);
  assert.match(String(reportRow(own)?.reason), /abuse 94%.*also contains quoted text$/);
  calls.length = 0;
  const plain = seedPost(db, { authorId: member, body: "you are worthless, leave the forum and never come back" });
  assert.equal(await runClefSort(env, null, { kind: "post", id: plain }), "reported");
  assert.equal(calls.length, 1);
  assert.equal(reportRow(plain)?.target_user_id, member);
  assert.doesNotMatch(String(reportRow(plain)?.reason), /quoted/);
});

test("wrapping abuse in quote marks doesn't dodge the sorter", async () => {
  switchOn("clef-sorter", "wempogpt");
  useQuoteAwareModel();
  const dodge = seedPost(db, { authorId: member, body: '"you are worthless, just leave" lol' });
  assert.equal(await runClefSort(env, null, { kind: "post", id: dodge }), "reported");
  assert.equal(calls.length, 1, "no own words worth a call, so only the full text");
  assert.equal(reportRow(dodge)?.target_user_id, null);
  const mixed = seedPost(db, { authorId: member, body: 'just saying "you are worthless" haha, you know what I mean right' });
  calls.length = 0;
  assert.equal(await runClefSort(env, null, { kind: "post", id: mixed }), "reported");
  assert.equal(calls.length, 2);
  assert.match(String(reportRow(mixed)?.reason), /quoted material scored abuse/);
});
