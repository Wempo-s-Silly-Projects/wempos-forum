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

// A member's own account from the server's side: which devices a new password
// signs out, what a refused form says, keys for programs, the download, and
// who may ask for a kid's account.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { PASSWORD, closeBrowser } from "./browser.js";
import { DAY, asks, newMember, now, putPosts, saysNo } from "./deep-read-kit.js";
import { secondBrowser } from "./deep-members-kit.js";
import { openOwner } from "./deep-staff-kit.js";
import { whoAmI } from "./account-kit.js";
import { postAs, unique } from "./kit.js";
import { changeRows } from "./rows.js";
import { kidAccount, parentLink } from "./visitor-kit.js";

after(closeBrowser);

const NEW_PASSWORD = "another horse battery staple 43";
const WRONG = "wrong horse battery staple 41";

async function withTwoBrowsers(prefix, label, body) {
  const { person: me, username, id } = await newMember(prefix);
  const elsewhere = await secondBrowser(username);
  try {
    await me.run(label, async () => { await body({ me, elsewhere, username, id }); await me.expectClean(label); });
  } finally {
    await elsewhere.close();
  }
}

test("a new password signs out every other device and not this one, and a wrong one says what is wrong", () => withTwoBrowsers("spass", "deep-server1-password", async ({ me, elsewhere }) => {
  await saysNo(me, "PATCH", "/api/me/password", { currentPassword: WRONG, newPassword: NEW_PASSWORD }, 401, /your current password isn't right/);
  assert.equal((await asks(me, "GET", "/api/me/security")).otherSessions, 1);
  await asks(me, "PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
  assert.ok(await whoAmI(me), "still signed in here");
  assert.equal(await whoAmI(elsewhere), null, "signed out there");
  await saysNo(me, "POST", "/api/me/delete", {}, 400, /enter your current password to delete your account/);
  await saysNo(me, "POST", "/api/me/delete", { currentPassword: PASSWORD }, 401, /your current password isn't right/);
  await asks(me, "POST", "/api/me/delete", { currentPassword: NEW_PASSWORD });
  assert.equal(await whoAmI(me), null);
}));

test("moving an old account over wants a different password and signs out the other devices", () => withTwoBrowsers("sold", "deep-server1-upgrade", async ({ me, elsewhere, id }) => {
  await changeRows(["UPDATE users SET account_version = 1, accounts_v2_at = NULL WHERE id = ?", id]);
  const upgrade = "/api/me/accounts-v2/upgrade";
  await saysNo(me, "POST", upgrade, { currentPassword: WRONG, newPassword: NEW_PASSWORD }, 401, /your current password isn't right/);
  await saysNo(me, "POST", upgrade, { currentPassword: PASSWORD, newPassword: PASSWORD }, 400, /different from your current one/);
  await saysNo(me, "POST", upgrade, { currentPassword: PASSWORD, newPassword: "short" }, 400, /12–128 characters/);
  await asks(me, "POST", upgrade, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
  assert.ok(await whoAmI(me), "still signed in here");
  assert.equal(await whoAmI(elsewhere), null, "signed out there");
}));

test("backup codes: a used one no longer counts", async () => {
  const { person: me, id } = await newMember("scodes");
  await me.run("deep-server1-codes", async () => {
    await changeRows(
      ["UPDATE users SET totp_enabled = 1 WHERE id = ?", id],
      ["DELETE FROM totp_backup_codes WHERE user_id = ?", id],
      ...[null, null, now()].map((used, index) => ["INSERT INTO totp_backup_codes (user_id, code_hash, created_at, used_at) VALUES (?, ?, ?, ?)", id, unique(`code${index}`), now(), used]),
    );
    assert.equal((await asks(me, "GET", "/api/me/security")).backupCodesLeft, 2);
    await me.expectClean("the security card");
  });
});

test("the download: drafts with their words, hidden or not, uploads without gallery pictures, and nothing cut off that wasn't", async () => {
  const { person: me, id } = await newMember("sdown");
  await me.run("deep-server1-download", async () => {
    await me.goto("/about");
    const [post] = await putPosts([{ by: id, body: "with pictures" }]);
    const picture = (kind) => ["INSERT INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind) VALUES (?, ?, ?, ?, 'approved', 'v', 'image/png', ?, ?)",
      crypto.randomUUID(), post, id, now(), unique("hash"), kind];
    await changeRows(picture("upload"), picture("gif"), ["INSERT INTO user_drafts (user_id, draft_key, body, updated_at) VALUES (?, 'post:new', 'half a thought', ?)", id, now()]);
    await asks(me, "POST", "/api/presence", { invisible: true });
    const answer = await me.page.evaluate(async () => { const sent = await fetch("/api/me/export"); return { data: await sent.json(), as: sent.headers.get("content-disposition") }; });
    assert.equal(answer.as, `attachment; filename="wempos-forum-data-${id}.json"`);
    const { data } = answer;
    assert.deepEqual(data.drafts.map(({ key, body }) => [key, body]), [["post:new", "half a thought"]]);
    assert.equal(data.settings.invisibleOnline, true);
    assert.equal(data.uploads.length, 1, "a picture from the gallery isn't their upload");
    assert.deepEqual(Object.values(data.truncated).filter(Boolean), []);
    await changeRows(["INSERT INTO posts (author_id, body, visibility, created_at, last_activity_at, board) " +
      "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000) SELECT ?, 'one of many', 'hidden', ?, ?, 'general' FROM n", id, now() - 300 * DAY, now() - 300 * DAY]);
    const { posts, truncated } = await asks(me, "GET", "/api/me/export");
    assert.deepEqual([posts.length, truncated.posts, truncated.drafts], [2000, true, false], "a cut list says so");
    await changeRows(["DELETE FROM posts WHERE author_id = ? AND body = 'one of many'", id]);
    await me.expectClean("the download");
  });
});

test("requests for a kid's account: newest first, and a no wants the code from the form", async () => {
  const owner = await openOwner();
  try {
    await owner.run("deep-server1-kid-requests", async () => {
      await owner.goto("/about");
      const [one, two] = [unique("K").toUpperCase(), unique("K").toUpperCase()];
      const ask = (code, age) => ["INSERT INTO kid_requests (code, parent_email, region, created_at) VALUES (?, 'sealed', 'VT', ?) RETURNING id", code, now() - age];
      const [{ rows: [{ id: older }] }, { rows: [{ id: newer }] }] = await changeRows(ask(one, 500), ask(two, 20));
      const list = async () => (await asks(owner, "GET", "/api/admin/kid-requests")).requests.map(({ id }) => id).filter((id) => [older, newer].includes(id));
      assert.deepEqual(await list(), [newer, older]);
      const refuse = `/api/admin/kid-requests/${older}/refuse`;
      await saysNo(owner, "POST", refuse, { code: two }, 400, /type the request code from the signed form/);
      assert.deepEqual(await asks(owner, "POST", refuse, { code: ` ${one.toLowerCase()} ` }), { refused: true });
      assert.deepEqual(await list(), [newer], "a refused request is gone");
      await asks(owner, "POST", `/api/admin/kid-requests/${newer}/refuse`, { code: two });
      await owner.expectClean("the kid requests");
    });
  } finally {
    await owner.close();
  }
});

test("a parent's page: the newest change on top, a link for something else opens nothing, and a birthday makes it an ordinary account", async () => {
  const kid = await kidAccount("skid");
  const { person: parent } = await newMember("sparent");
  await parent.run("deep-server1-parent", async () => {
    await parent.goto("/about");
    const fresh = async () => (await parentLink(kid)).split("token=")[1];
    const change = async (action, more = {}) => asks(parent, "POST", "/api/kids/parent", { token: await fresh(), action, ...more });
    await change("suspend");
    await change("resume");
    const page = await asks(parent, "GET", `/api/kids/parent?token=${await fresh()}`);
    assert.deepEqual([page.username, page.status, page.changes.map(({ change: what, by }) => [what, by])], [kid.username, "live", [["resume", "parent"], ["suspend", "parent"]]]);
    const other = await fresh();
    await changeRows(["UPDATE kid_tokens SET purpose = 'setup' WHERE user_id = ?", kid.id]);
    await saysNo(parent, "GET", `/api/kids/parent?token=${other}`, undefined, 410, /expired or was already used/);
    await saysNo(parent, "POST", "/api/kids/parent", { token: await fresh(), action: "turned_13" }, 400, /tick the box to confirm your child is 13 now/);
    await change("turned_13", { confirm: true });
    const [{ rows: [facts] }, { rows: accounts }] = await changeRows(["SELECT age_bracket FROM member_facts WHERE user_id = ?", kid.id], ["SELECT status FROM kid_accounts WHERE user_id = ?", kid.id]);
    assert.deepEqual([facts.age_bracket, accounts], ["13-15", []]);
    await parent.expectClean("the parent's page");
  });
});

test("the filter sees a word with its letters apart, and leaves real words that look like one alone", async () => {
  const { person: me } = await newMember("swords");
  await me.run("deep-server1-words", async () => {
    const real = "the annual annals of a banal canal, cacao in the attic and a clock";
    const said = async (body) => (await asks(me, "GET", `/api/posts/${await postAs(me, body)}`)).body;
    const tag = unique("words");
    assert.equal(await said(`${tag} ${real}`), `${tag} ${real}`);
    const apart = await said(`${tag} f u c k this`);
    assert.ok(!apart.includes("f u c k") && apart.includes("this"), apart);
    await me.expectClean("the words");
  });
});
