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

// What an account leaves behind, what a profile's own CSS may do, and the
// small rules around names, codes and consent.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { authenticatorCode, openSettings } from "./account-kit.js";
import { PASSWORD, Person, closeBrowser } from "./browser.js";
import { DAY, asks, isTold, look, newMember, now, openAdmin, unique, withPeople } from "./deep-staff-kit.js";
import { eventually, postAs, saves } from "./kit.js";
import { sendWithKey } from "./deep-server2-kit.js";
import { OWNER, callAs } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const userOf = (person, username) => asks(person, "GET", `/api/users/${username}`);

test("a deleted account takes its likes along, leaves its tags to the owner, and nobody's reply comes back by a retry", async () => {
  const [gone, other] = [await newMember("leaving"), await newMember("staying")];
  await withPeople("account-gone", [gone.person, other.person], async () => {
    const post = await postAs(other.person, unique("liked"));
    const theirs = await postAs(gone.person, unique("going"));
    const key = `${unique("retry")}_1234567890`;
    const words = unique("answer");
    assert.equal((await sendWithKey(other.person, key, words, `/api/posts/${theirs}/replies`)).status, 201);
    await asks(gone.person, "PUT", `/api/posts/${post}/reaction`, { value: "like" });
    assert.equal((await asks(other.person, "GET", `/api/posts/${post}`)).likeCount, 1);
    const slug = unique("tag").replace("_", "-");
    await changeRows(["INSERT INTO forum_tags (slug, label, created_by, created_at) VALUES (?, ?, ?, ?)", slug, slug, gone.id, now()]);
    try {
      await asks(gone.person, "POST", "/api/me/delete", { currentPassword: PASSWORD });
      assert.equal((await asks(other.person, "GET", `/api/posts/${post}`)).likeCount, 0, "a like from nobody");
      const [heir] = await look("SELECT u.username FROM forum_tags t JOIN users u ON u.id = t.created_by WHERE t.slug = ?", slug);
      assert.equal(heir?.username, OWNER, "whose tag it is now");
      other.person.allow({ method: "POST", path: new RegExp(`^/api/posts/${theirs}/replies$`), status: 410 });
      const retry = await sendWithKey(other.person, key, words, `/api/posts/${theirs}/replies`);
      assert.deepEqual([retry.status, retry.error], [410, "this already went through, but that post has been deleted since."]);
      // The marker says that something was here, not what it was.
      const [left] = await look("SELECT body, author_name, visibility FROM post_archive WHERE idempotency_key = ?", key);
      assert.deepEqual(left, { body: "", author_name: "removed", visibility: "hidden" });
    } finally {
      await changeRows(["DELETE FROM forum_tags WHERE slug = ?", slug]);
    }
  });
});

test("a profile's CSS stays inside the profile, keeps the harmless parts and loads nothing from elsewhere", async () => {
  const [member, admin] = [await newMember("sheet"), await openAdmin()];
  await withPeople("css-rules", [member.person, admin], async () => {
    const css = [
      ".profile-bio { opacity: 0.5; position: fixed; animation-name: spin; }", "@keyframes spin { from { opacity: 0; } to { opacity: 1; } }",
      ".a { background-image: url(/emoji.css); }", ".b { background-image: url(//else.example/x.png); }", ".c { background-image: url(https://else.example/x.png); }",
      "@media (min-width: 10px) { .d { color: red; } }", "@import url(/x.css);",
    ].join("\n");
    await asks(member.person, "POST", "/api/me/css", css);
    const queue = async () => (await asks(admin, "GET", "/api/admin/css")).cssSubmissions.find(({ userId }) => userId === member.id);
    const first = await queue();
    // Changed while the admin was reading: approving what they read must not approve the new one.
    await asks(member.person, "POST", "/api/me/css", `${css}\n.e { color: blue; }`);
    await asks(admin, "POST", `/api/admin/css/${member.id}/approve?version=${first.version}`, {}, 409);
    await asks(admin, "POST", `/api/admin/css/${member.id}/approve?version=${(await queue()).version}`);
    const { customCss } = await userOf(admin, member.username);
    assert.match(customCss, /\.profile-theme-scope \.profile-bio\{opacity:0?\.5\}/, "opacity stays, position and animation go");
    assert.match(customCss, /@keyframes profile-spin\{from\{opacity:0\}to\{opacity:1\}\}/);
    assert.match(customCss, /\.profile-theme-scope \.a\{background-image:url\("?\/emoji\.css"?\)\}/, "the forum's own files are fine");
    assert.match(customCss, /@media \(min-width:10px\)\{\.profile-theme-scope \.d\{color:red\}\}/);
    assert.ok(!/else\.example|position|@import|\/\//.test(customCss), customCss);
    assert.ok(customCss.includes(".profile-theme-scope .e{color:blue}"), "the newer sheet is the one that shows");
  });
});

test("two-factor: the app gets the right kind of code, and one from half a minute ago still counts", async () => {
  const member = await newMember("clock");
  const phone = await Person.open(`${member.username}-phone`);
  await withPeople("clock", [member.person, phone], async () => {
    const { secret, otpauth } = await asks(member.person, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD, algorithm: "SHA256" });
    const { protocol, searchParams, pathname } = new URL(otpauth);
    assert.deepEqual([protocol, searchParams.get("secret"), searchParams.get("algorithm")], ["otpauth:", secret, "SHA256"]);
    assert.ok(decodeURIComponent(pathname).endsWith(member.username), pathname);
    const early = () => ({ code: authenticatorCode(secret, -1, "sha256") });
    // The half minute may end between reading the clock and asking: then the next code is the one from before.
    member.person.allow({ method: "POST", path: /^\/api\/me\/totp\/confirm$/, status: 401, maybe: true });
    let last;
    await eventually(() => `a code from the half minute before: ${JSON.stringify(last)}`, async () => {
      last = await callAs(member.person, "POST", "/api/me/totp/confirm", early());
      return last.status === 200;
    });
    await phone.goto("/about");
    const { data: { challenge } } = await callAs(phone, "POST", "/api/auth/login", { username: member.username, password: PASSWORD });
    assert.ok(challenge, "the password alone is not enough");
    const code = authenticatorCode(secret, 1, "sha256");
    assert.equal((await callAs(phone, "POST", "/api/auth/totp", { challenge, code })).status, 200, "a phone that runs ahead a little");
  });
});

test("a passkey without a name is called Passkey", async () => {
  const { person } = await newMember("nameless");
  await withPeople("nameless-key", [person], async () => {
    const devtools = await person.context.newCDPSession(person.page);
    await devtools.send("WebAuthn.enable");
    await devtools.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    await openSettings(person, "twofactor");
    await person.page.fill("#passkey-add-password", PASSWORD);
    await person.page.fill("#passkey-add-name", "");
    await saves(person, "adding a passkey", "POST", /^\/api\/me\/passkeys$/, () => person.page.click('form[data-form="passkey-add"] button[type=submit]'));
    assert.deepEqual((await asks(person, "GET", "/api/me/passkeys")).passkeys.map(({ name }) => name), ["Passkey"]);
  });
});

test("small profile rules: accent, cashtag, translation switch, consent boxes, look-alike names and long passwords", async () => {
  const [member, guest] = [await newMember("details"), await Person.open("details-visitor")];
  await withPeople("details", [member.person, guest], async () => {
    const me = member.person;
    await asks(me, "PATCH", "/api/me", { profileAccent: "#d05f4c", socials: { cashapp: "$wempotest" } });
    const shown = await userOf(me, member.username);
    assert.deepEqual([shown.profileAccent, shown.socials.cashapp, shown.earlyV2], ["#d05f4c", "wempotest", false], "no early badge for somebody who just joined");
    await isTold(me, 400, "", "PATCH", "/api/me", { socials: { cashapp: "$$wempotest" } });
    // The palette's own names still count, for profiles from before you could pick any colour.
    await asks(me, "PATCH", "/api/me", { profileAccent: "coral" });
    assert.equal((await userOf(me, member.username)).profileAccent, "#d05f4c");
    const translate = "/api/me/auto-translate";
    assert.deepEqual(await asks(me, "GET", translate), { on: true });
    await asks(me, "PUT", translate, { on: false });
    assert.deepEqual(await asks(me, "GET", translate), { on: false });
    await isTold(me, 400, "true or false", "PUT", translate, { on: "yes" });

    await guest.goto("/about");
    const join = (username, consent, password = PASSWORD, born = new Date(Date.UTC(1990, 4))) => ({
      username, password, region: "", age: { birthYear: born.getUTCFullYear(), birthMonth: born.getUTCMonth() + 1 }, consent,
    });
    const everything = { country: "KR", terms: true, privacy: true, overseas: true };
    for (const box of ["terms", "privacy", "overseas"]) {
      await isTold(guest, 400, "tick everything", "POST", "/api/auth/register", join(unique("korea"), { ...everything, [box]: false }));
    }
    // "agree" is the one box everybody else gets; it doesn't count there.
    await isTold(guest, 400, "tick everything", "POST", "/api/auth/register", join(unique("korea"), { country: "KR", agree: true }));
    const canada = { country: "CA", agree: true };
    for (const name of ["Wempos_CIaude", "wempo_gpt"]) await isTold(guest, 400, "isn't allowed", "POST", "/api/auth/register", join(name, canada));
    const long = (length) => `${unique("long")}-A1`.padEnd(length, "xyzw");
    await isTold(guest, 400, "", "POST", "/api/auth/register", join(unique("toolong"), canada, long(129)));
    // Eighteen and a half: a grown-up, whatever the day is.
    const born = new Date();
    born.setUTCFullYear(born.getUTCFullYear() - 18, born.getUTCMonth() - 6, 15);
    const longest = unique("longest");
    await asks(guest, "POST", "/api/auth/register", join(longest, canada, long(128), born), 201);
    const [facts] = await look("SELECT f.age_bracket FROM member_facts f JOIN users u ON u.id = f.user_id WHERE u.username = ?", longest);
    assert.equal(facts?.age_bracket, "18+");
  });
});

test("a blocked member's posts stay away from who they blocked, and a ban stops profile changes", async () => {
  const [blocker, blocked, admin] = [await newMember("blocker"), await newMember("shutout"), await openAdmin()];
  await withPeople("blocked-posts", [blocker.person, blocked.person, admin], async () => {
    const post = await postAs(blocker.person, unique("not for you"));
    const list = `/api/users/${blocker.id}/threads`;
    assert.deepEqual((await asks(blocked.person, "GET", list)).threads.map(({ id }) => id), [post]);
    await asks(blocker.person, "POST", `/api/users/${blocked.id}/block`);
    await isTold(blocked.person, 403, "aren't available", "GET", list);
    assert.equal((await userOf(blocked.person, blocker.username)).unavailable, true);
    // Both ways: neither sees the other's.
    await isTold(blocker.person, 403, "aren't available", "GET", `/api/users/${blocked.id}/threads`);
    assert.equal((await asks(admin, "GET", list)).threads.length, 1, "staff still see them");

    // A ban signs somebody out, so this is about one that lands while they are in: the row alone.
    await changeRows(["INSERT INTO bans (user_id, reason, created_at, created_by, expires_at) SELECT ?, 'for a test', ?, id, ? FROM users WHERE username = 'admin_c'",
      blocked.id, now(), now() + DAY]);
    await asks(blocked.person, "PUT", "/api/me/pronouns", { pronouns: "they/them" }, 403);
    assert.deepEqual(await look("SELECT pronouns FROM profile_pronouns WHERE user_id = ?", blocked.id), []);
  });
});
