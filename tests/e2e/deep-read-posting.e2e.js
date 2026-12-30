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

// What the forum does with posts, replies, likes, GIFs, polls and tags when
// somebody asks for a little more than they may, and what's left afterwards.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { Person, closeBrowser } from "./browser.js";
import { DAY, addGif, asks, idsOf, newMember, now, putPosts, saysNo, textOf } from "./deep-read-kit.js";
import { card, postAs, replyAs, saves, unique } from "./kit.js";
import { freshPicture } from "./owner-kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const pair = async (label, first, second, body) => first.person.run(`deep-read-${label}`, () => second.person.run(`deep-read-${label}-other`, body));

// The same request sent twice carries the same key, like a retry after a bad connection.
const sendWithKey = (person, key, body, path = "/api/posts") => person.page.evaluate(async ([idempotencyKey, text, address]) => {
  const { csrfToken } = await (await fetch("/api/session")).json();
  const headers = { "content-type": "application/json", "x-csrf-token": csrfToken, "Idempotency-Key": idempotencyKey };
  const answer = await fetch(address, { method: "POST", headers, body: JSON.stringify({ body: text, board: "general" }) });
  return { status: answer.status, id: (await answer.json()).id };
}, [key, body, path]);

test("replies: one level deep, they lift the post, move up when theirs is deleted, and a retry posts once", async () => {
  const [me, other] = [await newMember("writer"), await newMember("answerer")];
  await pair("replies", me, other, async () => {
    const post = await postAs(me.person, `${unique("root")} hello`);
    const reply = await replyAs(other.person, post, `${unique("first")} hi`);
    await changeRows(["UPDATE posts SET last_activity_at = ? WHERE id = ?", now() - DAY, post]);
    const activity = async () => {
      const [{ rows: [row] }] = await changeRows(["SELECT last_activity_at AS at FROM posts WHERE id = ?", post]);
      return now() - Number(row.at);
    };
    const under = await replyAs(me.person, reply, `${unique("under")} hi yourself`);
    assert.ok(await activity() < 120, "a reply's reply lifts the post, too");
    await saysNo(other.person, "POST", `/api/posts/${under}/replies`, { body: "deeper" }, 400, /only go one level deep/);
    await saysNo(me.person, "DELETE", `/api/posts/${reply}`, {}, 403, /only the author can delete/);
    await asks(other.person, "DELETE", `/api/posts/${reply}`);
    const left = await asks(me.person, "GET", `/api/posts/${post}`);
    assert.deepEqual(idsOf(left.replies), [under], "the reply under it moved up to the post");
    await replyAs(other.person, under, "and it can be answered now");

    const words = `${unique("once")} only`;
    const key = unique("retry");
    const first = await sendWithKey(me.person, key, words);
    assert.equal(first.status, 201);
    assert.deepEqual(await sendWithKey(me.person, key, words), { status: 200, id: first.id }, "the same post again, not a second one");
    me.person.allow({ method: "POST", path: /^\/api\/posts$/, status: 409 });
    assert.equal((await sendWithKey(me.person, key, `${words} and more`)).status, 409, "one key, two texts");
    // A reply that arrived just before the post was locked did arrive.
    const answer = unique("intime");
    const replies = `/api/posts/${post}/replies`;
    const sent = await sendWithKey(me.person, answer, answer, replies);
    assert.equal(sent.status, 201);
    await changeRows(["INSERT INTO thread_locks (post_id, locked_by, locked_at) VALUES (?, ?, ?)", post, me.id, now()]);
    assert.deepEqual(await sendWithKey(me.person, answer, answer, replies), { status: 200, id: sent.id }, "a retry after the lock");
    const { posts } = await asks(me.person, "GET", "/api/posts?mine=1");
    assert.deepEqual(idsOf(posts), [first.id, post], "mine: the two posts");

    // Marks for whole posts only.
    await saysNo(other.person, "POST", `/api/posts/${under}/subscribe`, {}, 400, /not a reply/);
    await saysNo(other.person, "PUT", `/api/posts/${under}/mute`, {}, 400, /not a reply/);
    await asks(other.person, "PUT", `/api/posts/${under}/bookmark`);

    for (const board of ["updates", "polls"]) {
      await saysNo(me.person, "POST", "/api/posts", { body: "news!", board }, 403, /only admins can start posts on this board/);
    }
    await asks(me.person, "POST", "/api/posts", { body: "where", board: "nowhere" }, 400);
  });
});

test("editing keeps every version, newest first; likes swap; a hidden post is no post for others", async () => {
  const [me, other] = [await newMember("editor"), await newMember("reader")];
  const admin = await Person.open("admin_c", "admin_c");
  try {
    await pair("edits", me, other, async () => {
      const post = await postAs(me.person, "the first words");
      const back = (seconds) => changeRows(["UPDATE posts SET created_at = created_at - ?1, edited_at = edited_at - ?1 WHERE id = ?2", seconds, post],
        ["UPDATE post_edits SET edited_at = edited_at - ?1 WHERE post_id = ?2", seconds, post]);
      for (const body of ["the second words", "the third words", "the words it has now"]) {
        await back(100);
        await asks(me.person, "PATCH", `/api/posts/${post}`, { body });
      }
      const { edits } = await asks(other.person, "GET", `/api/posts/${post}/edits`);
      assert.deepEqual(edits.map(({ body }) => body), ["the third words", "the second words", "the first words"]);
      const times = edits.map(({ editedAt }) => Date.parse(editedAt));
      assert.deepEqual(times, times.toSorted((one, two) => two - one), "each has its own time");
      await saysNo(other.person, "PATCH", `/api/posts/${post}`, { body: "mine now" }, 403, /only the author can edit/);

      const counts = async (person) => {
        const { likeCount, dislikeCount, viewerReaction } = await asks(person, "GET", `/api/posts/${post}`);
        return [likeCount, dislikeCount, viewerReaction];
      };
      await asks(other.person, "PUT", `/api/posts/${post}/reaction`, { value: "like" });
      assert.deepEqual(await counts(other.person), [1, 0, "like"]);
      await asks(other.person, "PUT", `/api/posts/${post}/reaction`, { value: "dislike" });
      assert.deepEqual(await counts(other.person), [0, 1, "dislike"], "one opinion each");
      assert.deepEqual(await counts(me.person), [0, 1, null], "and it isn't mine");
      await saysNo(other.person, "PUT", `/api/posts/${post}/reaction`, { value: "love" }, 400, /like or dislike/);
      await asks(other.person, "DELETE", `/api/posts/${post}/reaction`);
      assert.deepEqual(await counts(other.person), [0, 0, null]);

      await saysNo(admin, "POST", `/api/posts/${post}/suggestion-status`, { status: "resolved" }, 400, /only suggestions/);
      const [idea] = await putPosts([{ by: me.id, body: "an idea", board: "suggestions" }]);
      for (const [status, saved] of [["declined", "declined"], ["resolved", "resolved"], ["open", null]]) {
        await asks(admin, "POST", `/api/posts/${idea}/suggestion-status`, { status });
        assert.equal((await asks(me.person, "GET", `/api/posts/${idea}`)).suggestionStatus ?? null, saved);
      }
      await saysNo(admin, "POST", `/api/posts/${idea}/suggestion-status`, { status: "maybe" }, 400, /resolved, declined or open/);

      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", post]);
      for (const [method, path] of [["PATCH", ""], ["DELETE", ""], ["GET", ""], ["GET", "/edits"], ["PUT", "/reaction"], ["PUT", "/bookmark"], ["GET", "/tags"]]) {
        await asks(other.person, method, `/api/posts/${post}${path}`, { body: "x", value: "like" }, 404);
      }
      const { posts } = await asks(other.person, "GET", "/api/search?q=the%20words%20it%20has%20now");
      assert.equal(idsOf(posts).includes(post), false, "nor in the search");
    });
  } finally {
    await admin.close();
  }
});

test("GIFs for everyone: a member's waits for staff, three to a post, and each use counts", async () => {
  const [me, other] = [await newMember("gifter"), await newMember("gifted")];
  const admin = await Person.open("admin_c", "admin_c");
  try {
    await pair("gifs", me, other, async () => {
      const ready = [];
      for (let count = 0; count < 3; count += 1) ready.push(await addGif(admin, freshPicture()));
      const waiting = await addGif(me.person, freshPicture());
      const uses = async () => {
        const { gifs } = await asks(other.person, "GET", "/api/gifs");
        return [...ready, waiting].map((id) => gifs.find((gif) => gif.id === id)?.useCount ?? null);
      };
      assert.deepEqual(await uses(), [0, 0, 0, null], "the waiting one isn't in the library");
      const see = async (person) => (await textOf(person, `/api/gifs/${waiting}`)).status;
      assert.deepEqual([await see(me.person), await see(admin), await see(other.person)], [200, 200, 404], "who sees a waiting picture");
      await saysNo(me.person, "POST", "/api/posts", { body: "too soon", gifIds: [waiting] }, 400, /GIFs you picked isn't available/);
      await saysNo(me.person, "POST", "/api/posts", { body: "too many", gifIds: [...ready, waiting] }, 400, /^attach up to 3 images and GIFs\.$/);
      const { id } = await asks(me.person, "POST", "/api/posts", { body: "three of them", gifIds: ready }, 201);
      assert.deepEqual(await uses(), [1, 1, 1, null]);
      assert.equal((await asks(other.person, "GET", `/api/posts/${id}`)).attachments.length, 3);

      await asks(other.person, "POST", `/api/admin/gifs/${waiting}/approve`, {}, 403);
      await asks(admin, "POST", `/api/admin/gifs/${waiting}/approve`);
      assert.deepEqual([await see(other.person), await uses()], [200, [1, 1, 1, 0]], "approved: for everyone");
    });
  } finally {
    await admin.close();
  }
});

test("a poll: two to four different options, one vote each while it's open, and only its writer runs it", async () => {
  const [me, other] = [await newMember("pollster"), await newMember("voter")];
  await pair("poll", me, other, async () => {
    const [post, second, third] = await putPosts(["one", "two", "three"].map((name) => ({ by: me.id, body: `${unique("poll")} ${name}` })));
    const poll = `/api/posts/${post}/poll`;
    const ask = (question, options, more) => [poll, { question, options, ...more }];
    const no = (status, words, [path, body], person = me.person) => saysNo(person, "POST", path, body, status, words);
    await no(400, /add 2 to 4 poll options/, ask("which?", ["one"]));
    await no(400, /add 2 to 4 poll options/, ask("which?", ["a", "b", "c", "d", "e"]));
    await no(400, /repeat a poll option/, ask("which?", ["Tea", " tea "]));
    await no(400, /question/, ask("q".repeat(201), ["a", "b"]));
    await no(400, /poll option/, ask("which?", ["a", "b".repeat(81)]));
    for (const closesIn of [3599, 2_592_001]) await no(400, /between 1 hour and 30 days/, ask("which?", ["a", "b"], { closesIn }));
    await no(403, /only the author can add a poll/, ask("which?", ["a", "b"]), other.person);
    await asks(me.person, "POST", poll, { question: "q".repeat(200), options: ["b".repeat(80), "tea", "milk", "water"], closesIn: 3600 }, 201);
    await no(409, /already has a poll/, ask("again?", ["a", "b"]));
    await asks(me.person, "POST", `/api/posts/${second}/poll`, { question: "other", options: ["left", "right"] }, 201);

    const { options } = (await asks(other.person, "GET", `/api/posts/${post}`)).poll;
    assert.deepEqual(options.map(({ label }) => label), ["b".repeat(80), "tea", "milk", "water"], "in the order they were written");
    const elsewhere = (await asks(other.person, "GET", `/api/posts/${second}`)).poll.options[0].id;
    await saysNo(other.person, "PUT", poll, { optionId: elsewhere }, 400, /pick one of the poll options/);
    await asks(other.person, "PUT", poll, { optionId: options[1].id });
    await asks(other.person, "PUT", poll, { optionId: options[2].id });
    await asks(me.person, "PUT", poll, { optionId: options[2].id });
    const seen = async (person) => {
      const { poll: { options: now_, totalVotes, viewerOption, closed, canManage } } = await asks(person, "GET", `/api/posts/${post}`);
      return [now_.map(({ count }) => count), totalVotes, viewerOption, closed, canManage];
    };
    assert.deepEqual(await seen(other.person), [[0, 0, 2, 0], 2, options[2].id, false, false], "a vote moves, it isn't added");
    assert.deepEqual(await seen(me.person), [[0, 0, 2, 0], 2, options[2].id, false, true]);
    await saysNo(other.person, "PATCH", poll, { closed: true }, 403, /only the author can close this poll/);
    await saysNo(other.person, "PATCH", poll, { closesIn: null }, 403, /only the author can close this poll/);

    // How long is left, in the biggest unit that fits.
    const line = other.person.page.locator(".poll-closes");
    for (const [seconds, words] of [[3 * 3600 + 1200, "in 3 hours"], [2 * DAY + 3600, "in 2 days"], [40 * 60 + 25, "in 40 minutes"]]) {
      await changeRows(["UPDATE poll_deadlines SET closes_at = ? WHERE post_id = ?", now() + seconds, post]);
      await other.person.goto(`/posts/${post}`);
      await line.waitFor();
      assert.equal(await line.textContent(), say("polls.closesIn", { time: words }));
    }
    await card(other.person, post).locator(".poll-total", { hasText: say("polls.total.other", { count: 2 }) }).waitFor();
    assert.equal(await other.person.page.locator(".poll-manage").count(), 0, "no buttons to run it");

    // Its time is up: no more votes, and nobody had to press anything.
    await changeRows(["UPDATE poll_deadlines SET closes_at = ? WHERE post_id = ?", now() - 1, post]);
    await saysNo(other.person, "PUT", poll, { optionId: options[0].id }, 409, /this poll is closed/);
    await saysNo(other.person, "DELETE", poll, {}, 409, /this poll is closed/);
    assert.deepEqual(await seen(other.person), [[0, 0, 2, 0], 2, options[2].id, true, false]);
    await other.person.goto(`/posts/${post}`);
    await other.person.page.locator(".poll-closed", { hasText: say("polls.closed") }).waitFor();
    assert.equal(await other.person.page.locator(".poll-vote").count(), 0, "nothing to vote with");

    // Closed by hand, opened again, and the vote taken back.
    const half = `/api/posts/${second}/poll`;
    await asks(other.person, "PUT", half, { optionId: elsewhere });
    await asks(me.person, "PATCH", half, { closed: true });
    await saysNo(other.person, "DELETE", half, {}, 409, /this poll is closed/);
    await asks(me.person, "PATCH", half, { closed: false });
    await other.person.goto(`/posts/${second}`);
    await saves(other.person, "taking a vote back", "DELETE", new RegExp(`^${half}$`), () => other.person.page.click(".poll-unvote"));
    await other.person.page.locator(".poll-total", { hasText: say("polls.total.other", { count: 0 }) }).waitFor();
    await asks(other.person, "GET", `/api/posts/${third}`);
    await saysNo(other.person, "PUT", `/api/posts/${third}/poll`, { optionId: elsewhere }, 404, /doesn't have a poll/);
  });
});

test("tags: three to a post, a new pick replaces the old one, and only its writer or staff may", async () => {
  const [me, other] = [await newMember("tagger"), await newMember("stranger")];
  const admin = await Person.open("admin_c", "admin_c");
  const tags = [];
  try {
    await pair("tags", me, other, async () => {
      for (const label of ["Dog", "cat", "bird", "ant"]) {
        const slug = unique("t").replace("_", "-");
        tags.push((await asks(admin, "POST", "/api/admin/tags", { slug, label: `${label} ${slug.slice(-4)}` }, 201)).tag);
      }
      await saysNo(admin, "POST", "/api/admin/tags", { slug: tags[0].slug, label: "again" }, 409, /already exists/);
      await asks(me.person, "POST", "/api/admin/tags", { slug: "mine", label: "mine" }, 403);
      const post = await postAs(me.person, `${unique("tagged")} animals`);
      const reply = await replyAs(me.person, post, "no tags down here");
      const [dog, cat, bird, ant] = tags.map(({ id }) => id);
      const put = (person, tagIds, status = 200, words = /./, id = post) => (status === 200
        ? asks(person, "PUT", `/api/posts/${id}/tags`, { tagIds }) : saysNo(person, "PUT", `/api/posts/${id}/tags`, { tagIds }, status, words));
      const { tags: three } = await put(me.person, [dog, cat, bird]);
      assert.deepEqual(idsOf(three), [bird, cat, dog], "by name, capitals don't count");
      await put(me.person, [dog, cat, bird, ant], 400, /^a post can have up to 3 tags\.$/);
      await put(me.person, [dog, dog], 400, /choose tags from the list/);
      await put(me.person, [999_999_999], 400, /choose tags from the list/);
      await put(me.person, [dog], 400, /not replies/, reply);
      await put(other.person, [ant], 403, /only the author or an admin/);
      assert.deepEqual(idsOf((await asks(other.person, "GET", `/api/posts/${post}/tags`)).tags), [bird, cat, dog], "none of that changed them");
      await put(admin, [ant]);
      assert.deepEqual(idsOf((await asks(other.person, "GET", `/api/posts/${post}/tags`)).tags), [ant], "the new pick replaces them");
      await me.person.goto(`/posts/${post}`);
      await card(me.person, post).getByText(tags[3].label, { exact: true }).first().waitFor();
      const listed = async (tag) => (await asks(other.person, "GET", `/api/tags/${tag.slug}/posts`)).threads.map(({ id, replyCount }) => [id, replyCount]);
      assert.deepEqual([await listed(tags[3]), await listed(tags[0])], [[[post, 1]], []]);
      await put(me.person, []);
      assert.deepEqual(await listed(tags[3]), []);
    });
  } finally {
    for (const { id } of tags) await asks(admin, "DELETE", `/api/admin/tags/${id}`);
    await admin.close();
  }
});
