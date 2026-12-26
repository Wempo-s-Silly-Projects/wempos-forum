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

// Quiet boards batch 3 (12-17): admins move a post to a better board. The
// move must keep everything hanging off the post (reply tree, reactions,
// attachments), tell the author, log who/what/when to mod_staff_events, bump
// the guest cache, and never put member posts in admin-only boards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import { createBoardMovesPanel, createMoveBoardControl, moveBoardFromLabel, moveTargets, readBoardMoves, readBoardStats } from "#client/move-board.js";
import { QUIET_BOARDS_BASELINE, QUIET_BOARDS_SINCE } from "../api/move-board.ts";
import { FakeNode, findByClass, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";

const PATH = "/api/admin/move-board";
const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

interface World { env: TestEnv; admin: ForgedSession; member: ForgedSession; adminId: number; authorId: number; root: number; reply: number; deep: number; other: number }

async function world(): Promise<World> {
  const env = makeEnv({ CAPTCHA: "off" });
  const adminId = await seedUser(env.__sqlite, { username: "mbadmin", role: "moderator" });
  const authorId = await seedUser(env.__sqlite, { username: "mbauthor" });
  const memberId = await seedUser(env.__sqlite, { username: "mbmember" });
  const root = seedPost(env.__sqlite, { authorId, body: "how do i change my avatar", board: "general" });
  const reply = seedPost(env.__sqlite, { authorId: memberId, body: "settings > account", parentId: root });
  const deep = seedPost(env.__sqlite, { authorId, body: "thanks!!", parentId: reply });
  const other = seedPost(env.__sqlite, { authorId, body: "unrelated", board: "general" });
  return { env, admin: forgeSession(env.__sqlite, adminId), member: forgeSession(env.__sqlite, memberId), adminId, authorId, root, reply, deep, other };
}
const post = (w: World, session: ForgedSession | null, body: unknown) => call(w.env, PATH, { method: "POST", session, body });
const one = <T>(w: World, sql: string, ...args: (string | number)[]): T => w.env.__sqlite.prepare(sql).get(...args) as T;
const boardOf = (w: World, id: number) => one<{ board: string | null }>(w, "SELECT board FROM posts WHERE id = ?", id).board;
const gen = (w: World) => one<{ gen: number }>(w, "SELECT gen FROM guest_cache_gen WHERE id = 1").gen;

test("move-board: members and guests can't move posts or read the log", async () => {
  const w = await world();
  assert.equal((await post(w, w.member, { postId: w.root, board: "help" })).status, 403);
  assert.ok([401, 403].includes((await post(w, null, { postId: w.root, board: "help" })).status));
  assert.equal((await call(w.env, PATH, { session: w.member })).status, 403);
  assert.equal(boardOf(w, w.root), "general");
});

test("move-board: bad input, admin-only boards, replies and same-board moves are refused", async () => {
  const w = await world();
  assert.equal((await post(w, w.admin, { postId: "x", board: "help" })).status, 400);
  assert.equal((await post(w, w.admin, { postId: w.root, board: "nope" })).status, 400);
  assert.equal((await post(w, w.admin, { postId: w.root, board: "updates" })).status, 400, "staff-only board");
  assert.equal((await post(w, w.admin, { postId: w.root, board: "polls" })).status, 400, "staff-only board");
  assert.equal((await post(w, w.admin, { postId: w.reply, board: "help" })).status, 404, "only roots move");
  assert.equal((await post(w, w.admin, { postId: 999999, board: "help" })).status, 404);
  assert.equal((await post(w, w.admin, { postId: w.root, board: "general" })).status, 409);
  assert.equal(boardOf(w, w.root), "general");
});

test("move-board: the whole reply tree follows, reactions and attachments stay, others untouched", async () => {
  const w = await world();
  const db = w.env.__sqlite;
  db.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', 0)").run(w.root, w.adminId);
  db.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', 0)").run(w.reply, w.authorId);
  db.prepare("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, 0, 'image/png', 'v1', 'approved', 'h1')")
    .run("att-mb-1", w.root, w.authorId);
  const before = gen(w);
  const res = await post(w, w.admin, { postId: w.root, board: "help", reason: "it's a question" });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, postId: w.root, from: "general", to: "help" });
  for (const id of [w.root, w.reply, w.deep]) assert.equal(boardOf(w, id), "help", `post ${id} moved`);
  assert.equal(boardOf(w, w.other), "general", "other posts stay put");
  assert.equal(one<{ n: number }>(w, "SELECT COUNT(*) n FROM reactions WHERE post_id IN (?, ?)", w.root, w.reply).n, 2);
  assert.equal(one<{ n: number }>(w, "SELECT COUNT(*) n FROM attachments WHERE post_id = ?", w.root).n, 1);
  assert.equal(one<{ parent_id: number }>(w, "SELECT parent_id FROM posts WHERE id = ?", w.deep).parent_id, w.reply, "tree shape kept");
  assert.equal(gen(w), before + 1, "guest cache bumped");
});

test("move-board: author gets a bell, the move is audited and listed for the desk", async () => {
  const w = await world();
  assert.equal((await post(w, w.admin, { postId: w.root, board: "help", reason: "question" })).status, 200);
  const bell = one<{ user_id: number; target_post_id: number; label: string }>(w,
    "SELECT user_id, target_post_id, label FROM notifications WHERE label LIKE 'move:board:%'");
  assert.deepEqual({ ...bell }, { user_id: w.authorId, target_post_id: w.root, label: "move:board:help" });
  const event = one<{ actor_id: number; action: string; reason: string; before_json: string; after_json: string }>(w,
    "SELECT actor_id, action, reason, before_json, after_json FROM mod_staff_events ORDER BY id DESC LIMIT 1");
  assert.equal(event.actor_id, w.adminId);
  assert.equal(event.action, "move");
  assert.equal(event.reason, "question");
  assert.deepEqual(JSON.parse(event.before_json), { postId: w.root, board: "general" });
  assert.deepEqual(JSON.parse(event.after_json), { postId: w.root, board: "help", original: "general" });
  // Back again: a second bell, a second log row, newest first.
  assert.equal((await post(w, w.admin, { postId: w.root, board: "showcase" })).status, 200);
  const second = one<{ after_json: string }>(w, "SELECT after_json FROM mod_staff_events ORDER BY id DESC LIMIT 1");
  assert.deepEqual(JSON.parse(second.after_json), { postId: w.root, board: "showcase", original: "general" }, "original board survives a second move");
  const list = await call(w.env, PATH, { session: w.admin });
  assert.equal(list.status, 200);
  const { moves } = await list.json<{ moves: { postId: number; from: string; to: string; actor: string }[] }>();
  assert.deepEqual(moves.map((m) => [m.postId, m.from, m.to, m.actor]), [[w.root, "help", "showcase", "mbadmin"], [w.root, "general", "help", "mbadmin"]]);
});

test("move-board: no bell when an admin moves their own post", async () => {
  const w = await world();
  const mine = seedPost(w.env.__sqlite, { authorId: w.adminId, body: "my devlog", board: "general" });
  assert.equal((await post(w, w.admin, { postId: mine, board: "game-dev" })).status, 200);
  assert.equal(one<{ n: number }>(w, "SELECT COUNT(*) n FROM notifications WHERE label LIKE 'move:board:%'").n, 0);
});

test("quiet-boards scoreboard: counts NEW public topics per board since the baseline, keeps Dec 17 totals", async () => {
  const w = await world();
  const db = w.env.__sqlite;
  const old = seedPost(db, { authorId: w.authorId, body: "before the export", board: "help" });
  db.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run(QUIET_BOARDS_SINCE - 1, old);
  const hidden = seedPost(db, { authorId: w.authorId, body: "spam", board: "showcase" });
  db.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(hidden);
  seedPost(db, { authorId: w.authorId, body: "my game", board: "game-dev" });
  const memberId = await seedUser(db, { username: "mbsecond" });
  const second = seedPost(db, { authorId: memberId, body: "my other game", board: "game-dev" });
  seedPost(db, { authorId: w.authorId, body: "cool!", parentId: second });
  // An admin moves a general post into help: it still counts for general, where it was posted.
  assert.equal((await post(w, w.admin, { postId: w.other, board: "help" })).status, 200);
  const res = await call(w.env, PATH, { session: w.admin });
  assert.equal(res.status, 200);
  const data = await res.json<{ since: number; boards: { board: string; newPosts: number; authors: number; replies: number; baseline: number }[] }>();
  assert.equal(data.since, QUIET_BOARDS_SINCE);
  const pick = (field: "newPosts" | "authors" | "replies") => Object.fromEntries(data.boards.map((row) => [row.board, row[field]]));
  // general: root + other (moved, still general); replies don't count as topics; old help post and hidden showcase don't count.
  assert.deepEqual(pick("newPosts"), { general: 2, suggestions: 0, "game-dev": 2, showcase: 0, help: 0, updates: 0, polls: 0 });
  assert.equal(pick("authors")["game-dev"], 2, "two different people");
  assert.equal(pick("authors").general, 1);
  assert.equal(pick("replies")["game-dev"], 1);
  assert.equal(pick("replies").general, 1, "direct public replies under new topics");
  assert.deepEqual(Object.fromEntries(data.boards.map((row) => [row.board, row.baseline])), { ...QUIET_BOARDS_BASELINE });
  assert.equal(QUIET_BOARDS_BASELINE.general, 459);
});

test("move-board client: targets skip the current and admin-only boards; labels parse", () => {
  assert.deepEqual(moveTargets("general"), ["game-dev", "showcase", "help", "suggestions"]);
  assert.ok(!moveTargets("help").includes("help"));
  assert.equal(moveBoardFromLabel("move:board:help"), "help");
  assert.equal(moveBoardFromLabel("move:board:nope"), null);
  assert.equal(moveBoardFromLabel("reply"), null);
});

test("move-board client: control posts the pick, only on roots", async () => {
  assert.equal(createMoveBoardControl(toDom(makeFakeDocument()), { id: 5, parent: 4, board: "general" }), null);
  const calls: [string, unknown][] = [];
  const request = (path: string, options?: unknown) => { calls.push([path, options]); return Promise.resolve({ ok: true }); };
  const node = createMoveBoardControl(toDom(makeFakeDocument()), { id: 7, board: "general" }, request as never) as unknown as FakeNode;
  const select = findByClass(node, "move-board-select") as FakeNode;
  assert.deepEqual(Array.from(select.children, (o) => o.value), ["game-dev", "showcase", "help", "suggestions"]);
  select.value = "help";
  (findByClass(node, "move-board-go") as FakeNode).dispatch("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls, [[PATH, { method: "POST", body: { postId: 7, board: "help" } }]]);
  assert.ok((findByClass(node, "move-board-status") as FakeNode).textContent);
});

test("move-board client: desk panel lists moves as post links, empty state otherwise", () => {
  const data = { moves: [{ id: 2, postId: 9, from: "general", to: "help", actor: "mbadmin", at: 1765000000 }, { bad: true }] };
  assert.equal(readBoardMoves(data).length, 1);
  const panel = createBoardMovesPanel(data, toDom(makeFakeDocument())) as unknown as FakeNode;
  const link = panel.querySelector("a") as FakeNode;
  assert.equal(link.href, "/posts/9");
  assert.ok(link.textContent);
  const stats = createBoardMovesPanel({ moves: [], since: 1797526800, boards: [{ board: "help", newPosts: 3, authors: 2, replies: 5, baseline: 0 }, { board: "nope", newPosts: 1 }] }, toDom(makeFakeDocument())) as unknown as FakeNode;
  assert.equal(readBoardStats({ boards: [{ board: "help", newPosts: 3, baseline: 0 }, { board: "nope" }] }).length, 1);
  const table = findByClass(stats, "board-stats") as FakeNode;
  assert.ok(table, "scoreboard shows");
  assert.equal(table.querySelectorAll("tr").length, 2, "header + one board row");
  assert.deepEqual(Array.from(table.querySelectorAll("td"), (cell) => cell.textContent), ["3", "2", "5", "0"]);
  assert.equal(findByClass(createBoardMovesPanel({ moves: [] }, toDom(makeFakeDocument())) as unknown as FakeNode, "board-stats"), null, "no stats, no table");
  const empty = createBoardMovesPanel({ moves: [] }, toDom(makeFakeDocument())) as unknown as FakeNode;
  assert.equal(empty.querySelector("a"), null);
  assert.ok(empty.textContent);
});

test("move-board wiring: worker route, post control, bell text, desk page, keys", () => {
  assert.match(read("worker.ts"), /handleMoveBoardRoutes/);
  assert.match(read("src/client/routes/post.ts"), /staffForms\.push\(moveBoard\)/);
  assert.match(read("src/client/notification-list.ts"), /moveBoard\.notification/);
  assert.match(read("src/client/routes/admin.ts"), /\{ slug: "board-moves", labelKey: "admin\.section\.boardMoves" \}/);
  const en = JSON.parse(read("public/locales/en.json")) as Record<string, string>;
  assert.equal(en["moveBoard.notification"], "an admin moved your post to {board} so people looking there can find it more easily! 💚");
  for (const key of ["quietStats.title", "quietStats.new", "quietStats.before", "moveBoard.summary", "moveBoard.logEmpty", "moveBoard.logLine", "admin.section.boardMoves", "admin.lede.boardMoves"]) assert.ok(en[key], key);
});
