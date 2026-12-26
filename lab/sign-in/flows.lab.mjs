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
/* global process */

// End-to-end sign-in flows across forum, accounts, blog and chat, in real
// workerd. Run: node --test 'lab/sign-in/*.lab.mjs'   (see README.md)

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { missingRepos } from "./bindings.mjs";
import { bootLab, labKey } from "./boot.mjs";

const absent = missingRepos();
const SKIP_ALL = absent.length ? `sibling repos not checked out: ${absent.join(", ")}` : false;

let lab;
let owner;
let n = 0;
const uniq = (prefix) => `${prefix}_${process.pid % 1000}_${++n}`;

// What "signed in" looks like on each site.
async function forumSignedIn(client) {
  const res = await client.get("/api/session");
  return res.status === 200 && Boolean(res.json?.user);
}
async function accountsSignedIn(client) {
  return (await client.get("/api/me")).status === 200;
}
async function blogAdminOpen(client) {
  const res = await client.get("/admin");
  return res.status === 200 && res.text.includes("write a new post");
}
async function chatStaff(client) {
  const res = await client.get("/api/me");
  return ["admin", "owner"].includes(res.json?.account?.role);
}

// Staff member with a known password, signed in on Accounts (password checked
// by the forum over the SignInRelay door), plus blog and chat sessions made
// from Accounts tickets.
async function staffEverywhere({ role = "admin", totp = false } = {}) { // role: member | admin
  const staff = await lab.seedUser({ username: uniq("adm"), role });
  const code = totp ? await lab.enrolTotp(staff.client, staff.password) : null;
  const login = await lab.accountsLogin(staff.username, staff.password, code ? { totp: await code.next() } : {});
  assert.equal(login.res.status, 200, `accounts login: ${login.res.text.slice(0, 200)}`);
  assert.ok(!login.res.json?.totpRequired, "accounts asked for a code it was already given");
  const blogTicket = await lab.accountsTicket(login.client, "blog");
  assert.ok(blogTicket.code, `blog ticket: ${blogTicket.res.status} ${blogTicket.res.text.slice(0, 200)}`);
  const blog = await lab.blogSignIn(blogTicket.code);
  const chatTicket = await lab.accountsTicket(login.client, "chat");
  assert.ok(chatTicket.code, `chat ticket: ${chatTicket.res.status} ${chatTicket.res.text.slice(0, 200)}`);
  const chat = await lab.chatSignIn(chatTicket.code);
  return { staff, totp: code, accounts: login.client, blog: blog.client, blogRes: blog.res, chat: chat.client, chatRes: chat.res };
}

// After a forced recheck, a bystander's sessions must stay open: proves the
// blog and chat reached Accounts' status door and did not just fail closed.
async function assertBystanderStillIn(bystander) {
  assert.ok(await blogAdminOpen(bystander.blog), "bystander lost the blog: status door unreachable?");
  assert.ok(await chatStaff(bystander.chat), "bystander lost chat: status door unreachable?");
}

describe("sign-in lab: flows", { skip: SKIP_ALL }, () => {
  before(async () => {
    lab = await bootLab();
    owner = await lab.seedOwner();
  });
  after(async () => { await lab?.dispose(); });

  test("a member signs up and signs in on the forum", async () => {
    const { client, res, username, password } = await lab.registerMember({ username: uniq("mem") });
    assert.equal(res.status, 201, res.text.slice(0, 200));
    assert.ok(await forumSignedIn(client));
    assert.equal((await client.post("/api/auth/logout", {})).status, 204);
    assert.equal(await forumSignedIn(client), false);

    const again = await lab.forumGuest();
    const login = await again.post("/api/auth/login", { username, password });
    assert.equal(login.status, 200, login.text.slice(0, 200));
    assert.ok(await forumSignedIn(again));

    const wrong = await (await lab.forumGuest()).post("/api/auth/login", { username, password: "not-the-password-1234" });
    assert.equal(wrong.status, 401);
  });

  test("staff sign in on accounts, get a blog ticket, and the blog admin page opens", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    const run = await staffEverywhere();
    assert.equal(run.blogRes.status, 303, run.blogRes.text.slice(0, 200));
    assert.equal(run.blogRes.headers.get("location"), "/admin");
    assert.ok(await blogAdminOpen(run.blog));
    assert.ok(await accountsSignedIn(run.accounts));
  });

  test("staff sign in on accounts, get a chat ticket, and chat treats them as staff", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    const run = await staffEverywhere();
    assert.equal(run.chatRes.status, 200, run.chatRes.text.slice(0, 200));
    assert.ok(await chatStaff(run.chat));
  });

  test("a wrong password on accounts is refused and no ticket can be had", async (t) => {
    const reason = lab.needs("relay");
    if (reason) return t.skip(reason);
    const staff = await lab.seedUser({ username: uniq("adm"), role: "admin" });
    const login = await lab.accountsLogin(staff.username, "definitely-wrong-password");
    assert.equal(login.res.status, 401);
    const ticket = await lab.accountsTicket(login.client, "blog");
    assert.equal(ticket.code, null);
  });

  test("staff with 2FA sign in on accounts; the code is checked over the relay", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    const staff = await lab.seedUser({ username: uniq("adm"), role: "admin" });
    const totp = await lab.enrolTotp(staff.client, staff.password);
    const ask = await lab.accountsLogin(staff.username, staff.password);
    assert.equal(ask.res.status, 200);
    assert.equal(ask.res.json?.totpRequired, true);
    assert.equal(await accountsSignedIn(ask.client), false);
    const bad = await lab.accountsLogin(staff.username, staff.password, { totp: "000000" });
    assert.equal(bad.res.status, 401);
    const good = await lab.accountsLogin(staff.username, staff.password, { totp: await totp.next() });
    assert.equal(good.res.status, 200, good.res.text.slice(0, 200));
    assert.ok(await accountsSignedIn(good.client));
  });

  test("a ticket redeems once, and only for the site it was made for", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    const staff = await lab.seedUser({ username: uniq("adm"), role: "admin" });
    const { client } = await lab.accountsLogin(staff.username, staff.password);
    const forBlog = await lab.accountsTicket(client, "blog");
    const onChat = await lab.chatSignIn(forBlog.code);
    assert.notEqual(onChat.res.status, 200, "a blog ticket opened chat");
    const first = await lab.blogSignIn(forBlog.code);
    assert.equal(first.res.status, 303);
    const replay = await lab.blogSignIn(forBlog.code);
    assert.notEqual(replay.res.status, 303, "a spent ticket signed in again");
  });

  test("sign out everywhere on accounts ends the accounts, blog and chat sessions", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    const run = await staffEverywhere();
    assert.ok(await blogAdminOpen(run.blog));
    assert.ok(await chatStaff(run.chat));
    const bystander = await staffEverywhere();
    const out = await run.accounts.post("/api/sessions/revoke-all", {});
    assert.equal(out.status, 200, out.text.slice(0, 200));
    assert.equal(await accountsSignedIn(run.accounts), false);
    await lab.expireRechecks();
    assert.equal(await blogAdminOpen(run.blog), false, "blog session outlived sign out everywhere");
    assert.equal(await chatStaff(run.chat), false, "chat session outlived sign out everywhere");
    await assertBystanderStillIn(bystander);
  });

  test("a password change on the forum ends the accounts, blog and chat sessions", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    const run = await staffEverywhere({ totp: true });
    assert.ok(await accountsSignedIn(run.accounts));
    assert.ok(await blogAdminOpen(run.blog));
    assert.ok(await chatStaff(run.chat));

    const bystander = await staffEverywhere();
    const newPassword = "brand-new-lab-password-5678";
    const change = await run.staff.client.request("PATCH", "/api/me/password", {
      body: { currentPassword: run.staff.password, newPassword, totpCode: await run.totp.next() },
    });
    assert.equal(change.status, 200, change.text.slice(0, 200));
    assert.ok(await forumSignedIn(run.staff.client), "the session that changed the password stays");

    assert.equal(await accountsSignedIn(run.accounts), false, "accounts session outlived the password change");
    await lab.expireRechecks();
    assert.equal(await blogAdminOpen(run.blog), false, "blog session outlived the password change");
    assert.equal(await chatStaff(run.chat), false, "chat session outlived the password change");
    await assertBystanderStillIn(bystander);

    const oldLogin = await lab.accountsLogin(run.staff.username, run.staff.password);
    assert.equal(oldLogin.res.status, 401, "the old password still works on accounts");
  });

  test("a demotion on the forum reaches the blog and chat", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    const run = await staffEverywhere();
    assert.ok(await blogAdminOpen(run.blog));
    assert.ok(await chatStaff(run.chat));
    const bystander = await staffEverywhere();
    const demote = await owner.client.post(`/api/admin/users/${run.staff.id}/demote`, {});
    assert.equal(demote.status, 200, demote.text.slice(0, 200));
    await lab.expireRechecks();
    assert.equal(await blogAdminOpen(run.blog), false, "blog admin page still open after demotion");
    assert.equal(await chatStaff(run.chat), false, "chat still treats a demoted member as staff");
    await assertBystanderStillIn(bystander);
  });

  test("the cross-app doors are not on the public hosts", async () => {
    const keyed = (header, key) => ({ method: "POST", headers: { "Content-Type": "application/json", [header]: key }, body: "{}" });
    const checks = [
      ["forum", "/api/relay/password-verify", keyed("X-Relay-Key", labKey("relay", "accounts"))],
      ["forum", "/api/relay/totp-verify", keyed("X-Relay-Key", labKey("relay", "accounts"))],
      ["forum", "/api/relay/password-set", keyed("X-Relay-Key", labKey("relay", "accounts"))],
      ["forum", "/api/chat-link/redeem", keyed("X-Chat-Link-Key", labKey("chatlink", "chat"))],
      ["accounts", "/api/sso/redeem", keyed("X-Redeem-Key", labKey("redeem", "blog"))],
      ["chat", "/api/forum-mod/reports", keyed("X-Chat-Mod-Key", labKey("chatmod", "forum"))],
    ];
    for (const [host, path, init] of checks) {
      const res = await lab.fetch(host, path, init);
      assert.equal(res.status, 404, `${host}${path} answered ${res.status} on the public host`);
    }
  });

  test("each door takes only its own caller, key and paths", async (t) => {
    const reason = lab.needs("relay", "redeem", "chatlink", "chatmod");
    if (reason) return t.skip(reason);
    const staff = await lab.seedUser({ username: uniq("adm"), role: "admin" });
    const verify = { username: staff.username, password: staff.password };
    // The right caller with its own key works.
    const ok = await lab.callDoor("relay", "accounts", "/password-verify", verify, labKey("relay", "accounts"));
    assert.equal(ok.status, 200, ok.text.slice(0, 200));
    assert.equal(ok.json?.valid, true);
    // Wrong key, another caller's key, unknown caller, no key.
    for (const [caller, key] of [
      ["accounts", labKey("relay", "accounts", 9)],
      ["accounts", labKey("redeem", "blog")],
      ["blog", labKey("relay", "accounts")],
      ["evil", labKey("relay", "accounts")],
      ["accounts", undefined],
    ]) {
      const res = await lab.callDoor("relay", caller, "/password-verify", verify, key);
      assert.equal(res.status, 403, `relay as ${caller}: ${res.status}`);
    }
    // There is no password-set on the relay.
    const set = await lab.callDoor("relay", "accounts", "/password-set", { username: staff.username, password: "x".repeat(20) },
      labKey("relay", "accounts"));
    assert.ok([403, 404].includes(set.status), `relay password-set answered ${set.status}`);
    // The blog's key opens ticket redeem/status only.
    const status = await lab.callDoor("redeem", "blog", "/status", { userId: staff.id }, labKey("redeem", "blog"));
    assert.equal(status.status, 200, status.text.slice(0, 200));
    const blogOnChat = await lab.callDoor("redeem", "chat", "/status", { userId: staff.id }, labKey("redeem", "blog"));
    assert.equal(blogOnChat.status, 403);
    const blogOnChatLink = await lab.callDoor("chatlink", "blog", "/redeem", { code: "x", state: "y" }, labKey("redeem", "blog"));
    assert.equal(blogOnChatLink.status, 403);
  });
});
