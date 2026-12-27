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

// The live connection under load, on the real local Workers engine: 500
// members with an open tab, half of them on one post. Starts its own
// throwaway forum (tests/e2e/server.js), never beta or the live site. Takes
// about two minutes.
//
//   node scripts/live-soak.js            500 connections
//   node scripts/live-soak.js 200        another number
//
// It fails when a connection is refused or drops, when a reply reaches
// someone who may not see it or misses someone who may, or when it takes more
// than a second to get there. It also counts the database rows the hub reads,
// with D1's own meter. docs/request-budget.md has the numbers.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createSession } from "../api/core/auth.js";
import { SqliteD1 } from "../deploy/host/sqlite-d1.js";
import { ROOT, startForum } from "../tests/e2e/server.js";
import { hubRuntime } from "../tests/helpers/live.js";
import { openForum } from "./cost/seed-forum.js";
import { countingDb, newCounter, startLocalD1 } from "./cost/workerd-d1.js";

const TABS = Number(process.argv[2] ?? 500);
const AT_ONCE = 50;
const IDLE_MS = 55_000; // a little more than one heartbeat
const REPLIES = 5;
const LIMIT_MS = 1_000;
const HEARTBEATS_PER_DAY = 1_728;
const ROSTERS_PER_DAY = 288;
const POST_ID = 1;
const AUTHOR_ID = 1;
const BLOCKER_ID = 2;

const say = (line) => { process.stdout.write(line + "\n"); };
const wait = (ms) => new Promise((wake) => { setTimeout(wake, ms); });
const nowSeconds = () => Math.floor(Date.now() / 1000);

// Members 1 (the author) to TABS + 1, one post, and member 2 blocks the author.
async function seedMembers(database) {
  const { sqlite } = database;
  const now = nowSeconds();
  const user = sqlite.prepare("INSERT INTO users (id, username, username_key, password_salt, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, 'member', ?)");
  const facts = sqlite.prepare("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', 'FL', '18+', ?)");
  const ids = Array.from({ length: TABS + 1 }, (_, index) => index + 1);
  sqlite.exec("BEGIN");
  for (const id of ids) {
    user.run(id, "soak" + id, "soak" + id, "0".repeat(32), "0".repeat(64), now);
    facts.run(id, now);
  }
  sqlite.prepare("INSERT INTO posts (id, author_id, body, visibility, created_at, last_activity_at, board) VALUES (?, ?, 'soak', 'public', ?, ?, 'general')").run(POST_ID, AUTHOR_ID, now, now);
  sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(BLOCKER_ID, AUTHOR_ID, now);
  sqlite.exec("COMMIT");
  const members = [];
  for (const id of ids) {
    const { setCookie, csrfToken } = await createSession(new Request("https://wempos-forum.com"), { FORUM_DB: database }, id);
    members.push({ id, cookie: setCookie.split(";")[0], csrfToken });
  }
  return members;
}

const isForum = (file) => {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    return database.prepare("SELECT 1 FROM sqlite_master WHERE name = 'member_facts'").get() !== undefined;
  } finally {
    database.close();
  }
};

// Local D1 names its files by a hash, so the forum's is found by its tables.
function forumFile(persistDir) {
  const dir = join(persistDir, "v3", "d1", "miniflare-D1DatabaseObject");
  const file = readdirSync(dir).filter((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite").map((name) => join(dir, name)).find(isForum);
  if (!file) throw new Error("the forum's database isn't in " + dir);
  return file;
}

function openTab(baseUrl, member) {
  const socket = new WebSocket(baseUrl.replace("http", "ws") + "/api/live", { headers: { Cookie: member.cookie, Origin: baseUrl } });
  const tab = { member, frames: [], closed: false, socket };
  return new Promise((resolve, reject) => {
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      tab.frames.push({ at: Date.now(), message });
      if (message.t === "hello") resolve(tab);
    });
    socket.addEventListener("close", () => { tab.closed = true; reject(new Error(`member ${member.id}: connection closed`)); });
    socket.addEventListener("error", () => { reject(new Error(`member ${member.id}: connection refused`)); });
  });
}

async function openTabs(baseUrl, readers) {
  const started = Date.now();
  const tabs = [];
  for (let i = 0; i < readers.length; i += AT_ONCE) {
    tabs.push(...await Promise.all(readers.slice(i, i + AT_ONCE).map((member) => openTab(baseUrl, member))));
  }
  say(`${tabs.length} connected in ${Date.now() - started} ms`);
  return tabs;
}

async function sitIdle(tabs) {
  await wait(IDLE_MS);
  assert.equal(tabs.filter(({ closed }) => closed).length, 0, "dropped while idle");
  assert.ok(tabs.every(({ frames }) => frames.some(({ message }) => message.t === "hb")), "everyone heard a heartbeat");
  say(`idle for ${IDLE_MS / 1000} s: 0 dropped, 0 requests from the tabs`);
}

async function postReply(baseUrl, author, body) {
  const answer = await fetch(`${baseUrl}/api/posts/${POST_ID}/replies`, {
    method: "POST", body: JSON.stringify({ body }),
    headers: { "Content-Type": "application/json", Cookie: author.cookie, Origin: baseUrl, "X-CSRF-Token": author.csrfToken },
  });
  const text = await answer.text();
  assert.equal(answer.status, 201, text);
  return JSON.parse(text).id;
}

// How long each reader waited for one reply. Everyone else must hear nothing.
async function delaysOfOneReply(baseUrl, author, tabs, watchers, body) {
  const id = await postReply(baseUrl, author, body);
  const savedAt = Date.now();
  await wait(LIMIT_MS);
  return tabs.flatMap((tab) => {
    const heard = tab.frames.filter(({ message }) => message.t === "reply" && message.id === id);
    const should = watchers.has(tab) && tab.member.id !== BLOCKER_ID;
    assert.equal(heard.length, should ? 1 : 0, `member ${tab.member.id}, reply ${id}`);
    return heard.map(({ at }) => Math.max(0, at - savedAt));
  });
}

async function soak() {
  let members = [];
  const forum = await startForum({}, async (persistDir) => {
    const database = new SqliteD1(forumFile(persistDir));
    members = await seedMembers(database);
    database.sqlite.close();
  });
  try {
    const [author, ...readers] = members;
    const tabs = await openTabs(forum.baseUrl, readers);
    const watchers = new Set(tabs.filter((_, index) => index % 2 === 0)); // member 2, who blocks the author, is one
    for (const { socket } of watchers) socket.send(JSON.stringify({ watch: POST_ID }));
    await sitIdle(tabs);
    const delays = [];
    for (let i = 0; i < REPLIES; i += 1) delays.push(...await delaysOfOneReply(forum.baseUrl, author, tabs, watchers, "soak reply " + i));
    delays.sort((a, b) => a - b);
    const within = (share) => delays[Math.floor((delays.length - 1) * share)];
    say(`${REPLIES} replies to ${watchers.size - 1} readers each: half within ${within(0.5)} ms, 99% within ${within(0.99)} ms, slowest ${within(1)} ms`);
    say("the reader who blocked the author, and everyone on another page, heard nothing");
    tabs.forEach(({ socket }) => { socket.close(); });
  } finally {
    await forum.stop();
  }
}

// Rows the hub reads with everyone connected, counted by D1 itself.
async function hubCosts(db, members) {
  const counter = newCounter();
  const runtime = hubRuntime({ FORUM_DB: countingDb(db, counter) });
  const measure = async (what, work) => {
    const [before, writes] = [{ ...counter }, runtime.writes];
    await work();
    const rowsRead = counter.rowsRead - before.rowsRead;
    say(`${what}: ${rowsRead} rows read, ${counter.statements - before.statements} statements, ${runtime.writes - writes} hub writes`);
    return rowsRead;
  };
  for (const { id } of members.slice(1)) await runtime.say(await runtime.member(id), { watch: POST_ID });
  await runtime.hub.alarm();
  const idle = await measure("one idle heartbeat", () => runtime.hub.alarm());
  const now = nowSeconds();
  await db.prepare("INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (?, ?, 'x', 'public', ?, ?, 'general')").bind(AUTHOR_ID, POST_ID, now, now).run();
  await measure("one new reply", () => runtime.poke());
  const roster = await measure("one more connection, with a fresh roster", async () => {
    runtime.store.delete("roster");
    await runtime.member(AUTHOR_ID);
  });
  say(`a whole idle day: ${idle * HEARTBEATS_PER_DAY} rows for heartbeats, at most ${roster * ROSTERS_PER_DAY} for the roster (every 5 minutes)`);
}

async function countRows() {
  const dir = mkdtempSync(join(tmpdir(), "wempos-live-rows-"));
  try {
    const file = join(dir, "forum.sqlite");
    const database = openForum(file);
    const members = await seedMembers(database);
    const online = database.sqlite.prepare("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, ?, 0)");
    for (const { id } of members) online.run(id, nowSeconds());
    database.sqlite.close();
    const { db, dispose } = await startLocalD1(ROOT, file, join(dir, "work"));
    try {
      await hubCosts(db, members);
    } finally {
      await dispose();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await Promise.all([soak(), countRows()]);
