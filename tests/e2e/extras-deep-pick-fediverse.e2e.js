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

// What other servers of the fediverse are told: a board, whether members may
// post on it, who said yes to being found, and a post with its answers. Nothing
// leaves this machine: the check asks the way another server would.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser } from "./browser.js";
import { asks, newMember, now, unique, withPeople } from "./deep-staff-kit.js";
import { outside } from "./deep-server2-kit.js";
import { postAs } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const HOUR = 3600;
const reads = async (path) => {
  const { status, text, header } = await outside(path, { headers: { Accept: "application/activity+json" } });
  return { status, data: status === 200 ? JSON.parse(text) : null, cache: header("cache-control") };
};

test("other servers hear about boards that exist, and which ones members can't post on", async () => {
  const actor = async (board) => (await reads(`/ap/c/${board}`)).data;
  const [general, updates] = [await actor("general"), await actor("updates")];
  assert.deepEqual([general.type, general.preferredUsername, general.postingRestrictedToMods], ["Group", "general", false]);
  assert.equal(updates.postingRestrictedToMods, true, "only admins post there");
  assert.equal(general.followers, `${BASE_URL}/ap/c/general/followers`);
  for (const path of ["/ap/c/nowhere", "/ap/c/nowhere/outbox", "/ap/c/nowhere/followers"]) assert.equal((await reads(path)).status, 404, path);
  const { host } = new URL(BASE_URL);
  assert.equal((await reads(`/.well-known/webfinger?resource=${encodeURIComponent(`acct:general@${host}`)}`)).data.aliases[0], `${BASE_URL}/ap/c/general`);
  assert.equal((await reads(`/.well-known/webfinger?resource=${encodeURIComponent(`acct:nowhere@${host}`)}`)).status, 404);
});

test("a member is out there only after a yes, with what they wrote since, in the shape other servers want", async () => {
  const { person, username, id } = await newMember("fedyes");
  await withPeople("pick-fediverse", [person], async () => {
    const before = await postAs(person, unique("written before the yes"));
    await changeRows(["UPDATE posts SET created_at = created_at - ? WHERE id = ?", HOUR, before]);
    const { host } = new URL(BASE_URL);
    const finger = `/.well-known/webfinger?resource=${encodeURIComponent(`acct:${username}@${host}`)}`;
    const open = [`/ap/u/${id}`, `/users/${username}`, finger];
    for (const path of open) assert.equal((await reads(path)).status, 404, `${path} before a yes`);

    await changeRows(["INSERT INTO fedi_member_prefs (user_id, opt_out, updated_at) VALUES (?, 0, ?) ON CONFLICT(user_id) DO UPDATE SET opt_out = 0, updated_at = excluded.updated_at", id, now() - 60]);
    const title = unique("a tale of soup");
    const post = await postAs(person, `# ${title}\n\nfirst <b>line</b>\nsecond ||secret|| line`);
    const reply = (await asks(person, "POST", `/api/posts/${post}/replies`, { body: "an answer to it" }, 201)).id;
    for (const path of open) assert.equal((await reads(path)).status, 200, `${path} after a yes`);
    const me = (await reads(`/ap/u/${id}`)).data;
    assert.deepEqual([me.type, me.preferredUsername, me.url], ["Person", username, `${BASE_URL}/users/${username}`]);
    assert.equal((await reads(`/ap/p/${before}`)).status, 404, "what was written before stays here");

    const [group, everybody] = [`${BASE_URL}/ap/c/general`, "https://www.w3.org/ns/activitystreams#Public"];
    const page = (await reads(`/ap/p/${post}`)).data;
    assert.deepEqual([page.type, page.name, page.attributedTo, page.audience, page.to, page.cc], ["Page", title, `${BASE_URL}/ap/u/${id}`, group, [everybody, group], [`${group}/followers`]]);
    assert.ok(page.content.includes("first &lt;b&gt;line&lt;/b&gt;<br>second"), page.content);
    assert.ok(!page.content.includes("secret"), "a spoiler stays shut out there");
    const note = (await reads(`/ap/p/${reply}`)).data;
    assert.deepEqual([note.type, note.inReplyTo, note.context, note.url], ["Note", `${BASE_URL}/ap/p/${post}`, `${BASE_URL}/ap/p/${post}`, `${BASE_URL}/posts/${post}#reply-${reply}`]);
    assert.deepEqual((await reads(`/ap/p/${post}/replies`)).data.orderedItems, [`${BASE_URL}/ap/p/${reply}`]);

    await changeRows(["INSERT INTO fedi_ledger (post_id, state, board, author_id, root_id) VALUES (?, 'live', 'general', ?, ?) ON CONFLICT(post_id) DO UPDATE SET state = 'live'", post, id, post]);
    const sent = (await reads("/ap/c/general/outbox")).data.orderedItems.find(({ object }) => object.object.id === `${BASE_URL}/ap/p/${post}`);
    assert.deepEqual([sent.type, sent.actor, sent.audience, sent.to, sent.cc, sent.object.type, sent.object.audience], ["Announce", group, group, [everybody], [`${group}/followers`], "Create", group]);
    await changeRows(["UPDATE fedi_ledger SET state = 'deleted' WHERE post_id = ?", post], ["UPDATE fedi_member_prefs SET opt_out = 1 WHERE user_id = ?", id]);
    assert.equal((await reads(`/ap/p/${post}`)).status, 410, "taken back");
    assert.equal((await reads(`/ap/u/${id}`)).status, 404, "a no is a no");
  });
});
