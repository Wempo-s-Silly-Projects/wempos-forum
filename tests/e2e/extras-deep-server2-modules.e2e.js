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

// The optional modules: who may, in which order, and what is written down.
// Runs with the modules switched on.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { guest } from "./deep-app-kit.js";
import { putPosts } from "./deep-read-kit.js";
import { DAY, asks, bells, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually, postAs } from "./kit.js";
import { outside } from "./deep-server2-kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("staff extras: a page keeps its first date, whispers are logged, old links lose a slash, assigned by name, a silence spares admins", async () => {
  const [member, admin, owner] = [await newMember("extra"), await openAdmin(), await openOwner()];
  await withPeople("staff-extras", [member.person, admin, owner], async () => {
    const post = await postAs(member.person, unique("extra"));
    const slug = unique("page").replace("_", "-");
    const page = `/api/published-pages?post=${post}`;
    await asks(admin, "PUT", page, { slug });
    const at = (await asks(member.person, "GET", `/api/published-pages/${slug}`)).page.publishedAt;
    await changeRows(["UPDATE site_settings SET value = json_set(value, '$.at', ?) WHERE key = ?", now() - 5000, `published_page.${post}`]);
    const other = `${slug.slice(0, 18)}-b`;
    await asks(admin, "PUT", page, { slug: other });
    const moved = (await asks(member.person, "GET", `/api/published-pages/${other}`)).page.publishedAt;
    assert.ok(Date.parse(moved) < Date.parse(at) - 4_000_000, `a new address made it a new page: ${moved}`);
    await asks(member.person, "GET", `/api/published-pages/${slug}`, undefined, 404);
    await asks(admin, "DELETE", page);

    const { id: whisper } = await asks(admin, "POST", "/api/whispers", { rootId: post, body: unique("psst") }, 201);
    await asks(admin, "DELETE", `/api/whispers/${whisper}`);
    const log = await look("SELECT action FROM mod_staff_events WHERE COALESCE(json_extract(after_json, '$.whisperId'), json_extract(before_json, '$.whisperId')) = ? ORDER BY id", whisper);
    assert.deepEqual(log.map(({ action }) => action), ["whisper", "whisper_delete"]);

    const from = `/${unique("old")}/topic`;
    try {
      await asks(admin, "POST", "/api/admin/permalinks", { from: `${from}//`, postId: post }, 201);
      const { permalinks } = await asks(admin, "GET", "/api/admin/permalinks");
      assert.ok(permalinks.some((link) => link.from === from), "kept with its slashes, so nobody ever finds it");
    } finally {
      await changeRows(["DELETE FROM site_settings WHERE key IN (?, ?)", `permalink.${from}`, `permalink.${from}//`]);
    }

    const title = unique("ready");
    try {
      await asks(admin, "POST", "/api/admin/canned-replies", { title, body: "\r\nhello\r\n\tthere\u0007 you  " }, 201);
      const { replies } = await asks(admin, "GET", "/api/canned-replies");
      assert.equal(replies.find((ready) => ready.title === title).body, "hello\n\tthere you");
    } finally {
      await changeRows(["DELETE FROM site_settings WHERE key LIKE 'canned_reply.%' AND json_extract(value, '$.title') = ?", title]);
    }

    const { admins } = await asks(admin, "GET", `/api/admin/assignments/post/${post}`);
    const names = admins.map(({ username }) => username.toLowerCase());
    assert.ok(names.includes("admin_c") && names.includes("wempo_owner"));
    assert.deepEqual(names, [...names].sort((one, two) => (one < two ? -1 : 1)), "by name");

    for (const username of ["admin_c", "wempo_owner"]) await isTold(owner, 403, "can't be silenced", "POST", "/api/admin/silence", { username, hours: 1, reason: "a test" });
    await asks(admin, "POST", "/api/admin/silence", { username: member.username, hours: 1, reason: "a test" }, 201);
    await isTold(member.person, 403, "you can still read and react", "POST", "/api/posts", { body: "let me", board: "general" });
    await asks(admin, "DELETE", `/api/admin/silence/${member.id}`);
    await postAs(member.person, unique("back"));
  });
});

test("policies, votes, wikis and tags: newest first, guests only look, no button twice, and a list that ends", async () => {
  const [me, other, admin, visitor] = [await newMember("reader"), await newMember("second"), await openAdmin(), await guest("modules-visitor")];
  await withPeople("post-extras", [me.person, other.person, admin, visitor], async () => {
    const policy = await postAs(admin, unique("policy"));
    await asks(admin, "PUT", "/api/policy", { post: policy });
    for (const { person } of [me, other]) await asks(person, "POST", "/api/policy/accept", { post: policy });
    await changeRows(["UPDATE policy_acceptances SET accepted_at = ? WHERE post_id = ? AND user_id = ?", now() - 500, policy, me.id]);
    const { policy: state } = await asks(admin, "GET", `/api/policy?post=${policy}`);
    assert.deepEqual([state.acceptedCount, state.members.map(({ username }) => username)], [2, [other.username, me.username]], "the newest yes on top");
    assert.equal((await asks(me.person, "GET", `/api/policy?post=${policy}`)).policy.members, undefined, "members see who accepted");

    const question = await postAs(me.person, unique("question"), "help");
    const votes = `/api/post-votes?posts=${question}`;
    const seen = async (person) => { const { canVote, own } = await asks(person, "GET", votes); return [canVote, own]; };
    assert.deepEqual([await seen(visitor), await seen(other.person), await seen(me.person)], [[false, []], [true, []], [true, [question]]]);

    const mine = await postAs(admin, unique("wiki"));
    const theirs = await postAs(me.person, unique("wiki"));
    for (const id of [mine, theirs]) await asks(admin, "PUT", `/api/wiki-posts?post=${id}`);
    const { wiki, canEdit } = await asks(admin, "GET", `/api/wiki-posts?posts=${mine},${theirs}`);
    assert.deepEqual([wiki, canEdit], [[mine, theirs], [theirs]], "your own wiki has its edit button already");

    const slug = unique("tg").replace("_", "-");
    const ids = await putPosts(Array.from({ length: 21 }, (_, index) => ({ by: me.id, body: `${slug} ${index}` })));
    await changeRows(["INSERT INTO forum_tags (slug, label, created_by, created_at) VALUES (?, ?, ?, ?)", slug, slug, me.id, now()]);
    try {
      const mark = (posts) => changeRows(["INSERT INTO thread_tags (post_id, tag_id) SELECT p.value, t.id FROM json_each(?) p JOIN forum_tags t WHERE t.slug = ?", JSON.stringify(posts), slug]);
      const list = (before = "") => asks(me.person, "GET", `/api/tags/${slug}/posts${before}`);
      await mark(ids.slice(0, 20));
      const full = await list();
      assert.deepEqual([full.threads.length, full.nextBefore], [20, null], "a full page with nothing after it");
      await mark(ids.slice(20));
      const { threads, nextBefore } = await list();
      assert.deepEqual([threads.length, nextBefore], [20, ids[1]]);
      const rest = await list(`?before=${nextBefore}`);
      assert.deepEqual([rest.threads.map(({ id }) => id), rest.nextBefore], [[ids[0]], null]);
    } finally {
      await changeRows(["DELETE FROM forum_tags WHERE slug = ?", slug]);
    }
  });
});

test("your year, your drafts, lists by activity, watched boards, and a word search that keeps a spoiler", async () => {
  const [me, other] = [await newMember("yearly"), await newMember("fan")];
  await withPeople("my-extras", [me.person, other.person], async () => {
    // Two likes on the older post, one on the newer: the likes decide.
    const [best, newer] = await putPosts([{ by: me.id, body: unique("best") }, { by: me.id, body: unique("newer") }]);
    await changeRows(["INSERT INTO reactions (post_id, user_id, value, created_at) SELECT p.value, u.id, 'like', ? FROM json_each(?) p JOIN users u " +
      "WHERE u.id <> ? AND (p.value = ? OR u.id = ?) AND u.username IN ('member_a', ?)", now(), JSON.stringify([best, newer]), me.id, best, other.id, other.username]);
    const { topPost, stats } = await asks(me.person, "GET", "/api/me/rewind");
    assert.deepEqual([topPost.id, topPost.likes, stats.likesReceived], [best, 2, 3]);

    const draft = "/api/drafts/post:new:general";
    await asks(me.person, "PUT", draft, { body: "half a thought" });
    assert.equal((await asks(me.person, "GET", draft)).draft.body, "half a thought");
    await asks(me.person, "PUT", draft, { body: "  " });
    assert.equal((await asks(me.person, "GET", draft)).draft, null, "an emptied draft comes back");

    // The page without scripts keeps a footnote closed, like the app does.
    const noted = await postAs(me.person, `${unique("noted")} a claim^[the small print]`);
    const { text: paper } = await outside(`/posts/${noted}`, { headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" } });
    assert.match(paper, /<span class="footnote-inline" hidden(="")?>[^<]*the small print/);

    // One post is older but busier.
    const word = unique("busy");
    const [older, quiet] = await putPosts([{ by: me.id, body: `${word} older`, age: 900, board: "showcase" }, { by: me.id, body: `${word} quiet`, age: 800, board: "showcase" }]);
    await changeRows(["UPDATE posts SET last_activity_at = ? WHERE id = ?", now(), older]);
    const places = async (order) => {
      const { rows } = await asks(me.person, "GET", `/api/list-filter?q=${encodeURIComponent(`by:${me.username} board:showcase${order}`)}`);
      return rows.map(({ id }) => id);
    };
    assert.deepEqual([await places(""), await places(" order:active")], [[quiet, older], [older, quiet]]);

    // The same board first, even when another board is busier.
    const { posts } = await asks(me.person, "GET", `/api/posts/${quiet}/suggested`);
    assert.equal(posts[0].board, "showcase", "a busier board pushed this one's posts down");

    await asks(me.person, "PUT", "/api/board-watch", { board: "showcase", level: "first" });
    await postAs(other.person, unique("new here"), "showcase");
    assert.ok(await bells(me.id, "boardwatch:showcase") >= 1, "a watched board is silent");
    await asks(me.person, "PUT", "/api/board-watch", { board: "showcase", level: "normal" });

    const [shown, secret] = [unique("shown").replace("_", ""), unique("secret").replace("_", "")];
    const covered = await postAs(me.person, `${shown} it was ||${secret}||`);
    const find = async (text) => (await asks(other.person, "GET", `/api/search/full?q=${text}`));
    await eventually("the post can be found", async () => JSON.stringify(await find(shown)).includes(`"id":${covered}`));
    assert.ok(!JSON.stringify(await find(secret)).includes(`"id":${covered}`), "a search finds what a spoiler covers");

    // A ban that lands while they are signed in stops the small writes, too.
    await changeRows(["INSERT INTO bans (user_id, reason, created_at, created_by, expires_at) VALUES (?, 'for a test', ?, ?, ?)", me.id, now(), other.id, now() + DAY]);
    assert.equal((await asks(me.person, "PUT", draft, { body: "still here" }, 403)).code, "account_banned");
  });
});
