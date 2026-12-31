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
// The optional features' small rules: what they leave out, who may, and what
// a wrong question gets for an answer.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { putPosts } from "./deep-read-kit.js";
import { outside } from "./deep-server2-kit.js";
import { DAY, HOUR, asks, isTold, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually, postAs, replyAs } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("a key is saved without the spaces around its name, and canned replies are for staff", async () => {
  const me = await newMember("keyname");
  await withPeople("key-name", [me.person], async () => {
    await asks(me.person, "POST", "/api/api-keys", { name: "  my key  ", scopes: ["whoami"] }, 201);
    assert.deepEqual((await asks(me.person, "GET", "/api/api-keys")).keys.map(({ name }) => name), ["my key"]);
    await isTold(me.person, 400, "a key needs a name", "POST", "/api/api-keys", { name: "   ", scopes: ["whoami"] });
    await isTold(me.person, 403, "canned replies are for admins here.", "GET", "/api/canned-replies");
  });
});

test("votes: a guest can't, a banned member's doesn't count, and a wrong id is told so", async () => {
  const [asker, fan, banned] = [await newMember("voted"), await newMember("voter"), await newMember("bannedvoter")];
  await withPeople("vote-rules", [asker.person, fan.person, banned.person], async () => {
    const question = await postAs(asker.person, unique("what is this"), "help");
    const path = `/api/post-votes?post=${question}`;
    await asks(fan.person, "PUT", path, { direction: "up" });
    await asks(banned.person, "PUT", path, { direction: "up" });
    const read = () => asks(asker.person, "GET", `/api/post-votes?posts=${question}`);
    assert.deepEqual([(await read()).scores[question], (await read()).canVote], [2, true]);
    await changeRows(["INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'made for a check', ?)", banned.id, now()]);
    assert.equal((await read()).scores[question], 1, "without the banned one");
    const guest = JSON.parse((await outside(`/api/post-votes?posts=${question}`)).text);
    assert.deepEqual([guest.scores[question], guest.canVote], [1, false], "what a guest gets");
    await isTold(asker.person, 400, "send post ids", "GET", "/api/post-votes?posts=abc");
    await isTold(asker.person, 400, "send post ids, separated by commas.", "GET", "/api/wiki-posts?posts=abc");
    await isTold(asker.person, 400, "send post ids, separated by commas.", "GET", `/api/wiki-posts?posts=${question},-2`);
  });
});

test("the member list says who gave likes and who got them, and a name nobody can have is nobody", async () => {
  const [me, friend] = [await newMember("likegiver"), await newMember("liketaker")];
  await withPeople("likes-both-ways", [me.person, friend.person], async () => {
    const [one, two] = await putPosts([{ by: friend.id, body: "like me" }, { by: friend.id, body: "and me" }]);
    for (const id of [one, two]) await asks(me.person, "PUT", `/api/posts/${id}/reaction`, { value: "like" });
    const rowOf = async ({ username, id }) => (await asks(me.person, "GET", `/api/user-directory?name=${username}`)).members.find((row) => row.id === id);
    const [giver, taker] = [await rowOf(me), await rowOf(friend)];
    assert.deepEqual([giver.likesGiven, giver.likesReceived], [2, 0]);
    assert.deepEqual([taker.likesGiven, taker.likesReceived], [0, 2]);
    for (const part of ["user-card", "user-summary", "user-fields/u"]) await isTold(me.person, 404, "couldn't find that member.", "GET", `/api/${part}/${"x".repeat(65)}`);
  });
});

test("a look back at an earlier year is about that year, and only one you were here for", async () => {
  const me = await newMember("lookback");
  await withPeople("earlier-year", [me.person], async () => {
    await changeRows(["UPDATE users SET created_at = ? WHERE id = ?", now() - 800 * DAY, me.id]);
    const { year, years } = await asks(me.person, "GET", "/api/me/rewind");
    assert.deepEqual([year, years], [Math.max(...years), years.toSorted((one, other) => other - one)], "the newest one first");
    assert.ok(years.length >= 2, `${years}`);
    const middle = Math.floor(Date.UTC(years[1], 6, 1) / 1000);
    await putPosts([{ by: me.id, body: "from back then", age: now() - middle }]);
    const earlier = await asks(me.person, "GET", `/api/me/rewind?year=${years[1]}`);
    assert.equal(earlier.year, years[1]);
    assert.notDeepEqual(earlier.stats, (await asks(me.person, "GET", "/api/me/rewind")).stats, "another year, other numbers");
    await isTold(me.person, 400, "pick a year you were around for.", "GET", "/api/me/rewind?year=1999");
  });
});

test("a screened link counts with and without the slash at its end, and a reply can't have a timer", async () => {
  const [member, admin] = [await newMember("screenedlink"), await openAdmin()];
  await withPeople("links-and-timers", [member.person, admin], async () => {
    const site = `${unique("spam").replaceAll("_", "-")}.example`;
    await asks(admin, "POST", "/api/admin/screened-urls", { url: `${site}/page`, action: "watch" }, 201);
    try {
      const post = await postAs(member.person, `look at https://${site}/page/ please`);
      const entry = async () => (await asks(admin, "GET", "/api/admin/screened-urls")).entries.find(({ url }) => url === `${site}/page`);
      await eventually("the link is counted", async () => (await entry()).matches === 1);
      assert.deepEqual((await entry()).recent.map(({ link, postId }) => [link, postId]), [[`${site}/page`, post]]);
      const reply = await replyAs(member.person, post, "no timer here");
      const at = new Date(Date.now() + 2 * HOUR * 1000).toISOString();
      await isTold(admin, 400, "only a post can have a timer, not a reply.", "PUT", `/api/admin/post-timers?post=${reply}&kind=close`, { at });
      await asks(admin, "PUT", `/api/admin/post-timers?post=${post}&kind=close`, { at });
      const { timers } = await asks(member.person, "GET", `/api/post-timers?post=${post}`);
      assert.deepEqual(timers.map(({ kind }) => kind), ["close"]);
      // One left from when this reply was a post of its own.
      await changeRows(["INSERT INTO site_settings (key, value, updated_at) SELECT replace(key, ?, ?), value, updated_at FROM site_settings WHERE key = ?",
        `.${post}.`, `.${reply}.`, `topic_timer.${post}.close`]);
      assert.deepEqual((await asks(member.person, "GET", `/api/post-timers?post=${reply}`)).timers, []);
      await changeRows(["DELETE FROM site_settings WHERE key = ?", `topic_timer.${reply}.close`]);
    } finally {
      await asks(admin, "DELETE", `/api/admin/screened-urls?url=${site}/page`);
    }
  });
});

test("a pin for one board stays off the front page, a test of a dead webhook says so, and other methods are refused", async () => {
  const [member, admin] = [await newMember("boardpin"), await openAdmin()];
  await withPeople("pins-and-hooks", [member.person, admin], async () => {
    const [post] = await putPosts([{ by: member.id, body: unique("pinned here only"), board: "help", age: 40 * DAY }]);
    await asks(admin, "PUT", `/api/admin/threads/${post}/pin-options`, { global: false });
    const [fresh] = await putPosts([{ by: member.id, body: unique("newer than the pin"), board: "help" }]);
    // Above a newer post, which only a pin can do.
    const isOnTop = async (query) => {
      const ids = (await asks(member.person, "GET", `/api/posts?${query}`)).posts.map(({ id }) => id);
      assert.ok(ids.includes(fresh), `${fresh} of ${ids}`);
      return ids.includes(post) && ids.indexOf(post) < ids.indexOf(fresh);
    };
    assert.equal(await isOnTop("board=help"), true, "on its own board");
    assert.equal(await isOnTop(""), false, "on the front page");
    await changeRows([
      "INSERT INTO webhooks (user_id, url, events, salt, created_at, off_at) VALUES (?, 'https://127.0.0.1:9/', 'post.created', 'c2FsdHNhbHRzYWx0c2FsdA', ?, ?)", member.id, now(), now(),
    ]);
    const { webhooks: [hook] } = await asks(member.person, "GET", "/api/webhooks");
    assert.deepEqual(await asks(member.person, "POST", `/api/webhooks/${hook.id}/test`), { ok: false, status: 0 });
    assert.equal((await asks(member.person, "GET", "/api/webhooks")).webhooks[0].isOff, true, "still off");
    await isTold(admin, 405, "that doesn't work here.", "DELETE", "/api/shared-drafts");
    await isTold(admin, 405, "that doesn't work here.", "PUT", "/api/shared-drafts/1/claim");
    await asks(admin, "POST", `/api/admin/threads/${post}/unpin`);
  });
});

test("staff: a code only works while who made it is staff, and every switch says what it's called on the server and what hangs on it", async () => {
  const [member, owner] = [await newMember("codemaker"), await openOwner()];
  await withPeople("codes-and-switches", [member.person, owner], async () => {
    const id = [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    const key = `invite_code.${id}`;
    await changeRows(["INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)", key,
      JSON.stringify({ by: member.id, created: now(), expires: now() + DAY, left: 2 }), now()]);
    const isListed = async () => (await asks(owner, "GET", "/api/admin/invite-codes")).codes.some((code) => code.id === id);
    try {
      assert.equal(await isListed(), false, "by somebody who isn't staff anymore");
      await changeRows(["UPDATE users SET role = 'moderator' WHERE id = ?", member.id]);
      assert.equal(await isListed(), true, "by an admin");
    } finally {
      await changeRows(["UPDATE users SET role = 'member' WHERE id = ?", member.id], ["DELETE FROM site_settings WHERE key = ?", key]);
    }
    const { modules } = await asks(owner, "GET", "/api/admin/modules");
    assert.deepEqual(modules.filter(({ envVar }) => !/^[A-Z0-9_]+$/.test(envVar)).map(({ envVar }) => envVar), []);
    for (const module of modules) {
      for (const needed of module.deps) {
        const { dependents } = modules.find((other) => other.id === needed);
        assert.ok(dependents.includes(module.id), `${needed} doesn't say ${module.id} hangs on it`);
      }
    }
    assert.ok(modules.some(({ deps }) => deps.length > 0), "some hang on another");
  });
});
