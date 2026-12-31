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

// Bugs around accounts that once were there: what a new password forgot to
// end, how a program is told no, phones that stayed on the list, and a way in
// that waited for the sign-up form.
/* global Notification, history, location */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { BASE_URL, PASSWORD, Person, closeBrowser } from "./browser.js";
import { answerOf } from "./deep-page1-kit.js";
import { draw, drawPage, onAPlayedPage, press, pretendUser } from "./deep-page2-kit.js";
import { asks, now, saysNo } from "./deep-read-kit.js";
import { firstAnswer, together } from "./deep-server1-kit.js";
import { outside } from "./deep-server2-kit.js";
import { unique, uniquePicture } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const HOUR = 3600;
const hashOf = async (text) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString("hex");
const main = (page) => page.locator("#main-content");
const isHome = (page) => page.locator(".post-list, .empty-state").first().waitFor();

/** Everything that lets somebody else in, or tells somebody else things. */
const giveAway = (id) => changeRows(
  ["INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (?, 'mine', ?, 'abcdefgh', 'whoami', ?)", id, unique("key"), now()],
  ["INSERT INTO webhooks (user_id, url, events, salt, created_at) VALUES (?, 'https://hook.example/', 'mention.created', 'salt', ?)", id, now()],
  ["INSERT INTO totp_challenges (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)", unique("challenge"), id, now(), now() + 300],
  ...["one", "two"].map((name) => ["INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, 'x', ?, ?)", unique(name), id, now(), now() + HOUR]),
);
async function leftOf(id) {
  const tables = ["api_keys", "webhooks", "totp_challenges", "sessions"];
  const found = await changeRows(...tables.map((table) => [`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, id]));
  return Object.fromEntries(tables.map((table, index) => [table, Number(found[index].rows[0].n)]));
}

test("signing out elsewhere and a new password end the keys, the webhooks and a sign-in that waits for its code", () => together(["pastpass"], "past-password", async ({ person, id }) => {
  await giveAway(id);
  // A phone that goes with its sign-in doesn't count as one more sign-in.
  await changeRows(["INSERT INTO push_subscriptions (user_id, session_hash, endpoint, p256dh, auth, created_at) SELECT user_id, token_hash, 'https://push.example/' || token_hash, 'p', 'a', ? FROM sessions WHERE user_id = ? AND csrf_token = 'x'", now(), id]);
  assert.deepEqual(await leftOf(id), { api_keys: 1, webhooks: 1, totp_challenges: 1, sessions: 3 });
  assert.deepEqual(await asks(person, "POST", "/api/me/sessions/sign-out-others"), { signedOut: 2 }, "how many it says");
  const { api_keys: keys, webhooks, sessions } = await leftOf(id);
  assert.deepEqual({ keys, webhooks, sessions }, { keys: 0, webhooks: 0, sessions: 1 }, "after signing out elsewhere");
  await giveAway(id);
  await asks(person, "PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword: "a brand new secret 42" });
  assert.deepEqual(await leftOf(id), { api_keys: 0, webhooks: 0, totp_challenges: 0, sessions: 1 }, "after a new password");
}));

test("the code step: a check that ran out says so, and somebody signed in can't become somebody else", () => together(["pastcode", "pastother"], "past-code-step", async (me, other) => {
  const PATH = "/api/auth/totp";
  await saysNo(me.person, "POST", PATH, { challenge: "nobody-ever-made-this", code: "123456" }, 401, /this verification ran out/);
  const token = unique("challenge");
  await changeRows(
    ["UPDATE users SET totp_enabled = 1, totp_secret = 'x' WHERE id = ?", other.id],
    ["INSERT INTO totp_challenges (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)", await hashOf(token), other.id, now(), now() + 300],
  );
  await saysNo(me.person, "POST", PATH, { challenge: token, code: "123456" }, 409, /another tab/);
  assert.equal((await asks(me.person, "GET", "/api/session")).user.username, me.username);
}));

test("a guest's cookie that already became somebody's sign-in gets a new one", () => together(["pastcookie"], "past-guest-cookie", async ({ username }) => {
  const headers = { Origin: BASE_URL, "Content-Type": "application/json" };
  const session = async (cookie) => {
    const { status, header, text } = await outside("/api/session", { headers: cookie ? { ...headers, Cookie: cookie } : headers });
    assert.equal(status, 200, text);
    return { cookie: header("set-cookie")?.[0].split(";")[0] ?? null, ...JSON.parse(text) };
  };
  const guest = await session();
  assert.ok(guest.cookie, "a guest gets a cookie");
  assert.equal((await session(guest.cookie)).cookie, null, "and keeps it");
  const signedIn = await outside("/api/auth/login", {
    method: "POST", headers: { ...headers, Cookie: guest.cookie, "X-CSRF-Token": guest.csrfToken }, body: JSON.stringify({ username, password: PASSWORD }),
  });
  assert.equal(signedIn.status, 200, signedIn.text);
  const again = await session(guest.cookie);
  assert.equal(again.user, null);
  assert.ok(again.cookie && again.cookie !== guest.cookie, "a used one is no good for signing in again");
  // Nor does it make an account on the way to being refused.
  const late = unique("pastlate");
  const join = await outside("/api/auth/register", {
    method: "POST", headers: { ...headers, Cookie: guest.cookie, "X-CSRF-Token": guest.csrfToken },
    body: JSON.stringify({ username: late, password: PASSWORD, age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true } }),
  });
  assert.equal(join.status, 401, join.text);
  assert.equal(Number((await changeRows(["SELECT COUNT(*) AS n FROM users WHERE username = ?", late]))[0].rows[0].n), 0, "an account nobody can use");
}));

test("a program is told no the way it asked, and what it sends is read strictly", () => together(["pastprogram"], "past-problems", async ({ person }) => {
  const PROBLEM = "application/problem+json";
  const ask = async (path, accept, headers = {}) => {
    const { status, header, text } = await outside(path, { headers: { Accept: accept, ...headers } });
    return { status, type: header("content-type"), data: JSON.parse(text), vary: header("vary") };
  };
  const problem = await ask("/api/posts/999999999", PROBLEM);
  assert.deepEqual([problem.status, problem.type], [404, `${PROBLEM}; charset=utf-8`]);
  assert.match(problem.vary, /accept/i);
  const { type, title, status: told, retryable, detail, error } = problem.data;
  assert.deepEqual([type, title, told, retryable, detail], ["about:blank", "Not Found", 404, false, error]);
  for (const accept of ["application/json", `application/json, ${PROBLEM};q=0.5`, "*/*"]) {
    assert.match((await ask("/api/posts/999999999", accept)).type, /^application\/json/, `${accept} likes plain JSON better`);
  }
  assert.equal((await ask("/api/posts/999999999", `application/json;q=0.5, ${PROBLEM}`)).type, `${PROBLEM}; charset=utf-8`);

  // A key that's written wrong is a wrong key, not a guest.
  for (const key of ["Bearer wk_short", "wk_short", `Bearer wk_${"a".repeat(43)}`]) {
    const posts = await ask("/api/posts", "application/json", { Authorization: key });
    assert.ok([401, 403].includes(posts.status), `${key} reads as a guest: ${posts.status}`);
  }

  await person.goto("/about");
  const post = (body) => person.page.evaluate(async (text) => {
    const { csrfToken } = await (await fetch("/api/session")).json();
    const answer = await fetch("/api/posts", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, body: text });
    return { status: answer.status, data: await answer.json() };
  }, body);
  const said = [];
  const WRONG = ["null", "[]", '"text"', "7"];
  WRONG.forEach(() => person.allow({ method: "POST", path: /^\/api\/posts$/, status: 400 }));
  for (const body of WRONG) said.push(await post(body));
  assert.deepEqual(said.map(({ status }) => status), [400, 400, 400, 400]);
  assert.equal(new Set(said.map(({ data }) => data.error)).size, 1, `none of them is an object: ${JSON.stringify(said)}`);
  const words = unique("after zeros");
  const { status, data } = await post(JSON.stringify({ body: `\0\0${words}`, board: "general" }));
  assert.equal(status, 201);
  assert.equal((await asks(person, "GET", `/api/posts/${data.id}`)).body, words, "a text that starts with zeros isn't empty");
}));

test("the list for programs says how it says no, when to come back, and which key an edit takes", async () => {
  const api = JSON.parse((await firstAnswer(`${BASE_URL}/openapi.json`)).text);
  const { responses, schemas } = api.components;
  assert.deepEqual(Object.keys(responses.Error404.content).sort(), ["application/json", "application/problem+json"]);
  assert.ok(schemas.Problem);
  assert.equal(responses.Error429.headers?.["Retry-After"]?.schema.type, "integer");
  const keysOf = (operation) => operation.security.flatMap(({ apiKey = [] }) => apiKey).sort();
  for (const method of ["patch", "delete"]) assert.deepEqual(keysOf(api.paths["/api/posts/{id}"][method]), ["post", "reply"], method);
});

test("phones: ten at most, a new address keeps the old one's name, and a sign-in that ran out is off the list", () => together(["pastphone"], "past-phones", async ({ person, id }) => {
  const PATH = "/api/me/push/subscriptions";
  const tag = unique("phone");
  const device = (name) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${tag}-${name}`, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
  const labels = ({ devices }) => devices.map(({ label }) => label);
  for (let count = 1; count <= 10; count += 1) await asks(person, "POST", PATH, { ...device(count), label: `phone ${count}` }, 201);
  const all = labels(await asks(person, "GET", "/api/me/push"));
  assert.equal(all.length, 10, `ten fit: ${all}`);
  const swapped = labels(await asks(person, "POST", PATH, { ...device("new"), replaces: device(4).endpoint }, 201));
  assert.deepEqual([swapped.length, swapped.at(-1), swapped.filter((label) => label === "phone 4").length], [10, "phone 4", 1], "the browser swapped its address");
  const more = labels(await asks(person, "POST", PATH, { ...device(11), label: "phone 11" }, 201));
  assert.deepEqual([more.length, more.includes("phone 11")], [10, true], "the newest stays");

  const old = unique("ranout");
  await changeRows(
    ["DELETE FROM push_subscriptions WHERE user_id = ?", id],
    ["INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, 'x', ?, ?)", old, id, now() - 2 * HOUR, now() - HOUR],
    ["INSERT INTO push_subscriptions (user_id, session_hash, endpoint, p256dh, auth, label, created_at) VALUES (?, ?, ?, 'x', 'x', 'a lost one', ?)", id, old, device("lost").endpoint, now()],
  );
  assert.deepEqual(labels(await asks(person, "GET", "/api/me/push")), []);
}));

test("being told to slow down always comes with how long, also where the forum set no time itself", () => together(["pastslow"], "past-slow-down", async ({ person, id }) => {
  const tag = unique("e").replace(/[^a-z0-9]/g, "").slice(0, 20);
  // Real pictures: another spec may have the owner's queue open meanwhile.
  await changeRows(...[1, 2, 3, 4, 5].map((count) => [
    `INSERT INTO community_emoji (name, uploader_id, mime, data, hash, status, version, created_at) VALUES (?, ?, 'image/png', x'${uniquePicture().buffer.toString("hex")}', ?, 'pending', 'v', ?)`,
    `${tag}_${count}`, id, unique("hash"), now(),
  ]));
  await person.goto("/about");
  person.allow({ method: "POST", path: /^\/api\/emoji$/, status: 429 });
  const { name, buffer } = uniquePicture();
  const answer = await person.page.evaluate(async ([file, bytes, emoji]) => {
    const { csrfToken } = await (await fetch("/api/session")).json();
    const body = new FormData();
    body.append("name", emoji);
    body.append("image", new File([new Uint8Array(bytes)], file, { type: "image/png" }));
    const sent = await fetch("/api/emoji", { method: "POST", headers: { "x-csrf-token": csrfToken }, body });
    return [sent.status, sent.headers.get("retry-after")];
  }, [name, [...buffer], `${tag}_6`]);
  assert.deepEqual(answer, [429, "60"]);
}));

/** Runs in the page: a browser with a pass for notifications that somebody said yes to. */
function playPhone({ owner }) {
  const phone = globalThis.phone = { letGo: 0, words: [] };
  let pass = {
    endpoint: "https://push.example/1",
    toJSON: () => ({ endpoint: "https://push.example/1", keys: {} }),
    unsubscribe: async () => { phone.letGo += 1; pass = null; return true; },
  };
  const worker = { active: { postMessage: (words) => phone.words.push(words) }, pushManager: { getSubscription: async () => pass } };
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration: async () => worker, ready: Promise.resolve(worker) } });
  Object.defineProperty(Notification, "permission", { configurable: true, get: () => "granted" });
  localStorage.setItem("wempo-push-owner", JSON.stringify(owner));
}

test("this browser's notifications go off with the member, and only ever say who they're for", async () => {
  const DEVICE = "/js/members/push-device.js";
  await onAPlayedPage("past-push-device", ({ path }) => (path.startsWith("/api/me/push") ? { devices: [] } : undefined), async (page, asked) => {
    const visit = async (owner, step) => {
      await page.evaluate(playPhone, { owner });
      await answerOf(page, DEVICE, step);
      return page.evaluate(() => ({ ...globalThis.phone, owner: JSON.parse(localStorage.getItem("wempo-push-owner")) }));
    };
    const signIn = await answerOf(page, "/js/core/api.js", "signInMark");
    await pretendUser(page, { id: 9, username: "self_one", role: "member" });
    const same = await visit({ id: 9, signIn }, "keepFresh");
    assert.deepEqual([same.letGo, same.words.at(-1)?.owner, asked.length], [0, 9, 0], "the same sign-in goes on");
    const gone = await visit({ id: 9, signIn }, "forgetDevice");
    assert.deepEqual([gone.letGo, gone.owner], [1, null], "signing out");
    const newer = await visit({ id: 9, signIn: "an older one" }, "keepFresh");
    assert.deepEqual(asked.map(({ method, path }) => `${method} ${path}`), ["POST /api/me/push/subscriptions"], "a new sign-in is told once");
    assert.deepEqual(newer.owner, { id: 9, signIn });
    const others = await visit({ id: 8, signIn }, "keepFresh");
    assert.deepEqual([others.letGo, others.owner, asked.length], [1, null, 1], "somebody else said yes");
  });
});

const QUESTIONS = "**/js/members/about-you.js*";

test("signing in never asks for the sign-up form, and that form never turns up on another page", async () => {
  const guest = await Person.open("past-signin");
  try {
    await guest.run("past-signin", async () => {
      const { page } = guest;
      const [signIn, signUp] = [page.locator("#signin-username"), page.locator("#signup-username")];
      let goOn;
      const held = new Promise((done) => { goOn = done; });
      let asks = 0;
      await page.route(QUESTIONS, async (route) => { asks += 1; await held; await route.fallback(); });
      await page.goto(`${BASE_URL}/signin`);
      await signIn.waitFor();
      // What the server painted is gone: this is the form that works.
      await main(page).locator(".first-screen").waitFor({ state: "detached" });
      assert.deepEqual([asks, await signUp.count()], [0, 0]);
      const asked = page.waitForRequest(QUESTIONS);
      await page.goto(`${BASE_URL}/register`);
      const question = await asked;
      await page.evaluate(async () => { (await import("/js/core/router.js")).navigate("/"); });
      await isHome(page);
      goOn();
      await (await question.response()).finished();
      await page.evaluate(() => import("/js/members/about-you.js"));
      assert.equal(await signUp.count(), 0, "the sign-up form came along to home");
      await page.goto(`${BASE_URL}/register`);
      await signUp.waitFor();
    });
  } finally {
    await guest.close();
  }
});

test("without its questions the sign-up page offers to load again, and signing in still works", async () => {
  const guest = await Person.open("past-signup-fails");
  try {
    await guest.run("past-signup-fails", async () => {
      const { page } = guest;
      await page.route(QUESTIONS, (route) => route.abort());
      await page.goto(`${BASE_URL}/signin`);
      await page.locator("#signin-username").waitFor();
      await page.goto(`${BASE_URL}/register`);
      const box = main(page).locator(".panel", { hasText: say("common.unknownError") });
      await box.waitFor();
      await page.unroute(QUESTIONS);
      await press(box, say("app.reload"));
      await page.locator("#signup-username").waitFor();
    });
  } finally {
    await guest.close();
  }
});

test("a ban that's told after you left the page leaves that page alone, and a locked setup says what's missing", async () => {
  let goOn;
  const held = new Promise((done) => { goOn = done; });
  await onAPlayedPage("past-ban-late", async ({ path }) => {
    if (path !== "/api/auth/login") return undefined;
    await held;
    return [403, { error: "banned", banned: true, reason: "too loud", expiresAt: null }];
  }, async (page) => {
    await page.goto(`${BASE_URL}/signin`);
    await page.locator("#signin-username").fill("loud_one");
    await page.locator("#signin-password").fill(PASSWORD);
    const sent = page.waitForRequest((request) => request.url().endsWith("/api/auth/login"));
    await press(page.locator('form[data-form="signin"]'), say("common.signIn"));
    const request = await sent;
    await page.evaluate(async () => { (await import("/js/core/router.js")).navigate("/"); });
    await page.locator("#signin-username").waitFor({ state: "detached" });
    await isHome(page);
    goOn();
    await (await request.response()).finished();
    await page.evaluate(() => import("/js/members/banned.js"));
    assert.equal(await page.locator(".banned-screen").count(), 0, "the page you went to is still yours");
    const why = (setup) => answerOf(page, "/js/members/sign-in.js", "setupLock", { passwordSecurityConfigured: true, secretConfigured: true, selfHosted: false, ...setup });
    assert.deepEqual([
      await why({}), await why({ secretConfigured: false }), await why({ passwordSecurityConfigured: false }), await why({ secretConfigured: false, selfHosted: true }),
    ], [null, "auth.lockedCode", "auth.lockedBody", "auth.lockedBodyServer"]);
  });
});

test("the code a parent types over has no invisible marks in it, right to left too", async () => {
  await onAPlayedPage("past-kids-marks", ({ method, path }) => {
    if (path === "/api/auth/kid-request") return { code: "C9-CODE", days: 7 };
    if (path.startsWith("/api/kids/consent")) return method === "GET" ? { status: "waiting", notice: "dear parent" } : { inbox: "kids@example.org", code: "C9-CODE", form: "sign here" };
    return undefined;
  }, async (page) => {
    await page.evaluate(() => { localStorage.setItem("wempo-locale", "ar"); });
    await page.reload();
    await page.locator('html[dir="rtl"]').waitFor();
    const withCode = main(page).locator(".panel", { hasText: "C9-CODE" });
    await draw(page, "members/kids", "askParentPanel", { age: { birthYear: 2015, birthMonth: 1 }, country: "US", region: "OH" });
    await page.locator("#kid-parent-email").fill("p@example.org");
    await main(page).locator("form button").last().click();
    await withCode.waitFor();
    assert.doesNotMatch(await withCode.textContent(), /[\u2066-\u2069]/, "what the kid is told");
    await page.evaluate((key) => { history.replaceState(history.state, "", `${location.pathname}#token=${key}`); }, "k".repeat(43));
    await drawPage(page, "members/kids", "kids-consent");
    await main(page).locator("#kid-agree").check();
    await main(page).locator("form button").last().click();
    await withCode.waitFor();
    assert.doesNotMatch(await withCode.textContent(), /[\u2066-\u2069]/, "what the parent is told");
  });
});
