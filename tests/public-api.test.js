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

// API keys that read, post and react (api/core/key-access.js), and the document
// that says what they get back (api/public-api/operations.js, /openapi.json).
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { sha256Hex } from "../api/core/crypto.js";
import { KEY_SCOPES, KID_SCOPES } from "../api/core/key-access.js";
import {
  ALL_KEYS_REQUESTS_PER_DAY, FLUSH_EVERY, FLUSH_EVERY_MS, MEMBER_REQUESTS_PER_DAY, countKeyRequest, pruneKeyUsage, resetKeyUsage,
} from "../api/core/key-usage.js";
import { OPERATIONS, OWN_TEXT, operationFor } from "../api/public-api/operations.js";
import { ANN, BANNED, BLOCKED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

afterEach(resetKeyUsage);

const DAY_MS = 86_400_000;
const tokenOf = (letter) => "wk_" + letter.repeat(43);

/** The small forum with both modules on, and `keyFor(userId, ...scopes)`. */
async function keyForum({ memberApi = true } = {}) {
  resetKeyUsage();
  const small = await forum();
  small.switchOn("user-api-keys");
  if (memberApi) small.switchOn("member-api");
  let made = 0;
  const tokenFor = async (userId, ...scopes) => {
    const token = tokenOf(String.fromCharCode(97 + made));
    made += 1;
    small.run("INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (?, 'k', ?, 'wk_', ?, ?)",
      userId, await sha256Hex(token), scopes.join(","), NOW);
    return token;
  };
  const keyFor = async (userId, ...scopes) => small.withKey(await tokenFor(userId, ...scopes));
  return { ...small, tokenFor, keyFor };
}

test("a key posts, replies, reacts and saves as its member", async () => {
  const { run, post, keyFor } = await keyForum();
  post(1, BOB);
  const ann = await keyFor(ANN, ...KEY_SCOPES);
  const made = await ann("posts", "POST", { body: "from a script" }, { "Idempotency-Key": "a-key-for-once-1" });
  assert.equal(made.status, 201);
  assert.deepEqual(run("SELECT author_id, parent_id, body FROM posts WHERE id = ?", made.body.id), [{ author_id: ANN, parent_id: null, body: "from a script" }]);
  assert.deepEqual((await ann("posts", "POST", { body: "from a script" }, { "Idempotency-Key": "a-key-for-once-1" })).body, { id: made.body.id });
  const reply = await ann("posts/1/replies", "POST", { body: "hi bob" });
  assert.equal(reply.status, 201);
  assert.equal((await ann("posts/1/reaction", "PUT", { value: "like" })).status, 200);
  assert.equal((await ann("posts/1/bookmark", "PUT")).status, 200);
  assert.equal((await ann(`posts/${reply.body.id}`, "PATCH", { body: "hi bob!" })).status, 200);
  assert.equal((await ann(`posts/${reply.body.id}`, "DELETE")).status, 200);
  assert.deepEqual((await ann("me/bookmarks")).body.bookmarks.map(({ id }) => id), [1]);
  assert.equal((await ann("me/notifications")).status, 200);
});

test("every scope opens its own addresses and no others", async () => {
  const { keyFor, post } = await keyForum();
  post(1, BOB);
  post(2, ANN);
  post(3, ANN, { parent: 1 });
  const scopeOf = ({ key }) => key ?? "nothing";
  for (const scope of KEY_SCOPES) {
    const ann = await keyFor(ANN, scope);
    for (const operation of OPERATIONS) {
      if (scopeOf(operation) === OWN_TEXT) continue;
      const path = operation.path.replace("/api/", "").replace("{id}", "1").replace(/\{[^}]+\}/, "x");
      resetKeyUsage();
      const { status, body } = await ann(path, operation.method, operation.body ? {} : undefined);
      const wasLetIn = !["key_scope_missing", "key_not_allowed"].includes(body.code);
      assert.equal(wasLetIn, operation.key === scope, `${scope}: ${operation.method} ${operation.path} -> ${status} ${body.error}`);
    }
  }
});

test("editing and deleting goes by what it is, and never says whose it is", async () => {
  const { keyFor, post, run } = await keyForum();
  post(1, ANN);
  post(2, ANN, { parent: 1 });
  post(3, BOB, { parent: 1 });
  const [poster, replier, reader] = [await keyFor(ANN, "post"), await keyFor(ANN, "reply"), await keyFor(ANN, "read")];
  const codeOf = async (ask, id) => (await ask(`posts/${id}`, "DELETE")).body.code;
  assert.equal(await codeOf(poster, 2), "key_scope_missing", "a reply needs reply");
  assert.equal(await codeOf(replier, 1), "key_scope_missing", "a post needs post");
  assert.equal(await codeOf(replier, 3), "key_scope_missing", "somebody else's");
  assert.equal(await codeOf(replier, 99), "key_scope_missing", "and one that isn't there: the same answer");
  assert.equal(await codeOf(reader, 1), "key_scope_missing");
  const [theirs, missing] = [await poster("posts/3", "DELETE"), await poster("posts/99", "DELETE")];
  assert.ok(theirs.status >= 400 && missing.status >= 400);
  assert.equal(run("SELECT COUNT(*) AS n FROM posts")[0].n, 3);
  assert.equal((await replier("posts/2", "DELETE")).status, 200);
  assert.equal((await poster("posts/1", "DELETE")).status, 200);
});

test("the owner's key is a plain member's: no hidden posts, no desk", async () => {
  const { keyFor, post, owner } = await keyForum();
  post(1, ANN, { visibility: "hidden" });
  post(2, ANN);
  const key = await keyFor(OWNER, ...KEY_SCOPES);
  assert.equal((await owner("posts/1")).status, 200);
  assert.equal((await key("posts/1")).status, 404);
  assert.deepEqual((await key("posts")).body.posts.map(({ id }) => id), [2]);
  assert.ok((await key("posts/2", "DELETE")).status >= 400, "staff delete anybody's post, their key doesn't");
  assert.equal((await key("key/whoami")).body.role, "owner");
  for (const path of ["admin/overview", "admin/members", "me/export", "session", "api-keys", "me/sessions"]) {
    assert.equal((await key(path)).body.code, "key_not_allowed", path);
  }
  assert.equal((await key("api-keys", "POST", { name: "more", scopes: ["post"] })).body.code, "key_not_allowed", "a key makes no keys");
});

test("a key doesn't edit somebody else's wiki, its member in the browser does", async () => {
  const { keyFor, post, admin, ann, switchOn, run } = await keyForum();
  switchOn("wiki-posts");
  post(1, BOB);
  assert.equal((await admin("wiki-posts?post=1", "PUT")).status, 200);
  assert.equal((await (await keyFor(ANN, "post"))("posts/1", "PATCH", { body: "from a key" })).status, 403);
  assert.equal(run("SELECT body FROM posts WHERE id = 1")[0].body, "post 1");
  assert.equal((await ann("posts/1", "PATCH", { body: "by hand" })).status, 200);
});

test("refusals are in the document, also as problem details, and \"slow down\" says for how long", async () => {
  const { keyFor, post, run, ann, switchOn } = await keyForum();
  run("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at) VALUES ('web-vitals', 0, 1)");
  switchOn("member-api");
  post(1, BOB);
  post(2, BOB, { parent: 1 });
  const key = await keyFor(ANN, ...KEY_SCOPES);
  // The helper holds each of these against the document.
  assert.equal((await key("posts/1/bookmark", "DELETE", undefined, { "Content-Type": "multipart/form-data; boundary=x" })).status, 415);
  for (const [method, mark] of [["PUT", "mute"], ["DELETE", "mute"], ["POST", "subscribe"], ["DELETE", "subscribe"]]) {
    assert.equal((await key(`posts/2/${mark}`, method)).status, 400, mark);
  }
  assert.equal((await ann("vitals", "POST", { route: "x", metrics: {} })).status, 404);
  const problem = await key("posts/99", "GET", undefined, { Accept: "application/problem+json" });
  assert.deepEqual([problem.status, problem.body.status, problem.body.retryable], [404, 404, false]);
  run("INSERT INTO thread_slowmode (post_id, seconds, set_by, set_at) VALUES (1, 300, ?, ?)", OWNER, NOW);
  assert.equal((await key("posts/1/replies", "POST", { body: "one" })).status, 201);
  const slow = await key("posts/1/replies", "POST", { body: "two" });
  assert.deepEqual([slow.status, slow.body.code, slow.headers.get("Retry-After")], [429, "slow_mode", "300"]);
});

test("a key that's written wrong is a wrong key, not a guest", async () => {
  const { ann } = await keyForum();
  for (const wrong of ["Bearer\twk_abc", 'Bearer "wk_abc"', "Basic wk_abc", "wk_abc"]) {
    assert.equal((await ann("posts", "GET", undefined, { Authorization: wrong })).body.code, "bad_key", wrong);
  }
});

test("a key reads what its member reads, not what a guest or somebody else does", async () => {
  const { keyFor, post, run } = await keyForum();
  post(1, BLOCKED);
  post(2, BOB);
  post(3, ANN, { visibility: "hidden" });
  const [ann, bob] = [await keyFor(ANN, "read"), await keyFor(BOB, "read")];
  const seen = async (ask) => (await ask("posts")).body.posts.map(({ id }) => id).sort();
  assert.deepEqual(await seen(bob), [1, 2]);
  assert.ok(!(await seen(ann)).includes(1), "a block counts for keys");
  assert.equal((await bob("posts/3")).status, 404);
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", BOB, BLOCKED, NOW);
  assert.deepEqual(await seen(bob), [2]);
});

test("a cookie next to a key counts for nothing, and a wrong key doesn't fall back to it", async () => {
  const { as, tokenFor, post, run } = await keyForum();
  post(1, BOB);
  const token = await tokenFor(BOB, "reply");
  const ownerInBrowser = await as(OWNER);
  const sent = await ownerInBrowser("posts/1/replies", "POST", { body: "who am i" }, { Authorization: `Bearer ${token}` });
  assert.deepEqual(run("SELECT author_id FROM posts WHERE id = ?", sent.body.id), [{ author_id: BOB }]);
  for (const wrong of [tokenOf("z"), "wk_short", token + "x"]) {
    const refused = await ownerInBrowser("posts/1/replies", "POST", { body: "again" }, { Authorization: `Bearer ${wrong}` });
    assert.deepEqual([refused.status, refused.body.code], [401, "bad_key"], wrong);
  }
});

test("banned, waiting and paused members' keys stop at once", async () => {
  const { keyFor, run, switchOn, post } = await keyForum();
  post(1, BOB);
  const [banned, ann] = [await keyFor(BANNED, "read"), await keyFor(ANN, "read", "whoami")];
  assert.equal((await banned("posts")).status, 403);
  assert.equal((await ann("posts")).status, 200);
  run("INSERT INTO user_approvals (user_id, status, created_at) VALUES (?, 'pending', ?)", ANN, NOW);
  assert.equal((await ann("posts")).status, 200, "the module is off");
  switchOn("must-approve-users");
  assert.equal((await ann("posts")).status, 403);
  assert.equal((await ann("key/whoami")).status, 403);
});

test("a kid account's key can only do what keys did before", async () => {
  const { keyFor, run, ann } = await keyForum();
  run("INSERT INTO kid_accounts (user_id, parent_email, status, created_at, updated_at) VALUES (?, 'x', 'live', ?, ?)", ANN, NOW, NOW);
  const key = await keyFor(ANN, ...KEY_SCOPES);
  assert.equal((await key("key/whoami")).status, 200);
  assert.equal((await key("posts")).body.code, "key_not_allowed");
  assert.equal((await key("posts", "POST", { body: "hi" })).body.code, "key_not_allowed");
  assert.deepEqual((await ann("api-keys")).body.scopes, KID_SCOPES);
  assert.equal((await ann("api-keys", "POST", { name: "k", scopes: ["post"] })).status, 400);
});

test("with member-api off, keys are what they were", async () => {
  const { keyFor, ann, run, post } = await keyForum({ memberApi: false });
  post(1, BOB);
  run("DROP TABLE api_key_usage");
  const key = await keyFor(ANN, "whoami", "read", "post");
  assert.equal((await key("key/whoami")).status, 200);
  assert.equal((await key("posts")).body.code, "key_not_allowed");
  const list = (await ann("api-keys")).body;
  assert.deepEqual([list.scopes, list.requestsPerDay, list.keys[0].requestsToday], [KID_SCOPES, undefined, undefined]);
});

test("the settings page shows today's requests", async () => {
  const { keyFor, ann } = await keyForum();
  const key = await keyFor(ANN, "read");
  await key("posts");
  const list = (await ann("api-keys")).body;
  assert.deepEqual([list.keys[0].requestsToday, list.requestsPerDay, list.scopes], [1, MEMBER_REQUESTS_PER_DAY, KEY_SCOPES]);
});

test("keys send JSON, never a file", async () => {
  const { keyFor } = await keyForum();
  const key = await keyFor(ANN, "post");
  const form = new FormData();
  form.set("body", "hi");
  assert.equal((await key("posts", "POST", form)).body.code, "key_json_only");
});

test("a day has a limit per member and one for all keys; a new key doesn't start over", async () => {
  const { keyFor, run } = await keyForum();
  const day = new Date().toISOString().slice(0, 10);
  const spent = (user, requests) => {
    resetKeyUsage();
    run("INSERT OR REPLACE INTO api_key_usage (day, user_id, key_id, requests) VALUES (?, ?, 77, ?)", day, user, requests);
  };
  spent(ANN, MEMBER_REQUESTS_PER_DAY);
  const [ann, bob] = [await keyFor(ANN, "read"), await keyFor(BOB, "read")];
  const refused = await ann("posts");
  assert.deepEqual([refused.status, refused.body.code], [429, "key_day_limit"]);
  assert.ok(Number(refused.headers.get("Retry-After")) > 0);
  assert.equal((await bob("posts")).status, 200);
  spent(OWNER, ALL_KEYS_REQUESTS_PER_DAY);
  assert.equal((await bob("posts")).body.code, "key_day_limit");
});

test("the count is right over many requests, a new day and a database that fails once", async () => {
  const { env, run } = await keyForum();
  const start = Date.UTC(2026, 5, 1, 12);
  for (let i = 0; i < FLUSH_EVERY * 2; i += 1) assert.equal(await countKeyRequest(env, ANN, 1, start + i), 0);
  const total = () => run("SELECT SUM(requests) AS n FROM api_key_usage")[0].n;
  assert.ok(total() >= FLUSH_EVERY && total() <= FLUSH_EVERY * 2);
  const { batch } = env.FORUM_DB;
  env.FORUM_DB.batch = () => Promise.reject(new Error("busy"));
  await assert.rejects(countKeyRequest(env, ANN, 1, start + FLUSH_EVERY_MS * 2), /busy/);
  env.FORUM_DB.batch = batch;
  assert.equal(await countKeyRequest(env, ANN, 1, start + FLUSH_EVERY_MS * 2 + 1), 0);
  assert.equal(total(), FLUSH_EVERY * 2 + 2, "nothing got lost");
  assert.equal(await countKeyRequest(env, ANN, 1, start + DAY_MS), 0);
  assert.equal(run("SELECT COUNT(DISTINCT day) AS n FROM api_key_usage")[0].n, 2);
  await pruneKeyUsage(env, start + 60 * DAY_MS);
  assert.equal(total(), null);
});

test("operations: one name each, and an address finds its own", () => {
  assert.equal(new Set(OPERATIONS.map(({ name }) => name)).size, OPERATIONS.length);
  for (const { method, path, name } of OPERATIONS) {
    assert.equal(operationFor(method, path.replaceAll("{id}", "7").replace(/\{file\*?\}/, "a.b").replace(/\{[^}]+\}/g, "word")).name, name);
  }
  assert.equal(operationFor("GET", "/api/posts/1/nothing"), null);
  assert.equal(operationFor("GET", "/api/admin/overview"), null);
});
