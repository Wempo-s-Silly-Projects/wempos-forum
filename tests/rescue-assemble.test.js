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

import assert from "node:assert/strict";
import { test } from "node:test";
import { coverage, dropDoubles, siteNameOf, rescuedBatches, surveyPages, takenDown } from "../public/js/import-readers/pages/assemble.js";
import { openSaved } from "../public/js/import-readers/pages/sources.js";
import { demoFiles } from "./helpers/teapot-talk.js";

async function rescue(options = {}, files = demoFiles()) {
  const open = () => openSaved(files);
  const all = await surveyPages(open, options);
  const got = { posts: [], members: [], places: [], missing: [] };
  for await (const batch of rescuedBatches(open, all, options)) for (const kind of Object.keys(got)) got[kind].push(...batch[kind]);
  return { ...got, sum: coverage(all), ids: got.posts.map(({ sourceId }) => sourceId) };
}

test("a forum comes back from its saved pages, in order", async () => {
  const { posts, ids, members, sum } = await rescue();
  assert.deepEqual(ids.toSorted(), ["101", "102", "103", "104", "105", "106", "111", "112", "113", "201", "202", "203", "204", "211", "212", "213"]);
  const first = posts.find(({ sourceId }) => sourceId === "101");
  assert.equal(first.createdAt, Date.UTC(2004, 2, 2, 19, 12) / 1000);
  assert.equal(members.find(({ sourceId }) => sourceId === first.authorId).displayName, "kettle_kid");
  assert.equal(posts.find(({ sourceId }) => sourceId === "105").topicId, "101", "page two joins page one");
  assert.equal(sum.siteName, "Teapot Talk");
});

test("members-only boards, their titles and every email address stay behind", async () => {
  const { sum, ...all } = await rescue();
  assert.doesNotMatch(JSON.stringify(all), /Saucer Lane|bring clay|kiln weekend|example\.com|kettle\.kid/i);
  assert.equal(sum.closed, 2);
  assert.equal(all.missing.filter(({ reason }) => reason === "private_place").length, 3);
});

test("with only a member's pages nothing is taken for public: the owner is asked", async () => {
  const onlyMember = demoFiles().slice(-2);
  const { ids, sum } = await rescue({}, onlyMember);
  assert.deepEqual(ids, []);
  assert.deepEqual(sum.ask.map(({ id, posts }) => [id, posts]), [["3", 2]]);
  assert.deepEqual((await rescue({ openBoards: ["3"] }, onlyMember)).ids, ["301", "302"]);
});

test("a member's topic that two pages put in different boards has to be open in both", async () => {
  const files = demoFiles();
  // The topic's own page names board 1, which visitors read. The members' list of board 3 has the topic too.
  const wrong = new File([(await files.at(-1).text()).replaceAll("viewforum.php?f=3", "viewforum.php?f=1")], "wrong.html");
  const all = [...files.slice(0, -1), wrong];
  const has = (ids) => ids.includes("301") || ids.includes("302");
  assert.ok(!has((await rescue({}, all)).ids), "visitors were sent away from board 3");
  assert.ok(has((await rescue({ openBoards: ["3"] }, all)).ids));
  const unsure = all.toSpliced(2, 1); // without the page that sent visitors away
  const { ids, sum } = await rescue({}, unsure);
  assert.ok(!has(ids));
  assert.deepEqual(sum.ask.map(({ id, posts }) => [id, posts]), [["3", 2]]);
  assert.ok(!has((await rescue({ closedBoards: ["3"] }, unsure)).ids));
});

test("a page that doesn't show who saved it is no proof that visitors could read it", async () => {
  const page = await demoFiles()[3].text();
  const bare = new File([page.replace(/<ul class="linklist rightside">[^]*?<\/ul>/, "")], "bare.html");
  const { ids, sum } = await rescue({}, [bare]);
  assert.deepEqual(ids, []);
  assert.equal(sum.waiting, 4);
});

test("a topic nobody saved is listed, not forgotten", async () => {
  const { missing } = await rescue();
  assert.ok(missing.some(({ reason, sourceId }) => reason === "never_saved" && sourceId === "23"));
});

test("somebody who asks to be left out goes whole: posts, name and quotes", async () => {
  const all = await rescue({ leaveOut: { members: ["5"] } });
  assert.deepEqual(all.ids.filter((id) => ["102", "202", "213"].includes(id)), []);
  assert.doesNotMatch(JSON.stringify([all.posts, all.members]).replace("Thank you, Sir Drips", ""), /Sir Drips|dab of butter|between 2 and 45/);
  assert.equal(all.sum.asked, 3);
});

test("a post a later save no longer has stays out, unless the owner wants it", async () => {
  const page = await demoFiles()[3].text();
  const url = "https://teapot-talk.example/forum/viewtopic.php?f=1&t=11";
  const saved = (html, date) => new File([`From: <Saved by a browser>\r\nDate: ${date}\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset="utf-8"\r\nContent-Location: ${url}\r\n\r\n${html}`], "page.mht");
  const early = saved(page, "Mon, 28 Dec 2009 10:00:00 GMT");
  const late = saved(page.replace(/<div id="p102"[^]*?<\/dl><\/div>/, ""), "Thu, 31 Dec 2009 10:00:00 GMT");
  assert.deepEqual((await rescue({}, [early, late])).ids, ["101", "103", "104"]);
  assert.deepEqual((await rescue({ keepTakenDown: true }, [early, late])).ids, ["101", "102", "103", "104"]);
});

test("a print page's posts, which have no ids and may be numbered otherwise, don't come twice", () => {
  const post = (id, number, minute, more) => [id, { id, number, at: 1_262_426_400 + minute * 60, author: { name: "Ann" }, ...more }];
  const byNumber = { isNumberOnly: true };
  const topic = { posts: new Map([post("70", 1, 10), post("72", 3, 30), post("7n1", 1, 10, byNumber), post("7n2", 2, 30, byNumber), post("7n4", 4, 45, byNumber)]) };
  dropDoubles(topic);
  assert.deepEqual([...topic.posts.keys()], ["70", "72", "7n4"]);
});

test("the forum's name is what most pages say, not a theme's word for its front page", () => {
  assert.equal(siteNameOf(new Map([["Home", 9], ["Home .:.", 4], ["Lab Two ~ Index", 1], ["Lab Two", 3]])), "Lab Two");
  assert.equal(siteNameOf(new Map([["Powered by SMF 1.1.10", 5]])), "");
});

test("a taken-down post is noticed on a page whose first post has no plain number for an id", () => {
  const goneFrom = (early, late, page = 1) => {
    const posts = new Map([...early.map((id) => [id, { pageAt: 10 }]), ...late.map((id) => [id, { pageAt: 20 }])]);
    return [...takenDown({ views: [{ at: 10, page: 1, ids: early }, { at: 20, page, ids: late }] }, posts)];
  };
  assert.deepEqual(goneFrom(["101", "102", "103"], ["101", "103"]), ["102"]);
  assert.deepEqual(goneFrom(["d-12", "34", "35", "36"], ["d-12", "34", "36"]), ["35"]);
  // The opening post shows that the page starts at the start, so the first reply counts too.
  assert.deepEqual(goneFrom(["d-12", "34", "35", "36"], ["d-12", "35", "36"]), ["34"]);
  // Some pages repeat it on top of page two.
  assert.deepEqual(goneFrom(["d-12", "34", "35", "36"], ["d-12", "35", "36"], 2), []);
  // A shorter save says nothing about what comes after it.
  assert.deepEqual(goneFrom(["d-12", "34", "35", "36"], ["d-12", "34"]), []);
  assert.deepEqual(goneFrom(["9n1", "9n2", "9n3"], ["9n1", "9n3"]), []);
});
