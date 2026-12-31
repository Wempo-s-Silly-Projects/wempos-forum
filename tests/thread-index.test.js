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

// The thread index (migration 0370) against the posts themselves: after every
// kind of write it holds each public reply once, in the right thread, and
// nothing of a reply that isn't public any more.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ANN, BOB, forum } from "./helpers/forum.js";

const [RS, US] = [String.fromCharCode(30), String.fromCharCode(31)];
const lower = (text) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

/** What the index should hold, worked out from the posts. */
function expected(run) {
  const posts = new Map(run("SELECT id, parent_id, author_id, body, visibility, created_at FROM posts").map((post) => [post.id, post]));
  const entries = [];
  const under = {};
  for (const post of posts.values()) {
    if (!post.parent_id || post.visibility !== "public") continue;
    const above = posts.get(post.parent_id);
    entries.push({ root: above.parent_id ?? above.id, id: post.id, parent: post.parent_id, author: post.author_id, at: post.created_at, text: lower(post.body.replaceAll(RS, " ").slice(0, 20_000)) });
    if (above.parent_id) under[`${post.parent_id}/${post.author_id}`] = (under[`${post.parent_id}/${post.author_id}`] ?? 0) + 1;
  }
  return { entries: entries.sort((a, b) => a.id - b.id), under };
}

function held(run) {
  const entries = [];
  for (const row of run("SELECT * FROM thread_index ORDER BY root_id, first_id")) {
    const who = row.who.split(RS).filter(Boolean).map((entry) => /^(\d+) @(\d+) (\d+) (\d+)$/.exec(entry).slice(1).map(Number));
    const words = new Map(row.words.split(RS).filter(Boolean).map((entry) => [Number(entry.split(US, 1)[0]), entry.slice(entry.indexOf(US) + 1)]));
    assert.equal(who.length, row.n, "a row knows how many replies it holds");
    assert.equal(words.size, row.n);
    for (const [parent, author, id, at] of who) entries.push({ root: row.root_id, id, parent, author, at, text: words.get(id) });
    assert.ok(row.newest >= Math.max(...who.map(([, , , at]) => at)), "a row says how new it gets");
  }
  const under = Object.fromEntries(run("SELECT * FROM thread_index_under")
    .flatMap((row) => Object.entries(JSON.parse(row.who)).map(([author, n]) => [`${row.parent_id}/${author}`, n])));
  return { entries: entries.sort((a, b) => a.id - b.id), under };
}

const agrees = (run, when) => assert.deepEqual(held(run), expected(run), when);

test("the index follows every write to a reply", async () => {
  const { run, post } = await forum();
  post(10, ANN);
  post(20, BOB);
  post(11, BOB, { parent: 10, body: "Hello THERE" });
  post(12, ANN, { parent: 11, body: `odd ${RS} text ${US} 13` });
  post(13, BOB, { parent: 11, body: "hidden from the start", visibility: "hidden" });
  post(14, ANN, { parent: 10, body: "Hello THERE" });
  agrees(run, "after writing");
  for (const [when, sql] of [
    ["an edit", "UPDATE posts SET body = 'new Words' WHERE id = 11"],
    ["hiding", "UPDATE posts SET visibility = 'hidden' WHERE id = 14"],
    ["showing", "UPDATE posts SET visibility = 'public' WHERE id IN (13, 14)"],
    ["editing while hiding", "UPDATE posts SET visibility = 'hidden', body = 'secret' WHERE id = 13"],
    ["another time", "UPDATE posts SET created_at = created_at + 500 WHERE id IN (11, 12)"],
    ["another author", `UPDATE posts SET author_id = ${BOB} WHERE id = 12`],
    ["nothing", "UPDATE posts SET body = body, visibility = visibility"],
    ["moving a reply with the ones under it", "UPDATE posts SET parent_id = 20 WHERE id = 11"],
    ["a reply moving up", "UPDATE posts SET parent_id = 20 WHERE id = 12"],
    ["and down again", "UPDATE posts SET parent_id = 11 WHERE id = 12"],
    ["deleting a reply and what's under it", "DELETE FROM posts WHERE id = 11"],
    ["deleting a thread", "DELETE FROM posts WHERE id = 10"],
  ]) {
    run(sql);
    agrees(run, `after ${when}`);
  }
  assert.equal(run("SELECT COUNT(*) AS n FROM thread_index")[0].n, 0, "no empty rows stay behind");
  assert.equal(run("SELECT COUNT(*) AS n FROM thread_index_nested")[0].n, 0);
});

test("random writes, and the migration's own first fill", async () => {
  const { run, post } = await forum();
  let seed = 7;
  const pick = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const ids = () => run("SELECT id, parent_id FROM posts");
  for (const root of [100, 101, 102]) post(root, ANN);
  for (let id = 200; id < 1400; id += 1) {
    const all = ids();
    const direct = all.filter(({ parent_id: parent }) => parent !== null && parent < 200);
    const parent = direct.length && pick(3) === 0 ? direct[pick(direct.length)].id : 100 + pick(12) % 3;
    post(id, 1 + pick(6), { parent, body: ["same", "Same words", `n ${id}`, "x".repeat(pick(900) + 1)][pick(4)], visibility: pick(12) ? "public" : "hidden" });
    const target = all[pick(all.length)];
    if (target.id < 200) continue;
    if (pick(6) === 0) run("UPDATE posts SET visibility = ? WHERE id = ?", pick(2) ? "public" : "hidden", target.id);
    if (pick(6) === 0) run("UPDATE posts SET body = ? WHERE id = ?", `edited ${id}`, target.id);
    if (pick(20) === 0) run("DELETE FROM posts WHERE id = ?", target.id);
    if (pick(20) === 0 && target.parent_id < 200) run("UPDATE posts SET parent_id = ? WHERE id = ?", 100 + pick(3), target.id);
  }
  agrees(run, "after random writes");
  assert.ok(run("SELECT COUNT(*) AS n FROM thread_index ")[0].n > 3, "a full row is followed by a new one");
  const fill = readFileSync(new URL("../migrations/0370_thread_index.sql", import.meta.url), "utf8").split("Running it twice changes nothing.\n")[1];
  for (const sql of fill.split(/;\n/).filter((part) => part.trim())) run(sql);
  agrees(run, "after filling it again");
});

test("very long replies fit", async () => {
  const { run, post } = await forum();
  post(10, ANN);
  for (let id = 1000; id < 1060; id += 1) post(id, BOB, { parent: 10, body: "Ω".repeat(60_000), visibility: "hidden" });
  post(2000, BOB, { parent: 10, body: "the newest" });
  post(999, BOB, { parent: 10, body: "the oldest" });
  run("UPDATE posts SET visibility = 'public' WHERE parent_id = 10");
  const [{ longest, n }] = run("SELECT MAX(length(CAST(words AS BLOB))) AS longest, SUM(n) AS n FROM thread_index");
  assert.equal(n, 62);
  assert.ok(longest < 1_900_000, `D1 takes 2 MB a row at most, this one has ${longest}`);
  run("UPDATE posts SET visibility = 'hidden' WHERE parent_id = 10");
  assert.equal(run("SELECT COUNT(*) AS n FROM thread_index")[0].n, 0);
});
