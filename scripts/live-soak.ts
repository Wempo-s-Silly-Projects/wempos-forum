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
// throwaway forum (tests/e2e/server.ts); never points at beta or the live
// site. Takes about two minutes.
//
//   node scripts/live-soak.ts            500 connections
//   node scripts/live-soak.ts 200        another number
//
// It fails when a connection is refused or drops, when a reply reaches
// someone who may not see it or misses someone who may, or when it takes more
// than a second to get there. Then it counts the database rows the hub reads,
// with D1's own meter. docs/request-budget.md has the numbers.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { loadSchema } from "../tests/helpers/d1.ts";
import type { TestEnv } from "../tests/helpers/d1.ts";
import { FakeHubRuntime } from "../tests/helpers/live.ts";
import { ROOT, startForum } from "../tests/e2e/server.ts";
import type { Forum } from "../tests/e2e/server.ts";
import { countingDb, openLocalD1 } from "./cost/measure.ts";

const TABS = Number(process.argv[2] ?? 500);
const IDLE_MS = 55_000; // a little more than one heartbeat
const REPLIES = 5;
const LIMIT_MS = 1_000;
const HEARTBEATS_PER_DAY = 1_728;
const POST_ID = 1;
const DAY = 86_400;

interface Member { readonly id: number; readonly cookie: string; readonly csrf: string }
interface Tab { readonly member: Member; readonly frames: { at: number; data: { t: string; id?: number } }[]; closed: boolean; socket: WebSocket }

const say = (line: string): void => { process.stdout.write(line + "\n"); };
const wait = (ms: number) => new Promise((wake) => setTimeout(wake, ms));

// Members 1 (the author) to TABS + 1, one post, and member 2 blocks the author.
function seedMembers(db: DatabaseSync): Member[] {
  const now = Math.floor(Date.now() / 1000);
  const members: Member[] = [];
  const user = db.prepare("INSERT INTO users (id, username, username_key, password_salt, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, 'member', ?)");
  const facts = db.prepare("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', 'FL', '18+', ?)");
  const session = db.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)");
  db.exec("BEGIN");
  for (let id = 1; id <= TABS + 1; id += 1) {
    const token = randomBytes(33).toString("base64url");
    const csrf = randomBytes(24).toString("base64url");
    user.run(id, "soak" + id, "soak" + id, "0".repeat(32), "0".repeat(64), now);
    facts.run(id, now);
    session.run(createHash("sha256").update(token).digest("hex"), id, csrf, now, now + DAY);
    members.push({ id, cookie: "__Host-wempo_session=" + token, csrf });
  }
  db.prepare("INSERT INTO posts (id, author_id, body, visibility, created_at, last_activity_at, board) VALUES (?, 1, 'soak', 'public', ?, ?, 'general')").run(POST_ID, now, now);
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (2, 1, ?)").run(now);
  db.exec("COMMIT");
  return members;
}

function forumDatabase(persistDir: string): DatabaseSync {
  const dir = join(persistDir, "v3", "d1", "miniflare-D1DatabaseObject");
  for (const name of readdirSync(dir).filter((file) => file.endsWith(".sqlite") && file !== "metadata.sqlite")) {
    const db = new DatabaseSync(join(dir, name));
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'member_facts'").get()) return db;
    db.close();
  }
  throw new Error("the forum's database isn't in " + dir);
}

async function openTab(forum: Forum, member: Member): Promise<Tab> {
  // Node's WebSocket takes headers; the DOM type doesn't know.
  const Socket = WebSocket as unknown as new (url: string, init: { headers: Record<string, string> }) => WebSocket;
  const socket = new Socket(forum.loopbackUrl.replace("http", "ws") + "/api/live", { headers: { Cookie: member.cookie, Origin: forum.loopbackUrl } });
  const tab: Tab = { member, frames: [], closed: false, socket };
  return await new Promise((resolve, reject) => {
    socket.addEventListener("message", (event) => {
      const data = JSON.parse(String(event.data)) as { t: string; id?: number };
      tab.frames.push({ at: Date.now(), data });
      if (data.t === "hello") resolve(tab);
    });
    socket.addEventListener("close", () => { tab.closed = true; reject(new Error(`member ${member.id}: connection closed`)); });
    socket.addEventListener("error", () => { reject(new Error(`member ${member.id}: connection refused`)); });
  });
}

async function soak(): Promise<void> {
  let members: Member[] = [];
  const forum = await startForum({ seed: (persistDir) => {
    const db = forumDatabase(persistDir);
    members = seedMembers(db);
    db.close();
  } });
  try {
    const [author, ...readers] = members as [Member, ...Member[]];
    const started = Date.now();
    const tabs: Tab[] = [];
    for (let i = 0; i < readers.length; i += 50) {
      tabs.push(...await Promise.all(readers.slice(i, i + 50).map((member) => openTab(forum, member))));
    }
    say(`${tabs.length} connected in ${Date.now() - started} ms`);
    const watchers = tabs.filter((_, index) => index % 2 === 0); // includes member 2, who blocks the author
    for (const tab of watchers) tab.socket.send(JSON.stringify({ watch: POST_ID }));

    await wait(IDLE_MS);
    assert.equal(tabs.filter((tab) => tab.closed).length, 0, "dropped while idle");
    assert.ok(tabs.every((tab) => tab.frames.some((frame) => frame.data.t === "hb")), "everyone heard a heartbeat");
    say(`idle for ${IDLE_MS / 1000} s: 0 dropped, 0 requests from the tabs`);

    const delays: number[] = [];
    for (let i = 0; i < REPLIES; i += 1) {
      const answer = await fetch(`${forum.loopbackUrl}/api/posts/${POST_ID}/replies`, {
        method: "POST", body: JSON.stringify({ body: "soak reply " + i }),
        headers: { "Content-Type": "application/json", Cookie: author.cookie, Origin: forum.loopbackUrl, "X-CSRF-Token": author.csrf },
      });
      const savedAt = Date.now();
      assert.equal(answer.status, 201, await answer.clone().text());
      const { id } = await answer.json<{ id: number }>();
      await wait(LIMIT_MS);
      for (const tab of tabs) {
        const heard = tab.frames.filter((frame) => frame.data.t === "reply" && frame.data.id === id);
        const should = watchers.includes(tab) && tab.member.id !== 2;
        assert.equal(heard.length, should ? 1 : 0, `member ${tab.member.id}, reply ${id}`);
        if (heard[0]) delays.push(heard[0].at - savedAt);
      }
    }
    delays.sort((a, b) => a - b);
    const at = (share: number) => Math.max(0, delays[Math.floor((delays.length - 1) * share)] ?? 0);
    say(`${REPLIES} replies to ${watchers.length - 1} readers each: half within ${at(0.5)} ms, 99% within ${at(0.99)} ms, slowest ${at(1)} ms`);
    say("the reader who blocked the author, and everyone on another page, heard nothing");
    tabs.forEach((tab) => { tab.socket.close(); });
  } finally {
    await forum.stop();
  }
}

// Rows the hub reads with everyone connected, counted by D1 itself.
async function countRows(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "wempos-live-rows-"));
  try {
    const file = join(dir, "forum.sqlite");
    const { sqlite } = loadSchema(file);
    const members = seedMembers(sqlite);
    const now = Math.floor(Date.now() / 1000);
    for (const { id } of members) sqlite.prepare("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, ?, 0)").run(id, now);
    sqlite.close();
    const { db, dispose } = await openLocalD1(ROOT, file, join(dir, "work"));
    try {
      const counter = { rowsRead: 0, rowsWritten: 0, statements: 0 };
      const runtime = new FakeHubRuntime({ FORUM_DB: countingDb(db, counter) } as unknown as TestEnv);
      const measure = async (what: string, work: () => Promise<unknown>): Promise<number> => {
        const before = { ...counter };
        const writes = runtime.writes;
        await work();
        say(`${what}: ${counter.rowsRead - before.rowsRead} rows read, ${counter.statements - before.statements} queries, ${runtime.writes - writes} hub writes`);
        return counter.rowsRead - before.rowsRead;
      };
      for (const { id } of members.slice(1)) {
        const tab = await runtime.join({ userId: id, key: "member:" + id });
        await runtime.say(tab, { watch: POST_ID });
      }
      await runtime.hub.alarm();
      const idle = await measure("one idle heartbeat", () => runtime.hub.alarm());
      await db.prepare("INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (1, 1, 'x', 'public', ?, ?, 'general')").bind(now, now).run();
      await measure("one new reply", () => runtime.poke());
      const roster = await measure("one more connection, with a fresh roster", async () => {
        runtime.store.delete("roster");
        await runtime.join({ userId: 1, key: "member:1" });
      });
      say(`a whole idle day: ${idle * HEARTBEATS_PER_DAY} rows for heartbeats, at most ${roster * 288} for the roster (every 5 minutes at 500 members)`);
    } finally {
      await dispose();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await Promise.all([soak(), countRows()]);
