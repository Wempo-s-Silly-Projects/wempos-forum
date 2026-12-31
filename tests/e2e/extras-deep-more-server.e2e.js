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

// More of what the server says once the optional features are on: the second
// page of a search, lists that end exactly, questions on a profile, notices,
// boards you follow, words and links staff watch, and who may do what.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { DAY, asks, idsOf, now, putPosts, saysNo } from "./deep-read-kit.js";
import { sendsFile, together } from "./deep-server1-kit.js";
import { outside } from "./deep-server2-kit.js";
import { look, openAdmin, openOwner } from "./deep-staff-kit.js";
import { eventually, postAs, unique, uniquePicture } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

/** A staff member for the length of a check. */
async function withStaff(open, label, body) {
  const staff = await open();
  await staff.run(label, async () => {
    await staff.goto("/about");
    await body(staff);
  });
}
const letters = (prefix) => unique(prefix).replace("_", "");

test("search in every word goes on page after page, each post once, the best match on top", () => together(["moresearch"], "more-search", async ({ person, id }) => {
  const word = letters("walrus");
  const filler = "some other things that were said that day and don't matter much ".repeat(4);
  const ids = await putPosts(Array.from({ length: 45 }, (_, at) => ({ by: id, body: at === 0 ? `${word} `.repeat(6) : `${word} ${filler}${at}` })));
  await withStaff(openOwner, "more-search-index", async (owner) => {
    for (let step = { after: ids[0] - 1 }; !step.done;) step = await asks(owner, "POST", "/api/search/backfill", { after: step.after });
  });
  const pages = async (sort) => {
    const all = [];
    for (let cursor = ""; cursor !== null;) {
      const { posts, nextCursor } = await asks(person, "GET", `/api/search/full?q=${word}&sort=${sort}${cursor && `&cursor=${encodeURIComponent(cursor)}`}`);
      all.push(idsOf(posts));
      assert.ok(all.length <= 3, `${sort}: there is always another page`);
      cursor = nextCursor;
    }
    return all;
  };
  const newestFirst = ids.toReversed();
  assert.deepEqual(await pages("new"), [newestFirst.slice(0, 20), newestFirst.slice(20, 40), newestFirst.slice(40)], "newest first, twenty at a time");
  const best = await pages("relevant");
  assert.deepEqual(best.map((page) => page.length), [20, 20, 5]);
  assert.equal(best[0][0], ids[0], "the post that is about nothing else comes first");
  assert.deepEqual(best.flat().sort((one, other) => one - other), ids, "every post once");
  await saysNo(person, "GET", `/api/search/full?q=${word}&cursor=broken`, undefined, 400, /page link is broken/);
}));

test("a list that ends exactly on a page has no next one, covers spoilers, and stops at its last page", () => together(["morelists"], "more-lists", async ({ person, id, username }) => {
  const filtered = (more = "") => asks(person, "GET", `/api/list-filter?q=by:${username}${more}`);
  await putPosts(Array.from({ length: 30 }, (_, at) => ({ by: id, body: at === 29 ? "it was ||the gardener|| again" : `number ${at}` })));
  const full = await filtered();
  assert.deepEqual([full.rows.length, full.hasMore], [30, false], "thirty posts are one page");
  assert.match(full.rows[0].excerpt, /^it was (?!.*gardener).+ again$/, "a spoiler stays covered in a list");
  const [extra] = await putPosts([{ by: id, body: "one more" }]);
  assert.deepEqual([(await filtered()).hasMore, (await filtered()).rows[0].id], [true, extra]);
  assert.deepEqual((await filtered("&page=1")).rows.map(({ excerpt }) => excerpt), ["number 0"], "the next page has the rest");
  assert.deepEqual((await filtered("&page=100")).rows, [], "the last page there may be");
  for (const page of [101, "-1", "x"]) await saysNo(person, "GET", `/api/list-filter?q=by:${username}&page=${page}`, undefined, 400, /that page doesn't exist/);

  assert.equal((await asks(person, "GET", "/api/top-lists")).period, "month", "without a word about it, the top of the month");
  await asks(person, "GET", "/api/top-lists?period=all&page=1");
  await asks(person, "POST", "/api/top-lists", {}, 405);
}));

test("questions on a profile: choices in the owner's order, twenty at most, and nothing for somebody you blocked", () => together(["moreanswers", "moreblocked"], "more-fields", async (me, other) => {
  const FIELDS = "/api/admin/user-fields";
  await withStaff(openOwner, "more-fields-owner", async (owner) => {
    const made = [];
    try {
      const add = async (options) => made[made.push((await asks(owner, "POST", FIELDS, { label: unique("size"), kind: "dropdown", options }, 201)).id) - 1];
      const size = await add(["small", "large", "medium"]);
      const most = Array.from({ length: 20 }, (_, at) => `choice ${20 - at}`);
      const many = await add(most);
      const mine = () => asks(me.person, "GET", "/api/me/user-fields");
      const offered = async (id) => (await mine()).fields.find((field) => field.id === id).options;
      assert.deepEqual([await offered(size), await offered(many)], [["small", "large", "medium"], most], "in the order the owner gave them");
      await asks(me.person, "PUT", "/api/me/user-fields", { values: { [size]: "medium", [many]: "choice 1" } });
      const seen = () => asks(other.person, "GET", `/api/user-fields/u/${me.username}`);
      assert.deepEqual((await seen()).fields.map(({ value }) => value), ["medium", "choice 1"]);
      const row = async (id) => (await asks(owner, "GET", FIELDS)).fields.find((field) => field.id === id);
      assert.equal((await row(size)).filled, 1);

      await asks(owner, "PATCH", `${FIELDS}/${size}`, { options: ["small", "large"] });
      assert.deepEqual((await mine()).values, { [many]: "choice 1" }, "an answer that isn't a choice any more is gone from your settings too");

      await changeRows(["INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", me.id, other.id, now()]);
      assert.deepEqual(await seen(), { available: false, fields: [] }, "across a block");
      await changeRows(["DELETE FROM blocks WHERE blocker_id = ?", me.id], ["INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'test', ?)", me.id, now()]);
      assert.deepEqual(await seen(), { available: false, fields: [] }, "of somebody who is banned");
      await changeRows(["DELETE FROM bans WHERE user_id = ?", me.id]);
      assert.equal((await seen()).available, true);
    } finally {
      for (const id of made) await asks(owner, "DELETE", `${FIELDS}/${id}`);
    }
  });
}));

test("a board you watch: not a word about your own post, and only levels that exist", () => together(["morewatch", "morewriter"], "more-watch", async (me, writer) => {
  const WATCH = "/api/board-watch";
  const levels = async () => (await asks(me.person, "GET", WATCH)).levels;
  await asks(me.person, "PUT", WATCH, { board: "suggestions", level: "watch" });
  const rings = async () => (await asks(me.person, "GET", "/api/me/notifications")).notifications.filter(({ label }) => label === "boardwatch:suggestions").length;
  const before = await rings();
  await postAs(me.person, unique("my own idea"), "suggestions");
  await postAs(writer.person, unique("somebody's idea"), "suggestions");
  await eventually("the other post rings", async () => await rings() > before);
  const own = await look("SELECT COUNT(*) AS n FROM notifications n JOIN posts p ON p.id = n.target_post_id WHERE n.user_id = ? AND p.author_id = ?", me.id, me.id);
  assert.equal(Number(own[0].n), 0, "nobody needs to hear about their own post");
  await asks(me.person, "PUT", WATCH, { board: "suggestions", level: "first" });
  assert.equal((await levels()).suggestions, "first");
  await saysNo(me.person, "PUT", WATCH, { board: "suggestions", level: "loud" }, 400, /pick normal, new posts, everything or muted/);
  await saysNo(me.person, "PUT", WATCH, { board: "nowhere", level: "mute" }, 400, /that board doesn't exist/);
  assert.deepEqual(await levels(), { suggestions: "first" }, "a wrong one changes nothing");
  await asks(me.person, "PUT", WATCH, { board: "suggestions" });
  assert.deepEqual(await levels(), {});
  await asks(me.person, "DELETE", WATCH, {}, 405);
}));

test("menu links, a small card and the member list: tidy names, one line of a bio, the day somebody joined", () => together(["moretidy"], "more-tidy", async ({ person, id, username }) => {
  const saved = await asks(person, "POST", "/api/sidebar-links", { scope: "mine", label: "  my \t  own   corner ", href: "/c/help" }, 201);
  assert.equal(saved.label, "my own corner");
  assert.deepEqual((await asks(person, "GET", "/api/sidebar-links")).mine.map(({ label, href }) => [label, href]), [["my own corner", "/c/help"]]);
  await saysNo(person, "PUT", "/api/sidebar-links", {}, 405, /doesn't work here/);
  await changeRows(["UPDATE users SET bio = ? WHERE id = ?", "one\n\n  two\t three ", id]);
  assert.equal((await asks(person, "GET", `/api/user-card/${username}`)).bio, "one two three");
  const { members } = await asks(person, "GET", `/api/user-directory?name=${username}`);
  assert.equal(members.length, 1);
  assert.ok(Math.abs(Date.parse(members[0].joinedAt) / 1000 - now()) < 600, `joined just now, not ${members[0].joinedAt}`);
}));

test("staff on somebody's post: a wiki goes in the log, nothing sticks to a post that isn't there or is hidden", () => together(["morestaff"], "more-staff", async ({ id, person }) => {
  const [post, hidden] = await putPosts([{ by: id, body: unique("make me a wiki") }, { by: id, body: unique("hidden"), hidden: true }]);
  await withStaff(openAdmin, "more-staff-admin", async (admin) => {
    await asks(admin, "PUT", `/api/wiki-posts?post=${post}`);
    assert.deepEqual((await asks(person, "GET", `/api/wiki-posts?posts=${post}`)).wiki, [post]);
    await asks(admin, "PUT", `/api/wiki-posts?post=${hidden}`, {}, 404);
    await asks(admin, "PUT", "/api/admin/post-notices/99999999", { text: "hello" }, 404);
    await asks(admin, "POST", `/api/admin/post-notices/${post}`, { text: "hello" }, 405);

    const [from, path] = [`/old/${letters("place")}`, "/api/admin/permalinks"];
    const { permalink } = await asks(admin, "POST", path, { from: `  ${from}/ `, path: "/c/help/" }, 201);
    assert.deepEqual(permalink, { from, to: { kind: "path", value: "/c/help" } }, "the address as it was saved");
    await asks(admin, "DELETE", `${path}?from=${encodeURIComponent(from)}`);

    // Put away by one member while staff pinned it anew: the new pin still shows.
    const onTheBoard = async () => (await asks(person, "GET", "/api/posts?board=general")).posts.find((one) => one.id === post);
    const pins = () => asks(admin, "PUT", `/api/admin/threads/${post}/pin-options`, { until: null, global: false });
    await pins();
    assert.ok((await onTheBoard())?.pinnedAt, "pinned");
    await asks(person, "POST", `/api/threads/${post}/pin-clear`);
    assert.ok(!(await onTheBoard())?.pinnedAt, "put away");
    await pins();
    await changeRows(["INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)", `pin_cleared.${post}.${id}`, String(now() - 100), now()]);
    assert.ok((await onTheBoard())?.pinnedAt, "a new pin shows up for them again");
    await asks(admin, "POST", `/api/admin/threads/${post}/unpin`);
  });
  await withStaff(openOwner, "more-staff-log", async (owner) => {
    const { actions } = await asks(owner, "GET", "/api/admin/actions");
    assert.ok(actions.some((one) => one.method === "PUT" && one.path === `/api/wiki-posts?post=${post}` && one.actor.username === "admin_c"), "who made somebody's post a wiki is written down");
  });
}));

test("words staff watch: one can be swapped for nothing, a link stays whole, and a swap can't make a post too long", () => together(["morewords"], "more-words", async ({ person }) => {
  const WORDS = "/api/admin/watched-words";
  const [gone, linked, grows] = [letters("gone"), letters("linked"), letters("grows")];
  await withStaff(openAdmin, "more-words-admin", async (admin) => {
    const kept = [["replace", gone, ""], ["link", linked, "https://words.example/"], ["replace", grows, "x".repeat(100)]];
    try {
      for (const [action, word, replacement] of kept) await asks(admin, "PUT", WORDS, { action, word, replacement });
      const bodyOf = async (body) => (await asks(person, "GET", `/api/posts/${await postAs(person, body)}`)).body;
      assert.equal(await bodyOf(`all ${gone} is well`), "all  is well", "swapped for nothing");
      assert.equal(await bodyOf(`${linked}, but [${linked}](https://mine.example/) too`), `[${linked}](https://words.example/), but [${linked}](https://mine.example/) too`, "a word in a link of your own stays that link");
      await saysNo(person, "POST", "/api/posts", { body: `${grows} `.repeat(200).trim(), board: "general" }, 400, /too long once the forum's word swaps go in/);
      await postAs(person, `${letters("plain")} `.repeat(200).trim());
      await saysNo(admin, "PUT", WORDS, { action: "replace", word: gone, replacement: "x".repeat(101) }, 400, /up to 100 characters/);
    } finally {
      for (const [action, word] of kept) await asks(admin, "DELETE", `${WORDS}?action=${action}&word=${word}`);
    }
  });
}));

test("a screened link is found behind a broken one", () => together(["morescreened"], "more-screened", async ({ person }) => {
  const SCREENED = "/api/admin/screened-urls";
  const site = `${unique("bad").replaceAll("_", "-")}.example`;
  await withStaff(openAdmin, "more-screened-admin", async (admin) => {
    await asks(admin, "POST", SCREENED, { url: site, action: "watch" }, 201);
    try {
      const entry = async () => (await asks(admin, "GET", SCREENED)).entries.find(({ url }) => url === site);
      const post = await postAs(person, `see http://not%%an.address/ and https://${site}/there.`);
      await eventually("the link is counted", async () => (await entry()).matches === 1);
      assert.deepEqual((await entry()).recent.map(({ link, postId }) => [link, postId]), [[`${site}/there`, post]]);
    } finally {
      await asks(admin, "DELETE", `${SCREENED}?url=${site}`);
    }
  });
}));

test("a silence says until what time, a picture's post keeps all its words, and a member can't sign up again", () => together(["morerules"], "more-rules", async ({ person, id, username }) => {
  const words = `${letters("long")} ${"every word of it counts ".repeat(40)}the end`;
  const sent = await sendsFile(person, "/api/posts", "images", uniquePicture(), "POST", { body: words, board: "general" });
  assert.equal(sent.status, 201, JSON.stringify(sent));
  assert.equal((await asks(person, "GET", `/api/posts/${sent.data.id}`)).body, words);
  await saysNo(person, "POST", "/api/auth/register", { username: `${username}2`, password: "whatever it was 1" }, 409, /finished in another tab/);

  const until = now() + 3 * DAY;
  await changeRows(["INSERT INTO user_silences (user_id, reason, created_at, expires_at) VALUES (?, 'test', ?, ?)", id, now(), until]);
  await saysNo(person, "POST", "/api/posts", { body: "hello?", board: "general" }, 403, new RegExp(`silenced until ${new Date(until * 1000).toISOString().slice(0, 16).replace("T", " ")} utc`));
}));

test("programs that ask the wrong way are told the right one, and a page's trouble is counted", () => together(["morerobots"], "more-robots", async ({ person }) => {
  const wrong = await outside("/a2a");
  assert.deepEqual([wrong.status, wrong.header("allow")], [405, "POST"]);
  assert.match(wrong.text, /agent-card\.json/);
  const message = letters("trouble");
  await person.page.evaluate(async (words) => {
    const report = JSON.stringify({ build: "x", kind: "window-error", message: words, route: "copyright", stack: "" });
    const answer = await fetch("/api/client-errors", { method: "POST", headers: { "Content-Type": "text/plain" }, body: report });
    await answer.arrayBuffer();
  }, message);
  await withStaff(openAdmin, "more-robots-admin", async (admin) => {
    const { rows } = await asks(admin, "GET", "/api/admin/client-errors");
    assert.ok(rows.some(({ route, kind }) => route === "copyright" && kind === "window-error"), "what went wrong on a page reaches the staff");
  });
}));
