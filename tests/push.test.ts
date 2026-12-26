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

// Phone notifications (Web Push, migration 0134, api/push.ts): RFC 8291
// encryption against the RFC's own vector, the VAPID JWT, the routes' auth,
// the inert-without-keys rule, the lock-screen privacy default, blocks,
// hidden posts, and 404/410 cleanup. Push services are faked through
// env.PUSH_FETCH; each test decrypts what "the phone" got.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { makeEnv, makeLimiters, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import {
  base64UrlDecode, base64UrlEncode, encryptPayload, isAllowedPushEndpoint, vapidAuthorization, vapidKeysFrom,
} from "../api/core/web-push.ts";
import { MAX_PUSH_SENDS_PER_EVENT, dmPayload, scheduleDmPush, schedulePostPush } from "../api/push.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const enc = new TextEncoder();
const dec = new TextDecoder();
type Db = TestEnv["__sqlite"];

// ---- helpers ----------------------------------------------------------------

async function p256Pair() {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey) as JsonWebKey;
  return { pair, publicB64: base64UrlEncode(raw), privateB64: String(jwk.d) };
}

// Test-only VAPID keys, made fresh each run (never committed).
async function vapidEnv() {
  const { publicB64, privateB64 } = await p256Pair();
  return { VAPID_PUBLIC_KEY: publicB64, VAPID_PRIVATE_KEY: privateB64, VAPID_SUBJECT: "mailto:owner@example.com" };
}

// A fake "browser": its push keys, plus decrypting what the push service got.
async function fakeBrowser(endpoint: string) {
  const ua = await p256Pair();
  const auth = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));
  return {
    endpoint,
    json: { endpoint, keys: { p256dh: ua.publicB64, auth }, label: "Firefox · Android" },
    async decrypt(body: Uint8Array): Promise<Record<string, unknown>> {
      const salt = body.slice(0, 16);
      const idLen = body[20] ?? 0;
      const asPublic = body.slice(21, 21 + idLen);
      const cipher = body.slice(21 + idLen);
      const asKey = await crypto.subtle.importKey("raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
      const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, ua.pair.privateKey, 256));
      const hk = async (s: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) => new Uint8Array(await crypto.subtle.deriveBits(
        { name: "HKDF", hash: "SHA-256", salt: s, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), len * 8));
      const uaPub = base64UrlDecode(ua.publicB64);
      const ikm = await hk(base64UrlDecode(auth), secret, new Uint8Array([...enc.encode("WebPush: info\0"), ...uaPub, ...asPublic]), 32);
      const cek = await hk(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
      const nonce = await hk(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
      const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, key, cipher));
      assert.equal(plain[plain.length - 1], 2, "last-record padding delimiter");
      return JSON.parse(dec.decode(plain.slice(0, -1))) as Record<string, unknown>;
    },
  };
}

type Sent = { url: string; headers: Headers; body: Uint8Array };
function fakePushService(status: (url: string) => number = () => 201) {
  const sent: Sent[] = [];
  const fetchFn: typeof fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    sent.push({ url, headers: new Headers(init?.headers), body: new Uint8Array(init?.body as Uint8Array) });
    return new Response(null, { status: status(url) });
  };
  return { sent, fetchFn };
}

async function world({ keys = true, status }: { keys?: boolean; status?: (url: string) => number } = {}) {
  const service = fakePushService(status);
  const env = makeEnv({ ...(keys ? await vapidEnv() : {}), PUSH_FETCH: service.fetchFn });
  const db = env.__sqlite;
  const id: Record<string, number> = {};
  for (const name of ["alice", "bob", "carol"]) id[name] = await seedUser(db, { username: name });
  const sessions = new Map<string, ForgedSession>();
  const session = (name: string) => {
    if (!sessions.has(name)) sessions.set(name, forgeSession(db, id[name] ?? 0));
    return sessions.get(name) as ForgedSession;
  };
  const tasks: Promise<unknown>[] = [];
  const context = { waitUntil: (task: Promise<unknown>) => { tasks.push(task); }, passThroughOnException() {} } as unknown as ExecutionContext;
  const settle = async () => { while (tasks.length) await tasks.shift(); };
  return { env, db, id, session, service, context, settle };
}
// One more signed-in browser for this member: what a device row belongs to.
function signIn(db: Db, userId: number): string {
  forgeSession(db, userId);
  return String((db.prepare("SELECT token_hash FROM sessions WHERE user_id = ? ORDER BY rowid DESC LIMIT 1").get(userId) as { token_hash: string }).token_hash);
}
type World = Awaited<ReturnType<typeof world>>;

const DEVICES = "/api/me/push/subscriptions";
async function subscribe(w: World, name: string, host = "fcm.googleapis.com") {
  const browser = await fakeBrowser(`https://${host}/fcm/send/${name}-${Math.random().toString(36).slice(2)}`);
  const res = await call(w.env, DEVICES, { method: "POST", body: browser.json, session: w.session(name) });
  assert.equal(res.status, 201, await res.clone().text());
  return browser;
}
const count = (db: Db, sql: string, ...args: (string | number)[]) => Number((db.prepare("SELECT COUNT(*) AS n FROM " + sql).get(...args) as { n: number }).n);

// ---- crypto -----------------------------------------------------------------

test("aes128gcm encryption matches the RFC 8291 section 5 / appendix A vector byte for byte", async () => {
  const body = await encryptPayload(
    base64UrlDecode("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24"),
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    "BTBZMqHH6r4Tts7J_aSIgg",
    {
      salt: base64UrlDecode("DGv6ra1nlYgDCS1FRnbzlw"),
      senderPublic: base64UrlDecode("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"),
      senderPrivate: base64UrlDecode("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
    },
  );
  assert.equal(base64UrlEncode(body),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  // 86-byte header + 42 bytes of padded text + 16-byte tag. (The RFC's
  // example header says Content-Length: 145; its own body decodes to 144.)
  assert.equal(body.length, 144);
});

test("random-key encryption round-trips through a browser-side decrypt", async () => {
  const browser = await fakeBrowser("https://fcm.googleapis.com/fcm/send/x");
  const body = await encryptPayload(enc.encode(JSON.stringify({ hi: "there" })), browser.json.keys.p256dh, browser.json.keys.auth);
  assert.deepEqual(await browser.decrypt(body), { hi: "there" });
});

test("VAPID: an ES256 JWT for the push service's origin, under 24h, with the subject, that verifies", async () => {
  const keys = vapidKeysFrom(await vapidEnv()) ?? assert.fail("keys");
  const at = 1_800_000_000;
  const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc?x=1", keys, at);
  const match = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header) ?? assert.fail(header);
  const [, h, c, s, k] = match as unknown as [string, string, string, string, string];
  assert.deepEqual(JSON.parse(dec.decode(base64UrlDecode(h))), { typ: "JWT", alg: "ES256" });
  const claims = JSON.parse(dec.decode(base64UrlDecode(c))) as { aud: string; exp: number; sub: string };
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.ok(claims.exp > at && claims.exp <= at + 24 * 3600);
  assert.equal(claims.sub, "mailto:owner@example.com");
  assert.equal(k, keys.publicKey);
  const signature = base64UrlDecode(s);
  assert.equal(signature.length, 64, "JWS ES256 is raw r||s");
  const verifyKey = await crypto.subtle.importKey("raw", base64UrlDecode(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifyKey, signature, enc.encode(h + "." + c)));
});

test("keys: any missing or malformed secret leaves the feature off", async () => {
  const good = await vapidEnv();
  assert.ok(vapidKeysFrom(good));
  assert.equal(vapidKeysFrom({}), null);
  assert.equal(vapidKeysFrom({ ...good, VAPID_SUBJECT: "" }), null);
  assert.equal(vapidKeysFrom({ ...good, VAPID_SUBJECT: "owner@example.com" }), null);
  assert.equal(vapidKeysFrom({ ...good, VAPID_PRIVATE_KEY: "short" }), null);
  assert.equal(vapidKeysFrom({ ...good, VAPID_PUBLIC_KEY: good.VAPID_PRIVATE_KEY }), null);
});

test("endpoints: only https push services (SSRF guard)", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a",
    "https://web.push.apple.com/a", "https://wns2-par02p.notify.windows.com/w/?token=a"]) assert.ok(isAllowedPushEndpoint(ok), ok);
  for (const bad of ["http://fcm.googleapis.com/a", "https://evil.example/a", "https://fcm.googleapis.com.evil.example/a",
    "https://user:pw@fcm.googleapis.com/a", "https://fcm.googleapis.com:8443/a", "https://localhost/a", "not a url", 7, null,
    "https://fcm.googleapis.com/" + "a".repeat(1100)]) assert.ok(!isAllowedPushEndpoint(bad), String(bad));
});

// ---- routes -----------------------------------------------------------------

test("no keys: GET says not configured, subscribing is a 503, nothing is stored or sent", async () => {
  const w = await world({ keys: false });
  const res = await call(w.env, "/api/me/push", { session: w.session("alice") });
  assert.equal(res.status, 200);
  const data = await res.json<{ configured: boolean; publicKey: unknown; devices: unknown[] }>();
  assert.equal(data.configured, false);
  assert.equal(data.publicKey, null);
  const browser = await fakeBrowser("https://fcm.googleapis.com/fcm/send/z");
  assert.equal((await call(w.env, DEVICES, { method: "POST", body: browser.json, session: w.session("alice") })).status, 503);
  assert.equal((await call(w.env, "/api/me/push/test", { method: "POST", session: w.session("alice") })).status, 503);
  // Even with a device row left over, nothing is sent.
  w.db.prepare("INSERT INTO push_subscriptions (user_id, session_hash, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(w.id.alice ?? 0, signIn(w.db, w.id.alice ?? 0), browser.endpoint, browser.json.keys.p256dh, browser.json.keys.auth, now());
  const root = seedPost(w.db, { authorId: w.id.alice ?? 0, body: "hi" });
  await call(w.env, `/api/posts/${root}/replies`, { method: "POST", body: { body: "yo" }, session: w.session("bob"), context: w.context });
  await w.settle();
  await schedulePostPush(w.env, null, { postId: root, actorId: w.id.bob ?? 0, actorUsername: "bob" });
  assert.equal(w.service.sent.length, 0);
  assert.equal(count(w.db, "push_subscriptions WHERE user_id = ?", w.id.alice ?? 0), 1);
});

// Beta or the live site may run this code before the owner has said yes to the
// migration: everything else carries on, and notifications say "not set up".
for (const keys of [false, true]) {
  test(`before migration 0134 (keys ${keys ? "set" : "not set"}): nothing breaks, notifications aren't set up yet`, async () => {
    const w = await world({ keys });
    for (const table of ["push_subscriptions", "push_prefs", "push_daily"]) w.db.exec("DROP TABLE " + table);
    w.db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(w.id.carol ?? 0);
    const alice = w.session("alice");

    const settings = await call(w.env, "/api/me/push", { session: alice });
    assert.equal(settings.status, 200);
    const data = await settings.json<{ configured: boolean; devices: unknown[] }>();
    assert.equal(data.configured, false);
    assert.deepEqual(data.devices, []);
    assert.equal((await call(w.env, "/api/me/push")).status, 401, "guests are still refused");

    const stats = await call(w.env, "/api/admin/push-stats?days=7", { session: w.session("carol") });
    assert.equal(stats.status, 200);
    assert.deepEqual((await stats.json<{ daily: unknown[] }>()).daily, []);
    assert.equal((await call(w.env, "/api/admin/push-stats?days=7", { session: alice })).status, 403);

    const prefs = { reply: true, mention: true, dm: true, dmPreview: "none" };
    assert.equal((await call(w.env, "/api/me/push/prefs", { method: "PUT", body: prefs, session: alice })).status, 503);
    assert.equal((await call(w.env, "/api/me/push/unsubscribe",
      { method: "POST", body: { endpoint: "https://fcm.googleapis.com/fcm/send/z" }, session: alice })).status, 503);

    const root = seedPost(w.db, { authorId: w.id.alice ?? 0, body: "hi" });
    const reply = await call(w.env, `/api/posts/${root}/replies`,
      { method: "POST", body: { body: "hi @alice" }, session: w.session("bob"), context: w.context });
    assert.equal(reply.status, 201);
    await w.settle();
    assert.equal(w.service.sent.length, 0);
    assert.equal((await call(w.env, "/api/me/export", { session: alice })).status, 200);
    assert.equal((await call(w.env, "/api/auth/logout", { method: "POST", body: {}, session: alice })).status, 204);
  });
}

test("subscribe auth: guest 401, no Origin 403, bad CSRF 403, banned 403, limited 429; good one 201", async () => {
  const w = await world();
  const browser = await fakeBrowser("https://fcm.googleapis.com/fcm/send/auth");
  assert.equal((await call(w.env, "/api/me/push")).status, 401);
  assert.equal((await call(w.env, DEVICES, { method: "POST", body: browser.json })).status, 403);
  assert.equal((await call(w.env, DEVICES, { method: "POST", body: browser.json,
    headers: { Origin: "https://wempos-forum.com", "X-CSRF-Token": "x" } })).status, 401);
  const s = w.session("alice");
  assert.equal((await call(w.env, DEVICES, { method: "POST", body: browser.json, session: { ...s, csrf: "wrong-token-wrong-token-wrong" } })).status, 403);
  seedBan(w.db, w.id.carol ?? 0);
  assert.equal((await call(w.env, DEVICES, { method: "POST", body: browser.json, session: w.session("carol") })).status, 403);
  const bad = { ...browser.json, endpoint: "https://evil.example/push" };
  assert.equal((await call(w.env, DEVICES, { method: "POST", body: bad, session: s })).status, 400);
  assert.equal(count(w.db, "push_subscriptions"), 0);
  const limitedEnv = makeEnv({ ...makeLimiters(false).bindings, ...(await vapidEnv()) });
  const zed = await seedUser(limitedEnv.__sqlite, { username: "zed" });
  assert.equal((await call(limitedEnv, DEVICES, { method: "POST", body: browser.json, session: forgeSession(limitedEnv.__sqlite, zed) })).status, 429);
  const ok = await call(w.env, DEVICES, { method: "POST", body: browser.json, session: s });
  assert.equal(ok.status, 201);
  const devices = (await ok.json<{ devices: Record<string, unknown>[] }>()).devices;
  assert.equal(devices.length, 1);
  assert.deepEqual(Object.keys(devices[0] ?? {}).sort(), ["createdAt", "id", "label", "lastSuccessAt"], "never the endpoint or keys");
  assert.equal(devices[0]?.label, "Firefox · Android");
});

test("devices: another member can't remove or list yours; you can, and unsubscribe by endpoint", async () => {
  const w = await world();
  const browser = await subscribe(w, "alice");
  const row = w.db.prepare("SELECT id FROM push_subscriptions WHERE user_id = ?").get(w.id.alice ?? 0) as { id: number };
  const bobGet = await (await call(w.env, "/api/me/push", { session: w.session("bob") })).json<{ devices: unknown[] }>();
  assert.equal(bobGet.devices.length, 0);
  assert.equal((await call(w.env, `${DEVICES}/${row.id}`, { method: "DELETE", session: w.session("bob") })).status, 200);
  assert.equal((await call(w.env, "/api/me/push/unsubscribe", { method: "POST", body: { endpoint: browser.endpoint }, session: w.session("bob") })).status, 200);
  assert.equal(count(w.db, "push_subscriptions"), 1, "bob touched nothing of alice's");
  assert.equal((await call(w.env, "/api/me/push/unsubscribe", { method: "POST", body: { endpoint: browser.endpoint }, session: w.session("alice") })).status, 200);
  assert.equal(count(w.db, "push_subscriptions"), 0);
  await subscribe(w, "alice");
  const again = w.db.prepare("SELECT id FROM push_subscriptions WHERE user_id = ?").get(w.id.alice ?? 0) as { id: number };
  assert.equal((await call(w.env, `${DEVICES}/${again.id}`, { method: "DELETE", session: w.session("alice") })).status, 200);
  assert.equal(count(w.db, "push_subscriptions"), 0);
  assert.equal((await call(w.env, DEVICES, { method: "GET", session: w.session("alice") })).status, 405);
});

test("devices: capped per member (oldest dropped); the same endpoint moves to the last account", async () => {
  const w = await world();
  for (let i = 0; i < 12; i += 1) await subscribe(w, "alice");
  assert.equal(count(w.db, "push_subscriptions WHERE user_id = ?", w.id.alice ?? 0), 10);
  const browser = await subscribe(w, "bob");
  await call(w.env, DEVICES, { method: "POST", body: browser.json, session: w.session("carol") });
  assert.equal(count(w.db, "push_subscriptions WHERE endpoint = ?", browser.endpoint), 1);
  assert.equal(count(w.db, "push_subscriptions WHERE endpoint = ? AND user_id = ?", browser.endpoint, w.id.carol ?? 0), 1);
});

test("prefs: defaults all on with no DM preview; strict validation; round trip", async () => {
  const w = await world();
  const first = await (await call(w.env, "/api/me/push", { session: w.session("alice") })).json<{ prefs: unknown }>();
  assert.deepEqual(first.prefs, { reply: true, mention: true, dm: true, dmPreview: "none" });
  const put = (body: unknown) => call(w.env, "/api/me/push/prefs", { method: "PUT", body, session: w.session("alice") });
  assert.equal((await put({ reply: "yes", mention: true, dm: true, dmPreview: "none" })).status, 400);
  assert.equal((await put({ reply: true, mention: true, dm: true, dmPreview: "everything" })).status, 400);
  assert.equal((await put({ reply: false, mention: true, dm: true, dmPreview: "sender" })).status, 200);
  const after = await (await call(w.env, "/api/me/push", { session: w.session("alice") })).json<{ prefs: unknown }>();
  assert.deepEqual(after.prefs, { reply: false, mention: true, dm: true, dmPreview: "sender" });
});

// ---- sending: posts -----------------------------------------------------------

test("a reply buzzes the post's author (detached), not the replier; payload says who and where", async () => {
  const w = await world();
  const alicePhone = await subscribe(w, "alice");
  await subscribe(w, "bob");
  const root = seedPost(w.db, { authorId: w.id.alice ?? 0, body: "my thread" });
  const res = await call(w.env, `/api/posts/${root}/replies`, { method: "POST", body: { body: "nice one" }, session: w.session("bob"), context: w.context });
  assert.equal(res.status, 201);
  await w.settle();
  assert.equal(w.service.sent.length, 1);
  const sent = w.service.sent[0] ?? assert.fail("sent");
  assert.equal(sent.url, alicePhone.endpoint);
  assert.equal(sent.headers.get("content-encoding"), "aes128gcm");
  assert.match(sent.headers.get("authorization") ?? "", /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  assert.ok(Number(sent.headers.get("ttl")) > 0);
  const { at, ...payload } = await alicePhone.decrypt(sent.body);
  assert.ok(Math.abs(Number(at) - now()) <= 5, "says when it was sent");
  assert.deepEqual(payload, { type: "reply", actor: "bob", url: `/posts/${root}`, tag: `post-${(await res.json<{ id: number }>()).id}` });
  assert.ok(Number((w.db.prepare("SELECT last_success_at FROM push_subscriptions WHERE endpoint = ?").get(alicePhone.endpoint) as { last_success_at: number }).last_success_at) > 0);
});

test("a mention in a new thread buzzes the mentioned member as a mention; reply pref off still lets mentions through", async () => {
  const w = await world();
  const carolPhone = await subscribe(w, "carol");
  await call(w.env, "/api/me/push/prefs", { method: "PUT", body: { reply: false, mention: true, dm: true, dmPreview: "none" }, session: w.session("carol") });
  const res = await call(w.env, "/api/posts", { method: "POST", body: { title: "hello", body: "hey @carol look", board: "general" }, session: w.session("bob"), context: w.context });
  assert.equal(res.status, 201, await res.clone().text());
  await w.settle();
  assert.equal(w.service.sent.length, 1);
  const payload = await carolPhone.decrypt((w.service.sent[0] ?? assert.fail("sent")).body);
  assert.equal(payload.type, "mention");
  assert.equal(payload.actor, "bob");
});

test("mention pref off, notification mute and thread mute all mean no buzz", async () => {
  const w = await world();
  await subscribe(w, "carol");
  await call(w.env, "/api/me/push/prefs", { method: "PUT", body: { reply: true, mention: false, dm: true, dmPreview: "none" }, session: w.session("carol") });
  await call(w.env, "/api/posts", { method: "POST", body: { title: "hello", body: "hey @carol", board: "general" }, session: w.session("bob"), context: w.context });
  await w.settle();
  assert.equal(w.service.sent.length, 0);
  await subscribe(w, "alice");
  await call(w.env, "/api/me/notification-prefs", { method: "PUT", body: { muted: ["reply"] }, session: w.session("alice") });
  const root = seedPost(w.db, { authorId: w.id.alice ?? 0, body: "t" });
  await call(w.env, `/api/posts/${root}/replies`, { method: "POST", body: { body: "r" }, session: w.session("bob"), context: w.context });
  await w.settle();
  assert.equal(w.service.sent.length, 0);
});

test("visibility law at send time: a hidden post, a banned author or a block pair never buzzes", async () => {
  const w = await world();
  await subscribe(w, "alice");
  const a = w.id.alice ?? 0;
  const b = w.id.bob ?? 0;
  const root = seedPost(w.db, { authorId: a, body: "t" });
  const insertRow = (replyId: number) => w.db.prepare(
    "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) VALUES (?, ?, ?, ?)").run(a, root, replyId, now());
  // Hidden reply.
  const hidden = seedPost(w.db, { authorId: b, body: "x", parentId: root, visibility: "hidden" });
  insertRow(hidden);
  await schedulePostPush(w.env, null, { postId: hidden, actorId: b, actorUsername: "bob" });
  // Public reply under a hidden root.
  const hiddenRoot = seedPost(w.db, { authorId: a, body: "t", visibility: "hidden" });
  const underHidden = seedPost(w.db, { authorId: b, body: "x", parentId: hiddenRoot });
  insertRow(underHidden);
  await schedulePostPush(w.env, null, { postId: underHidden, actorId: b, actorUsername: "bob" });
  // Blocked replier (alice blocked bob after the row was made).
  const blockedReply = seedPost(w.db, { authorId: b, body: "x", parentId: root });
  insertRow(blockedReply);
  w.db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(a, b, now());
  await schedulePostPush(w.env, null, { postId: blockedReply, actorId: b, actorUsername: "bob" });
  // Banned replier.
  const carolReply = seedPost(w.db, { authorId: w.id.carol ?? 0, body: "x", parentId: root });
  insertRow(carolReply);
  seedBan(w.db, w.id.carol ?? 0);
  await schedulePostPush(w.env, null, { postId: carolReply, actorId: w.id.carol ?? 0, actorUsername: "carol" });
  // A deleted post (row gone).
  await schedulePostPush(w.env, null, { postId: 999_999, actorId: b, actorUsername: "bob" });
  assert.equal(w.service.sent.length, 0);
});

test("one event sends to at most MAX_PUSH_SENDS_PER_EVENT devices", async () => {
  const w = await world();
  const root = seedPost(w.db, { authorId: w.id.alice ?? 0, body: "t" });
  const reply = seedPost(w.db, { authorId: w.id.bob ?? 0, body: "r", parentId: root });
  for (let i = 0; i < MAX_PUSH_SENDS_PER_EVENT + 5; i += 1) {
    const uid = await seedUser(w.db, { username: "sub" + i });
    const browser = await fakeBrowser("https://fcm.googleapis.com/fcm/send/s" + i);
    w.db.prepare("INSERT INTO push_subscriptions (user_id, session_hash, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(uid, signIn(w.db, uid), browser.endpoint, browser.json.keys.p256dh, browser.json.keys.auth, now());
    w.db.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) VALUES (?, ?, ?, ?)").run(uid, root, reply, now());
  }
  await schedulePostPush(w.env, null, { postId: reply, actorId: w.id.bob ?? 0, actorUsername: "bob" });
  assert.equal(w.service.sent.length, MAX_PUSH_SENDS_PER_EVENT);
});

test("404/410 from the push service deletes that device; other failures keep it", async () => {
  const w = await world({ status: (url) => (url.includes("gone") ? 410 : url.includes("missing") ? 404 : 500) });
  const a = w.id.alice ?? 0;
  for (const tag of ["gone", "missing", "flaky"]) {
    const browser = await fakeBrowser(`https://fcm.googleapis.com/fcm/send/${tag}`);
    w.db.prepare("INSERT INTO push_subscriptions (user_id, session_hash, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(a, signIn(w.db, a), browser.endpoint, browser.json.keys.p256dh, browser.json.keys.auth, now());
  }
  const res = await call(w.env, "/api/me/push/test", { method: "POST", session: w.session("alice") });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json<{ sent: number; removed: number }>().then(({ sent, removed }) => ({ sent, removed })), { sent: 0, removed: 2 });
  assert.equal(w.service.sent.length, 3);
  assert.deepEqual((w.db.prepare("SELECT endpoint FROM push_subscriptions").all() as { endpoint: string }[]).map((r) => r.endpoint),
    ["https://fcm.googleapis.com/fcm/send/flaky"]);
});

// ---- sending: private messages ----------------------------------------------

function seedThread(db: Db, a: number, b: number): number {
  return Number(db.prepare("INSERT INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, ?)").run(Math.min(a, b), Math.max(a, b), now()).lastInsertRowid);
}

test("DM privacy default: no sender, no text on the lock screen", async () => {
  const w = await world();
  const alicePhone = await subscribe(w, "alice");
  const thread = seedThread(w.db, w.id.alice ?? 0, w.id.bob ?? 0);
  const res = await call(w.env, `/api/dm/threads/${thread}`, { method: "POST", body: { body: "my secret plans" }, session: w.session("bob"), context: w.context });
  assert.equal(res.status, 201, await res.clone().text());
  await w.settle();
  assert.equal(w.service.sent.length, 1);
  const sent = w.service.sent[0] ?? assert.fail("sent");
  const { at, ...payload } = await alicePhone.decrypt(sent.body);
  assert.equal(typeof at, "number");
  assert.deepEqual(payload, { type: "dm", url: "/", tag: `dm-${thread}` });
  assert.equal(sent.headers.get("urgency"), "high");
  assert.ok(!dec.decode(sent.body).includes("secret"), "ciphertext only on the wire");
});

test("DM previews: 'sender' adds who, 'text' adds who and the (spoiler-masked) start; pictures say so", async () => {
  assert.deepEqual(dmPayload("sender", "bob", "hello", "dm-1"), { type: "dm", url: "/", tag: "dm-1", actor: "bob" });
  const text = dmPayload("text", "bob", "hi ||surprise|| " + "x".repeat(300), "dm-1");
  assert.equal(text.actor, "bob");
  assert.ok(!String(text.text).includes("surprise"), "spoilers masked");
  assert.ok(String(text.text).length <= 101);
  assert.deepEqual(dmPayload("text", "bob", "[img:11111111-1111-4111-8111-111111111111]", "dm-1"),
    { type: "dm", url: "/", tag: "dm-1", actor: "bob", picture: true });
  assert.deepEqual(dmPayload("weird", "bob", "hello", "dm-1"), { type: "dm", url: "/", tag: "dm-1" });
  const w = await world();
  const alicePhone = await subscribe(w, "alice");
  await call(w.env, "/api/me/push/prefs", { method: "PUT", body: { reply: true, mention: true, dm: true, dmPreview: "text" }, session: w.session("alice") });
  const thread = seedThread(w.db, w.id.alice ?? 0, w.id.bob ?? 0);
  await call(w.env, `/api/dm/threads/${thread}`, { method: "POST", body: { body: "see you at 5" }, session: w.session("bob"), context: w.context });
  await w.settle();
  const payload = await alicePhone.decrypt((w.service.sent[0] ?? assert.fail("sent")).body);
  assert.equal(payload.actor, "bob");
  assert.equal(payload.text, "see you at 5");
});

test("DMs: dm pref off means no buzz; a blocked or banned sender never buzzes", async () => {
  const w = await world();
  await subscribe(w, "alice");
  const a = w.id.alice ?? 0;
  const b = w.id.bob ?? 0;
  const thread = seedThread(w.db, a, b);
  await call(w.env, "/api/me/push/prefs", { method: "PUT", body: { reply: true, mention: true, dm: false, dmPreview: "none" }, session: w.session("alice") });
  await call(w.env, `/api/dm/threads/${thread}`, { method: "POST", body: { body: "hi" }, session: w.session("bob"), context: w.context });
  await w.settle();
  assert.equal(w.service.sent.length, 0);
  await call(w.env, "/api/me/push/prefs", { method: "PUT", body: { reply: true, mention: true, dm: true, dmPreview: "none" }, session: w.session("alice") });
  w.db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(a, b, now());
  await scheduleDmPush(w.env, null, { senderId: b, senderUsername: "bob", threadId: thread, body: "hi" });
  w.db.prepare("DELETE FROM blocks").run();
  seedBan(w.db, b);
  await scheduleDmPush(w.env, null, { senderId: b, senderUsername: "bob", threadId: thread, body: "hi" });
  // Not in the thread at all.
  await scheduleDmPush(w.env, null, { senderId: w.id.carol ?? 0, senderUsername: "carol", threadId: thread, body: "hi" });
  assert.equal(w.service.sent.length, 0);
});

test("group DMs buzz the other members, skipping a block pair with the sender", async () => {
  const w = await world();
  const alicePhone = await subscribe(w, "alice");
  await subscribe(w, "carol");
  await subscribe(w, "bob");
  const [a, b, c] = [w.id.alice ?? 0, w.id.bob ?? 0, w.id.carol ?? 0];
  const group = Number(w.db.prepare("INSERT INTO dm_groups (creator_id, name, created_at) VALUES (?, 'g', ?)").run(b, now()).lastInsertRowid);
  for (const uid of [a, b, c]) w.db.prepare("INSERT INTO dm_group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)").run(group, uid, now());
  w.db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(c, b, now());
  const res = await call(w.env, `/api/dm/groups/${group}`, { method: "POST", body: { body: "hey all" }, session: w.session("bob"), context: w.context });
  assert.equal(res.status, 201, await res.clone().text());
  await w.settle();
  assert.deepEqual(w.service.sent.map((s) => s.url), [alicePhone.endpoint]);
  assert.equal((await alicePhone.decrypt((w.service.sent[0] ?? assert.fail("sent")).body)).tag, `dmg-${group}`);
});

// ---- export, migration, docs ---------------------------------------------------

test("export: devices as label + times only, prefs in settings; never the endpoint or keys", async () => {
  const w = await world();
  const browser = await subscribe(w, "alice");
  await call(w.env, "/api/me/push/prefs", { method: "PUT", body: { reply: false, mention: true, dm: true, dmPreview: "sender" }, session: w.session("alice") });
  const res = await call(w.env, "/api/me/export", { session: w.session("alice") });
  const text = await res.text();
  const data = JSON.parse(text) as { pushDevices: Record<string, unknown>[]; settings: { pushPrefs: unknown } };
  assert.equal(data.pushDevices.length, 1);
  assert.deepEqual(Object.keys(data.pushDevices[0] ?? {}).sort(), ["addedAt", "label", "lastDeliveredAt"]);
  assert.deepEqual(data.settings.pushPrefs, { reply: false, mention: true, dm: true, dmPreview: "sender" });
  assert.ok(!text.includes(browser.endpoint) && !text.includes(browser.json.keys.p256dh) && !text.includes(browser.json.keys.auth));
});

test("migration 0134 is additive and cascades with the account", () => {
  const sql = read("migrations/0134_push_subscriptions.sql").replace(/--.*$/gm, "");
  assert.doesNotMatch(sql.replace(/ON DELETE CASCADE/g, ""), /\b(DROP|ALTER|INSERT|UPDATE|DELETE|REPLACE)\b/i);
  assert.equal((sql.match(/REFERENCES users\(id\) ON DELETE CASCADE/g) || []).length, 2);
});

test("the key script and docs exist, and no VAPID private key is committed", () => {
  const script = read("scripts/vapid-keys.ts");
  assert.match(script, /wrangler secret put VAPID_PRIVATE_KEY/);
  const docs = read("docs/push-notifications.md");
  for (const word of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "pnpm vapid:keys"]) assert.ok(docs.includes(word), word);
  assert.doesNotMatch(read("wrangler.toml"), /VAPID_PRIVATE_KEY\s*=/);
});

test("pnpm vapid:keys makes a pair the Worker accepts, private file mode 600, never printing the private key", async () => {
  const { mkdtempSync, readFileSync: readFile, statSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { makeVapidKeys, instructions } = await import("../scripts/vapid-keys.ts");
  const dir = join(mkdtempSync(join(tmpdir(), "vapid-")), "keys");
  try {
    const files = makeVapidKeys(dir);
    const privateKey = readFile(files.privatePath, "utf8");
    assert.ok(vapidKeysFrom({ VAPID_PUBLIC_KEY: files.publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: "mailto:a@example.com" }));
    assert.equal(statSync(files.privatePath).mode & 0o777, 0o600);
    const text = instructions(files);
    assert.ok(!text.includes(privateKey));
    assert.match(text, /wrangler secret put VAPID_PRIVATE_KEY < /);
    assert.throws(() => makeVapidKeys(dir), /already exists/);
  } finally {
    rmSync(join(dir, ".."), { recursive: true, force: true });
  }
});

// ---- daily totals, renewals --------------------------------------------------

const daily = (db: Db) => db.prepare("SELECT kind, sent, failed, gone, opened FROM push_daily ORDER BY kind").all().map((row) => ({ ...row }));

test("daily totals: sent, failed, gone and opened per kind; tests aren't counted; only staff read them", async () => {
  const w = await world({ status: (url) => (url.includes("notify.windows") ? 410 : url.includes("mozilla") ? 500 : 201) });
  await subscribe(w, "alice");
  await subscribe(w, "alice", "wns2-par02p.notify.windows.com");
  await subscribe(w, "alice", "updates.push.services.mozilla.com");
  const root = seedPost(w.db, { authorId: w.id.alice ?? 0, body: "hi" });
  await call(w.env, `/api/posts/${root}/replies`, { method: "POST", body: { body: "yo" }, session: w.session("bob"), context: w.context });
  await w.settle();
  await call(w.env, "/api/me/push/test", { method: "POST", body: {}, session: w.session("alice") });
  assert.deepEqual(daily(w.db), [{ kind: "reply", sent: 1, failed: 1, gone: 1, opened: 0 }]);

  const opened = (body: unknown, name: string | null = "alice") =>
    call(w.env, "/api/me/push/opened", { method: "POST", body, ...(name ? { session: w.session(name) } : {}) });
  assert.equal((await opened({ type: "reply", at: now() }, null)).status, 403, "no CSRF token");
  for (const bad of [{}, { type: "test", at: now() }, { type: "reply", at: now() - 3700 }, { type: "reply", at: now() + 60 }, { type: "reply", at: "1" }]) {
    assert.equal((await opened(bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await opened({ type: "reply", at: now() })).status, 200);
  assert.equal((await opened({ type: "reply", at: now() })).status, 200);
  assert.deepEqual(daily(w.db), [{ kind: "reply", sent: 1, failed: 1, gone: 1, opened: 1 }], "never more than were sent");

  assert.equal((await call(w.env, "/api/admin/push-stats")).status, 401);
  assert.equal((await call(w.env, "/api/admin/push-stats", { session: w.session("bob") })).status, 403);
  const boss = await seedUser(w.db, { username: "boss", role: "admin" });
  const res = await call(w.env, "/api/admin/push-stats?days=30", { session: forgeSession(w.db, boss) });
  assert.equal(res.status, 200, await res.clone().text());
  const stats = await res.json<{ membersOn: number; membersSignedIn: number; daily: { sent: number; failed: number; opened: number }[] }>();
  assert.equal(stats.membersOn, 1);
  assert.equal(stats.membersSignedIn, 3);
  assert.deepEqual(stats.daily.map(({ sent, failed, opened: taps }) => [sent, failed, taps]), [[1, 2, 1]]);
});

test("a swapped device replaces the old one and keeps its name; never someone else's", async () => {
  const w = await world();
  const old = await subscribe(w, "alice");
  const other = await subscribe(w, "bob");
  const fresh = await fakeBrowser("https://fcm.googleapis.com/fcm/send/fresh");
  const send = (replaces: string) => call(w.env, DEVICES, {
    method: "POST", body: { endpoint: fresh.endpoint, keys: fresh.json.keys, replaces }, session: w.session("alice"),
  });
  assert.equal((await send(old.endpoint)).status, 201);
  const rows = w.db.prepare("SELECT endpoint, label FROM push_subscriptions WHERE user_id = ?").all(w.id.alice ?? 0).map((row) => ({ ...row }));
  assert.deepEqual(rows, [{ endpoint: fresh.endpoint, label: "Firefox · Android" }]);
  assert.equal((await send(other.endpoint)).status, 201);
  assert.equal(count(w.db, "push_subscriptions WHERE endpoint = ?", other.endpoint), 1, "bob's device stays");
});

test("GET says whether private messages live on this forum", async () => {
  const w = await world();
  const ask = async (env: TestEnv) =>
    (await (await call(env, "/api/me/push", { session: w.session("alice") })).json<{ privateMessages: boolean }>()).privateMessages;
  assert.equal(await ask({ ...w.env, LEGACY_FORUM_CHAT: "" } as TestEnv), false);
  assert.equal(await ask({ ...w.env, LEGACY_FORUM_CHAT: "on" } as TestEnv), true);
});

test("a reply an agent makes through /mcp buzzes like anyone's", async () => {
  const w = await world();
  const token = "agent-token-for-this-test-only";
  const env = { ...w.env, AGENT_TOKENS: JSON.stringify({ [createHash("sha256").update(token).digest("hex")]: "bob" }) } as TestEnv;
  const phone = await subscribe(w, "alice");
  const root = seedPost(w.db, { authorId: w.id.alice ?? 0, body: "hi" });
  const res = await call(env, "/mcp", {
    method: "POST", context: w.context, headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "reply", arguments: { post_id: root, body: "beep" } } }),
  });
  assert.equal(res.status, 200);
  await w.settle();
  assert.equal(w.service.sent.length, 1, await res.text());
  const payload = await phone.decrypt((w.service.sent[0] ?? assert.fail("sent")).body);
  assert.deepEqual([payload.type, payload.actor, payload.url], ["reply", "bob", `/posts/${root}`]);
});

test("a browser stops getting anything when the sign-in it was turned on in ends", async () => {
  const w = await world();
  const alice = w.id.alice ?? 0;
  const root = seedPost(w.db, { authorId: alice, body: "t" });
  const buzz = async () => {
    const reply = seedPost(w.db, { authorId: w.id.bob ?? 0, body: "r", parentId: root });
    w.db.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) VALUES (?, ?, ?, ?)").run(alice, root, reply, now());
    const before = w.service.sent.length;
    await schedulePostPush(w.env, null, { postId: reply, actorId: w.id.bob ?? 0, actorUsername: "bob" });
    return w.service.sent.length - before;
  };
  await subscribe(w, "alice");
  assert.equal(await buzz(), 1);
  const ban = Number(w.db.prepare("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)").run(alice, w.id.carol ?? 0, now()).lastInsertRowid);
  assert.equal(await buzz(), 0, "banned");
  w.db.prepare("DELETE FROM bans WHERE id = ?").run(ban);
  w.db.prepare("UPDATE sessions SET expires_at = ? WHERE user_id = ?").run(now() - 1, alice);
  assert.equal(await buzz(), 0, "expired");
  w.db.prepare("UPDATE sessions SET expires_at = ? WHERE user_id = ?").run(now() + 60, alice);
  assert.equal(await buzz(), 1);
  // Password reset, "sign out everywhere", a ban, staff removal: all of them delete sessions.
  w.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(alice);
  assert.equal(count(w.db, "push_subscriptions WHERE user_id = ?", alice), 0);
  assert.equal(await buzz(), 0);
});

test("the send limit reaches people before second devices, and the people it's about first", async () => {
  const w = await world();
  const alice = w.id.alice ?? 0;
  const root = seedPost(w.db, { authorId: alice, body: "t" });
  const reply = seedPost(w.db, { authorId: w.id.bob ?? 0, body: "r", parentId: root });
  const device = async (userId: number, tag: string) => {
    const browser = await fakeBrowser("https://fcm.googleapis.com/fcm/send/" + tag);
    w.db.prepare("INSERT INTO push_subscriptions (user_id, session_hash, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(userId, signIn(w.db, userId), browser.endpoint, browser.json.keys.p256dh, browser.json.keys.auth, now());
  };
  const tell = (userId: number, label: string | null = null) => w.db.prepare(
    "INSERT INTO notifications (user_id, target_post_id, reply_id, label, created_at) VALUES (?, ?, ?, ?, ?)").run(userId, root, reply, label, now());
  for (let i = 0; i < MAX_PUSH_SENDS_PER_EVENT; i += 1) {
    const follower = await seedUser(w.db, { username: "follower" + i });
    await device(follower, "follower-" + i);
    await device(follower, "second-" + i);
    tell(follower);
  }
  await device(alice, "author");
  tell(alice);
  await device(w.id.carol ?? 0, "mentioned");
  tell(w.id.carol ?? 0, "You were mentioned by bob");
  await schedulePostPush(w.env, null, { postId: reply, actorId: w.id.bob ?? 0, actorUsername: "bob" });
  const sent = w.service.sent.map((push) => push.url.split("/").pop() ?? "");
  assert.equal(sent.length, MAX_PUSH_SENDS_PER_EVENT);
  // They go out side by side, so the order here isn't the order picked.
  assert.ok(sent.includes("author") && sent.includes("mentioned"), sent.join(", "));
  assert.equal(new Set(sent.map((tag) => tag.split("-").pop())).size, sent.length, "one device each");
});

test("a device that moves to an account with ten others stays", async () => {
  const w = await world();
  const moving = await subscribe(w, "bob");
  for (let i = 0; i < 10; i += 1) await subscribe(w, "alice");
  w.db.prepare("UPDATE push_subscriptions SET created_at = created_at - 60").run();
  await call(w.env, DEVICES, { method: "POST", body: moving.json, session: w.session("alice") });
  assert.equal(count(w.db, "push_subscriptions WHERE endpoint = ? AND user_id = ?", moving.endpoint, w.id.alice ?? 0), 1);
  assert.equal(count(w.db, "push_subscriptions WHERE user_id = ?", w.id.alice ?? 0), 10);
});
