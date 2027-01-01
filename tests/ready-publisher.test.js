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
// The ready-made files against the forum they're made from: what's hidden,
// banned, deleted or unlisted is gone after one look, whatever else happens.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prunePageChanges } from "../api/ready/source.js";
import { ANN, BOB, NOW, OWNER } from "./helpers/forum.js";
import { readyForum } from "./helpers/ready.js";

const canary = (id) => `canary${id}x`;
const write = (f, id, author, more = {}) => f.post(id, author, { body: `${canary(id)} says something`, ...more });
const isUp = (f, id) => f.place.everything().includes(canary(id));
const ban = (f, id) => f.run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)", id, OWNER, NOW);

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

test("every public page gets a file, and a new post shows up", async () => {
  const f = await smallForum();
  assert.deepEqual(f.problems, []);
  for (const path of ["/index.html", "/posts/10.html", "/ready/more/10.json", "/posts/20.html", "/c/help.html", "/users/Ann.html", "/feed.xml", "/sitemap.xml", "/robots.txt", "/llms.txt", "/rules.html"]) assert.ok(f.place.up.has(path), path);
  for (const id of [10, 11, 12, 20, 30]) assert.ok(isUp(f, id), String(id));
  write(f, 40, BOB, { board: "help" });
  await f.settle();
  for (const path of ["/index.html", "/c/help.html", "/posts/40.html"]) assert.ok(f.place.text(path).includes(canary(40)), path);
  const { publishes } = f.place;
  await f.settle();
  assert.equal(f.place.publishes, publishes, "nothing new, nothing published");
});

const REMOVALS = {
  "a hidden post": [(f) => f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 10"), [10, 11, 12], [20, 30]],
  "a hidden reply": [(f) => f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 11"), [11, 12], [10, 20, 30]],
  "a deleted reply's reply": [(f) => f.run("DELETE FROM posts WHERE id = 12"), [12], [10, 11, 20, 30]],
  "a banned member": [(f) => ban(f, BOB), [11, 12, 20], [10, 30]],
  "an edited post": [(f) => f.run("UPDATE posts SET body = 'clean now' WHERE id = 30"), [30], [10, 11, 12, 20]],
  "a deleted member": [(f) => f.run("DELETE FROM users WHERE id = ?", BOB), [11, 12, 20], [10, 30]],
  "a closed forum": [(f) => f.setting("setting.login_required", "true"), [10, 11, 12, 20, 30], []],
  "maintenance": [(f) => f.setting("maintenance_mode", "1"), [10, 11, 12, 20, 30], []],
};
for (const [what, [change, gone, stay]] of Object.entries(REMOVALS)) {
  test(`${what} is gone in the first publish after it`, async () => {
    const f = await smallForum();
    let first = null;
    f.place.afterPublish = () => { first ??= f.place.everything(); };
    change(f);
    await f.look();
    for (const id of gone) assert.ok(!first.includes(canary(id)), `${id} is still up`);
    await f.settle();
    for (const id of gone) assert.ok(!isUp(f, id), `${id} came back`);
    for (const id of stay) assert.ok(isUp(f, id), `${id} didn't come back`);
    assert.deepEqual(f.problems, []);
  });
}

test("an unlisted post leaves every list but keeps its own page", async () => {
  const f = await smallForum();
  f.switchOn("unlist");
  await f.settle();
  assert.equal((await f.admin("admin/threads/30/unlist", "PUT", {})).status, 200);
  await f.settle();
  for (const path of f.place.up.keys()) assert.equal(f.place.text(path).includes(canary(30)), path === "/posts/30.html", path);
});

test("a post hidden while its page is being made never goes up", async () => {
  const f = await smallForum();
  write(f, 50, BOB);
  f.clock.now += 60_000;
  const { page } = f.make;
  f.make.page = async (address) => {
    const made = await page(address);
    if (address === "/posts/50") f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 50");
    return made;
  };
  let seen = false;
  f.place.afterPublish = () => { seen ||= isUp(f, 50); };
  await f.settle();
  assert.equal(seen, false);
});

test("a place that's down, a crash, and a lost file never leave something up", async () => {
  const f = await smallForum();
  f.place.isDown = true;
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 30");
  await assert.rejects(f.look());
  f.restart();
  await assert.rejects(f.look());
  f.place.isDown = false;
  await f.look();
  assert.ok(!isUp(f, 30));
  // It went up, and then the publisher stopped before it could write that down.
  write(f, 60, BOB);
  f.clock.now += 60_000;
  f.place.afterPublish = () => { throw new Error("stopped"); };
  await assert.rejects(f.look());
  assert.ok(isUp(f, 60));
  f.place.afterPublish = null;
  f.restart();
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 60");
  await f.look();
  assert.ok(!isUp(f, 60));
  f.place.bodies.clear();
  write(f, 70, BOB);
  await f.settle();
  for (const id of [10, 20, 70]) assert.ok(isUp(f, id), String(id));
});

test("a feed goes with whoever is banned, however their name is written", async () => {
  const f = await smallForum();
  for (const [index, name] of ["a&b", "<Ann>", "o'neil \"x\"", "ΑΣ", "two words"].entries()) {
    const id = 70 + index;
    f.run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (?, ?, ?, 's', 'h', ?)", id, name, name.toLowerCase(), NOW);
    write(f, 700 + index, id);
    await f.settle();
    assert.ok(f.place.text("/feed.xml").includes(canary(700 + index)), name);
    ban(f, id);
    await f.look();
    assert.ok(!isUp(f, 700 + index), name);
  }
});

test("every member in a very long thread can take its files away", async () => {
  const f = await smallForum();
  const members = Array.from({ length: 40 }, (_, index) => 70 + index);
  for (const id of members) f.run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (?, ?, ?, 's', 'h', ?)", id, `m${id}`, `m${id}`, NOW);
  for (let id = 1000; id < 1160; id += 1) write(f, id, members[(id - 1000) >> 2], { parent: 30 });
  await f.settle();
  for (const member of members) {
    const id = 1000 + (member - 70) * 4;
    assert.ok(isUp(f, id), String(id));
    ban(f, member);
    await f.look();
    assert.ok(!isUp(f, id), String(id));
    await f.settle();
  }
});

test("a page that couldn't be made is tried again later", async () => {
  const f = await smallForum();
  const { page } = f.make;
  f.make.page = (address) => (address === "/posts/40" ? Promise.reject(new Error("D1 is down")) : page(address));
  write(f, 40, ANN);
  let { again } = await f.look();
  while (again !== null && again < 100_000) {
    f.clock.now += again;
    ({ again } = await f.look());
  }
  assert.ok(!f.place.up.has("/posts/40.html") && again > 0);
  f.make.page = page;
  f.clock.now += again;
  await f.settle();
  assert.ok(f.place.up.has("/posts/40.html"));
});

test("a change the log doesn't explain takes everything away", async () => {
  const f = await smallForum();
  f.run("UPDATE guest_cache_gen SET gen = gen + 1");
  const { removed } = await f.look();
  assert.ok(removed > 10);
  assert.equal(f.place.up.size, 0);
  f.stamp.value = "2";
  await f.settle();
  assert.ok(isUp(f, 10));
});

test("emptying the log forgets names after a day, and a publisher that missed something starts from nothing", async () => {
  const f = await smallForum();
  const age = () => f.run("UPDATE page_changes SET at = at - 100000");
  const about = (id) => f.run("UPDATE users SET bio = 'new' WHERE id = ?", id);
  about(ANN);
  await f.settle();
  age();
  await prunePageChanges(f.env);
  assert.deepEqual(f.run("SELECT ref, word FROM page_changes").map(({ ref, word }) => [ref, word]), [[null, null]]);
  assert.equal((await f.look()).removed, 0, "nothing missed, nothing taken away");

  // Two changes, and the first is thrown away before the publisher saw it.
  about(ANN);
  age();
  about(BOB);
  await prunePageChanges(f.env);
  await f.look();
  assert.equal(f.place.up.size, 0);
});

test("pictures: up with their page, gone when shut out by hash, member or post", async () => {
  const f = await readyForum();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  for (const [id, post] of [["aaaaaaaa-1111-4111-8111-111111111111", 10], ["bbbbbbbb-1111-4111-8111-111111111111", 20]]) {
    write(f, post, ANN);
    f.run("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, 1, 'image/png', 'v1', 'approved', ?)", id, post, ANN, "h" + post);
    f.run("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)", id, png);
  }
  await f.settle();
  assert.deepEqual(f.problems, []);
  const [first, second] = ["/api/attachments/aaaaaaaa-1111-4111-8111-111111111111", "/api/attachments/bbbbbbbb-1111-4111-8111-111111111111"];
  assert.equal(f.place.up.get(first)?.type, "image/png");
  assert.ok(f.place.up.has(second));
  f.run("INSERT INTO revoked_attachment_hashes (hash, revoked_at) VALUES ('h10', 1)");
  await f.look();
  assert.ok(!f.place.up.has(first) && f.place.up.has(second));
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 20");
  await f.settle();
  assert.ok(!f.place.up.has(second));
});

test("random days: no file ever says more than a guest can read", async () => {
  let seed = Number(process.env.READY_SEED ?? 7);
  const random = (most) => { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; return (seed >>> 8) % most; };
  const f = await readyForum();
  f.switchOn("unlist");
  const members = [2, 3, 4, 6];
  const ids = [];
  let next = 1000;
  const add = () => {
    next += 1;
    const above = random(3) ? ids[random(ids.length || 1)] : null;
    const parent = above && f.run("SELECT id, (SELECT parent_id FROM posts p WHERE p.id = posts.parent_id) AS deep FROM posts WHERE id = ?", above)[0];
    write(f, next, members[random(4)], { board: ["general", "help"][random(2)], ...(parent && parent.deep === null ? { parent: above } : {}) });
    ids.push(next);
  };
  const some = () => ids[random(ids.length)];
  const actions = [
    add, add, add,
    () => f.run("UPDATE posts SET visibility = CASE visibility WHEN 'hidden' THEN 'public' ELSE 'hidden' END WHERE id = ?", some()),
    () => f.run("DELETE FROM posts WHERE id = ?", some()),
    () => ban(f, members[random(4)]),
    () => f.run("DELETE FROM bans WHERE user_id <> 5"),
    () => f.admin(`admin/threads/${some()}/unlist`, random(2) ? "PUT" : "DELETE", {}),
    () => f.run("UPDATE posts SET staged_at = CASE WHEN staged_at IS NULL THEN 1 END WHERE id = ?", some()),
    () => f.run("INSERT OR REPLACE INTO kid_accounts (user_id, parent_email, status, dms_allowed, created_at, updated_at) VALUES (?, 'x@x.test', 'live', 0, 1, 1)", members[random(4)]),
    () => f.run("DELETE FROM kid_accounts"),
  ];
  for (let index = 0; index < 12; index += 1) add();
  for (let step = 0; step < Number(process.env.READY_STEPS ?? 5); step += 1) {
    for (let count = random(3); count >= 0; count -= 1) await actions[random(actions.length)]();
    f.clock.now += random(2) * 40_000;
    await f.look();
    // Whatever is up now has to be what the forum itself would say.
    for (const [path, { page }] of [...f.place.up.keys()].filter((path) => path.endsWith(".html") || path.endsWith(".xml")).map((path) => [path, { page: path.replace(/(?:\/index)?\.html$/, "") || "/" }])) {
      const readable = JSON.stringify((await f.make.page(page))?.files.map(({ body }) => body) ?? "");
      const up = f.place.text(path) + (f.place.text(path.replace("/posts/", "/ready/more/").replace(".html", ".json")) ?? "");
      for (const [word] of up.matchAll(/canary\d+x/g)) assert.ok(readable.includes(word), `step ${step}: ${path} still says ${word}`);
    }
  }
  await f.settle();
  assert.ok(f.place.up.size > 15);
  assert.deepEqual(f.problems, []);
});

test("a member with a low number doesn't take everyone's pages along", async () => {
  const f = await smallForum();
  write(f, 40, BOB, { board: "help" });
  f.run("INSERT INTO posts (id, author_id, board, body, created_at) VALUES (?, ?, 'general', 'member number, thread number', ?)", ANN, BOB, NOW);
  await f.settle();
  assert.ok(f.place.up.has(`/posts/${ANN}.html`));
  let first = null;
  f.place.afterPublish = () => { first ??= new Set(f.place.up.keys()); };
  ban(f, ANN);
  await f.look();
  for (const path of ["/posts/20.html", "/posts/40.html", `/posts/${ANN}.html`, "/rules.html"]) assert.ok(first.has(path), path);
  for (const path of ["/posts/10.html", "/posts/30.html", "/users/Ann.html"]) assert.ok(!first.has(path), path);
});

test("the sitemap is made again once an hour for new posts, and right away for a removal", async () => {
  const f = await smallForum();
  const made = [];
  const { page } = f.make;
  f.make.page = (address) => { made.push(address); return page(address); };
  const map = () => f.place.text("/sitemap.xml");
  write(f, 40, BOB);
  await f.look();
  f.clock.now += 60_000;
  const { again } = await f.look();
  assert.ok(made.includes("/posts/40") && !made.includes("/sitemap.xml"));
  assert.ok(!map().includes("/posts/40<") && again > 30 * 60_000 && again <= 3_600_000, String(again));
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 30");
  let first = null;
  f.place.afterPublish = () => { first ??= f.place.up.has("/sitemap.xml") ? map() : ""; };
  await f.look();
  assert.ok(!first.includes("/posts/30<"));
  f.clock.now += 60_000;
  await f.look();
  assert.ok(map().includes("/posts/40<") && !map().includes("/posts/30<"));
  write(f, 50, BOB);
  await f.settle();
  assert.ok(map().includes("/posts/50<"));
});
