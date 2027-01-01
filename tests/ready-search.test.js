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

// The search index next to the pages it's made from (api/ready/publisher.js):
// a reader finds what a guest may read, and nothing of what's gone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MOST_SEARCH_FILES } from "../api/ready/publisher.js";
import { openSearch } from "../public/js/read/static-search.js";
import { ANN, BOB, NOW, OWNER } from "./helpers/forum.js";
import { readyForum } from "./helpers/ready.js";

// Words that don't look like forms or typos of one another.
const word = (id) => ["bax", "cow", "dir", "fup", "gem", "hyn", "jol", "kut", "lev", "miz"][id % 10].repeat(2) + ["qua", "ste", "tro", "vli", "wro", "zha", "psy", "gno"][Math.floor(id / 10)];
const write = (f, id, author, more = {}) => f.post(id, author, { body: `${word(id)} says something`, ...more });
const ban = (f, id) => f.run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)", id, OWNER, NOW);
const searchPaths = (f) => [...f.place.up.keys()].filter((path) => path.startsWith("/ready/search/"));

/** A reader with nothing kept, over what's up right now. */
function reader(f) {
  const fetch = async (address) => {
    const file = f.place.up.get(address);
    return file ? new Response(file.body) : new Response(null, { status: 404 });
  };
  return openSearch({ fetch, base: "/" });
}
const finds = async (f, id) => (await reader(f)(word(id))).some(({ post }) => post === id);

async function smallForum(options) {
  const f = await readyForum(options);
  write(f, 10, ANN);
  write(f, 11, BOB, { parent: 10 });
  write(f, 12, ANN, { parent: 11 });
  write(f, 20, BOB, { board: "help" });
  write(f, 30, ANN);
  await f.settle();
  return f;
}

test("a reader finds every post and reply, with its thread, board and author", async () => {
  const f = await smallForum();
  assert.deepEqual(f.problems, []);
  for (const id of [10, 11, 12, 20, 30]) assert.ok(await finds(f, id), String(id));
  const [hit] = await reader(f)(word(12));
  assert.deepEqual([hit.thread, hit.post, hit.board, hit.title], [10, 12, "general", `${word(10)} says something`]);
  write(f, 40, BOB, { board: "help" });
  write(f, 41, ANN, { parent: 10 });
  await f.settle();
  assert.ok(await finds(f, 40));
  assert.ok(await finds(f, 41));
  for (const path of f.place.up.keys()) assert.ok(!path.includes("search-state"), `${path} is private`);
});

const REMOVALS = {
  "a hidden post": [(f) => f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 10"), [10, 11, 12], [20, 30]],
  "a hidden reply": [(f) => f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 11"), [11, 12], [10, 20, 30]],
  "a deleted reply's reply": [(f) => f.run("DELETE FROM posts WHERE id = 12"), [12], [10, 11, 20, 30]],
  "a banned member": [(f) => ban(f, BOB), [11, 12, 20], [10, 30]],
  "an edited post": [(f) => f.run("UPDATE posts SET body = 'clean now' WHERE id = 30"), [30], [10, 11, 12, 20]],
  "a deleted member": [(f) => f.run("DELETE FROM users WHERE id = ?", BOB), [11, 12, 20], [10, 30]],
  "a closed forum": [(f) => f.setting("setting.login_required", "true"), [10, 11, 12, 20, 30], []],
};
for (const [what, [change, gone, stay]] of Object.entries(REMOVALS)) {
  test(`${what} is gone from search in the first publish after it`, async () => {
    const f = await smallForum();
    let first = null;
    f.place.afterPublish = () => { first ??= searchPaths(f).map((path) => Buffer.from(f.place.up.get(path).body).toString("latin1")).join("\n"); };
    change(f);
    await f.look();
    for (const id of gone) assert.ok(!first.includes(word(id)), `${id} is still in a file`);
    await f.settle();
    if (stay.length) for (const id of gone) assert.ok(!(await finds(f, id)), `${id} came back`);
    else assert.deepEqual(searchPaths(f), []);
    for (const id of stay) assert.ok(await finds(f, id), `${id} didn't come back`);
    assert.deepEqual(f.problems, []);
  });
}

test("an unlisted thread keeps its page but isn't found", async () => {
  const f = await smallForum();
  f.switchOn("unlist");
  await f.settle();
  assert.equal((await f.admin("admin/threads/30/unlist", "PUT", {})).status, 200);
  await f.settle();
  assert.ok(f.place.up.has("/posts/30.html"));
  assert.ok(!(await finds(f, 30)));
  assert.ok(await finds(f, 10));
});

test("what's behind a spoiler can't be found or read", async () => {
  const f = await readyForum();
  f.post(10, ANN, { body: `the butler did it ||${word(77)}||` });
  await f.settle();
  assert.equal((await reader(f)(word(77))).length, 0);
  const [hit] = await reader(f)("butler");
  assert.ok(!JSON.stringify(hit).includes(word(77)));
});

test("search isn't up before every page was made once", async () => {
  const f = await readyForum({ pagesPerLook: 5 });
  for (let id = 10; id < 40; id += 1) write(f, id, ANN);
  let isFull = false;
  f.place.afterPublish = () => {
    if (!f.place.up.has("/ready/search/index.json")) return;
    isFull = true;
    for (let id = 10; id < 40; id += 1) assert.ok(f.place.up.has(`/posts/${id}.html`), String(id));
  };
  await f.settle();
  assert.ok(isFull);
  for (let id = 10; id < 40; id += 1) assert.ok(await finds(f, id), String(id));
});

test("after a crash the search goes on from what was saved", async () => {
  const f = await smallForum();
  f.place.isDown = true;
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 20");
  await assert.rejects(f.look());
  f.place.isDown = false;
  f.place.bodies.clear();
  f.restart();
  await f.settle();
  assert.ok(!(await finds(f, 20)));
  for (const id of [10, 11, 12, 30]) assert.ok(await finds(f, id), String(id));
});

test("a thread whose page got lost is out of search until it's made again", async () => {
  const f = await smallForum();
  const page = f.place.up.get("/posts/20.html").body;
  // The place forgets one page and nobody has it any more.
  for (const [hash, body] of f.place.bodies) if (body === page) f.place.bodies.delete(hash);
  write(f, 40, ANN);
  let isGone = true;
  f.place.afterPublish = async () => { if (!f.place.up.has("/posts/20.html") && f.place.publishes > 3) isGone &&= !(await finds(f, 20)) || !f.place.up.has("/ready/search/index.json"); };
  await f.settle();
  assert.ok(await finds(f, 20));
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 20");
  await f.settle();
  assert.ok(!(await finds(f, 20)));
});

test("when the index can't be made, the pages go on without search", async () => {
  const f = await smallForum();
  f.breakSearch();
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 20");
  await f.look();
  assert.deepEqual(searchPaths(f), []);
  assert.ok(!f.place.everything().includes(word(20)));
  await f.settle();
  assert.ok(f.place.up.has("/posts/10.html"));
  assert.deepEqual(searchPaths(f), []);
  assert.match(f.problems.join(), /search/);
});

test("an index of too many files goes, so the pages keep their room", async () => {
  const f = await smallForum();
  f.breakSearch(async () => new Map(Array.from({ length: MOST_SEARCH_FILES + 1 }, (_, n) => [`ready/search/many${n}.bin`, new Uint8Array([1])])));
  write(f, 40, BOB);
  await f.settle();
  assert.deepEqual(searchPaths(f), []);
  assert.ok(f.place.up.has("/posts/40.html") && f.place.up.has("/posts/10.html"));
  assert.match(f.problems.join(), /too many files/);
});

test("the search page has a file with nobody's words in it, with the module off", async () => {
  const f = await smallForum();
  const html = f.place.text("/search.html");
  assert.match(html, /<meta name="ready-path" content="\/search">/);
  assert.match(html, /<meta name="ready-pages" content="1">/);
  assert.match(html, /<meta name="site-modules-off" content="[^"]*\bsearch\b/);
});

test("every address with a file has a route to the files Worker, live and on beta", async () => {
  const f = await smallForum();
  f.run("INSERT INTO forum_tags (id, slug, label, created_by, created_at) VALUES (1, 'tips', 'tips', ?, ?)", OWNER, NOW);
  await f.settle();
  const [live, beta] = readFileSync(new URL("../ready/wrangler.toml", import.meta.url), "utf8").split("[env.beta]")
    .map((config) => [...config.matchAll(/pattern = "[^/"]+([^"]+)"/g)].map(([, path]) => path));
  assert.deepEqual(beta, live);
  for (const path of f.place.up.keys()) {
    const address = path === "/index.html" ? "/" : path.replace(/\.html$/, "");
    assert.ok(live.some((route) => (route.endsWith("*") ? address.startsWith(route.slice(0, -1)) : route === address)), address);
  }
  // A question in the address doesn't lead around the files.
  assert.ok(live.includes("/search*"));
});
