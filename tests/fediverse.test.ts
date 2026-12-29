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

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import worker from "../worker.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { ORIGIN, call, forgeSession, now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { sweepFediverse } from "../api/fediverse/outbox.ts";

// A fake remote server: one actor with a real RSA key, served through
// FEDI_FETCH, and a log of everything the forum POSTs out.
const REMOTE = "https://lemmy.example";
const ACTOR = REMOTE + "/u/alice";
const INBOX = REMOTE + "/inbox";
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicPem = keys.publicKey.export({ type: "spki", format: "pem" }).toString();

interface Sent { url: string; body: Record<string, unknown> }
interface Lab { env: TestEnv; sent: Sent[]; owner: number; ownerSession: ReturnType<typeof forgeSession> }

async function lab(): Promise<Lab> {
  const sent: Sent[] = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.method === "GET" && request.url === ACTOR) {
      return Response.json({
        "@context": ["https://www.w3.org/ns/activitystreams", "https://w3id.org/security/v1"],
        id: ACTOR, type: "Person", preferredUsername: "alice", name: "Alice", inbox: INBOX, endpoints: { sharedInbox: INBOX },
        publicKey: { id: ACTOR + "#main-key", owner: ACTOR, publicKeyPem: publicPem },
      }, { headers: { "Content-Type": "application/activity+json" } });
    }
    if (request.method === "POST") {
      sent.push({ url: request.url, body: JSON.parse(await request.text()) as Record<string, unknown> });
      return new Response(null, { status: 202 });
    }
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
  const env = makeEnv({ FEDI_FETCH: fakeFetch, SITE_ORIGIN: ORIGIN });
  const owner = await seedUser(env.__sqlite, { username: "fedowner", role: "admin" });
  return { env, sent, owner, ownerSession: forgeSession(env.__sqlite, owner) };
}

async function turnOn(l: Lab): Promise<void> {
  const res = await call(l.env, "/api/admin/fediverse", { method: "PUT", body: { enabled: true }, session: l.ownerSession });
  assert.equal(res.status, 200, await res.clone().text());
}

// A signed inbox POST, the way Mastodon/Lemmy send one.
function signedPost(path: string, activity: Record<string, unknown>, signer = ACTOR): Request {
  const body = JSON.stringify(activity);
  const url = new URL(ORIGIN + path);
  const date = new Date().toUTCString();
  const digest = "SHA-256=" + createHash("sha256").update(body).digest("base64");
  const contentType = "application/activity+json";
  const lines = ["(request-target): post " + url.pathname, "host: " + url.host, "date: " + date, "digest: " + digest, "content-type: " + contentType];
  const signature = createSign("RSA-SHA256").update(lines.join("\n")).sign(keys.privateKey, "base64");
  return new Request(url, {
    method: "POST", body,
    headers: {
      Host: url.host, Date: date, Digest: digest, "Content-Type": contentType,
      Signature: `keyId="${signer}#main-key",algorithm="rsa-sha256",headers="(request-target) host date digest content-type",signature="${signature}"`,
    },
  });
}
const ctx = { waitUntil() {} } as unknown as ExecutionContext;
const inbox = (l: Lab, path: string, activity: Record<string, unknown>) => worker.fetch(signedPost(path, activity), l.env, ctx);
const ap = (l: Lab, path: string) => worker.fetch(new Request(ORIGIN + path, { headers: { Accept: "application/activity+json" } }), l.env, ctx);
// Posts must be past the 30 s grace before the sweep notes them.
const age = (l: Lab, id: number) => l.env.__sqlite.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run(now() - 120, id);

test("everything is 404 until the owner turns federation on, and only the owner can", async () => {
  const l = await lab();
  assert.equal((await ap(l, "/.well-known/webfinger?resource=acct:general@wempos-forum.com")).status, 404);
  assert.equal((await ap(l, "/ap/c/general")).status, 404);
  assert.equal((await inbox(l, "/ap/inbox", { id: REMOTE + "/a/1", type: "Follow", actor: ACTOR, object: ORIGIN + "/ap/c/general" })).status, 404);
  const admin = await seedUser(l.env.__sqlite, { username: "fedadmin", role: "moderator" });
  const denied = await call(l.env, "/api/admin/fediverse", { method: "PUT", body: { enabled: true }, session: forgeSession(l.env.__sqlite, admin) });
  assert.equal(denied.status, 403);
  await turnOn(l);
  const finger = await ap(l, "/.well-known/webfinger?resource=acct:general@wempos-forum.com");
  assert.equal(finger.status, 200);
  const jrd = await finger.json<{ links: { rel: string; href: string }[] }>();
  assert.equal(jrd.links.find((link) => link.rel === "self")?.href, ORIGIN + "/ap/c/general");
  const group = await (await ap(l, "/ap/c/general")).json<{ type: string; inbox: string; publicKey: { publicKeyPem: string } }>();
  assert.equal(group.type, "Group");
  assert.match(group.publicKey.publicKeyPem, /BEGIN PUBLIC KEY/);
  assert.equal((await ap(l, "/nodeinfo/2.1")).status, 200);
});

test("a sign-in-only forum never federates", async () => {
  const l = await lab();
  await turnOn(l);
  l.env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.login_required', 'true', ?) ON CONFLICT(key) DO UPDATE SET value = 'true'").run(now());
  assert.equal((await ap(l, "/ap/c/general")).status, 404);
});

test("only public posts by members who may federate are served", async () => {
  const l = await lab();
  await turnOn(l);
  const db = l.env.__sqlite;
  const ok = await seedUser(db, { username: "fedok" });
  const kid = await seedUser(db, { username: "fedkid" });
  const optOut = await seedUser(db, { username: "fedout" });
  const banned = await seedUser(db, { username: "fedbanned" });
  const pending = await seedUser(db, { username: "fedpending" });
  db.prepare("INSERT INTO kid_accounts (user_id, parent_email, created_at, updated_at) VALUES (?, 'p@example.com', ?, ?)").run(kid, now(), now());
  db.prepare("INSERT INTO fedi_member_prefs (user_id, opt_out, updated_at) VALUES (?, 1, ?)").run(optOut, now());
  seedBan(db, banned);
  db.prepare("INSERT INTO user_approvals (user_id, status, created_at) VALUES (?, 'pending', ?)").run(pending, now());
  const pub = seedPost(db, { authorId: ok, body: "hello fediverse" });
  const hidden = seedPost(db, { authorId: ok, body: "staff only", visibility: "hidden" });
  const unlisted = seedPost(db, { authorId: ok, body: "unlisted" });
  db.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', ?)").run("unlisted." + unlisted, now());
  const replyToHidden = seedPost(db, { authorId: ok, body: "reply under hidden", parentId: hidden });
  const byKid = seedPost(db, { authorId: kid, body: "kid" });
  const byOptOut = seedPost(db, { authorId: optOut, body: "opted out" });
  const byBanned = seedPost(db, { authorId: banned, body: "banned" });
  const byPending = seedPost(db, { authorId: pending, body: "pending" });
  const page = await ap(l, "/ap/p/" + pub);
  assert.equal(page.status, 200);
  assert.equal((await page.json<{ type: string }>()).type, "Page");
  for (const id of [hidden, unlisted, replyToHidden, byKid, byOptOut, byBanned, byPending]) {
    assert.equal((await ap(l, "/ap/p/" + id)).status, 404, "post " + id + " must not federate");
  }
  for (const id of [kid, optOut, banned, pending]) assert.equal((await ap(l, "/ap/u/" + id)).status, 404);
  assert.equal((await ap(l, "/ap/u/" + ok)).status, 200);
  // Content negotiation on the normal thread URL gives the same gate.
  assert.equal((await ap(l, "/posts/" + pub)).status, 200);
  assert.equal((await ap(l, "/posts/" + byKid)).status, 404);
});

test("follow, then new posts go out as Announce{Create}, and hiding one sends a Delete", async () => {
  const l = await lab();
  await turnOn(l);
  const follow = await inbox(l, "/ap/c/general/inbox", { id: REMOTE + "/a/f1", type: "Follow", actor: ACTOR, object: ORIGIN + "/ap/c/general" });
  assert.equal(follow.status, 202);
  const accept = l.sent.find((item) => item.body.type === "Accept");
  assert.ok(accept, "an Accept goes back");
  assert.equal(accept.url, INBOX);
  await sweepFediverse(l.env); // first pass sets the cursor, no backfill
  const author = await seedUser(l.env.__sqlite, { username: "fedwriter" });
  const post = seedPost(l.env.__sqlite, { authorId: author, body: "Title line\nand the body" });
  age(l, post);
  l.sent.length = 0;
  await sweepFediverse(l.env);
  const create = l.sent.find((item) => item.body.type === "Announce");
  assert.ok(create, "the board announces the new thread");
  const inner = create.body.object as { type: string; object: { type: string; name: string; id: string } };
  assert.equal(inner.type, "Create");
  assert.equal(inner.object.type, "Page");
  assert.equal(inner.object.name, "Title line");
  l.sent.length = 0;
  l.env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  await sweepFediverse(l.env);
  const del = l.sent.find((item) => item.body.type === "Announce" && (item.body.object as { type: string }).type === "Delete");
  assert.ok(del, "hiding the post sends a Delete on the next sweep");
});

test("outside replies come in, show under the thread, edit and delete; blocks stop them", async () => {
  const l = await lab();
  await turnOn(l);
  const author = await seedUser(l.env.__sqlite, { username: "fedhost" });
  const post = seedPost(l.env.__sqlite, { authorId: author, body: "Ask me anything" });
  const note = { id: REMOTE + "/comment/1", type: "Note", attributedTo: ACTOR, inReplyTo: ORIGIN + "/ap/p/" + post, content: "<p>hi from <b>lemmy</b></p>", to: ["https://www.w3.org/ns/activitystreams#Public"] };
  assert.equal((await inbox(l, "/ap/inbox", { id: REMOTE + "/a/c1", type: "Create", actor: ACTOR, object: note })).status, 202);
  let replies = await (await call(l.env, "/api/posts/" + post + "/fediverse-replies")).json<{ items: { text: string; actor: { handle: string } }[] }>();
  assert.equal(replies.items.length, 1);
  assert.equal(replies.items[0]?.text, "hi from lemmy");
  assert.equal(replies.items[0]?.actor.handle, "alice@lemmy.example");
  await inbox(l, "/ap/inbox", { id: REMOTE + "/a/u1", type: "Update", actor: ACTOR, object: { ...note, content: "<p>edited</p>" } });
  replies = await (await call(l.env, "/api/posts/" + post + "/fediverse-replies")).json<typeof replies>();
  assert.equal(replies.items[0]?.text, "edited");
  await inbox(l, "/ap/inbox", { id: REMOTE + "/a/d1", type: "Delete", actor: ACTOR, object: note.id });
  replies = await (await call(l.env, "/api/posts/" + post + "/fediverse-replies")).json<typeof replies>();
  assert.equal(replies.items.length, 0);
  // A like counts on the post.
  await inbox(l, "/ap/inbox", { id: REMOTE + "/a/l1", type: "Like", actor: ACTOR, object: ORIGIN + "/ap/p/" + post });
  const detail = await (await call(l.env, "/api/posts/" + post)).json<{ fediverseLikes?: number }>();
  assert.equal(detail.fediverseLikes, 1);
  // Block the server: later posts are dropped.
  const block = await call(l.env, "/api/admin/fediverse/blocks", { method: "POST", body: { kind: "domain", value: "lemmy.example" }, session: l.ownerSession });
  assert.equal(block.status, 201);
  await inbox(l, "/ap/inbox", { id: REMOTE + "/a/c2", type: "Create", actor: ACTOR, object: { ...note, id: REMOTE + "/comment/2" } });
  replies = await (await call(l.env, "/api/posts/" + post + "/fediverse-replies")).json<typeof replies>();
  assert.equal(replies.items.length, 0);
});

test("unsigned or tampered inbox posts are refused", async () => {
  const l = await lab();
  await turnOn(l);
  const plain = new Request(ORIGIN + "/ap/inbox", { method: "POST", body: "{}", headers: { "Content-Type": "application/activity+json" } });
  assert.equal((await worker.fetch(plain, l.env, ctx)).status, 401);
  const signed = signedPost("/ap/inbox", { id: REMOTE + "/a/x", type: "Like", actor: ACTOR, object: ORIGIN + "/ap/p/1" });
  const tampered = new Request(signed.url, { method: "POST", headers: signed.headers, body: JSON.stringify({ id: REMOTE + "/a/y", type: "Like", actor: ACTOR }) });
  assert.equal((await worker.fetch(tampered, l.env, ctx)).status, 401);
});

test("outside new threads wait for review; approving shows them", async () => {
  const l = await lab();
  await turnOn(l);
  const page = { id: REMOTE + "/post/9", type: "Page", attributedTo: ACTOR, name: "From lemmy", content: "<p>body</p>", audience: ORIGIN + "/ap/c/general", to: [ORIGIN + "/ap/c/general"] };
  await inbox(l, "/ap/c/general/inbox", { id: REMOTE + "/a/p9", type: "Create", actor: ACTOR, object: page });
  let board = await (await call(l.env, "/api/fediverse/boards/general")).json<{ items: { id: number }[] }>();
  assert.equal(board.items.length, 0);
  const queue = await (await call(l.env, "/api/admin/fediverse/remote-posts?status=pending", { session: l.ownerSession })).json<{ items: { id: number; title: string }[] }>();
  assert.equal(queue.items[0]?.title, "From lemmy");
  const approve = await call(l.env, "/api/admin/fediverse/remote-posts/" + queue.items[0]?.id + "/approve", { method: "POST", session: l.ownerSession });
  assert.equal(approve.status, 200);
  board = await (await call(l.env, "/api/fediverse/boards/general")).json<typeof board>();
  assert.equal(board.items.length, 1);
});

// Remote servers send an activity again after a 500; the retry must count.
test("an activity that failed halfway is handled when it is sent again", async (t) => {
  const l = await lab();
  await turnOn(l);
  t.mock.method(console, "error", () => {});
  const follow = { id: REMOTE + "/a/retry", type: "Follow", actor: ACTOR, object: ORIGIN + "/ap/c/general" };
  const followers = () => Number(l.env.__sqlite.prepare("SELECT COUNT(*) AS n FROM fedi_followers").get()?.n);
  l.env.__sqlite.exec("CREATE TRIGGER broken BEFORE INSERT ON fedi_followers BEGIN SELECT RAISE(ABORT, 'database hiccup'); END");
  assert.equal((await inbox(l, "/ap/inbox", follow)).status, 500);
  assert.equal(followers(), 0);
  l.env.__sqlite.exec("DROP TRIGGER broken");
  assert.equal((await inbox(l, "/ap/inbox", follow)).status, 202);
  assert.equal(followers(), 1);
  // Handled now: one more copy changes nothing.
  l.env.__sqlite.exec("DELETE FROM fedi_followers");
  assert.equal((await inbox(l, "/ap/inbox", follow)).status, 202);
  assert.equal(followers(), 0);
});

test("a copy that arrives while the first is still being handled is told to come back", async () => {
  const l = await lab();
  await turnOn(l);
  const follow = { id: REMOTE + "/a/busy", type: "Follow", actor: ACTOR, object: ORIGIN + "/ap/c/general" };
  const claim = l.env.__sqlite.prepare("INSERT OR REPLACE INTO fedi_seen (ap_id, seen_at) VALUES (?, ?)");
  claim.run(follow.id, -now());
  assert.equal((await inbox(l, "/ap/inbox", follow)).status, 503);
  // The Worker that claimed it died: after a minute the claim is free again.
  claim.run(follow.id, -(now() - 120));
  assert.equal((await inbox(l, "/ap/inbox", follow)).status, 202);
  assert.equal(Number(l.env.__sqlite.prepare("SELECT COUNT(*) AS n FROM fedi_followers").get()?.n), 1);
});
