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

// The forum on the fediverse (api/fediverse/), through the whole Worker. The
// outside is one made-up server with a real key: `fetch` answers for it and
// keeps every message the forum sends out.
import assert from "node:assert/strict";
import { createHash, createSign, createVerify, generateKeyPairSync, randomBytes } from "node:crypto";
import { test } from "node:test";
import worker from "../worker.js";
import { runScheduledJobs } from "../api/scheduled.js";
import { parseSignatureHeader, siteOf } from "../api/fediverse/core.js";
import { SWEEP_REQUESTS, pruneFediverse, sweepFediverse } from "../api/fediverse/outbox.js";
import { ADMIN, ANN, BANNED, BOB, NOW, forum } from "./helpers/forum.js";

const ORIGIN = "https://forum.test";
const REMOTE = "https://lemmy.example";
const ACTOR = REMOTE + "/u/alice";
const INBOX = REMOTE + "/inbox";
const PUBLIC = "https://www.w3.org/ns/activitystreams#Public";
const BOARD = ORIGIN + "/ap/c/general";
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicKeyPem = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
const PASSWORD_PEPPER = randomBytes(32).toString("base64");
const ctx = { waitUntil() {} };

const alice = {
  id: ACTOR, type: "Person", preferredUsername: "alice", name: "Alice", inbox: INBOX, endpoints: { sharedInbox: INBOX },
  publicKey: { id: ACTOR + "#main-key", owner: ACTOR, publicKeyPem },
};

async function lab(t, { on = true } = {}) {
  const l = await forum();
  const ASSETS = { fetch: async () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } }) };
  Object.assign(l.env, { SITE_ORIGIN: ORIGIN, PASSWORD_PEPPER, ASSETS });
  l.sent = [];
  l.asked = [];
  l.pages = {};
  l.plain = [];
  l.answer = 202;
  l.address = "93.184.216.34";
  t.mock.method(globalThis, "fetch", async (address, init = {}) => {
    const url = String(address);
    if (url.startsWith("https://cloudflare-dns.com/")) return Response.json({ Status: 0, Answer: [{ type: 1, data: l.address }] });
    assert.equal(init.redirect, "manual", "an outside redirect is never followed");
    if (init.method === "POST") {
      l.sent.push({ url, body: JSON.parse(init.body) });
      return new Response(null, { status: l.answer });
    }
    l.asked.push(url);
    const found = { [ACTOR]: alice, ...l.pages }[url];
    return found ? Response.json(found, { headers: { "Content-Type": l.plain.includes(url) ? "application/json" : "application/activity+json; charset=utf-8" } }) : new Response("nope", { status: 404 });
  });
  l.row = (sql, ...binds) => l.run(sql, ...binds)[0];
  l.saidYes = (...ids) => ids.forEach((id) => l.run("INSERT INTO fedi_member_prefs (user_id, opt_out, updated_at) VALUES (?, 0, 1)", id));
  l.saidYes(ANN, BOB, BANNED);
  if (on) l.switchOn("fediverse");
  return l;
}

// A signed inbox message, the way Mastodon and Lemmy send one.
function signedPost(path, activity, { host = new URL(ORIGIN).host, signer = ACTOR } = {}) {
  const body = JSON.stringify(activity);
  const date = new Date().toUTCString();
  const digest = "SHA-256=" + createHash("sha256").update(body).digest("base64");
  const type = "application/activity+json";
  const lines = [`(request-target): post ${path}`, `host: ${host}`, `date: ${date}`, `digest: ${digest}`, `content-type: ${type}`];
  const signature = createSign("RSA-SHA256").update(lines.join("\n")).sign(keys.privateKey, "base64");
  return new Request(ORIGIN + path, {
    method: "POST", body,
    headers: {
      Host: host, Date: date, Digest: digest, "Content-Type": type,
      Signature: `keyId="${signer}#main-key",algorithm="rsa-sha256",headers="(request-target) host date digest content-type",signature="${signature}"`,
    },
  });
}
let serial = 0;
const inbox = async (l, activity, path = "/ap/inbox", how = {}) =>
  worker.fetch(signedPost(path, { id: `${REMOTE}/a/${serial += 1}`, actor: ACTOR, ...activity }, how), l.env, ctx);
const ap = (l, path) => worker.fetch(new Request(ORIGIN + path, { headers: { Accept: "application/activity+json" } }), l.env, ctx);
const follow = { type: "Follow", object: BOARD };
const note = (postId, more = {}) => ({
  id: REMOTE + "/comment/1", type: "Note", attributedTo: ACTOR, inReplyTo: `${ORIGIN}/ap/p/${postId}`, content: "<p>hi from <b>lemmy</b></p>", to: [PUBLIC], ...more,
});
const repliesUnder = async (l, id) => (await l.guest(`posts/${id}/fediverse-replies`)).body.items;
const announced = (l, type) => l.sent.filter(({ body }) => body.type === "Announce" && body.object.type === type);

test("while the module is off nothing answers, nothing goes out and the forum's own pages stay the same", async (t) => {
  const l = await lab(t, { on: false });
  l.post(100, ANN);
  for (const path of ["/ap/c/general", "/ap/p/100", "/.well-known/webfinger?resource=acct:general@forum.test", "/.well-known/nodeinfo", "/nodeinfo/2.1"]) {
    assert.equal((await ap(l, path)).status, 404, path);
  }
  assert.equal((await inbox(l, follow)).status, 404);
  assert.equal((await l.guest("posts/100/fediverse-replies")).status, 404);
  assert.equal((await l.owner("admin/fediverse/status")).status, 404);
  assert.equal((await sweepFediverse(l.env)).live, false);
  assert.match((await ap(l, "/posts/100")).headers.get("Content-Type"), /html/);
  assert.deepEqual([l.sent, l.asked], [[], []]);
});

test("while it's off its addresses answer exactly like ones that don't exist, also without its tables", async (t) => {
  const l = await lab(t, { on: false });
  for (const { name } of l.run("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'fedi_%'")) l.run(`DROP TRIGGER ${name}`);
  for (const name of ["likes", "remote_posts", "followers", "blocks", "actors", "member_prefs", "keys", "sent", "deliveries", "seen", "ledger", "budget", "reached"]) l.run(`DROP TABLE fedi_${name}`);
  const look = async (path, method) => {
    const answer = await worker.fetch(new Request(ORIGIN + path, { method }), l.env, ctx);
    return [answer.status, answer.headers.get("Content-Type"), answer.headers.get("Cache-Control"), await answer.text()];
  };
  for (const method of ["GET", "POST"]) {
    const [page, known] = [await look("/no/such-page", method), await look("/.well-known/no-such-thing", method)];
    for (const path of ["/ap/c/general", "/ap/inbox", "/ap/actor", "/nodeinfo/2.1"]) assert.deepEqual(await look(path, method), page, path);
    for (const path of ["/.well-known/webfinger", "/.well-known/nodeinfo"]) assert.deepEqual(await look(path, method), known, path);
  }
});

test("only the owner can switch it on", async (t) => {
  const l = await lab(t, { on: false });
  const change = { id: "fediverse", enabled: true };
  assert.equal((await l.admin("admin/modules", "PUT", change)).status, 403);
  assert.equal((await l.owner("admin/modules", "PUT", change)).status, 200);
  assert.equal((await ap(l, "/ap/c/general")).status, 200);
});

test("boards, members and the forum itself can be found", async (t) => {
  const l = await lab(t);
  const jrd = await (await ap(l, "/.well-known/webfinger?resource=acct:general@forum.test")).json();
  assert.equal(jrd.links.find(({ rel }) => rel === "self").href, BOARD);
  const member = await (await ap(l, "/.well-known/webfinger?resource=acct:Ann@forum.test")).json();
  assert.equal(member.links[0].href, `${ORIGIN}/ap/u/${ANN}`);
  assert.equal((await ap(l, "/.well-known/webfinger?resource=acct:general@else.where")).status, 404);
  const group = await (await ap(l, "/ap/c/general")).json();
  assert.equal(group.type, "Group");
  assert.match(group.publicKey.publicKeyPem, /BEGIN PUBLIC KEY/);
  assert.equal((await (await ap(l, "/ap/actor")).json()).type, "Application");
  assert.equal((await (await ap(l, "/nodeinfo/2.1")).json()).openRegistrations, true);
  assert.equal((await ap(l, "/ap/c/constructor")).status, 404);
  assert.equal((await ap(l, "/users/%E0%A4%A")).status, 404);
});

test("a sign-in-only forum never federates", async (t) => {
  const l = await lab(t);
  l.setting("setting.login_required", "true");
  assert.equal((await ap(l, "/ap/c/general")).status, 404);
  assert.equal((await sweepFediverse(l.env)).live, false);
});

test("only public posts by members who may federate are served", async (t) => {
  const l = await lab(t);
  const [kid, optedOut, waiting] = [20, 21, 22];
  for (const id of [kid, optedOut, waiting]) {
    l.run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (?, ?, ?, 's', 'h', ?)", id, "m" + id, "m" + id, NOW);
    l.post(200 + id, id);
  }
  l.run("INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'p@example.com', ?, ?)", kid, NOW, NOW);
  l.run("INSERT INTO fedi_member_prefs (user_id, opt_out, updated_at) VALUES (?, 1, ?)", optedOut, NOW);
  l.saidYes(kid, waiting);
  l.run("INSERT INTO user_approvals (user_id, status, created_at) VALUES (?, 'pending', ?)", waiting, NOW);
  l.post(100, ANN);
  l.post(101, ANN, { visibility: "hidden" });
  l.post(102, ANN);
  l.setting("unlisted.102", "1");
  l.post(103, BOB, { parent: 101 });
  l.post(104, BANNED);
  l.post(105, BOB, { parent: 104 });
  assert.equal((await (await ap(l, "/ap/p/100")).json()).type, "Page");
  for (const id of [101, 102, 103, 104, 105, 220, 221, 222]) {
    assert.equal((await ap(l, "/ap/p/" + id)).status, 404, `post ${id} must stay here`);
    assert.equal((await ap(l, "/posts/" + id)).status, 404, `post ${id} must stay here`);
  }
  for (const id of [kid, optedOut, waiting, BANNED]) assert.equal((await ap(l, "/ap/u/" + id)).status, 404);
  assert.equal((await ap(l, "/posts/100")).status, 200);
});

test("a new post goes to followers, an edit follows, and hiding it sends a Delete", async (t) => {
  const l = await lab(t);
  l.post(99, ANN);
  assert.equal((await inbox(l, follow, "/ap/c/general/inbox")).status, 202);
  assert.equal(l.sent.find(({ body }) => body.type === "Accept").url, INBOX);
  await sweepFediverse(l.env);
  l.post(100, ANN, { body: "Title line\nand the body", at: NOW - 60 });
  l.post(101, ANN, { body: "too fresh", at: NOW + 60 });
  l.sent.length = 0;
  await sweepFediverse(l.env);
  assert.deepEqual(announced(l, "Create").map(({ body }) => [body.object.object.id, body.object.object.name]), [[ORIGIN + "/ap/p/100", "Title line"]], "not the old post, not the fresh one");
  await sweepFediverse(l.env);
  assert.equal(l.sent.length, 1, "once is enough");
  l.run("UPDATE posts SET body = 'Title line\nnew words', edited_at = ? WHERE id = 100", NOW);
  await sweepFediverse(l.env);
  assert.equal(announced(l, "Update").length, 1);
  l.run("UPDATE posts SET visibility = 'hidden' WHERE id = 100");
  await sweepFediverse(l.env);
  assert.equal(announced(l, "Delete").length, 1);
  assert.equal((await ap(l, "/ap/p/100")).status, 410);
});

// Mastodon takes an Announce for a share and nothing else.
test("a change and a Delete also go out in the writer's own name, to whoever follows the board", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.post(100, ANN, { at: NOW - 60 });
  await sweepFediverse(l.env);
  assert.deepEqual(l.sent.filter(({ body }) => body.actor === `${ORIGIN}/ap/u/${ANN}`), [], "a new post is the board's to share");
  for (const [type, sql] of [["Update", "UPDATE posts SET body = 'new words' WHERE id = 100"], ["Delete", "DELETE FROM posts WHERE id = 100"]]) {
    l.run(sql);
    l.sent.length = 0;
    await sweepFediverse(l.env);
    assert.deepEqual(l.sent.map(({ url, body }) => [url, body.type, body.actor]).sort(), [[INBOX, "Announce", BOARD], [INBOX, type, `${ORIGIN}/ap/u/${ANN}`]]);
  }
});

test("a post hidden while a sweep is working on it is checked again at once", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.post(100, ANN, { at: NOW - 60 });
  const batch = l.env.FORUM_DB.batch.bind(l.env.FORUM_DB);
  l.env.FORUM_DB.batch = (statements) => {
    if (statements.some(({ sql }) => sql.includes("UPDATE fedi_ledger"))) l.run("UPDATE posts SET visibility = 'hidden' WHERE id = 100");
    return batch(statements);
  };
  await sweepFediverse(l.env);
  l.env.FORUM_DB.batch = batch;
  await sweepFediverse(l.env);
  assert.equal(announced(l, "Delete").length, 1);
});

test("after a deleted account its Delete goes out and its number is forgotten", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.post(100, BOB, { at: NOW - 60 });
  await sweepFediverse(l.env);
  l.run("DELETE FROM posts WHERE id = 100");
  await sweepFediverse(l.env);
  assert.equal(announced(l, "Delete")[0].body.object.actor, `${ORIGIN}/ap/u/${BOB}`);
  assert.equal(l.row("SELECT author_id FROM fedi_ledger WHERE post_id = 100").author_id, null);
});

test("posts from before the switch, imported ones included, are never pushed out", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.run("UPDATE instance_modules SET updated_at = ? WHERE id = 'fediverse'", NOW - 100);
  l.post(100, ANN, { at: NOW - 5000 });
  l.post(101, ANN, { at: NOW - 60 });
  l.sent.length = 0;
  await sweepFediverse(l.env);
  assert.deepEqual(announced(l, "Create").map(({ body }) => body.object.object.id), [ORIGIN + "/ap/p/101"]);
});

test("a server that's down gets it later, and one blocked meanwhile doesn't", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.post(100, ANN, { at: NOW - 60 });
  l.answer = 503;
  assert.deepEqual((({ sent, failed }) => [sent, failed])(await sweepFediverse(l.env)), [0, 1]);
  l.sent.length = 0;
  await sweepFediverse(l.env);
  assert.equal(l.sent.length, 0, "not again right away");
  l.answer = 202;
  l.run("UPDATE fedi_deliveries SET next_at = 0 WHERE status = 'queued'");
  assert.equal((await sweepFediverse(l.env)).sent, 1);
  l.run("UPDATE fedi_deliveries SET next_at = 0, status = 'queued'");
  l.run("INSERT INTO fedi_blocks (kind, value, created_at) VALUES ('domain', 'lemmy.example', 1)");
  assert.equal((await sweepFediverse(l.env)).sent, 0);
});

test("a sweep with a lot to do stays far under the free plan's 50 queries", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  for (let i = 0; i < 1000; i += 1) l.run("INSERT INTO fedi_followers (board, actor_id, inbox, created_at) VALUES ('general', ?, ?, 1)", `https://s${i}.example/u`, `https://s${i}.example/inbox`);
  await sweepFediverse(l.env);
  for (let id = 100; id < 130; id += 1) l.post(id, ANN, { at: NOW - 60 });
  let queries = 0;
  const database = l.env.FORUM_DB;
  const prototype = Object.getPrototypeOf(database.prepare("SELECT 1"));
  for (const name of ["first", "all", "run"]) {
    const real = prototype[name];
    t.mock.method(prototype, name, function counted(...args) { queries += 1; return real.apply(this, args); });
  }
  const batch = database.batch.bind(database);
  database.batch = (statements) => { queries += 1; return batch(statements); };
  const done = await sweepFediverse(l.env);
  assert.equal(done.created, 15);
  assert.equal(done.sent, SWEEP_REQUESTS, "two chunks of six servers");
  assert.ok(queries <= 20, `${queries} queries`);
});

test("outside replies wait for an admin, then show, and can be edited, taken back and blocked", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  assert.equal((await inbox(l, { type: "Create", object: note(100) })).status, 202);
  assert.equal((await repliesUnder(l, 100)).length, 0);
  assert.equal((await l.ann("admin/fediverse/remote-posts")).status, 403);
  const [waiting] = (await l.admin("admin/fediverse/remote-posts")).body.items;
  assert.equal((await l.ann(`admin/fediverse/remote-posts/${waiting.id}/approve`, "POST")).status, 403);
  assert.equal((await l.admin(`admin/fediverse/remote-posts/${waiting.id}/approve`, "POST")).status, 200);
  const [shown] = await repliesUnder(l, 100);
  assert.deepEqual([shown.text, shown.actor.handle], ["hi from lemmy", "alice@lemmy.example"]);
  assert.equal(shown.status, undefined, "only staff see the status");
  // Changed after it was approved: it waits again.
  await inbox(l, { type: "Update", object: note(100, { content: "<p>something else</p>" }) });
  assert.equal((await repliesUnder(l, 100)).length, 0);
  l.setting("setting.fediverse_review_replies", "false");
  await l.admin(`admin/fediverse/remote-posts/${waiting.id}/approve`, "POST");
  await inbox(l, { type: "Update", object: note(100, { content: "<p>edited</p>" }) });
  assert.equal((await repliesUnder(l, 100))[0].text, "edited");
  await inbox(l, { type: "Delete", object: note(100).id });
  assert.equal((await repliesUnder(l, 100)).length, 0);
  assert.equal((await l.admin(`admin/fediverse/remote-posts/${waiting.id}/restore`, "POST")).status, 404);
  await inbox(l, { type: "Create", object: note(100, { id: REMOTE + "/comment/2" }) });
  assert.equal((await repliesUnder(l, 100)).length, 1);
  assert.equal((await l.admin("admin/fediverse/blocks", "POST", { kind: "domain", value: "https://Lemmy.example/" })).status, 201);
  assert.equal((await repliesUnder(l, 100)).length, 0, "a block hides what's there");
  await inbox(l, { type: "Create", object: note(100, { id: REMOTE + "/comment/3" }) });
  assert.equal((await repliesUnder(l, 100)).length, 0, "and stops what comes");
});

test("an outside reply goes away with the thread or the reply it answers", async (t) => {
  const l = await lab(t);
  l.setting("setting.fediverse_review_replies", "false");
  l.post(100, ANN);
  l.post(101, BOB, { parent: 100 });
  await inbox(l, { type: "Create", object: note(101) });
  assert.equal((await repliesUnder(l, 100)).length, 1);
  assert.equal((await repliesUnder(l, 101)).length, 1, "asked from a reply, it's the same thread");
  l.run("UPDATE posts SET visibility = 'hidden' WHERE id = 101");
  assert.equal((await repliesUnder(l, 100)).length, 0);
  l.run("UPDATE posts SET visibility = 'hidden' WHERE id = 100");
  assert.equal((await l.guest("posts/100/fediverse-replies")).status, 404);
  await inbox(l, { type: "Create", object: note(100, { id: REMOTE + "/comment/9" }) });
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_remote_posts").n, 1, "nobody can answer a hidden post");
});

test("outside text goes through the forum's word filter", async (t) => {
  const l = await lab(t);
  l.setting("setting.fediverse_review_replies", "false");
  l.post(100, ANN);
  await inbox(l, { type: "Create", object: note(100, { content: "<p>well fuck this</p>" }) });
  assert.doesNotMatch((await repliesUnder(l, 100))[0].text, /fuck/);
});

test("likes from outside are counted once each", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  const like = { type: "Like", object: ORIGIN + "/ap/p/100" };
  await inbox(l, like);
  await inbox(l, like);
  assert.equal((await l.guest("posts/100/fediverse-replies")).body.likes, 1);
  const australian = Object.assign(new Request(ORIGIN + "/api/posts/100/fediverse-replies"), { cf: { country: "AU" } });
  assert.equal((await (await worker.fetch(australian, l.env, ctx)).json()).likes, undefined);
  await inbox(l, { type: "Undo", object: like });
  assert.equal((await l.guest("posts/100/fediverse-replies")).body.likes, 0);
});

test("outside threads wait for an admin, and staff boards take none", async (t) => {
  const l = await lab(t);
  const page = (board, id) => ({ id: REMOTE + "/post/" + id, type: "Page", attributedTo: ACTOR, name: "From lemmy", content: "<p>body</p>", audience: `${ORIGIN}/ap/c/${board}`, to: [PUBLIC] });
  await inbox(l, { type: "Create", object: page("general", 1) });
  await inbox(l, { type: "Create", object: page("updates", 2) });
  const { items } = (await l.admin("admin/fediverse/remote-posts?status=pending")).body;
  assert.deepEqual(items.map(({ title }) => title), ["From lemmy"]);
  assert.equal((await l.guest(`fediverse/remote-posts/${items[0].id}`)).status, 404);
  await inbox(l, follow);
  await l.admin(`admin/fediverse/remote-posts/${items[0].id}/approve`, "POST");
  await l.admin(`admin/fediverse/remote-posts/${items[0].id}/approve`, "POST");
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_deliveries").n, 1, "shared with the followers once");
  assert.equal((await l.guest("fediverse/boards/general")).body.items.length, 1);
  assert.equal((await l.guest(`fediverse/remote-posts/${items[0].id}`)).body.post.title, "From lemmy");
});

test("messages that aren't signed, are changed, or were signed for another server are refused", async (t) => {
  const l = await lab(t);
  const send = (request) => worker.fetch(request, l.env, ctx);
  assert.equal((await send(new Request(ORIGIN + "/ap/inbox", { method: "POST", body: "{}" }))).status, 401);
  const real = signedPost("/ap/inbox", { id: REMOTE + "/a/x", ...follow, actor: ACTOR });
  assert.equal((await send(new Request(real.url, { method: "POST", headers: real.headers, body: JSON.stringify({ ...follow, actor: ACTOR }) }))).status, 401);
  assert.equal((await inbox(l, follow, "/ap/inbox", { host: "other.example" })).status, 401);
  assert.equal((await inbox(l, { ...follow, actor: REMOTE + "/u/mallory" })).status, 401);
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_followers").n, 0);
});

test("a self-hosted forum never calls an address on its own network", async (t) => {
  const l = await lab(t);
  l.env.SELF_HOSTED = "true";
  l.address = "192.168.1.10";
  assert.equal((await inbox(l, follow)).status, 401);
  assert.deepEqual(l.asked, []);
});

// Remote servers send an activity again after a 500; the retry must count.
test("an activity that failed halfway is handled when it's sent again", async (t) => {
  const l = await lab(t);
  t.mock.method(console, "error", () => {});
  const again = { ...follow, id: REMOTE + "/a/retry" };
  const followers = () => l.row("SELECT COUNT(*) AS n FROM fedi_followers").n;
  l.run("CREATE TRIGGER broken BEFORE INSERT ON fedi_followers BEGIN SELECT RAISE(ABORT, 'database hiccup'); END");
  assert.equal((await inbox(l, again)).status, 500);
  assert.equal(followers(), 0);
  l.run("DROP TRIGGER broken");
  assert.equal((await inbox(l, again)).status, 202);
  assert.equal(followers(), 1);
  l.run("DELETE FROM fedi_followers");
  assert.equal((await inbox(l, again)).status, 202);
  assert.equal(followers(), 0, "handled: one more copy changes nothing");
});

test("a copy that comes while the first is still being handled is told to come back", async (t) => {
  const l = await lab(t);
  const again = { ...follow, id: REMOTE + "/a/busy" };
  await inbox(l, again);
  l.run("DELETE FROM fedi_followers");
  l.run("UPDATE fedi_seen SET seen_at = ?", -NOW);
  const busy = await inbox(l, again);
  assert.deepEqual([busy.status, busy.headers.get("Retry-After")], [503, "60"]);
  // The Worker that had it died: after a minute it's free again.
  l.run("UPDATE fedi_seen SET seen_at = ?", -(NOW - 120));
  assert.equal((await inbox(l, again)).status, 202);
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_followers").n, 1);
});

test("a member can keep their posts here, and what already went out is taken back", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.post(100, ANN, { at: NOW - 60 });
  await sweepFediverse(l.env);
  assert.deepEqual((await l.ann("me/fediverse")).body, { optOut: false, allowed: true });
  assert.equal((await l.guest("me/fediverse")).status, 401);
  assert.equal((await l.ann("me/fediverse", "PUT", { optOut: "yes" })).status, 400);
  assert.deepEqual((await l.ann("me/fediverse", "PUT", { optOut: true })).body, { optOut: true });
  await sweepFediverse(l.env);
  assert.equal(announced(l, "Delete").length, 1);
  assert.equal((await ap(l, "/ap/u/" + ANN)).status, 404);
});

test("staff see followers and blocks, and can remove them", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  const [follower] = (await l.admin("admin/fediverse/followers?board=general")).body.items;
  assert.equal(follower.actor, ACTOR);
  assert.deepEqual((await l.admin("admin/fediverse/status")).body, { live: true, recalling: false, out: 0, followers: 1, pending: 0, queued: 0 });
  assert.equal((await l.admin(`admin/fediverse/followers/${follower.id}`, "DELETE")).status, 200);
  assert.equal((await l.admin("admin/fediverse/blocks", "POST", { kind: "actor", value: "@alice@lemmy.example" })).status, 201);
  for (const value of ["", "lemmy", "a b@c.d", "x@y@z.example", "http://lemmy.example/u/a"]) {
    assert.equal((await l.admin("admin/fediverse/blocks", "POST", { kind: "actor", value })).status, 400, value);
  }
  const [block] = (await l.admin("admin/fediverse/blocks")).body.items;
  assert.equal(l.row("SELECT created_by FROM fedi_blocks").created_by, ADMIN);
  assert.equal((await l.admin(`admin/fediverse/blocks/${block.id}`, "DELETE")).status, 200);
  assert.equal((await l.admin("admin/fediverse/sweep", "POST")).body.live, true);
});

test("the minute tick runs the sweep, also on a forum without the fediverse tables", async (t) => {
  const l = await lab(t, { on: false });
  for (const { name } of l.run("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'fedi_%'")) l.run(`DROP TRIGGER ${name}`);
  const tables = l.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'fedi_%'");
  l.run("PRAGMA foreign_keys = OFF");
  for (const { name } of tables) l.run(`DROP TABLE ${name}`);
  const errors = t.mock.method(console, "error", () => {});
  for (const cron of ["* * * * *", "17 3 * * *"]) await runScheduledJobs(cron, l.env, async () => new Response("{}"));
  assert.deepEqual(errors.mock.calls.map(({ arguments: [text] }) => text).filter((text) => text.includes("fediverse")), []);
});

const stored = (l) => l.row("SELECT COUNT(*) AS n FROM fedi_remote_posts").n;

test("a private message from outside is never kept, so it can't be shown", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  const member = `${ORIGIN}/ap/u/${ANN}`;
  for (const to of [[member], [ACTOR + "/followers", member], undefined]) {
    assert.equal((await inbox(l, { type: "Create", to: [member], object: note(100, { to }) })).status, 202);
  }
  assert.equal(stored(l), 0);
  await inbox(l, { type: "Create", object: note(100, { to: [member], cc: ["as:Public"] }) });
  assert.equal(stored(l), 1);
});

test("a dot after the server's name doesn't get past a block", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  assert.equal((await l.admin("admin/fediverse/blocks", "POST", { kind: "domain", value: "lemmy.example" })).status, 201);
  const dotted = "https://lemmy.example./u/alice";
  l.pages[dotted] = { ...alice, id: dotted, inbox: "https://lemmy.example./inbox", endpoints: {} };
  assert.equal((await inbox(l, { ...follow, actor: dotted }, "/ap/inbox", { signer: dotted })).status, 400);
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_followers").n, 0);
});

test("a blocked name is blocked from its very first message, however it's written", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  assert.equal((await l.admin("admin/fediverse/blocks", "POST", { kind: "actor", value: "@ALICE@lemmy.example" })).status, 201);
  assert.equal((await inbox(l, { type: "Create", object: note(100) })).status, 202);
  assert.equal(stored(l), 0);
});

test("the forum's own posts never come back in as outside posts", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  l.post(101, BOB, { parent: 100 });
  const own = await (await ap(l, "/ap/p/101")).json();
  l.pages[own.id] = own;
  l.pages[own.attributedTo] = await (await ap(l, `/ap/u/${BOB}`)).json();
  assert.equal((await inbox(l, { type: "Announce", object: own })).status, 202);
  assert.equal(stored(l), 0);
  assert.deepEqual(l.asked, [ACTOR], "and it never asks itself");
});

test("an account can only name inboxes on its own server", async (t) => {
  const l = await lab(t);
  l.pages[ACTOR] = { ...alice, inbox: "https://someone.else/inbox" };
  assert.equal((await inbox(l, follow)).status, 401);
  l.pages[ACTOR] = { ...alice, endpoints: { sharedInbox: "https://someone.else/inbox" } };
  assert.equal((await inbox(l, follow)).status, 202);
  assert.equal(l.row("SELECT inbox FROM fedi_followers").inbox, INBOX);
});

test("a stranger can't make the forum fetch over and over", async (t) => {
  const l = await lab(t);
  assert.equal((await inbox(l, follow, "/ap/inbox", { signer: REMOTE + "/u/someone-else" })).status, 401);
  assert.deepEqual(l.asked, [], "the signer has to be the actor before anything is fetched");
  await inbox(l, follow);
  for (let i = 0; i < 3; i += 1) assert.equal((await inbox(l, follow, "/ap/inbox", { host: "other.example" })).status, 401);
  assert.deepEqual(l.asked, [ACTOR]);
  l.run("UPDATE fedi_actors SET fetched_at = fetched_at - 3600, public_pem = 'an old key'");
  assert.equal((await inbox(l, follow)).status, 202, "a changed key is still picked up");
});

test("an activity needs an id, and one site can't use up the day for everybody", async (t) => {
  const l = await lab(t);
  assert.equal((await inbox(l, { ...follow, id: undefined })).status, 400);
  await inbox(l, { type: "Flag", object: BOARD });
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_budget").n, 0, "a kind we don't handle writes nothing");
  await inbox(l, follow);
  assert.deepEqual(l.run("SELECT who, n FROM fedi_budget ORDER BY who"), [{ who: "*", n: 1 }, { who: "lemmy.example", n: 1 }]);
  l.run("UPDATE fedi_budget SET n = 500 WHERE who = 'lemmy.example'");
  const answer = await inbox(l, follow);
  assert.equal(answer.status, 503);
  assert.ok(Number(answer.headers.get("Retry-After")) > 0);
  assert.equal((await inbox(l, { type: "Undo", object: { id: REMOTE + "/a/x", type: "Follow", object: BOARD } })).status, 202, "taking something back still works");
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_followers").n, 0);
});

test("subdomains count as one site", () => {
  assert.deepEqual(["a.example.org", "b.a.example.org", "example.org", "x.site.co.uk", "site.co.uk"].map(siteOf),
    ["example.org", "example.org", "example.org", "site.co.uk", "site.co.uk"]);
});

test("one site can only add so many inboxes", async (t) => {
  const l = await lab(t);
  for (let i = 0; i < 20; i += 1) {
    l.run("INSERT INTO fedi_followers (board, actor_id, inbox, created_at) VALUES ('general', ?1, ?1 || '/inbox', ?2)", `https://s${i}.lemmy.example`, NOW);
  }
  await inbox(l, follow);
  assert.equal(l.sent.at(-1).body.type, "Reject");
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_followers").n, 20);
});

test("asking to follow again and again never fills the queue", async (t) => {
  const l = await lab(t);
  l.answer = 500;
  for (let i = 0; i < 4; i += 1) await inbox(l, follow);
  await inbox(l, { type: "Follow", object: ORIGIN + "/ap/c/nope" });
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_deliveries").n, 1);
});

// Ann's post 100 is in the queue for a server that's down.
async function waitingPost(t) {
  const l = await lab(t);
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.post(100, ANN, { body: "secret plans", at: NOW - 60 });
  l.answer = 500;
  await sweepFediverse(l.env);
  l.run("UPDATE fedi_deliveries SET next_at = 1 WHERE status = 'queued'");
  l.answer = 202;
  l.sent.length = 0;
  return l;
}

test("a post still waiting for a server that was down doesn't go out once it's hidden", async (t) => {
  const l = await waitingPost(t);
  l.run("UPDATE posts SET visibility = 'hidden' WHERE id = 100");
  await sweepFediverse(l.env);
  assert.equal(JSON.stringify(l.sent).includes("secret plans"), false);
  assert.equal(announced(l, "Delete").length, 1);
  assert.equal(announced(l, "Create").length, 0);
});

test("a post that was edited while it waited goes out as it is now", async (t) => {
  const l = await waitingPost(t);
  l.run("UPDATE posts SET body = 'nicer plans' WHERE id = 100");
  await sweepFediverse(l.env);
  assert.equal(announced(l, "Create")[0].body.object.object.name, "nicer plans");
  assert.equal(JSON.stringify(l.sent).includes("secret plans"), false);
});

test("a Delete goes ahead of everything that waits", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.post(100, ANN, { at: NOW - 60 });
  await sweepFediverse(l.env);
  for (let i = 0; i < 10; i += 1) {
    l.run("INSERT INTO fedi_deliveries (activity, signer, inboxes, status, next_at, created_at) VALUES ('{\"type\":\"Accept\"}', ?, ?, 'queued', 5, 5)", BOARD, JSON.stringify([INBOX]));
  }
  l.sent.length = 0;
  l.run("DELETE FROM posts WHERE id = 100");
  await sweepFediverse(l.env);
  assert.equal(l.sent.length, 2, "ten others were waiting, two go per sweep");
  assert.equal(announced(l, "Delete").length, 1);
});

test("a post that moved to another board is taken back from the old one's followers too", async (t) => {
  const l = await lab(t);
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.post(100, ANN, { at: NOW - 60 });
  await sweepFediverse(l.env);
  l.run("UPDATE posts SET board = 'help' WHERE id = 100");
  await sweepFediverse(l.env);
  l.sent.length = 0;
  l.run("UPDATE posts SET visibility = 'hidden' WHERE id = 100");
  await sweepFediverse(l.env);
  assert.deepEqual(l.sent.map(({ url, body }) => [url, body.type]), [[INBOX, "Delete"]]);
});

test("everything that makes a post private flags it and what's under it", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  l.post(101, BOB, { parent: 100 });
  l.post(102, BOB, { parent: 101 });
  const flagged = () => l.run("SELECT post_id FROM fedi_ledger WHERE checked_at = 0 ORDER BY post_id").map((row) => row.post_id);
  const after = (sql, ...binds) => {
    l.run("DELETE FROM fedi_ledger");
    for (const [id, author] of [[100, ANN], [101, BOB], [102, BOB]]) {
      l.run("INSERT INTO fedi_ledger (post_id, state, board, author_id, root_id, checked_at) VALUES (?, 'live', 'general', ?, 100, NULL)", id, author);
    }
    l.run(sql, ...binds);
    return flagged();
  };
  const all = [100, 101, 102];
  assert.deepEqual(after("UPDATE posts SET body = 'x', edited_at = 5 WHERE id = 100"), [100], "an edit is only about the post itself");
  assert.deepEqual(after("UPDATE posts SET visibility = 'public' WHERE id = 100"), [], "nothing changed");
  assert.deepEqual(after("UPDATE posts SET visibility = 'hidden' WHERE id = 100"), all);
  assert.deepEqual(after("UPDATE member_facts SET age_bracket = 'under' WHERE user_id = ?", ANN), all);
  assert.deepEqual(after("UPDATE fedi_member_prefs SET opt_out = 1 WHERE user_id = ?", ANN), all);
  assert.deepEqual(after("INSERT INTO user_approvals (user_id, status, created_at) VALUES (?, 'pending', 1)", ANN), all);
  assert.deepEqual(after("UPDATE user_approvals SET status = 'rejected' WHERE user_id = ?", ANN), all);
  assert.deepEqual(after("INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'p@example.com', 1, 1)", ANN), all);
  assert.deepEqual(after("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', 1, 1)", BOB), [101, 102]);
  assert.deepEqual(after("INSERT INTO site_settings (key, value, updated_at) VALUES ('hide_profile.' || ?, '1', 1)", ANN), all);
  assert.deepEqual(after("INSERT INTO site_settings (key, value, updated_at) VALUES ('unlisted.100', '1', 1)"), all);
  assert.deepEqual(after("DELETE FROM site_settings WHERE key = 'unlisted.100'"), all);
  assert.deepEqual(after("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.allow_users_to_hide_profile', 'true', 1)"), all);
});

test("a quiet ledger costs nothing: only live posts are looked at again, once a week", async (t) => {
  const l = await lab(t);
  await sweepFediverse(l.env);
  l.post(100, ANN, { at: NOW - 60 });
  l.post(101, BANNED, { at: NOW - 60 });
  await sweepFediverse(l.env);
  const checked = () => l.run("SELECT post_id, state, checked_at IS NULL AS parked FROM fedi_ledger ORDER BY post_id");
  assert.deepEqual(checked(), [{ post_id: 100, state: "live", parked: 0 }, { post_id: 101, state: "withheld", parked: 1 }]);
  const before = l.row("SELECT checked_at FROM fedi_ledger WHERE post_id = 100").checked_at;
  await sweepFediverse(l.env);
  assert.equal(l.row("SELECT checked_at FROM fedi_ledger WHERE post_id = 100").checked_at, before);
});

test("an uploaded file isn't an account, and only a signer whose signature fits is kept", async (t) => {
  const l = await lab(t);
  const file = REMOTE + "/uploads/admin.json";
  l.pages[file] = { ...alice, id: file, preferredUsername: "admin" };
  l.plain = [file];
  assert.equal((await inbox(l, { ...follow, actor: file }, "/ap/inbox", { signer: file })).status, 401);
  await inbox(l, follow, "/ap/inbox", { host: "other.example" });
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_actors").n, 0);
});

test("made-up accounts can't have us call one server over and over", async (t) => {
  const l = await lab(t);
  const hits = new Map();
  l.env.POST_WRITE_RATE_LIMITER = { limit: async ({ key }) => { hits.set(key, (hits.get(key) ?? 0) + 1); return { success: hits.get(key) <= 20 }; } };
  const statuses = [];
  for (let i = 0; i < 25; i += 1) {
    const name = `${REMOTE}/u/made-up-${i}`;
    statuses.push((await inbox(l, { ...follow, actor: name }, "/ap/inbox", { signer: name })).status);
  }
  assert.equal(l.asked.length, 20);
  assert.equal(statuses.at(-1), 429);
});

test("an outside post's address is always a web address", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  await inbox(l, { type: "Create", object: note(100, { id: "javascript://lemmy.example/%0Aalert(1)" }) });
  assert.equal(stored(l), 0);
});

test("a long broken signature header is cheap to refuse", () => {
  const started = performance.now();
  for (let i = 0; i < 50; i += 1) parseSignatureHeader("a".repeat(4096));
  assert.ok(performance.now() - started < 250);
});

test("accounts nobody needs any more are forgotten", async (t) => {
  const l = await lab(t);
  const old = "INSERT INTO fedi_actors (id, domain, inbox, fetched_at) VALUES (?1, 'lemmy.example', 'https://lemmy.example/inbox', ?2)";
  for (const name of ["follows", "gone"]) l.run(old, `${REMOTE}/u/${name}`, NOW - 90 * 86400);
  l.run("INSERT INTO fedi_followers (board, actor_id, inbox, created_at) VALUES ('general', ?, ?, ?)", REMOTE + "/u/follows", INBOX, NOW);
  await pruneFediverse(l.env);
  assert.deepEqual(l.run("SELECT id FROM fedi_actors").map(({ id }) => id), [REMOTE + "/u/follows"]);
});

test("everybody starts as out, and only what they write after saying yes goes out", async (t) => {
  const l = await lab(t);
  l.run("DELETE FROM fedi_member_prefs");
  l.post(100, ANN, { at: NOW - 500 });
  assert.deepEqual((await l.ann("me/fediverse")).body, { optOut: true, allowed: true });
  assert.equal((await ap(l, "/ap/u/" + ANN)).status, 404);
  assert.equal((await l.ann("me/fediverse", "PUT", { optOut: false })).status, 200);
  assert.equal((await ap(l, "/ap/u/" + ANN)).status, 200);
  assert.equal((await ap(l, "/ap/p/100")).status, 404, "written before the yes");
  l.post(102, ANN, { at: l.row("SELECT updated_at FROM fedi_member_prefs").updated_at });
  assert.equal((await ap(l, "/ap/p/102")).status, 404, "in the same second: it may well have been written before");
  l.post(101, ANN, { at: NOW + 500 });
  assert.equal((await ap(l, "/ap/p/101")).status, 200);
  const since = l.row("SELECT updated_at FROM fedi_member_prefs").updated_at;
  l.run("UPDATE fedi_member_prefs SET updated_at = updated_at - 60");
  await l.ann("me/fediverse", "PUT", { optOut: false });
  assert.equal(l.row("SELECT updated_at FROM fedi_member_prefs").updated_at, since - 60, "saying it twice changes nothing");
  l.run("UPDATE member_facts SET age_bracket = 'under' WHERE user_id = ?", ANN);
  assert.equal((await ap(l, "/ap/p/101")).status, 404, "an account held for its age stays here whatever it said");
});

test("a kid account can't join in and doesn't see outside posts", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  l.setting("setting.fediverse_review_replies", "false");
  l.setting("setting.fediverse_review_threads", "false");
  await inbox(l, { type: "Create", object: note(100) });
  await inbox(l, { type: "Create", object: note(100, { id: REMOTE + "/post/9", type: "Page", name: "outside", inReplyTo: undefined, audience: BOARD }) });
  const [thread] = (await l.bob("fediverse/boards/general")).body.items;
  assert.equal(thread.title, "outside");
  l.run("INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'p@example.com', ?, ?)", BOB, NOW, NOW);
  assert.deepEqual((await l.bob("posts/100/fediverse-replies")).body, { items: [], likes: 0 });
  assert.deepEqual((await l.bob("fediverse/boards/general")).body, { items: [] });
  assert.equal((await l.bob("fediverse/remote-posts/" + thread.id)).status, 404);
  assert.equal((await l.bob("me/fediverse", "PUT", { optOut: true })).status, 403);
  assert.equal((await l.bob("me/fediverse")).body.allowed, false, "and the settings page doesn't offer it");
});

test("a member is asked once, and nothing goes out before they answer", async (t) => {
  const l = await lab(t);
  l.run("DELETE FROM fedi_member_prefs");
  const asked = async (who) => (await l[who]("session")).body.user.askFediverse;
  await inbox(l, follow);
  await sweepFediverse(l.env);
  l.post(100, ANN, { at: NOW - 60 });
  assert.equal(await asked("ann"), true);
  await sweepFediverse(l.env);
  assert.equal(announced(l, "Create").length, 0, "being asked isn't a yes");
  await l.ann("me/fediverse", "PUT", { optOut: true });
  assert.equal(await asked("ann"), false, "a no counts as an answer too");
  assert.equal(await asked("bob"), true);
  await l.bob("me/fediverse", "PUT", { optOut: false });
  assert.equal(await asked("bob"), false);
});

test("nobody is asked while the forum doesn't federate", async (t) => {
  const off = await lab(t, { on: false });
  off.run("DELETE FROM fedi_member_prefs");
  assert.equal((await off.ann("session")).body.user.askFediverse, false);
  const closed = await lab(t);
  closed.run("DELETE FROM fedi_member_prefs");
  closed.setting("setting.login_required", "true");
  assert.equal((await closed.ann("session")).body.user.askFediverse, false);
});

test("members of 13 to 17 stay out until the owner lets them decide", async (t) => {
  for (const bracket of ["13-15", "16-17"]) {
    const l = await lab(t);
    l.run("DELETE FROM fedi_member_prefs WHERE user_id = ?", ANN);
    l.run("UPDATE member_facts SET age_bracket = ? WHERE user_id = ?", bracket, ANN);
    assert.equal((await l.ann("me/fediverse")).body.allowed, false);
    assert.equal((await l.ann("session")).body.user.askFediverse, false);
    assert.equal((await l.ann("me/fediverse", "PUT", { optOut: false })).status, 403);
    assert.equal((await l.ann("me/fediverse", "PUT", { optOut: true })).status, 200, "a no is always fine");
    l.run("DELETE FROM fedi_member_prefs WHERE user_id = ?", ANN);

    await inbox(l, follow);
    await sweepFediverse(l.env);
    const set = (body) => l.owner("admin/settings", "PUT", { key: "fediverse_teens", ...body });
    assert.equal((await set({ value: true })).status, 200);
    assert.equal((await l.ann("session")).body.user.askFediverse, true);
    l.saidYes(ANN);
    l.post(100, ANN, { at: NOW - 60 });
    l.post(101, BOB, { at: NOW - 60, parent: 100 });
    for (let i = 0; i < 4; i += 1) await sweepFediverse(l.env);
    assert.equal(announced(l, "Create").length, 2);
    assert.equal((await set({ reset: true })).status, 200);
    assert.equal((await ap(l, "/ap/u/" + ANN)).status, 404);
    for (let i = 0; i < 4; i += 1) await sweepFediverse(l.env);
    assert.equal(announced(l, "Delete").length, 2, "their post and what hung under it are taken back at once");
  }
});

test("without an age on file nobody can say yes", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  for (const change of ["UPDATE member_facts SET age_bracket = '' WHERE user_id = ?", "DELETE FROM member_facts WHERE user_id = ?"]) {
    l.run(change, ANN);
    assert.equal((await l.ann("me/fediverse")).body.allowed, false);
    assert.equal((await ap(l, "/ap/p/100")).status, 404);
  }
});

const unfollow = (l) => inbox(l, { type: "Undo", object: { id: REMOTE + "/f/1", type: "Follow", actor: ACTOR, object: BOARD } });

test("a Delete reaches a server that stopped following, and one that got blocked", async (t) => {
  for (const leave of [unfollow, (l) => l.admin("admin/fediverse/blocks", "POST", { kind: "domain", value: "lemmy.example" })]) {
    const l = await waitingPost(t);
    l.answer = 202;
    await sweepFediverse(l.env);
    assert.equal(announced(l, "Create").length, 1);
    await leave(l);
    assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_followers").n, 0);
    l.post(101, ANN, { at: NOW - 60 });
    l.run("DELETE FROM posts WHERE id = 100");
    l.sent.length = 0;
    await sweepFediverse(l.env);
    assert.deepEqual(l.sent.map(({ url, body }) => [url, body.type]), [[INBOX, "Delete"]], "and nothing new goes there");
    t.mock.restoreAll();
  }
});

test("a server that never got a post isn't told about it", async (t) => {
  const l = await lab(t);
  await sweepFediverse(l.env);
  l.post(100, ANN, { at: NOW - 60 });
  await sweepFediverse(l.env);
  await inbox(l, follow);
  l.sent.length = 0;
  l.run("DELETE FROM posts WHERE id = 100");
  await sweepFediverse(l.env);
  assert.deepEqual(l.sent, []);
});

test("one site can't get posts at more inboxes by coming and going", async (t) => {
  const l = await waitingPost(t);
  for (let i = 0; i < 20; i += 1) l.run("INSERT INTO fedi_reached (inbox, since) VALUES (?, 1)", `${REMOTE}/old/${i}`);
  l.run("UPDATE fedi_deliveries SET status = 'done'");
  l.run("DELETE FROM fedi_reached WHERE inbox = ?", INBOX);
  l.post(101, ANN, { at: NOW - 60 });
  l.sent.length = 0;
  await sweepFediverse(l.env);
  assert.deepEqual(l.sent, []);
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_reached").n, 20);
});

test("a Delete keeps trying long after a post would have given up", async (t) => {
  const l = await waitingPost(t);
  l.answer = 202;
  await sweepFediverse(l.env);
  l.answer = 500;
  l.run("DELETE FROM posts WHERE id = 100");
  await sweepFediverse(l.env);
  for (const [attempts, status] of [[20, "queued"], [33, "dead"]]) {
    l.run("UPDATE fedi_deliveries SET attempts = ?, next_at = 0 WHERE status = 'queued'", attempts);
    await sweepFediverse(l.env);
    assert.equal(l.row("SELECT status FROM fedi_deliveries ORDER BY id DESC LIMIT 1").status, status);
  }
});

test("the owner can stop for good: everything out there gets a Delete, then it's off", async (t) => {
  const l = await waitingPost(t);
  l.answer = 202;
  await sweepFediverse(l.env);
  l.post(101, ANN, { at: NOW - 60 });
  assert.equal((await l.admin("admin/fediverse/recall", "POST")).status, 403);
  assert.equal((await l.owner("admin/fediverse/recall", "POST")).status, 202);
  assert.deepEqual([(await ap(l, "/ap/p/100")).status, (await l.owner("admin/fediverse/status")).body.recalling], [404, true]);
  l.run("DELETE FROM fedi_followers");
  l.sent.length = 0;
  await inbox(l, follow);
  l.answer = 500;
  await sweepFediverse(l.env);
  assert.equal(l.row("SELECT enabled FROM instance_modules WHERE id = 'fediverse'").enabled, 1, "not off while a Delete still waits");
  l.answer = 202;
  l.sent.length = 0;
  l.run("UPDATE fedi_deliveries SET next_at = 0");
  await sweepFediverse(l.env);
  assert.deepEqual(l.sent.map(({ url, body }) => [url, body.type, body.object.id ?? body.object]), [[INBOX, "Delete", ORIGIN + "/ap/p/100"]]);
  assert.equal(l.row("SELECT enabled FROM instance_modules WHERE id = 'fediverse'").enabled, 0);
  assert.equal(l.row("SELECT COUNT(*) AS n FROM fedi_followers").n, 0, "nobody new can follow meanwhile");
  assert.equal(l.row("SELECT state FROM fedi_ledger WHERE post_id = 101"), undefined);
});

test("a post that was just going out when the owner stopped for good is taken back too", async (t) => {
  const l = await waitingPost(t);
  l.answer = 202;
  await sweepFediverse(l.env);
  assert.equal((await l.owner("admin/fediverse/recall", "POST")).status, 202);
  l.run("UPDATE fedi_ledger SET checked_at = ?", NOW);
  l.sent.length = 0;
  for (let i = 0; i < 3; i += 1) await sweepFediverse(l.env);
  assert.equal(announced(l, "Delete").length, 1);
  assert.equal(l.row("SELECT enabled FROM instance_modules WHERE id = 'fediverse'").enabled, 0);
});

// Written from the spec (draft-cavage-http-signatures), not with our own reader:
// both of ours being wrong the same way would look fine here and nowhere else.
test("other servers can check the signature on everything we send and fetch", async (t) => {
  const l = await lab(t);
  const calls = [];
  const { fetch } = globalThis;
  t.mock.method(globalThis, "fetch", (address, init = {}) => {
    calls.push({ url: new URL(address), method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body });
    return fetch(address, init);
  });
  assert.equal((await inbox(l, follow)).status, 202);
  const { publicKey } = await (await ap(l, "/ap/c/general")).json();
  const signed = calls.filter(({ headers }) => headers.has("Signature"));
  assert.deepEqual(signed.map(({ method }) => method).sort(), ["GET", "POST"]);
  for (const { url, method, headers, body } of signed) {
    const { headers: names, signature } = parseSignatureHeader(headers.get("Signature"));
    const lines = names.map((name) => name + ": " + (name === "(request-target)" ? `${method.toLowerCase()} ${url.pathname}${url.search}` : headers.get(name)));
    assert.ok(createVerify("RSA-SHA256").update(lines.join("\n")).verify(publicKey.publicKeyPem, signature, "base64"), method);
    if (body) assert.equal(headers.get("Digest"), "SHA-256=" + createHash("sha256").update(body).digest("base64"));
  }
});

test("sharing made-up addresses can't have us ask one server, or many, over and over", async (t) => {
  const l = await lab(t);
  l.post(100, ANN);
  const hits = new Map();
  l.env.POST_WRITE_RATE_LIMITER = { limit: async ({ key }) => { hits.set(key, (hits.get(key) ?? 0) + 1); return { success: hits.get(key) <= 20 }; } };
  const share = async (id) => (await inbox(l, { type: "Announce", object: { type: "Note", id, inReplyTo: `${ORIGIN}/ap/p/100` } })).status;
  const statuses = [];
  for (let i = 0; i < 25; i += 1) statuses.push(await share(`https://host-${i}.example/x`));
  assert.equal(l.asked.filter((url) => url !== ACTOR).length, 20);
  assert.equal(statuses.at(-1), 429);
  l.asked.length = 0;
  hits.clear();
  await share("https://admin.forum.test/x");
  assert.deepEqual(l.asked, [], "never a name under our own");
});

test("a Follow's answer never repeats what was sent with it", async (t) => {
  const l = await lab(t);
  assert.equal((await inbox(l, { ...follow, junk: "x".repeat(200_000) })).status, 202);
  assert.deepEqual([l.sent[0].body.type, Object.keys(l.sent[0].body.object).sort()], ["Accept", ["actor", "id", "object", "type"]]);
  const headers = [];
  const { fetch } = globalThis;
  t.mock.method(globalThis, "fetch", (url, init) => {
    if (init?.method === "POST") headers.push(init.headers.get("Signature"));
    return fetch(url, init);
  });
  for (const object of [`${ORIGIN}/ap/u/1",headers="date`, `${ORIGIN}/ap/u/1\r\nX: y`, `${ORIGIN}/ap/${"x".repeat(700)}`]) {
    assert.equal((await inbox(l, { type: "Follow", object })).status, 202, object.slice(0, 60));
  }
  assert.equal(headers.length, 2, "one that is too long gets no answer");
  for (const header of headers) assert.match(header, /^keyId="https:\/\/forum\.test\/ap\/actor#main-key",algorithm/);
});
