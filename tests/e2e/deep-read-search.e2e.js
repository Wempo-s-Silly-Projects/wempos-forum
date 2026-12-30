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

// Searching: how far back, whose, in which order, what a reply's link opens,
// and which words light up. The posts are put in with dates of their own.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { DAY, asks, cardIds, idsOf, newMember, putPosts, saysNo } from "./deep-read-kit.js";
import { unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("search goes back a week, a month or a year, looks at one member, and sorts by date", async () => {
  const { person: me, username, id: mine } = await newMember("seeker");
  const { person: other, username: otherName, id: theirs } = await newMember("sought");
  await other.close();
  await me.run("deep-read-search", async () => {
    const word = unique("comet");
    // The oldest was written last, so the order of the ids is not the order of the dates.
    const [fresh, tenDays, twoMonths, ancient, yesterday, thread] = await putPosts([
      { by: mine, body: `${word} fresh`, age: 60 },
      { by: mine, body: `${word} ten days`, age: 10 * DAY },
      { by: mine, body: `${word} two months`, age: 60 * DAY },
      { by: mine, body: `${word} ancient`, age: 400 * DAY },
      { by: theirs, body: `${word} yesterday`, age: DAY },
      { by: mine, body: "nothing to find up here", age: 500 * DAY },
    ]);
    const [freshReply, oldReply, theirReply] = await putPosts([
      { by: mine, under: thread, body: `well ${word}. yes ${word}!`, age: 60 },
      { by: mine, under: thread, body: `${word} from long ago`, age: 60 * DAY },
      { by: theirs, under: thread, body: `${word} from them`, age: DAY },
    ]);
    const [deep] = await putPosts([{ by: theirs, under: freshReply, body: `${word} one further down`, age: 9 * DAY }]);
    const found = async (more) => {
      const { posts, replies } = await asks(me, "GET", `/api/search?q=${word}${more}`);
      return [idsOf(posts), replies && idsOf(replies)];
    };

    assert.deepEqual(await found(""), [[yesterday, ancient, twoMonths, tenDays, fresh], undefined], "everything, no replies unless asked");
    assert.deepEqual(await found("&in=replies&sort=new"),
      [[fresh, yesterday, tenDays, twoMonths, ancient], [freshReply, theirReply, deep, oldReply]], "newest date first");
    assert.deepEqual(await found("&in=replies&since=week"), [[yesterday, fresh], [theirReply, freshReply]], "a week");
    assert.deepEqual(await found("&in=replies&since=month"), [[yesterday, tenDays, fresh], [deep, theirReply, freshReply]], "a month");
    assert.deepEqual(await found("&in=replies&since=year"),
      [[yesterday, twoMonths, tenDays, fresh], [deep, theirReply, oldReply, freshReply]], "a year");
    assert.deepEqual(await found(`&in=replies&by=${otherName}`), [[yesterday], [deep, theirReply]], "one member's");
    assert.deepEqual(await found(`&in=replies&since=week&by=${username.toUpperCase()}`), [[fresh], [freshReply]], "both at once");
    assert.deepEqual(await found(`&in=replies&by=${unique("nobody")}`), [[], []], "a name nobody has");
    const { replies } = await asks(me, "GET", `/api/search?q=${word}&in=replies`);
    assert.deepEqual(replies.map(({ threadId }) => threadId), [thread, thread, thread, thread], "a reply's reply opens the post, too");

    await asks(me, "GET", `/api/search?q=${"a".repeat(100)}`);
    await saysNo(me, "GET", `/api/search?q=${"a".repeat(101)}`, {}, 400, /1–100 characters/);
    await saysNo(me, "GET", `/api/search?q=${word}&since=decade`, {}, 400, /any, week, month or year/);
    await saysNo(me, "GET", `/api/search?q=${word}&sort=old`, {}, 400, /relevant or new/);
    await saysNo(me, "GET", `/api/search?q=${word}&in=posts`, {}, 400, /'replies'/);
    assert.deepEqual(await asks(me, "GET", "/api/search?q=%20"), { users: [], posts: [] }, "nothing typed finds nothing");

    // The same with the filters on the page: picking one keeps the other.
    const picked = () => me.page.locator('.search-filter[aria-current="page"]').allTextContents();
    await me.goto(`/?q=${word}`);
    await me.page.locator(".reply-search-card").first().waitFor();
    assert.deepEqual(await picked(), [say("search.sinceAny"), say("search.sortRelevant")]);
    await me.page.locator(".search-filter", { hasText: say("search.sinceMonth") }).click();
    await me.page.locator('.search-filter[aria-current="page"]', { hasText: say("search.sinceMonth") }).waitFor();
    assert.deepEqual(await cardIds(me), [yesterday, tenDays, fresh]);
    await me.page.locator(".search-filter", { hasText: say("search.sortNew") }).click();
    await me.page.locator('.search-filter[aria-current="page"]', { hasText: say("search.sortNew") }).waitFor();
    assert.deepEqual(await picked(), [say("search.sinceMonth"), say("search.sortNew")], "the month stays picked");
    assert.deepEqual(await cardIds(me), [fresh, yesterday, tenDays]);
    const reply = me.page.locator(".reply-search-card").first();
    assert.equal(await reply.locator(".reply-search-body").textContent(), `well ${word}. yes ${word}!`, "the text is whole");
    assert.deepEqual(await reply.locator("mark.search-hit").allTextContents(), [word, word], "every hit lights up");
    assert.equal(await me.page.locator(".reply-search-card a", { hasText: say("feed.openThread") }).last().getAttribute("href"), `/posts/${thread}`);
    await me.expectClean("the search page");
  });
});

test("the search for people: by name or bio, without a match it says so, and spoilers stay covered", async () => {
  const { person: me, username, id } = await newMember("profiled");
  await me.run("deep-read-search-people", async () => {
    const word = unique("biology");
    await changeRows(["UPDATE users SET bio = ? WHERE id = ?", `i like ${word}`, id]);
    const [post] = await putPosts([{ by: id, body: "a question with an answer below" }]);
    await putPosts([{ by: id, under: post, body: `the ${word} ends with ||the secret ending||` }]);
    await me.goto(`/?q=${word}`);
    const reply = me.page.locator(".reply-search-body");
    await reply.waitFor();
    assert.doesNotMatch(await reply.textContent(), /secret ending/, "a spoiler stays covered");
    assert.deepEqual([...new Set(await reply.locator("mark.search-hit").allTextContents())], [word], "the whole word is marked, and only that");
    await me.page.locator(".result-list li", { hasText: username }).locator("p", { hasText: `i like ${word}` }).waitFor();
    await me.goto(`/?q=${username}`);
    await me.page.locator(".result-list a", { hasText: username }).waitFor();
    await me.goto(`/?q=${unique("nothing")}`);
    const empty = me.page.locator(".empty-state");
    await empty.first().waitFor();
    assert.deepEqual(await empty.allTextContents(), ["feed.noReplyMatches", "feed.noUserMatches", "render.noPosts"].map((key) => say(key)));
    assert.equal(await me.page.locator("article.post-card").count(), 0, "no posts either");
    await me.expectClean("finding nothing");
  });
});
