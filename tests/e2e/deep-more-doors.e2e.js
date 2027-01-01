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

// What the forum itself says yes and no to: kid accounts, pictures that were
// taken down or waiting, a two-step secret from before they were sealed,
// statuses, notes on a wall, and forms that arrive broken.
/* global OffscreenCanvas */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { authenticatorCode, openSettings, say, trySignIn, whoAmI } from "./account-kit.js";
import { PASSWORD, Person, closeBrowser } from "./browser.js";
import { DAY, asks, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { sendsFile, together } from "./deep-server1-kit.js";
import { saves, uniquePicture } from "./kit.js";
import { turnOnTwoSteps } from "./people.js";
import { changeRows } from "./rows.js";
import { kidAccount } from "./visitor-kit.js";

after(closeBrowser);

const sha256 = async (bytes) => Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
const profileOf = (person, username) => asks(person, "GET", `/api/users/${username}`);

test("a kid account keeps the profile it has: no picture, status, pronouns, links or emoji of its own", async () => {
  const kid = await kidAccount("kidlook");
  const child = await Person.open(kid.username);
  await child.run("more-kid-profile", async () => {
    await child.goto("/signin");
    await trySignIn(child, kid.username, PASSWORD);
    assert.equal(await whoAmI(child), kid.username);
    const no = "kid accounts can't change that.";
    for (const [method, path, body] of [
      ["PUT", "/api/me/pronouns", { pronouns: "they/them" }],
      ["PUT", "/api/me/status", { text: "hello", emoji: "", expiry: "never" }],
      ["DELETE", "/api/me/status", {}],
      ["PUT", "/api/me/profile-header", { color: "#112233" }],
      ["PUT", "/api/me/profile-pin", { postId: 1 }],
    ]) await isTold(child, 403, no, method, path, body);
    const picture = uniquePicture("kid.png");
    for (const [path, field, more] of [["/api/me/avatar", "avatar", {}], ["/api/emoji", "image", { name: unique("kidmoji").slice(0, 20) }]]) {
      const { status, data } = await sendsFile(child, path, field, picture, "POST", more);
      assert.deepEqual([path, status, data.error], [path, 403, no]);
    }
    const [row] = await look("SELECT avatar_status FROM users WHERE id = ?", kid.id);
    assert.equal(row.avatar_status, null, "no picture waits for a look");
  });
  await child.close();
});

test("a profile picture: a member's waits, an admin's is there at once, and one taken down can't be approved", async () => {
  const [member, admin] = [await newMember("newface"), await openAdmin()];
  await withPeople("more-avatar", [member.person, admin], async () => {
    const sent = await sendsFile(member.person, "/api/me/avatar", "avatar", uniquePicture("face.png"));
    assert.deepEqual([sent.status, sent.data.avatarStatus], [200, "pending"]);
    const waiting = async () => (await asks(admin, "GET", "/api/admin/avatars")).avatars.find(({ username }) => username === member.username);
    const { pendingVersion } = await waiting();
    const bytes = await member.person.page.evaluate(async (address) => [...new Uint8Array(await (await fetch(address)).arrayBuffer())], sent.data.avatarUrl);
    const hash = await sha256(new Uint8Array(bytes));
    await changeRows(["INSERT INTO ncii_hashes (hash, created_at) VALUES (?, ?)", hash, now()]);
    await asks(admin, "POST", `/api/admin/avatars/${member.id}/approve`, { pendingVersion }, 409);
    assert.ok(await waiting(), "it still waits");
    await changeRows(["DELETE FROM ncii_hashes WHERE hash = ?", hash]);
    await asks(admin, "POST", `/api/admin/avatars/${member.id}/approve`, { pendingVersion });
    assert.equal(await waiting(), undefined);

    const own = await sendsFile(admin, "/api/me/avatar", "avatar", uniquePicture("staff.png"));
    assert.deepEqual([own.status, own.data.avatarStatus], [200, "approved"]);
    member.person.allow({ method: "POST", path: /^\/api\/me\/avatar$/, status: 415 });
    const notes = await sendsFile(member.person, "/api/me/avatar", "avatar", { name: "notes.png", mimeType: "image/png", buffer: Buffer.from("only words") });
    assert.deepEqual([notes.status, notes.data.error], [415, "only JPEG, PNG and WebP images work here."]);
  });
});

test("an upload that breaks off on the way is said to be unreadable, and an emoji's name is taken only once", () => together(["halfway"], "more-upload", async ({ person }) => {
  for (const status of [400, 400, 409]) person.allow({ method: "POST", path: /^\/api\/(emoji|me\/avatar)$/, status });
  await person.goto("/about");
  const broken = await person.page.evaluate(async () => {
    const { csrfToken } = await (await fetch("/api/session")).json();
    const headers = { "x-csrf-token": csrfToken, "content-type": "multipart/form-data; boundary=here" };
    const answers = [];
    for (const path of ["/api/emoji", "/api/me/avatar"]) {
      const answer = await fetch(path, { method: "POST", headers, body: "--here\r\nContent-Disposition: form-data; na" });
      answers.push(answer.status);
    }
    return answers;
  });
  assert.deepEqual(broken, [400, 400]);
  const name = `m_${unique("x").slice(-10)}`.toLowerCase();
  const send = (picture) => sendsFile(person, "/api/emoji", "image", picture, "POST", { name });
  assert.equal((await send(uniquePicture("one.png"))).status, 201);
  const again = await send(uniquePicture("two.png"));
  assert.deepEqual([again.status, again.data.code], [409, "emoji_name_taken"]);
}));

test("a two-step secret from before they were sealed still opens the account, and is sealed on the way", async () => {
  const { person, username, id } = await newMember("oldsecret");
  const phone = await Person.open("more-old-secret");
  await withPeople("more-old-secret", [person, phone], async () => {
    // Begun back then, finished now.
    const { secret: begun } = await asks(person, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
    await changeRows(["UPDATE users SET totp_pending_secret = ? WHERE id = ?", begun, id]);
    assert.deepEqual(await asks(person, "POST", "/api/me/totp/confirm", { code: authenticatorCode(begun) }), { totpEnabled: true });
    await changeRows(["DELETE FROM totp_used_steps WHERE user_id = ?", id]);
    await asks(person, "POST", "/api/me/totp/disable", { code: authenticatorCode(begun) });

    const secret = await turnOnTwoSteps(person);
    const stored = async () => (await look("SELECT totp_secret FROM users WHERE id = ?", id))[0];
    await changeRows(["UPDATE users SET totp_secret = ? WHERE id = ?", secret, id], ["DELETE FROM totp_used_steps WHERE user_id = ?", id]);
    await phone.goto("/signin");
    await trySignIn(phone, username, PASSWORD);
    const { page } = phone;
    await page.locator("[name=code]").first().fill(authenticatorCode(secret));
    await saves(phone, "the code step", "POST", /^\/api\/auth\/totp$/, () => page.locator("form:has([name=code]) button[type=submit]").first().click());
    assert.equal(await whoAmI(phone), username);
    assert.notEqual((await stored()).totp_secret, secret, "the plain secret is still there");
    // The first thing done with an old secret may also be switching it off.
    await changeRows(["UPDATE users SET totp_secret = ? WHERE id = ?", secret, id], ["DELETE FROM totp_used_steps WHERE user_id = ?", id]);
    await asks(phone, "POST", "/api/me/totp/disable", { code: authenticatorCode(secret) });
    assert.deepEqual([(await stored()).totp_secret, (await asks(phone, "GET", "/api/me/security")).totpEnabled], [null, false]);
  });
});

test("a status: an emoji alone is fine, nothing at all isn't, swears aren't, it says when it ends, and a ban takes it away", async () => {
  const [me, admin] = [await newMember("moody"), await openAdmin()];
  await withPeople("more-status", [me.person, admin], async () => {
    const PATH = "/api/me/status";
    const shown = async () => (await profileOf(admin, me.username)).status;
    const put = (body, status = 200) => asks(me.person, "PUT", PATH, { expiry: "never", tzOffset: 0, ...body }, status);
    assert.equal((await put({ text: "", emoji: "🐟" })).status.emoji, "🐟");
    await isTold(me.person, 400, "add some status text or an emoji!", "PUT", PATH, { text: " ", emoji: "", expiry: "never" });
    await isTold(me.person, 400, "that status can't be used here.", "PUT", PATH, { text: "holy shit", emoji: "", expiry: "never" });
    await isTold(me.person, 400, "pick when the status clears.", "PUT", PATH, { text: "hi", emoji: "", expiry: "someday" });
    await isTold(me.person, 400, "pick a single emoji", "PUT", PATH, { text: "hi", emoji: "no", expiry: "never" });
    const { status: { expiresAt } } = await put({ text: "gone fishing", emoji: "🐟", expiry: "1h" });
    assert.ok(expiresAt);
    assert.deepEqual(await shown(), { text: "gone fishing", emoji: "🐟", expiresAt });
    await changeRows(["UPDATE user_status SET expires_at = ? WHERE user_id = ?", now() - 5, me.id]);
    assert.equal(await shown() ?? null, null, "it ended");
    await put({ text: "gone fishing", emoji: "" });
    assert.deepEqual(await shown(), { text: "gone fishing", emoji: "", expiresAt: null });
    await asks(admin, "POST", `/api/admin/users/${me.id}/bans`, { reason: "status check", expiresAt: now() + DAY }, 201);
    assert.equal(await shown() ?? null, null, "a banned member's status shows");
  });
});

test("a note on a wall: swears are covered, a long one is cut, an empty one isn't left", () => together(["wallward", "wallpal"], "more-wall", async (owner, pal) => {
  const PATH = `/api/users/${owner.id}/wall`;
  const { wallPost } = await asks(pal.person, "POST", PATH, { body: "  holy shit, nice wall  " }, 201);
  assert.match(wallPost.body, /^holy #+, nice wall$/);
  assert.equal(wallPost.author.username, pal.username);
  await isTold(pal.person, 400, "write something first!", "POST", PATH, { body: "   " });
  const list = await asks(owner.person, "GET", PATH);
  assert.deepEqual(list.wall.map(({ body }) => body), [wallPost.body]);
}));

test("two people adding a passkey at the same moment both get theirs, and the list says when one was last used", () => together(["keyone", "keytwo"], "more-passkeys", async (one, two) => {
  const add = async ({ person }, name) => {
    const devtools = await person.context.newCDPSession(person.page);
    await devtools.send("WebAuthn.enable");
    await devtools.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    await openSettings(person, "twofactor");
    await person.page.fill("#passkey-add-password", PASSWORD);
    await person.page.fill("#passkey-add-name", name);
  };
  await add(one, "first key");
  await add(two, "second key");
  // The first one's phone still asks for a finger while the second one begins.
  let letGo;
  const asked = new Promise((resolve) => { letGo = resolve; });
  await one.person.page.route(/\/api\/me\/passkeys$/, async (route) => { await asked; await route.fallback(); });
  const press = ({ person }) => saves(person, "adding a passkey", "POST", /^\/api\/me\/passkeys$/, () => person.page.locator("form:has(#passkey-add-password) button[type=submit]").click());
  const first = press(one);
  try {
    await press(two);
  } finally {
    letGo();
  }
  await first;
  const usedAt = async () => (await look("SELECT last_used_at FROM passkeys WHERE user_id = ?", one.id))[0].last_used_at;
  assert.equal(await usedAt(), null);
  const { person } = one;
  const signIn = async () => {
    await person.context.clearCookies();
    await person.goto("/signin");
    await saves(person, "signing in with a passkey", "POST", /^\/api\/auth\/passkey$/, () => person.page.locator('[data-action="passkey-sign-in"]').first().click());
    assert.equal(await whoAmI(person), one.username);
  };
  await signIn();
  assert.ok(await usedAt() >= now() - 60);
  await changeRows(["UPDATE passkeys SET last_used_at = ? WHERE user_id = ?", now() - 40 * DAY, one.id]);
  await signIn();
  assert.ok(await usedAt() >= now() - 60, "still says 40 days ago");
  await openSettings(person, "twofactor");
  await person.page.locator(".passkey-item", { hasText: "first key" }).waitFor();
  assert.ok(say("security.passkeyNone"));
}));

test("a second responder sees their own alert address, never somebody else's, and the owner sees all", async () => {
  const [owner, admin] = [await openOwner(), await openAdmin()];
  await withPeople("more-responder", [owner, admin], async () => {
    const [{ user }, { user: boss }] = [await asks(admin, "GET", "/api/session"), await asks(owner, "GET", "/api/session")];
    const people = async (person) => (await asks(person, "GET", "/api/admin/take-it-down")).alerts;
    try {
      await asks(owner, "POST", "/api/admin/removal-responders", { username: "admin_c", email: "second@example.com" }, 201);
      await changeRows(["INSERT INTO removal_responders (user_id, alert_email, created_at) VALUES (?, 'first@example.com', ?)", boss.id, now()]);
      const emails = (list) => Object.fromEntries(list.people.map(({ username, email }) => [username, email]));
      const [all, own] = [await people(owner), await people(admin)];
      assert.ok(Object.values(emails(all)).includes("first@example.com") && emails(all).admin_c === "second@example.com", JSON.stringify(emails(all)));
      assert.equal(emails(own).admin_c, "second@example.com");
      for (const [name, email] of Object.entries(emails(own))) if (name !== "admin_c") assert.equal(email, null, `${name}'s address shows`);
      assert.equal(all.unreachable, !(all.emailReady || (all.pushReady && all.people.some(({ devices }) => devices > 0))), "nobody can be reached, and it doesn't say so");
    } finally {
      await changeRows(["DELETE FROM removal_responders WHERE user_id = ? OR alert_email = 'first@example.com'", user.id]);
    }
  });
});

test("a WebP picture loses what a camera wrote in it", () => together(["webper"], "more-webp", async ({ person }) => {
  await person.goto("/about");
  const plain = await person.page.evaluate(async () => {
    const canvas = new OffscreenCanvas(20, 20);
    canvas.getContext("2d").fillRect(0, 0, 9, 9);
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: "image/webp" })).arrayBuffer())];
  });
  const note = Buffer.concat([Buffer.from("EXIF"), Buffer.from([12, 0, 0, 0]), Buffer.from("home address")]);
  const whole = Buffer.concat([Buffer.from(plain), note]);
  whole.writeUInt32LE(whole.length - 8, 4);
  const sent = await sendsFile(person, "/api/me/avatar", "avatar", { name: "me.webp", mimeType: "image/webp", buffer: whole });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const kept = await person.page.evaluate(async (address) => [...new Uint8Array(await (await fetch(address)).arrayBuffer())], sent.data.avatarUrl);
  assert.deepEqual([kept.length, Buffer.from(kept).includes("home address")], [plain.length, false]);
}));
