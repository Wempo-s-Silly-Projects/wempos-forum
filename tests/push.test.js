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

// Phone notifications on the server: the encryption, a member's devices, and
// who gets a push about a post. Every key here is made fresh for the run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { base64Url, fromBase64Url, sha256Hex } from "../api/core/crypto.js";
import { SIGNATURE_SECONDS, encryptPush, isPushEndpoint, pushSender, vapidAuthorization, vapidKeysFrom } from "../api/core/web-push.js";
import { MOST_DEVICES, MOST_SENDS, pushAboutPost } from "../api/push.js";
import { ADMIN, ANN, BANNED, BLOCKED, BOB, NOW, forum } from "./helpers/forum.js";

const encoder = new TextEncoder();
const FCM = "https://fcm.googleapis.com/fcm/send/";

// ---- a push service and browsers that aren't there --------------------------------

async function keyPair() {
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const point = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
  return { privateKey, point, publicText: base64Url(point), privateText: (await crypto.subtle.exportKey("jwk", privateKey)).d };
}

async function ownerKeys() {
  const { publicText, privateText } = await keyPair();
  return { VAPID_PUBLIC_KEY: publicText, VAPID_PRIVATE_KEY: privateText, VAPID_SUBJECT: "mailto:owner@example.com" };
}

/** What a browser hands over, and how it reads what it gets. */
async function browser(name) {
  const own = await keyPair();
  const secret = crypto.getRandomValues(new Uint8Array(16));
  const derive = async (salt, input, info, size) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info },
    await crypto.subtle.importKey("raw", input, "HKDF", false, ["deriveBits"]), size * 8));
  return {
    endpoint: FCM + name,
    device: { endpoint: FCM + name, keys: { p256dh: own.publicText, auth: base64Url(secret) }, label: "Firefox · Android" },
    async read(body) {
      const [salt, theirs, sealed] = [body.slice(0, 16), body.slice(21, 21 + body[20]), body.slice(21 + body[20])];
      const theirKey = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, own.privateKey, 256));
      const input = await derive(secret, shared, Uint8Array.from([...encoder.encode("WebPush: info\0"), ...own.point, ...theirs]), 32);
      const key = await crypto.subtle.importKey("raw", await derive(salt, input, encoder.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
      const iv = await derive(salt, input, encoder.encode("Content-Encoding: nonce\0"), 12);
      const text = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, sealed));
      assert.equal(text.at(-1), 2, "the end of the only record");
      return JSON.parse(new TextDecoder().decode(text.slice(0, -1)));
    },
  };
}

/** The small forum with the owner's keys in, and what the push service got. */
async function world({ isSetUp = true, status = () => 201 } = {}) {
  const site = await forum();
  const sent = [];
  Object.assign(site.env, isSetUp ? await ownerKeys() : {}, {
    PUSH_FETCH: async (url, { headers, body }) => {
      sent.push({ url, headers: new Headers(headers), body });
      return new Response(null, { status: status(url) });
    },
  });
  const turnOn = async (asker, name) => {
    const phone = await browser(name);
    const { status: answer, body } = await asker("me/push/subscriptions", "POST", phone.device);
    assert.equal(answer, 201, JSON.stringify(body));
    return phone;
  };
  const count = (what, ...binds) => site.run(`SELECT COUNT(*) AS n FROM ${what}`, ...binds)[0].n;
  const ping = (userId, target, reply, label = null) =>
    site.run("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) VALUES (?, ?, ?, ?, ?)", userId, target, reply, NOW, label);
  const ban = (userId) => site.run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', 1, ?)", userId, NOW);
  return { ...site, sent, turnOn, count, ping, ban };
}

const names = ({ body }) => body.devices.map(({ label }) => label);

// ---- the encryption ---------------------------------------------------------------

test("the RFC 8291 example comes out byte for byte", async () => {
  // Printed in the RFC's section 5: the browser's public key, then its shared part.
  const [p256dh, auth] = ["BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "BTBZMqHH6r4Tts7J_aSIgg"];
  const body = await encryptPush(fromBase64Url("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24"), { p256dh, auth }, {
    salt: fromBase64Url("DGv6ra1nlYgDCS1FRnbzlw"),
    point: fromBase64Url("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"),
    scalar: fromBase64Url("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
  });
  assert.equal(base64Url(body), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("only the browser it's for can read it, and what makes no sense is refused", async () => {
  const phone = await browser("x");
  assert.deepEqual(await phone.read(await encryptPush(encoder.encode('{"hi":"there"}'), phone.device.keys)), { hi: "there" });
  await assert.rejects(encryptPush(encoder.encode("x"), { ...phone.device.keys, auth: "short" }));
  await assert.rejects(encryptPush(new Uint8Array(4000), phone.device.keys), /too long/);
});

test("the signature names the push service, runs out within a day and checks out", async () => {
  const keys = vapidKeysFrom(await ownerKeys());
  const [, head, claims, signature, key] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(await vapidAuthorization("https://fcm.googleapis.com", keys, NOW));
  const open = (part) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
  assert.deepEqual(open(head), { typ: "JWT", alg: "ES256" });
  assert.deepEqual(open(claims), { aud: "https://fcm.googleapis.com", exp: NOW + SIGNATURE_SECONDS, sub: "mailto:owner@example.com" });
  assert.ok(SIGNATURE_SECONDS <= 86400);
  assert.equal(key, keys.publicKey);
  const check = await crypto.subtle.importKey("raw", fromBase64Url(key), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, check, fromBase64Url(signature), encoder.encode(`${head}.${claims}`)));
});

test("one signature does for a service for an hour, then there's a new one", async () => {
  const keys = vapidKeysFrom(await ownerKeys());
  const phones = await Promise.all(["a", "b"].map(browser));
  const seen = [];
  const fetcher = async (url, { headers }) => {
    seen.push(headers.Authorization);
    return new Response(null, { status: 201 });
  };
  for (const now of [NOW, NOW + 60, NOW + 3601]) {
    const send = pushSender(keys, { fetcher, now });
    await Promise.all(phones.map(({ endpoint, device }) => send({ endpoint, ...device.keys }, { type: "test" })));
  }
  assert.equal(seen.length, 6);
  assert.equal(new Set(seen.slice(0, 4)).size, 1);
  assert.equal(new Set(seen).size, 2);
});

test("a missing or broken secret leaves it off", async () => {
  const good = await ownerKeys();
  assert.ok(vapidKeysFrom(good));
  for (const wrong of [{ VAPID_SUBJECT: "" }, { VAPID_SUBJECT: "owner@example.com" }, { VAPID_PRIVATE_KEY: "short" }, { VAPID_PUBLIC_KEY: good.VAPID_PRIVATE_KEY }, { VAPID_PUBLIC_KEY: "%%" }]) {
    assert.equal(vapidKeysFrom({ ...good, ...wrong }), null, Object.keys(wrong)[0]);
  }
  assert.equal(vapidKeysFrom({}), null);
});

test("only real push services are called", async () => {
  for (const fine of [`${FCM}x`, "https://updates.push.services.mozilla.com/wpush/v2/a", "https://web.push.apple.com/a", "https://wns2-par02p.notify.windows.com/w/?token=a"]) {
    assert.ok(isPushEndpoint(fine), fine);
  }
  for (const wrong of ["http://fcm.googleapis.com/x", "https://evil.test/x", "https://fcm.googleapis.com.evil.test/x", "https://notfcm.googleapis.com/x",
    "https://a:b@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://127.0.0.1/x", "nope", null, 5, FCM + "a".repeat(1100)]) {
    assert.ok(!isPushEndpoint(wrong), String(wrong).slice(0, 60));
  }
  const send = pushSender(vapidKeysFrom(await ownerKeys()), { fetcher: () => assert.fail("asked"), now: NOW });
  assert.equal(await send({ endpoint: "https://evil.test/x" }, {}), 0);
});

// ---- before it's set up -----------------------------------------------------------

const NOT_YET = { configured: false, publicKey: null, prefs: { reply: true, mention: true }, devices: [] };

test("without the owner's keys nothing is stored or sent", async () => {
  const site = await world({ isSetUp: false });
  const { status, body } = await site.ann("me/push");
  assert.equal(status, 200);
  assert.deepEqual(body, NOT_YET);
  assert.equal((await site.ann("me/push/subscriptions", "POST", (await browser("x")).device)).status, 503);
  assert.equal((await site.ann("me/push/test", "POST", {})).status, 503);
  site.post(10, ANN);
  assert.equal((await site.bob("posts/10/replies", "POST", { body: "hi" })).status, 201);
  assert.equal(site.count("push_subscriptions"), 0);
  assert.equal(site.sent.length, 0);
});

test("before migration 0134 it just isn't set up yet, and everything else works", async () => {
  const site = await world();
  for (const name of ["push_subscriptions", "push_prefs", "push_daily"]) site.run(`DROP TABLE ${name}`);
  assert.deepEqual((await site.ann("me/push")).body, NOT_YET);
  assert.equal((await site.guest("me/push")).status, 401);
  assert.deepEqual((await site.owner("admin/push-stats?days=7")).body, { days: 7, configured: false, membersOn: 0, membersSignedIn: 0, daily: [] });
  assert.equal((await site.ann("admin/push-stats?days=7")).status, 403);
  for (const [path, method, sent] of [["prefs", "PUT", { reply: true, mention: true }], ["unsubscribe", "POST", { endpoint: `${FCM}x` }], ["subscriptions", "POST", (await browser("x")).device]]) {
    assert.equal((await site.ann(`me/push/${path}`, method, sent)).status, 503, path);
  }
  site.post(10, ANN);
  assert.equal((await site.bob("posts/10/replies", "POST", { body: "hi" })).status, 201);
  assert.equal((await site.ann("me/export")).status, 200);
  assert.equal((await site.ann("auth/logout", "POST", {})).status, 204);
});

// ---- a member's devices -----------------------------------------------------------

test("who may turn it on", async () => {
  const site = await world();
  const { device } = await browser("x");
  assert.equal((await site.guest("me/push")).status, 401);
  assert.equal((await site.guest("me/push/subscriptions", "POST", device)).status, 401);
  assert.equal((await site.ann("me/push/subscriptions", "POST", device, { "X-CSRF-Token": "wrong" })).status, 403);
  assert.equal((await (await site.as(BANNED))("me/push/subscriptions", "POST", device)).status, 403);
  assert.equal((await site.ann("me/push/subscriptions")).status, 405);
  for (const wrong of [{ endpoint: "https://evil.test/x" }, { keys: null }, { keys: { ...device.keys, auth: "x" } }, { keys: { ...device.keys, p256dh: 5 } }]) {
    assert.equal((await site.ann("me/push/subscriptions", "POST", { ...device, ...wrong })).status, 400);
  }
  assert.equal(site.count("push_subscriptions"), 0);
  const { status, body } = await site.ann("me/push/subscriptions", "POST", device);
  assert.equal(status, 201);
  assert.deepEqual(Object.keys(body.devices[0]).sort(), ["createdAt", "id", "label", "lastSuccessAt"], "never the address or the keys");
  assert.equal(body.devices[0].label, "Firefox · Android");
});

test("a device is only the member's own to see and take off", async () => {
  const site = await world();
  const phone = await site.turnOn(site.ann, "a");
  const { id } = (await site.ann("me/push")).body.devices[0];
  assert.deepEqual((await site.bob("me/push")).body.devices, []);
  assert.equal((await site.bob(`me/push/subscriptions/${id}`, "DELETE")).status, 200);
  assert.equal((await site.bob("me/push/unsubscribe", "POST", { endpoint: phone.endpoint })).status, 200);
  assert.equal(site.count("push_subscriptions"), 1, "Bob touched nothing of Ann's");
  assert.deepEqual((await site.ann("me/push/unsubscribe", "POST", { endpoint: phone.endpoint })).body.devices, []);
  await site.turnOn(site.ann, "b");
  const [again] = (await site.ann("me/push")).body.devices;
  assert.deepEqual((await site.ann(`me/push/subscriptions/${again.id}`, "DELETE")).body.devices, []);
  // A banned member can still get rid of theirs.
  await site.turnOn(site.bob, "c");
  site.ban(BOB);
  assert.equal((await site.bob("me/push/unsubscribe", "POST", { endpoint: `${FCM}c` })).status, 200);
  assert.equal(site.count("push_subscriptions"), 0);
});

test("ten devices at most, and a browser belongs to who turned it on last", async () => {
  const site = await world();
  const moving = await site.turnOn(site.bob, "moves");
  for (let number = 0; number < MOST_DEVICES + 1; number += 1) await site.turnOn(site.ann, `ann-${number}`);
  assert.equal(site.count("push_subscriptions WHERE user_id = ?", ANN), MOST_DEVICES);
  assert.equal(site.count("push_subscriptions WHERE endpoint = ?", `${FCM}ann-0`), 0, "the oldest went");
  assert.equal((await site.ann("me/push/subscriptions", "POST", moving.device)).status, 201);
  assert.deepEqual(site.run("SELECT user_id FROM push_subscriptions WHERE endpoint = ?", moving.endpoint).map((row) => row.user_id), [ANN], "it stays, though its row is older");
  assert.equal(site.count("push_subscriptions WHERE user_id = ?", ANN), MOST_DEVICES);
});

test("a swapped device takes the old one's place and name, never someone else's", async () => {
  const site = await world();
  const [old, theirs] = [await site.turnOn(site.ann, "old"), await site.turnOn(site.bob, "bob")];
  const { endpoint, keys } = (await browser("new")).device;
  assert.deepEqual(names(await site.ann("me/push/subscriptions", "POST", { endpoint, keys, replaces: old.endpoint })), ["Firefox · Android"]);
  assert.equal(site.count("push_subscriptions WHERE endpoint = ?", old.endpoint), 0);
  const next = (await browser("newer")).device;
  assert.deepEqual(names(await site.ann("me/push/subscriptions", "POST", { endpoint: next.endpoint, keys: next.keys, replaces: theirs.endpoint })), ["Firefox · Android", ""]);
  assert.equal(site.count("push_subscriptions WHERE endpoint = ?", theirs.endpoint), 1);
});

test("what may buzz: all on at first, strict, and kept", async () => {
  const site = await world();
  assert.deepEqual((await site.ann("me/push")).body.prefs, { reply: true, mention: true });
  for (const wrong of [{ reply: "yes", mention: true }, { reply: true }, {}]) assert.equal((await site.ann("me/push/prefs", "PUT", wrong)).status, 400);
  assert.deepEqual((await site.ann("me/push/prefs", "PUT", { reply: false, mention: true })).body, { prefs: { reply: false, mention: true } });
  assert.deepEqual((await site.ann("me/push")).body.prefs, { reply: false, mention: true });
});

test("the download has names, times and choices, but no way to reach the phone", async () => {
  const site = await world();
  const phone = await site.turnOn(site.ann, "secret-address");
  await site.ann("me/push/prefs", "PUT", { reply: true, mention: false });
  const { body } = await site.ann("me/export");
  assert.deepEqual(body.settings.pushPrefs, { reply: true, mention: false });
  assert.deepEqual(body.pushDevices.map(({ label }) => label), ["Firefox · Android"]);
  const text = JSON.stringify(body);
  for (const secret of ["secret-address", phone.device.keys.p256dh, phone.device.keys.auth]) assert.ok(!text.includes(secret));
});

// ---- who gets a push --------------------------------------------------------------

test("a reply buzzes the post's author and says who and where", async () => {
  const site = await world();
  const phone = await site.turnOn(site.ann, "a");
  await site.turnOn(site.bob, "b");
  site.post(10, ANN);
  const { status, body } = await site.bob("posts/10/replies", "POST", { body: "my secret plans" });
  assert.equal(status, 201);
  assert.equal(site.sent.length, 1);
  const [{ url, headers, body: sealed }] = site.sent;
  assert.equal(url, phone.endpoint);
  assert.equal(headers.get("Content-Encoding"), "aes128gcm");
  assert.match(headers.get("Authorization"), /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  assert.ok(Number(headers.get("TTL")) > 0);
  const { at, ...message } = await phone.read(sealed);
  assert.ok(Math.abs(at - NOW) < 60);
  // No word of the reply itself: a lock screen shows it to anyone.
  assert.deepEqual(message, { type: "reply", actor: "Bob", url: "/posts/10", tag: `post-${body.id}` });
  assert.ok(site.run("SELECT last_success_at AS at FROM push_subscriptions WHERE endpoint = ?", phone.endpoint)[0].at > 0);
});

test("a mention goes by its own switch, a followed post by the replies switch", async () => {
  const site = await world();
  const phone = await site.turnOn(site.ann, "a");
  await site.ann("me/push/prefs", "PUT", { reply: false, mention: true });
  assert.equal((await site.bob("posts", "POST", { body: "hey @Ann look", board: "general" })).status, 201);
  assert.equal(site.sent.length, 1);
  assert.equal((await phone.read(site.sent[0].body)).type, "mention");
  await site.ann("me/push/prefs", "PUT", { reply: true, mention: false });
  assert.equal((await site.bob("posts", "POST", { body: "hey again @Ann", board: "general" })).status, 201);
  assert.equal(site.sent.length, 1, "mentions are off now");
  site.post(20, BOB);
  site.run("INSERT INTO thread_subscriptions (user_id, post_id, created_at) VALUES (?, 20, ?)", ANN, NOW);
  assert.equal((await site.admin("posts/20/replies", "POST", { body: "a reply for whoever follows" })).status, 201);
  assert.equal(site.sent.length, 2);
  assert.equal((await phone.read(site.sent[1].body)).type, "thread");
});

test("muting the notification mutes the phone", async () => {
  const site = await world();
  await site.turnOn(site.ann, "a");
  site.post(10, ANN);
  assert.equal((await site.ann("me/notification-prefs", "PUT", { muted: ["reply"] })).status, 200);
  assert.equal((await site.bob("posts/10/replies", "POST", { body: "hi" })).status, 201);
  assert.equal(site.sent.length, 0);
});

test("a post they can't see never buzzes, staff included", async () => {
  const site = await world();
  await site.turnOn(site.ann, "a");
  await site.turnOn(site.admin, "admin");
  site.post(10, ANN);
  site.post(11, BOB, { parent: 10, visibility: "hidden" });
  site.post(20, ANN, { visibility: "hidden" });
  site.post(21, BOB, { parent: 20 });
  site.post(12, BLOCKED, { parent: 10 });
  site.post(13, BANNED, { parent: 10 });
  site.post(14, BOB, { parent: 10 });
  const about = (postId, author) => pushAboutPost(site.env, { postId, author: { id: author, username: "x" } });
  for (const [reader, reply] of [[ANN, 11], [ADMIN, 11], [ANN, 21], [ADMIN, 21], [ANN, 12], [ANN, 13], [ADMIN, 13]]) site.ping(reader, 10, reply);
  for (const [reply, author] of [[11, BOB], [21, BOB], [12, BLOCKED], [13, BANNED], [999_999, BOB]]) await about(reply, author);
  assert.equal(site.sent.length, 0);
  site.ping(ADMIN, 10, 14);
  await about(14, BOB);
  assert.equal(site.sent.length, 1, "one they can see does");
});

test("a post that waits for staff buzzes nobody", async () => {
  const site = await world();
  await site.turnOn(site.ann, "a");
  site.post(10, ANN);
  site.switchOn("approve-post-count");
  site.setting("approve_post_count", 1);
  assert.equal((await site.bob("posts/10/replies", "POST", { body: "hi" })).status, 202);
  assert.equal(site.sent.length, 0);
});

test("a reply a program writes through /mcp buzzes like anyone's", async () => {
  const site = await world();
  const phone = await site.turnOn(site.ann, "a");
  site.post(10, ANN);
  site.env.AGENT_TOKENS = JSON.stringify({ [await sha256Hex("agent-of-bob-xxxxxxxx")]: BOB });
  const { status, body } = await site.guest("../mcp", "POST",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "reply", arguments: { post_id: 10, body: "beep" } } },
    { Authorization: "Bearer agent-of-bob-xxxxxxxx", Accept: "application/json, text/event-stream" });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(site.sent.length, 1, JSON.stringify(body));
  assert.equal((await phone.read(site.sent[0].body)).actor, "Bob");
});

test("it stops when the sign-in it was turned on in ends, and a banned member gets none", async () => {
  const site = await world();
  await site.turnOn(site.ann, "a");
  site.post(10, ANN);
  site.post(11, BOB, { parent: 10 });
  site.ping(ANN, 10, 11);
  const push = () => pushAboutPost(site.env, { postId: 11, author: { id: BOB, username: "Bob" } });
  assert.equal((await site.ann("auth/logout", "POST", {})).status, 204);
  assert.equal(site.count("push_subscriptions"), 0, "gone with the sign-in");
  await site.turnOn(await site.as(ANN), "b");
  const signedInUntil = (when) => site.run("UPDATE sessions SET expires_at = ? WHERE user_id = ?", when, ANN);
  signedInUntil(NOW - 5);
  await push();
  assert.equal(site.sent.length, 0);
  signedInUntil(NOW + 5000);
  site.ban(ANN);
  await push();
  assert.equal(site.sent.length, 0);
  site.run("DELETE FROM bans WHERE user_id = ?", ANN);
  await push();
  assert.equal(site.sent.length, 1);
});

test("the sends go to people before second devices, and to whom it's about first", async () => {
  const site = await world();
  site.post(10, ANN);
  site.post(11, BOB, { parent: 10 });
  const add = async (userId, name) => {
    await site.turnOn(await site.as(userId), name);
  };
  for (const name of ["ann-old", "ann-new"]) await add(ANN, name);
  for (let number = 0; number < MOST_SENDS + 3; number += 1) {
    const id = 100 + number;
    site.run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', ?, 'member')", id, `Fan${number}`, `fan${number}`, NOW);
    await add(id, `fan-${number}`);
    site.ping(id, 10, 11, number === MOST_SENDS + 2 ? "You were mentioned by Bob" : null);
  }
  site.ping(ANN, 10, 11);
  await pushAboutPost(site.env, { postId: 11, author: { id: BOB, username: "Bob" } });
  const got = site.sent.map(({ url }) => url.slice(FCM.length));
  assert.equal(got.length, MOST_SENDS);
  assert.ok(got.includes(`fan-${MOST_SENDS + 2}`), "mentioned");
  assert.ok(got.includes("ann-new"), "answered");
  assert.ok(!got.includes("ann-old"));
});

test("a device the push service says is gone goes, any other trouble keeps it", async () => {
  const site = await world({ status: (url) => ({ gone: 410, missing: 404 })[url.slice(FCM.length)] ?? 500 });
  for (const name of ["gone", "missing", "flaky"]) await site.turnOn(site.ann, name);
  const { status, body } = await site.ann("me/push/test", "POST", {});
  assert.equal(status, 200);
  assert.deepEqual([body.sent, body.removed, body.devices.length], [0, 2, 1]);
  assert.deepEqual(site.run("SELECT endpoint FROM push_subscriptions").map((row) => row.endpoint), [`${FCM}flaky`]);
});

// ---- the desk's totals ------------------------------------------------------------

test("staff see totals per day, tests aside, and a tap counts for an hour", async () => {
  const site = await world({ status: (url) => (url.endsWith("gone") ? 410 : 201) });
  await site.turnOn(site.ann, "a");
  await site.turnOn(site.ann, "gone");
  site.post(10, ANN);
  assert.equal((await site.bob("posts/10/replies", "POST", { body: "hi" })).status, 201);
  await site.ann("me/push/test", "POST", {});
  const now = Math.floor(Date.now() / 1000);
  for (const wrong of [{ type: "test", at: now }, { type: "dm", at: now }, { type: "reply", at: now - 3700 }, { type: "reply", at: now + 600 }, { type: "reply" }]) {
    assert.equal((await site.ann("me/push/opened", "POST", wrong)).status, 400, JSON.stringify(wrong));
  }
  for (let taps = 0; taps < 3; taps += 1) assert.equal((await site.ann("me/push/opened", "POST", { type: "reply", at: now })).status, 200);
  const { status, body } = await site.admin("admin/push-stats?days=30");
  assert.equal(status, 200);
  assert.deepEqual(body.daily.map(({ sent, failed, opened }) => ({ sent, failed, opened })), [{ sent: 1, failed: 1, opened: 1 }], "never more taps than were sent");
  assert.equal(body.membersOn, 1);
  assert.ok(body.membersSignedIn >= 4);
  assert.equal(body.configured, true);
  assert.equal((await site.admin("admin/push-stats?days=5")).status, 400);
  assert.equal((await site.bob("admin/push-stats")).status, 403);
  assert.equal((await site.guest("admin/push-stats")).status, 401);
});
