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

// Accounts v2 (2026-12-15): the version marker, the Feb 1 2027 deadline, the
// upgrade route, the v2-only gate, and the client banner/panel.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, type ForgedSession, forgeSession, now, seedPost, seedUser, sha256 } from "./helpers/seed.ts";
import { asFake, countByClass, makeFakeDocument, findByClass, toDom } from "./helpers/fake-dom.ts";
import { createPostCard } from "#client/render.js";
import {
  ACCOUNTS_V2_DEADLINE,
  accountsV2Status,
  requireAccountsV2,
} from "../api/core/accounts-v2.ts";
import {
  bannerText,
  createAccountsV2Banner,
  createAccountsV2Panel,
  createWhatsNew,
  daysLeft,
  isLegacyAccount,
} from "#client/accounts-v2.js";

const OLD_PASSWORD = "old-password-1234";
const NEW_PASSWORD = "brand-new-password-5678";
const fakeDocument = makeFakeDocument();

type Status = { version: number; deadline: number };
type Body = Status & {
  user: { accountsV2: Status };
  code: string;
  earlyV2: boolean;
  author: { earlyV2: boolean };
  post?: { author: { earlyV2: boolean } };
};
type Thrown = { status?: number; message?: string };
const json = async (res: Response) => await res.json<Body>();

let env: TestEnv, db: DatabaseSync, alice: number, sA: ForgedSession;

const version = (id: number) => db.prepare("SELECT account_version, accounts_v2_at FROM users WHERE id = ?").get(id) ?? assert.fail("user row");
const upgrade = (session: ForgedSession, body: unknown) => call(env, "/api/me/accounts-v2/upgrade", { method: "POST", body, session });

beforeEach(async () => {
  env = makeEnv();
  db = env.__sqlite;
  alice = await seedUser(db, { username: "Alice", password: OLD_PASSWORD });
  sA = forgeSession(db, alice);
});

// --- server ------------------------------------------------------------------

test("deadline is midnight Feb 1 2027 US Eastern (05:00 UTC)", () => {
  assert.equal(new Date(ACCOUNTS_V2_DEADLINE * 1000).toISOString(), "2027-02-01T05:00:00.000Z");
});

test("existing accounts start as legacy v1; nothing else about them changes", () => {
  assert.deepEqual({ ...version(alice) }, { account_version: 1, accounts_v2_at: null });
});

test("status: v1 before the deadline is not limited; v1 after it is; v2 never is", () => {
  const before = ACCOUNTS_V2_DEADLINE - 1;
  const after = ACCOUNTS_V2_DEADLINE;
  assert.equal(accountsV2Status(1, before).limited, false);
  assert.equal(accountsV2Status(1, after).limited, true);
  assert.equal(accountsV2Status(1, after).deadlinePassed, true);
  assert.equal(accountsV2Status(2, after).limited, false);
  assert.equal(accountsV2Status(null, before).version, 1);
});

test("GET /api/me/accounts-v2 needs a session and answers the status", async () => {
  assert.equal((await call(env, "/api/me/accounts-v2")).status, 401);
  const res = await call(env, "/api/me/accounts-v2", { session: sA });
  assert.equal(res.status, 200);
  const body = await json(res);
  assert.equal(body.version, 1);
  assert.equal(body.deadline, ACCOUNTS_V2_DEADLINE);
});

test("/api/session carries user.accountsV2 for the banner", async () => {
  const body = await json(await call(env, "/api/session", { session: sA }));
  assert.equal(body.user.accountsV2.version, 1);
  assert.equal(body.user.accountsV2.deadline, ACCOUNTS_V2_DEADLINE);
});

test("upgrade refuses a wrong current password and changes nothing", async () => {
  const res = await upgrade(sA, { currentPassword: "nope-nope-nope", newPassword: NEW_PASSWORD });
  assert.equal(res.status, 401);
  assert.equal((await json(res)).code, "password_incorrect");
  assert.equal(version(alice).account_version, 1);
});

test("upgrade refuses reusing the current password", async () => {
  const res = await upgrade(sA, { currentPassword: OLD_PASSWORD, newPassword: OLD_PASSWORD });
  assert.equal(res.status, 400);
  assert.equal((await json(res)).code, "accounts_v2_same_password");
  assert.equal(version(alice).account_version, 1);
});

test("upgrade refuses a too-short new password", async () => {
  const res = await upgrade(sA, { currentPassword: OLD_PASSWORD, newPassword: "short" });
  assert.equal(res.status, 400);
});

test("upgrade flips to v2, keeps posts, keeps this device, signs out the others", async () => {
  const other = forgeSession(db, alice);
  db.prepare("INSERT INTO posts (author_id, body, visibility, created_at) VALUES (?, 'hi', 'public', ?)").run(alice, now());
  const res = await upgrade(sA, { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal((await json(res)).version, 2);
  const row = version(alice);
  assert.equal(row.account_version, 2);
  assert.ok(Number(row.accounts_v2_at) > 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM posts WHERE author_id = ?").get(alice)?.n, 1);
  assert.equal((await call(env, "/api/me/accounts-v2", { session: sA })).status, 200);
  assert.equal((await call(env, "/api/me/accounts-v2", { session: other })).status, 401);
  // The new password is the one that works now.
  const again = await upgrade(sA, { currentPassword: NEW_PASSWORD, newPassword: OLD_PASSWORD + "x" });
  assert.equal((await json(again)).version, 2, "already upgraded settles quietly");
});

test("upgrade is refused for a banned account", async () => {
  db.prepare("INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'x', ?)").run(alice, now());
  const res = await upgrade(sA, { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD });
  assert.equal(res.status, 403);
  assert.equal(version(alice).account_version, 1);
});

test("new sign-ups are born v2", async () => {
  await seedUser(db, { username: "forumowner", role: "admin" });
  const token = randomBytes(33).toString("base64url");
  const csrf = randomBytes(24).toString("base64url");
  db.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, NULL, ?, ?, ?)")
    .run(sha256(token), csrf, now(), now() + 3600);
  const res = await call(env, "/api/auth/register", {
    method: "POST", body: { username: "newbie", password: "correct-horse-battery", consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 } },
    session: { cookie: "__Host-wempo_session=" + token, csrf },
  });
  assert.equal(res.status, 201, await res.clone().text());
  const row = db.prepare("SELECT account_version, accounts_v2_at FROM users WHERE username_key = 'newbie'").get() ?? assert.fail("newbie");
  assert.equal(row.account_version, 2);
  assert.ok(Number(row.accounts_v2_at) > 0);
});

test("requireAccountsV2: everyone passes before the deadline; after it only v2 does", async () => {
  const session = { user: { id: alice } };
  await requireAccountsV2(env, session, ACCOUNTS_V2_DEADLINE - 1);
  await assert.rejects(() => requireAccountsV2(env, session, ACCOUNTS_V2_DEADLINE),
    (error) => (error as Thrown).status === 403 && /Accounts v2/.test(String((error as Thrown).message)));
  db.prepare("UPDATE users SET account_version = 2 WHERE id = ?").run(alice);
  await requireAccountsV2(env, session, ACCOUNTS_V2_DEADLINE + 86400);
});

test("requireAccountsV2 fails closed: no signed-in user never passes, before or after the deadline", async () => {
  for (const when of [ACCOUNTS_V2_DEADLINE - 1, ACCOUNTS_V2_DEADLINE]) {
    for (const session of [null, undefined, {}, { user: null }]) {
      await assert.rejects(() => requireAccountsV2(env, session, when), (error) => (error as Thrown).status === 401);
    }
  }
});

test("the gate's 403 reaches the client with code accounts_v2_required", async () => {
  const { codedErrorReply } = await import("../api/core/error-codes.ts");
  const error = await requireAccountsV2(env, { user: { id: alice } }, ACCOUNTS_V2_DEADLINE).catch((e) => e);
  const res = codedErrorReply(error, "test:");
  assert.equal(res.status, 403);
  assert.equal((await json(res)).code, "accounts_v2_required");
});

test("two upgrades racing: the first one wins, the second settles without overwriting the password", async () => {
  const other = forgeSession(db, alice);
  const realBatch = env.FORUM_DB.batch.bind(env.FORUM_DB);
  // The other tab's upgrade lands between this request's checks and its write.
  env.FORUM_DB.batch = async <T>(statements: D1PreparedStatement[]) => {
    env.FORUM_DB.batch = realBatch;
    db.prepare("UPDATE users SET password_salt = 'winner-salt', password_hash = 'winner-hash', " +
      "account_version = 2, accounts_v2_at = 5 WHERE id = ?").run(alice);
    return realBatch<T>(statements);
  };
  const res = await upgrade(sA, { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal((await json(res)).version, 2);
  const row = db.prepare("SELECT password_salt, password_hash, accounts_v2_at FROM users WHERE id = ?").get(alice);
  assert.deepEqual({ ...row }, { password_salt: "winner-salt", password_hash: "winner-hash", accounts_v2_at: 5 });
  // The loser changed nothing, so it signs nobody out either.
  assert.equal((await call(env, "/api/me/accounts-v2", { session: other })).status, 200);
});

// --- client ------------------------------------------------------------------

const legacy = { version: 1, deadline: ACCOUNTS_V2_DEADLINE, deadlinePassed: false, limited: false };

test("daysLeft rounds up and never goes below zero", () => {
  const ms = ACCOUNTS_V2_DEADLINE * 1000;
  assert.equal(daysLeft(ACCOUNTS_V2_DEADLINE, ms - 1), 1);
  assert.equal(daysLeft(ACCOUNTS_V2_DEADLINE, ms - 86_400_000 * 10), 10);
  assert.equal(daysLeft(ACCOUNTS_V2_DEADLINE, ms + 5), 0);
});

test("banner: legacy accounts get a countdown, then the limited line; v2 gets none", () => {
  const ms = ACCOUNTS_V2_DEADLINE * 1000;
  assert.equal(isLegacyAccount(legacy), true);
  // Tests run without a locale table, so t() answers the key itself.
  assert.equal(bannerText(legacy, ms - 86_400_000 * 3), "accountsV2.bannerCountdown");
  assert.equal(bannerText({ ...legacy, deadlinePassed: true, limited: true }, ms + 1), "accountsV2.bannerLimited");
  assert.equal(bannerText(legacy, ms + 1), "accountsV2.bannerLimited");
  assert.equal(bannerText({ ...legacy, version: 2 }, ms - 1), "");
  assert.equal(bannerText(undefined), "");
  assert.equal(createAccountsV2Banner(fakeDocument, { ...legacy, version: 2 }), null);
  const bar = createAccountsV2Banner(fakeDocument, legacy, ms - 86_400_000);
  assert.ok(bar);
  assert.equal(bar.className, "accounts-v2-banner");
});

test("settings panel: upgrade form for legacy, done note for v2", () => {
  const form = createAccountsV2Panel(fakeDocument, legacy, ACCOUNTS_V2_DEADLINE * 1000 - 86_400_000);
  assert.ok(form.textContent.includes("accountsV2.panelNote"));
  const forms: string[] = [];
  type Tree = { dataset?: Record<string, string>; children?: Iterable<Tree> };
  const walk = (node: Tree): void => { if (node.dataset?.form) forms.push(node.dataset.form); for (const c of node.children ?? []) walk(c); };
  walk(form);
  assert.deepEqual(forms, ["accounts-v2-upgrade"]);
  const done = createAccountsV2Panel(fakeDocument, { ...legacy, version: 2 });
  assert.match(done.textContent, /accountsV2\.panelDone/);
  assert.equal(findByClass(done, "button"), null);
});

// --- sign-in on the forum itself ---------------------------------------------

test("/signin is a real page owned by the auth module, with its three forms", async () => {
  const { routeForPath } = await import("#client/router.js");
  const { ROUTE_OWNERS, FORM_OWNERS } = await import("#client/route-modules.js");
  assert.deepEqual(routeForPath("/signin", ""), { name: "signin" });
  assert.equal(ROUTE_OWNERS.signin, "auth");
  for (const form of ["signin", "signin-totp", "signup"]) assert.equal(FORM_OWNERS[form], "auth", form);
  const res = await call(env, "/signin");
  assert.equal(res.status, 200);
});

test("guest sign-in links point at the forum, not Wempo Accounts", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  for (const file of ["public/js/routes/account-nav.js", "public/js/routes/notifications.js", "public/js/routes/feed.js"]) {
    assert.doesNotMatch(read(file), /wempoAccountsSignInUrl/, file);
  }
  const auth = read("public/js/routes/auth.js");
  assert.match(auth, /"\/api\/auth\/login"/);
  assert.match(auth, /"\/api\/auth\/totp"/);
  assert.match(auth, /"\/api\/auth\/register"/);
  // The one Accounts link left is the employee one.
  assert.equal((auth.match(/wempoAccountsSignInUrl\(/g) ?? []).length, 1);
});

// --- early v2 badge + what's new (2026-12-16 upgrade incentive) ---------------

const DAY_S = 86_400;
const ageAccount = (id: number, days = 30) =>
  db.prepare("UPDATE users SET created_at = ? WHERE id = ?").run(now() - days * DAY_S, id);
const postAuthor = async (postId: number) => {
  const res = await call(env, "/api/posts/" + postId);
  assert.equal(res.status, 200);
  const payload = await json(res);
  return (payload.post ?? payload).author;
};
const profileOf = async (name: string) => {
  const res = await call(env, "/api/users/" + name);
  assert.equal(res.status, 200);
  return json(res);
};

test("early v2: an older account that upgrades before the deadline gets the badge on posts and profile", async () => {
  ageAccount(alice);
  const postId = seedPost(db, { authorId: alice, body: "hello" });
  assert.equal((await postAuthor(postId)).earlyV2, false);
  assert.equal((await profileOf("Alice")).earlyV2, false);
  assert.equal((await upgrade(sA, { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD })).status, 200);
  assert.equal((await postAuthor(postId)).earlyV2, true);
  const profile = await profileOf("Alice");
  assert.equal(profile.earlyV2, true);
  // Only the boolean leaves the server, never the upgrade stamp.
  assert.doesNotMatch(JSON.stringify(profile), /accounts_?v2_?at/i);
});

test("early v2: accounts born on v2 don't get it (nothing to upgrade from)", async () => {
  const bob = await seedUser(db, { username: "Bob" });
  const at = now();
  db.prepare("UPDATE users SET account_version = 2, created_at = ?, accounts_v2_at = ? WHERE id = ?").run(at, at, bob);
  const postId = seedPost(db, { authorId: bob, body: "hi" });
  assert.equal((await postAuthor(postId)).earlyV2, false);
  assert.equal((await profileOf("Bob")).earlyV2, false);
});

test("early v2: upgrading on or after the deadline doesn't earn it", async () => {
  ageAccount(alice, 400);
  db.prepare("UPDATE users SET account_version = 2, accounts_v2_at = ? WHERE id = ?").run(ACCOUNTS_V2_DEADLINE, alice);
  const postId = seedPost(db, { authorId: alice, body: "late" });
  assert.equal((await postAuthor(postId)).earlyV2, false);
  db.prepare("UPDATE users SET accounts_v2_at = ? WHERE id = ?").run(ACCOUNTS_V2_DEADLINE - 1, alice);
  assert.equal((await postAuthor(postId)).earlyV2, true);
});

test("early v2 chip on cards: only when the server says so", () => {
  const card = (earlyV2: boolean | undefined) => asFake(createPostCard({
    id: 5, body: "hi", createdAt: "2026-12-16T00:00:00Z", visibility: "public",
    author: { id: 2, username: "ann", role: null, earlyV2 },
  } as never, toDom(makeFakeDocument()), null));
  assert.equal(countByClass(card(true), "role-badge-v2"), 1);
  assert.equal(countByClass(card(false), "role-badge-v2"), 0);
  assert.equal(countByClass(card(undefined), "role-badge-v2"), 0);
});

test("early v2 chip on the profile flair row", async () => {
  const { readFileSync } = await import("node:fs");
  const profile = readFileSync(new URL("../public/js/routes/profile.js", import.meta.url), "utf8");
  assert.match(profile, /profile\.earlyV2 === true/);
  assert.match(profile, /role-badge role-badge-v2/);
});

test("what's new: lists the badge before the deadline, drops it after; always the true perks", () => {
  const before = createWhatsNew(fakeDocument, accountsV2Status(1, ACCOUNTS_V2_DEADLINE - DAY_S));
  const after = createWhatsNew(fakeDocument, accountsV2Status(1, ACCOUNTS_V2_DEADLINE));
  assert.equal(before.tagName.toLowerCase(), "details");
  assert.equal(countByClass(before, "accounts-v2-perk"), 4);
  assert.equal(countByClass(before, "accounts-v2-perk-badge"), 1);
  assert.equal(countByClass(after, "accounts-v2-perk"), 3);
  assert.equal(countByClass(after, "accounts-v2-perk-badge"), 0);
});

test("what's new rides the banner and both panel states", () => {
  const legacy = accountsV2Status(1, ACCOUNTS_V2_DEADLINE - 10 * DAY_S);
  const nowMs = (ACCOUNTS_V2_DEADLINE - 10 * DAY_S) * 1000;
  assert.equal(countByClass(createAccountsV2Banner(fakeDocument, legacy, nowMs), "accounts-v2-whats-new"), 1);
  assert.equal(countByClass(createAccountsV2Panel(fakeDocument, legacy, nowMs), "accounts-v2-whats-new"), 1);
  assert.equal(countByClass(createAccountsV2Panel(fakeDocument, accountsV2Status(2, ACCOUNTS_V2_DEADLINE - DAY_S), nowMs),
    "accounts-v2-whats-new"), 1);
});
