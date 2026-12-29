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

// Kid accounts (docs/kid-accounts.md): the switch, the consent flow end to
// end with a fake mailer, the limits, the parent dashboard and the sweep.
// No birthdate is ever stored: only the 9-12 age group.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { storedKey } from "../api/core/site-settings.ts";
import { looksLikePersonalInfo } from "../api/core/kid-limits.ts";
import { kidConsentEligible } from "../api/core/age-check.ts";
import { pruneKidRequests } from "../api/kid-accounts.ts";
import { tokenFromHash } from "#client/kid-token.js";

type Sent = { to: string[]; subject: string; text: string };
type Body = Record<string, unknown>;
const THIS_YEAR = new Date().getUTCFullYear();
const NOW = new Date();
// Born in January ten years and one before: 10 or 11 today, never 9 or 12 edge cases.
const KID_AGE = { birthYear: THIS_YEAR - 11, birthMonth: 1 };
const PASSWORD = "correct horse battery staple";

let env: TestEnv;
let db: TestEnv["__sqlite"];
let sent: Sent[];
let ip = 0;
let owner: number;
let adult: number;
let sOwner: ForgedSession;
let sAdult: ForgedSession;

const fakeMail = (async (_url: unknown, init?: RequestInit) => {
  sent.push(JSON.parse(String(init?.body)) as Sent);
  return new Response("{\"id\":\"x\"}", { status: 200 });
}) as typeof fetch;
const background: Promise<unknown>[] = [];
const context = { waitUntil: (task: Promise<unknown>) => { background.push(task); }, passThroughOnException() {} } as unknown as ExecutionContext;
const settle = async () => { while (background.length) await Promise.allSettled(background.splice(0)); };

const guest = () => forgeSession(db, null);
const post = async (path: string, body: Body, session: ForgedSession = guest()) => {
  ip += 1;
  const res = await call(env, path, { context, method: "POST", session, body, headers: { "CF-Connecting-IP": `198.51.100.${ip}` } });
  await settle();
  return res;
};
const get = (path: string, session: ForgedSession = guest()) => call(env, path, { context, session });
const json = async (res: Response): Promise<Body> => res.json<Body>();
const setSetting = (key: string, value: string) => db.prepare(
  "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
).run(storedKey(key), value);
const switchOn = () => setSetting("kid_accounts_enabled", "true");
const tokenIn = (mail: Sent | undefined, path: string) =>
  mail?.text.match(new RegExp(`${path}#token=([A-Za-z0-9_-]+)`))?.[1] ?? assert.fail(`no ${path} link in mail`);
const one = (sql: string, ...args: unknown[]) => db.prepare(sql).get(...(args as never[])) as Record<string, unknown> | undefined;
const mustRow = (sql: string, ...args: unknown[]): Record<string, unknown> => one(sql, ...args) ?? assert.fail(`no row: ${sql}`);
const firstMail = (): Sent => sent[0] ?? assert.fail("no mail sent");

const register = (extra: Body = {}) => post("/api/auth/register", {
  username: `kid${ip}`, password: PASSWORD, age: KID_AGE, consent: { agree: true, country: "US" }, region: "FL", ...extra,
});
const kidRequest = (extra: Body = {}) => post("/api/auth/kid-request", {
  age: KID_AGE, country: "US", region: "FL", parentEmail: "Parent@Example.com", ...extra,
});

// Walks a request through to a live kid account and returns its session.
async function makeKid(username = "littlewempo", dms = false): Promise<{ id: number; session: ForgedSession }> {
  assert.equal((await kidRequest()).status, 202);
  const consent = tokenIn(sent.at(-1), "/kids/consent");
  assert.equal((await post("/api/kids/consent", { token: consent, agree: true, publicPosts: true, dms })).status, 200);
  const row = mustRow("SELECT id, code FROM kid_requests ORDER BY id DESC LIMIT 1");
  assert.equal((await post(`/api/admin/kid-requests/${row.id}/approve`, { code: String(row.code) }, sOwner)).status, 200);
  const setup = tokenIn(sent.at(-1), "/kids/setup");
  const res = await post("/api/auth/kid-setup", { token: setup, username, password: PASSWORD });
  assert.equal(res.status, 201, JSON.stringify(await res.clone().json()));
  const id = Number(mustRow("SELECT id FROM users WHERE username = ?", username).id);
  return { id, session: forgeSession(db, id) };
}

beforeEach(async () => {
  sent = [];
  env = makeEnv({ RESEND_API_KEY: "re_test", MAIL_FROM: "Wempo's Forum <no-reply@mail.example>", MAIL_FETCH: fakeMail });
  db = env.__sqlite;
  owner = await seedUser(db, { username: "Wempo", role: "admin", password: PASSWORD });
  adult = await seedUser(db, { username: "Grownup", password: PASSWORD });
  sOwner = forgeSession(db, owner);
  sAdult = forgeSession(db, adult);
});

test("eligibility: US only, 9 to 12 only", () => {
  assert.equal(kidConsentEligible({ age: KID_AGE }, ["US"], NOW), true);
  assert.equal(kidConsentEligible({ age: KID_AGE }, ["US", ""], NOW), true);
  assert.equal(kidConsentEligible({ age: KID_AGE }, ["US", "CA"], NOW), false);
  assert.equal(kidConsentEligible({ age: KID_AGE }, [""], NOW), false);
  assert.equal(kidConsentEligible({ age: { birthYear: THIS_YEAR - 8, birthMonth: 1 } }, ["US"], NOW), false);
  assert.equal(kidConsentEligible({ age: { birthYear: THIS_YEAR - 20, birthMonth: 1 } }, ["US"], NOW), false);
});

test("switch off (the default): today's 13+ refusal, and the kid routes are shut", async () => {
  const res = await register();
  assert.equal(res.status, 403);
  assert.equal((await json(res)).code, "age_blocked");
  assert.equal((await kidRequest()).status, 403);
  assert.equal(sent.length, 0);
});

test("switch on without mail does nothing: still the 13+ refusal", async () => {
  env = makeEnv();
  db = env.__sqlite;
  await seedUser(db, { username: "forumowner", role: "admin" });
  switchOn();
  const res = await register();
  assert.equal((await json(res)).code, "age_blocked");
});

test("switch on: sign-up asks for a grown-up and makes no account", async () => {
  switchOn();
  const users = Number(mustRow("SELECT COUNT(*) AS n FROM users").n);
  const res = await register();
  assert.equal(res.status, 403);
  assert.equal((await json(res)).code, "kid_consent_needed");
  assert.equal(Number(mustRow("SELECT COUNT(*) AS n FROM users").n), users);
  // Outside the US: the plain refusal.
  assert.equal((await json(await register({ consent: { agree: true, country: "CA" } }))).code, "age_blocked");
  assert.equal((await kidRequest({ country: "CA" })).status, 403);
});

test("the request keeps only a sealed parent email and sends the direct notice", async () => {
  switchOn();
  const res = await kidRequest();
  assert.equal(res.status, 202);
  const body = await json(res);
  assert.match(String(body.code), /^[A-Z0-9]{8}$/);
  const row = mustRow("SELECT * FROM kid_requests");
  assert.ok(!String(row.parent_email).includes("example.com"), "parent email is sealed");
  assert.equal(sent.length, 1);
  assert.deepEqual(firstMail().to, ["parent@example.com"]);
  assert.match(firstMail().text, /\/kids\/consent#token=/);
  assert.match(firstMail().text, new RegExp(String(body.code)));
  // No birthdate anywhere in the database. The time is checked on its own: its
  // digits hold the birth year by luck now and then (1798320155 has a 2015).
  assert.ok(Math.abs(Number(row.created_at) - Date.now() / 1000) < 60);
  const dump = JSON.stringify(db.prepare("SELECT * FROM kid_requests").all().map((kept) => ({ ...kept, created_at: null })));
  assert.ok(!dump.includes(String(KID_AGE.birthYear)));
  assert.equal((await kidRequest({ parentEmail: "nope" })).status, 400);
});

test("consent: public posts must be ticked, then the form names the inbox", async () => {
  switchOn();
  await kidRequest();
  const token = tokenIn(sent.at(-1), "/kids/consent");
  const info = await json(await get(`/api/kids/consent?token=${token}`));
  assert.equal(info.status, "waiting");
  assert.equal(info.inbox, "itswempo@wempos-forum.com");
  assert.equal((await post("/api/kids/consent", { token, agree: true, publicPosts: false })).status, 400);
  assert.equal((await post("/api/kids/consent", { token, agree: false, publicPosts: true })).status, 400);
  const done = await json(await post("/api/kids/consent", { token, agree: true, publicPosts: true, dms: false }));
  assert.match(String(done.form), new RegExp(String(done.code)));
  assert.equal(mustRow("SELECT status FROM kid_requests").status, "parent_ticked");
  assert.equal((await get("/api/kids/consent?token=bogus-token-that-is-long-enough")).status >= 400, true);
});

test("review: owner only, needs the code, and only after the parent ticked", async () => {
  switchOn();
  await kidRequest();
  const row = mustRow("SELECT id, code FROM kid_requests");
  assert.equal((await post(`/api/admin/kid-requests/${row.id}/approve`, { code: String(row.code) }, sOwner)).status, 409);
  await post("/api/kids/consent", { token: tokenIn(sent.at(-1), "/kids/consent"), agree: true, publicPosts: true });
  assert.equal((await post(`/api/admin/kid-requests/${row.id}/approve`, { code: String(row.code) }, sAdult)).status, 403);
  assert.equal((await post(`/api/admin/kid-requests/${row.id}/approve`, { code: "WRONGONE" }, sOwner)).status, 400);
  assert.equal((await get("/api/admin/kid-requests", sAdult)).status, 403);
  const list = await json(await get("/api/admin/kid-requests", sOwner));
  assert.equal((list.requests as Body[]).at(0)?.parentEmail, "parent@example.com");
});

test("setup makes the account with the 9-12 group and links the consent record", async () => {
  switchOn();
  const kid = await makeKid();
  assert.equal(mustRow("SELECT age_bracket FROM member_facts WHERE user_id = ?", kid.id).age_bracket, "9-12");
  assert.equal(mustRow("SELECT status FROM kid_accounts WHERE user_id = ?", kid.id).status, "live");
  assert.equal(Number(mustRow("SELECT COUNT(*) AS n FROM kid_requests").n), 0);
  assert.equal(Number(mustRow("SELECT user_id FROM parental_consents").user_id), kid.id);
});

test("limits: personal info, profile fields, lobby chat, DMs both ways, search", async () => {
  switchOn();
  const kid = await makeKid();
  assert.equal((await post("/api/posts", { body: "hi everyone, i like trains" }, kid.session)).status, 201);
  assert.equal((await post("/api/posts", { body: "email me at kid@example.com" }, kid.session)).status, 400);
  assert.equal((await post("/api/posts", { body: "my insta: @trainkid99" }, kid.session)).status, 400);
  const bio = await call(env, "/api/me", { method: "PATCH", session: kid.session, body: { bio: "hello" } });
  assert.equal(bio.status, 403);
  assert.equal((await post("/api/chat", { body: "hi" }, kid.session)).status, 403);
  assert.equal((await post("/api/dm/threads", { userId: kid.id }, sAdult)).status, 403);
  assert.equal((await post("/api/dm/threads", { userId: adult }, kid.session)).status, 403);
  const search = await json(await get("/api/search?q=littlewempo", sAdult));
  assert.ok(!JSON.stringify(search.users ?? []).includes("littlewempo"));
  const control = await json(await get("/api/search?q=grownup", sOwner));
  assert.ok(JSON.stringify(control.users).includes("Grownup"), "search itself works");
});

test("parent dashboard: link by email, one change per link, pause stops posting", async () => {
  switchOn();
  const kid = await makeKid();
  assert.equal((await post("/api/kids/parent/link", { username: "nobody-here" })).status, 200);
  const before = sent.length;
  assert.equal((await post("/api/kids/parent/link", { username: "littlewempo" })).status, 200);
  assert.equal(sent.length, before + 1);
  const token = tokenIn(sent.at(-1), "/kids/parent");
  const dash = await json(await get(`/api/kids/parent?token=${token}`));
  assert.equal(dash.username, "littlewempo");
  assert.equal(dash.dmsAllowed, false);
  assert.ok(dash.data, "the dashboard carries the full export");
  assert.ok(!JSON.stringify(dash).includes("parent@example.com"), "the export never carries the parent email");
  assert.equal((await post("/api/kids/parent", { token, action: "suspend" })).status, 200);
  assert.equal((await post("/api/kids/parent", { token, action: "resume" })).status >= 400, true, "link used up");
  assert.equal((await post("/api/posts", { body: "still here" }, kid.session)).status, 403);
});

test("parent delete erases the account and closes the consent record", async () => {
  switchOn();
  const kid = await makeKid();
  // The kid once edited a grownup's wiki post: that must not block the delete.
  const grownup = await seedUser(db, { username: "wikigrownup" });
  const wiki = seedPost(db, { authorId: grownup, body: "after the edit" });
  db.prepare("INSERT INTO post_edits (post_id, editor_id, body, edited_at) VALUES (?, ?, 'before the edit', 1)").run(wiki, kid.id);
  await post("/api/kids/parent/link", { username: "littlewempo" });
  const token = tokenIn(sent.at(-1), "/kids/parent");
  assert.equal((await post("/api/kids/parent", { token, action: "delete", confirm: false })).status, 400);
  await post("/api/kids/parent/link", { username: "littlewempo" });
  const fresh = tokenIn(sent.at(-1), "/kids/parent");
  assert.equal((await post("/api/kids/parent", { token: fresh, action: "delete", confirm: true })).status, 200);
  assert.equal(one("SELECT id FROM users WHERE id = ?", kid.id), undefined);
  assert.equal(mustRow("SELECT editor_id FROM post_edits WHERE post_id = ?", wiki).editor_id, grownup);
  assert.ok(mustRow("SELECT closed_at FROM parental_consents").closed_at, "consent record closed, kept as proof");
});

test("the daily sweep drops requests older than 14 days", async () => {
  switchOn();
  await kidRequest();
  db.prepare("UPDATE kid_requests SET created_at = created_at - 15 * 86400").run();
  await pruneKidRequests(env);
  assert.equal(Number(mustRow("SELECT COUNT(*) AS n FROM kid_requests").n), 0);
});

test("personal-info backstop and the client's token reader", () => {
  for (const bad of ["kid@example.com", "call 555-123-4567", "123 Maple Street", "discord: trainkid", "instagram.com/kid"]) {
    assert.equal(looksLikePersonalInfo(bad), true, bad);
  }
  for (const ok of ["i scored 12 points", "see you @ 5", "trains are cool", ""]) assert.equal(looksLikePersonalInfo(ok), false, ok);
  const started = performance.now();
  assert.equal(looksLikePersonalInfo("a".repeat(100_000)), false);
  assert.ok(performance.now() - started < 1000, "one long word takes no time to check"); // it took over 5 seconds once
  assert.equal(tokenFromHash("#token=abcdefghijklmnopqrstuvwxyz012345"), "abcdefghijklmnopqrstuvwxyz012345");
  assert.equal(tokenFromHash("#token=short"), "");
  assert.equal(tokenFromHash(""), "");
});
