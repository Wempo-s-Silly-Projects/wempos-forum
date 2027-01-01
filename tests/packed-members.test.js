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

// Members of a packed old forum who were never here yet: their profile, the
// link that lets them in, and their names staying theirs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readForum } from "../public/js/import-readers/pack-forum.js";
import { sendForum } from "../public/js/import-readers/upload-run.js";
import { KeyMap } from "../public/js/shared/packed-rows.js";
import { answer, call, count, importWorld, row, seedUser, session } from "./helpers/import.js";

const REQUEST = {
  source: "mybb", communityName: "old place", oldSiteUrl: "https://old.example.com", harmlessAddons: [], sampleMatches: true, fileBytes: 1,
  consent: { ownerOfForum: true, membersTold: true },
};
const START = 1_200_000_000;
const PASSWORD = "correct horse battery staple 42";

/** A forum of one topic, written by its first member, with an answer from the second. */
async function* batchesOf(people) {
  const post = (n, more) => ({
    sourceId: String(n), placeId: "1", authorId: String(n), createdAt: START + n, editedAt: null, images: [], reactions: [], topicId: "0", replyToId: null,
    sourceTopicId: "1", sourceTopicAliases: [], title: null, ...more,
  });
  yield {
    places: [{ sourceId: "1", name: "Chatter", kind: "forum" }], missing: [],
    members: people.map((person, index) => ({ sourceId: String(index), displayName: person, sourceUsername: `${person} the Great`, joinedAt: START, isBot: person.endsWith("bot"), anonymise: false })),
    posts: [post(0, { body: "hello" }), post(1, { body: "hi", replyToId: "0" })],
  };
}
const bringIn = async (io, people) => sendForum(await readForum(batchesOf(people)), REQUEST, io);

async function world(people = ["Ann", "ben", "annika", "annbot"]) {
  const made = await importWorld();
  await bringIn(made.io, people);
  const { env, owner } = made;
  const get = (path, as = {}) => call(env, path, { as });
  const makeLink = (member, as = owner) => call(env, "/api/admin/import/claim-link", { method: "POST", as, body: { jobId: member.jobId, sourceId: member.sourceId } });
  const search = async (q) => (await answer(await get(`/api/admin/import/members?q=${encodeURIComponent(q)}`, owner))).members;
  const first = Number(row(env, "SELECT first_member FROM packed_forums").first_member);
  return { ...made, get, makeLink, search, first };
}
const tokenOf = async (response) => (await answer(response)).link.split("#claim=")[1];
const claim = async (env, token, password = PASSWORD) =>
  call(env, "/api/auth/claim", { method: "POST", as: await session(env), body: { token, password } });
const login = async (env, username) => call(env, "/api/auth/login", { method: "POST", as: await session(env), body: { username, password: PASSWORD } });
const accounts = (env) => count(env, "SELECT COUNT(*) AS n FROM users");

// ---- the profile ---------------------------------------------------------------

test("a member who was never here has a profile like any imported account", async () => {
  const { env, get, first } = await world();
  const before = accounts(env);
  const asleep = await answer(await get("/api/users/ann"));
  assert.deepEqual([asleep.id, asleep.username, asleep.role, asleep.joinedAt, asleep.postsCount], [first, "Ann", "member", new Date(START * 1000).toISOString(), 1]);
  const { threads, postsCount } = await answer(await get(`/api/users/${first}/threads`));
  assert.deepEqual([threads.map(({ body }) => body), postsCount], [["hello"], 1]);
  assert.equal(accounts(env), before, "looking wakes nobody");
  assert.equal((await get("/api/users/Ann%20the%20Great")).status, 404, "an old login is not a name here");
  assert.equal((await get("/api/users/nobody_here")).status, 404);
  assert.equal((await get(`/api/users/${first + 50}/threads`)).status, 404);

  // Awake, the page has the same fields and says the same things.
  await call(env, "/api/users/ann/follow", { method: "POST", as: await session(env, seedUser(env, { username: "newcomer" })), body: {} });
  assert.equal(accounts(env), before + 2);
  const awake = await answer(await get("/api/users/ann"));
  // Only the count changes: from here on it's the posts that are awake.
  assert.deepEqual({ ...awake, postsCount: 1 }, asleep);
});

test("a closed account stays closed, and a banned member says so", async () => {
  const { env, owner, get, first } = await world();
  row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", first);
  assert.equal((await get("/api/users/ann")).status, 404);
  assert.equal((await get(`/api/users/${first}/threads`)).status, 404);
  const banned = await call(env, `/api/admin/users/${first + 1}/bans`, { method: "POST", as: owner, body: { reason: "spam" } });
  assert.ok(banned.ok, await banned.clone().text());
  assert.equal((await answer(await get("/api/users/ben"))).banned, true);
});

test("someone here with that name is who the page shows, and a new name frees no old one", async () => {
  const { env, get, first } = await world();
  row(env, "INSERT INTO users (id, username, username_key, password_salt, password_hash, role, created_at) VALUES (?, 'renamed', 'renamed', '!', '!', 'member', 1)", first);
  assert.equal((await get("/api/users/ann")).status, 404);
  const other = seedUser(env, { username: "Ann" });
  assert.equal((await answer(await get("/api/users/ann"))).id, other);
});

test("a forum for members only keeps old members from guests too", async () => {
  const { env, owner, get } = await world();
  const saved = await call(env, "/api/admin/settings", { method: "PUT", as: owner, body: { key: "login_required", value: true } });
  assert.equal(saved.status, 200);
  assert.equal((await get("/api/users/ann")).status, 403);
});

// ---- the link ------------------------------------------------------------------

test("the owner finds old members by how their name starts, no bots", async () => {
  const { search } = await world();
  assert.deepEqual((await search("ann")).map(({ username }) => username), ["Ann", "annika"]);
  assert.deepEqual((await search("ANN THE")).map(({ username }) => username), ["Ann"], "by the old login too");
  assert.deepEqual(await search("%"), []);
  assert.deepEqual(await search(""), []);
});

test("a link lets one old member in, once, and only its hash is stored", async () => {
  const { env, search, makeLink, first } = await world();
  const [ann] = await search("ann");
  const made = await makeLink(ann);
  assert.equal(made.status, 201);
  const token = await tokenOf(made);
  const stored = JSON.stringify(env.FORUM_DB.database.prepare("SELECT * FROM packed_claims").all());
  assert.ok(stored.includes(String(first)) && !stored.includes(token) && !stored.includes(token.split(".")[3]));
  const before = accounts(env);
  assert.equal((await claim(env, token, "short")).status, 400);
  assert.equal(accounts(env), before, "a password that isn't good wakes nobody");
  const done = await claim(env, token);
  assert.deepEqual([done.status, await done.json()], [200, { username: "Ann" }]);
  assert.equal((await login(env, "ann")).status, 200);
  assert.equal(Number(row(env, "SELECT id FROM users WHERE username_key = 'ann'").id), first);
  assert.equal((await claim(env, token, `${PASSWORD}x`)).status, 400, "one use");
  assert.equal((await makeLink(ann)).status, 404, "who signed in gets no new link");
  assert.deepEqual((await search("ann")).map(({ username }) => username), ["annika"]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_claims"), 0);
});

test("a newer link replaces the old one, and changed or expired ones fail", async (t) => {
  const { env, search, makeLink, first } = await world();
  const [ann] = await search("ann");
  const old = await tokenOf(await makeLink(ann));
  const token = await tokenOf(await makeLink(ann));
  const [job, , end, random] = token.split(".");
  const other = Buffer.from(String(first + 1)).toString("base64url");
  for (const bad of [old, [job, other, end, random].join("."), [job, token.split(".")[1], Number(end) + 999, random].join("."), `${token}x`]) {
    assert.equal((await claim(env, bad)).status, 400, bad);
  }
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 15 * 86_400_000 });
  assert.equal((await claim(env, token)).status, 400, "expired");
});

test("no link for bots, staff, closed accounts or strangers, and only from the owner", async () => {
  const { env, search, makeLink, first } = await world();
  const [ann] = await search("ann");
  const memberAt = (id) => ({ ...ann, sourceId: String(id) });
  for (const id of [first + 3, first + 99, 1, 0, "x", `${first}.0`, ` ${first}`]) assert.equal((await makeLink(memberAt(id))).status, 404, String(id));
  for (const role of ["member", "moderator"]) {
    assert.equal((await makeLink(ann, await session(env, seedUser(env, { username: `x_${role}`, role })))).status, 403, role);
  }
  const forAnn = await tokenOf(await makeLink(ann));
  const forBen = await tokenOf(await makeLink(memberAt(first + 1)));
  row(env, "INSERT INTO users (id, username, username_key, password_salt, password_hash, role, created_at) VALUES (?, 'Ann', 'ann', '!', '!', 'moderator', 1)", first);
  row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", first + 1);
  for (const token of [forAnn, forBen]) assert.equal((await claim(env, token)).status, 400);
  for (const id of [first, first + 1]) assert.equal((await makeLink(memberAt(id))).status, 404);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM users WHERE id = ?", first + 1), 0);
});

test("an old member somebody already woke can still be let in", async () => {
  const { env, search, makeLink, first } = await world();
  seedUser(env, { username: "ann" });
  await call(env, `/api/users/${first}/block`, { method: "POST", as: await session(env, seedUser(env, { username: "newcomer" })), body: {} });
  const [ann] = await search("ann");
  assert.equal(ann.username, `Ann_${first}`);
  assert.deepEqual(await (await claim(env, await tokenOf(await makeLink(ann)))).json(), { username: `Ann_${first}` });
});

// ---- names ---------------------------------------------------------------------

const askNames = (io, names) => io.json("/api/admin/import/packed/names", { names });

test("two old forums don't give one name to two people", async () => {
  const { env, io, get, search } = await world();
  assert.deepEqual(await askNames(io, ["ANN", "zed", "ben", "owner"]), { refused: ["ANN", "ben", "owner"] });
  await bringIn(io, ["ann", "zed"]);
  assert.equal((await answer(await get("/api/users/ann"))).username, "Ann");
  assert.equal((await answer(await get("/api/users/ann_old"))).postsCount, 1);
  assert.deepEqual((await search("ann")).map(({ username }) => username).sort(), ["Ann", "ann_old", "annika"]);
  row(env, "UPDATE packed_forums SET status = 'removing'");
  assert.deepEqual(await askNames(io, ["ann"]), { refused: [] });
});

test("names of a big old forum are looked up a few rows at a time", async () => {
  const { env, io } = await world();
  const nameOf = (n) => `m${String(n).padStart(6, "0")}`;
  const map = new KeyMap();
  for (let n = 0; n < 100_000; n += 1) map.add(`@${nameOf(n)}`, n + 1000);
  const { id } = row(env, "SELECT id FROM packed_forums");
  let rows = 0;
  for await (const { firstKey, bytes } of map.rows()) {
    row(env, "INSERT INTO packed_names (forum_id, first_key, data) VALUES (?, ?, unhex(?))", id, firstKey, Buffer.from(bytes).toString("hex"));
    rows += 1;
  }
  // Every other one of these is taken, all over the alphabet.
  const names = Array.from({ length: 2000 }, (_, n) => (n % 2 ? `${nameOf(n * 50)}x` : nameOf(n * 50)));
  const refused = [];
  let calls = 0;
  for (let left = names; left.length; calls += 1) {
    const said = await askNames(io, left);
    refused.push(...said.refused);
    left = said.unchecked ?? [];
  }
  assert.deepEqual(refused.sort(), names.filter((_, n) => n % 2 === 0));
  assert.ok(calls >= rows / 8 && calls <= rows / 8 + 1, `${calls} calls for ${rows} rows`);
});
