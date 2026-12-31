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

// Optional parts up close: staff's own doings with a policy stand in the staff
// log, taking a post off the lists and back, the answers another server gets,
// and drafts kept on the forum.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser } from "./browser.js";
import { asks, isTold, look, newMember, now, openAdmin, unique, withPeople } from "./deep-staff-kit.js";
import { together } from "./deep-server1-kit.js";
import { outside } from "./deep-server2-kit.js";
import { eventually, postAs, replyAs } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("a policy's start, new version and end stand in the staff log, and off the lists and back says which", async () => {
  const [author, admin] = [await newMember("policylog"), await openAdmin()];
  await withPeople("more-policy", [author.person, admin], async () => {
    const post = await postAs(author.person, unique("the rules of the pond"));
    const since = now() - 1;
    await asks(admin, "PUT", "/api/policy", { post });
    await asks(admin, "POST", "/api/policy/bump", { post });
    assert.equal((await asks(author.person, "POST", "/api/policy/accept", { post })).policy.accepted, true);
    await asks(admin, "DELETE", `/api/policy?post=${post}`);
    const logged = async () => (await look("SELECT s.method || ' ' || s.path AS line FROM staff_actions s JOIN users u ON u.id = s.actor_id WHERE u.username = 'admin_c' AND s.created_at >= ? AND s.path LIKE '/api/policy%' ORDER BY s.id", since)).map(({ line }) => line);
    await eventually("all three stand in the log", async () => (await logged()).length >= 3);
    const lines = (await logged()).join("\n");
    for (const part of ["PUT /api/policy\n", "POST /api/policy/bump", "DELETE /api/policy"]) assert.ok(lines.includes(part), `${part} in ${lines}`);
    assert.ok(!lines.includes("accept"), "a member's yes isn't staff's doing");

    const PATH = `/api/admin/threads/${post}/unlist`;
    assert.deepEqual(await asks(admin, "PUT", PATH), { ok: true, postId: post, unlisted: true });
    const isIn = async () => (await asks(author.person, "GET", "/api/posts")).posts.some(({ id }) => id === post);
    assert.equal(await isIn(), false);
    assert.deepEqual(await asks(admin, "DELETE", PATH), { ok: true, postId: post, unlisted: false });
    assert.equal(await isIn(), true);
    await isTold(admin, 404, "", "PUT", "/api/admin/threads/999999999/unlist", {});
  });
});

test("another server gets a post's answers oldest first, and none of a post that's hidden", () => together(["fedlist"], "more-fediverse", async ({ person, id }) => {
  await changeRows(["INSERT INTO fedi_member_prefs (user_id, opt_out, updated_at) VALUES (?, 0, ?) ON CONFLICT(user_id) DO UPDATE SET opt_out = 0, updated_at = excluded.updated_at", id, now() - 60]);
  const root = await postAs(person, unique("asked out there"));
  const answers = [];
  for (const word of ["one", "two", "three"]) answers.push(await replyAs(person, root, `answer ${word}`));
  const reads = async () => {
    const { status, text } = await outside(`/ap/p/${root}/replies`, { headers: { Accept: "application/activity+json" } });
    return [status, status === 200 ? JSON.parse(text).orderedItems : null];
  };
  assert.deepEqual(await reads(), [200, answers.map((one) => `${BASE_URL}/ap/p/${one}`)]);
  await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", root]);
  assert.equal((await reads())[0], 404);
}));

test("a draft kept on the forum: written, read, thrown away, and nothing else; a published page is only read", () => together(["draftdoor"], "more-drafts", async ({ person }) => {
  const PATH = "/api/drafts/reply:42";
  await isTold(person, 405, "", "POST", PATH, { body: "x" });
  await isTold(person, 405, "", "PATCH", PATH, { body: "x" });
  await isTold(person, 405, "", "POST", "/api/published-pages/some-page", {});
}));
