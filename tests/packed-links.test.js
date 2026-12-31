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
// Old addresses of a packed forum: pages, replies by number, boards, members,
// pictures and front pages, for every engine and through the whole Worker.
import assert from "node:assert/strict";
import { test } from "node:test";
import { UNLISTED_ADDONS } from "../public/js/import-readers/addons.js";
import { readForum } from "../public/js/import-readers/pack-forum.js";
import { sendForum } from "../public/js/import-readers/upload-run.js";
import { all, call, importWorld, row, seedUser, session } from "./helpers/import.js";

const START = 1_200_000_000;
const SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const PEOPLE = [["2", "ann", "ann-the-1st"], ["3", "ben", "ben"], ["4", "cat", "cat"]];
const person = ([sourceId, name, handle]) => ({ sourceId, displayName: name, sourceUsername: name, handle, joinedAt: START, isBot: false, anonymise: false });

/** Topics by old id: a list of posts { by, to, number, order, image }, or null for one that was visible and stayed behind. */
async function* batchesOf(topics, { perPage, slugs = [] } = {}) {
  yield { members: PEOPLE.map(person), places: [{ sourceId: "3", name: "Chatter", kind: "forum", slugs }, { sourceId: "4", name: "News", kind: "announcements" }], posts: [], missing: [], ...(perPage ? { perPage } : {}) };
  for (const [topic, posts] of Object.entries(topics)) {
    const id = (n) => String(Number(topic) * 100 + n);
    yield {
      members: [], places: [], missing: [],
      holes: posts.flatMap((post, n) => (post === null ? [{ topic, sourceId: id(n), createdAt: START + n }] : [])),
      posts: posts.flatMap((post, n) => (post === null ? [] : [{
        sourceId: id(n), topicId: n ? id(0) : null, placeId: "3", authorId: post.by ?? "2", createdAt: START + n, body: `post ${n}`,
        images: post.image ? [post.image] : [], sourceTopicId: n ? undefined : topic,
        ...(post.to ? { replyToId: id(post.to) } : {}), ...(post.number ? { position: post.number } : {}), ...(post.order ? { order: post.order } : {}),
      }])),
    };
  }
}

const REQUEST = { communityName: "old place", oldSiteUrl: "https://old.example.com", harmlessAddons: [UNLISTED_ADDONS], sampleMatches: true, consent: { ownerOfForum: true, membersTold: true }, fileBytes: 1 };
async function world(source, topics, more) {
  const made = await importWorld();
  await sendForum(await readForum(batchesOf(topics, more)), { ...REQUEST, source }, made.io);
  const forum = row(made.env, "SELECT first_post, first_member FROM packed_forums");
  const visit = async (path, as) => {
    const answered = await call(made.env, path, { as, headers: { Accept: "text/html", "Sec-Fetch-Dest": "document" } });
    return answered.status === 301 ? answered.headers.get("Location") : answered.status;
  };
  return { ...made, visit, first: Number(forum.first_post), firstMember: Number(forum.first_member) };
}
const flat = (count) => Array.from({ length: count }, () => ({}));
const image = (sourceId, url = "https://old.example.com/x.png") => ({ sourceId, url, filename: "x.png", size: 10, contentType: "image/png" });

/** An old member with an account, as if they had come back. */
const wakeMember = (env, id, name) => row(env, "INSERT INTO users (id, username, username_key, password_salt, password_hash, role, created_at) VALUES (?1, ?2, ?2, 's', 'h', 'member', 1)", id, name);
function ban(env, id, name) {
  wakeMember(env, id, name);
  row(env, "INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'spam', (SELECT id FROM users WHERE username = 'owner'), 1)", id);
}

/** The nth post of topic 12 (the first in the backup), as an address here. */
const nth = (first, n) => (n === 1 ? `/posts/${first}` : `/posts/${first}#reply-${first + n - 1}`);

// Old address -> the nth post of topic 12, or a page here.
const FORMS = {
  phpbb: [
    ["/viewtopic.php?t=12&start=50", 51], ["/viewtopic.php?f=3&t=12&start=0", 1], ["/forum/viewtopic.php?f=3&amp;t=12&amp;start=20", 21],
    ["/a-title-t12-15.html", 16], ["/a-title-t12-s30.html", 31], ["/topic12-15.html", 16], ["/viewtopic.php?p=1205", 6],
    ["/viewforum.php?f=3", "/tag/chatter"], ["/phpBB3/viewforum.php?f=3&start=25", "/tag/chatter"], ["/chatter-f3.html", "/tag/chatter"], ["/forum3.html", "/tag/chatter"],
    ["/memberlist.php?mode=viewprofile&u=2", "/users/ann"], ["/profile.php?mode=viewprofile&u=3", "/users/ben"], ["/member2.html", "/users/ann"], ["/ann-u2.html", "/users/ann"],
    ["/memberlist.php?mode=viewprofile&un=Ann", "/users/ann"],
    ["/index.php", "/"], ["/forum/index.php?sid=abc", "/"], ["/search.php", "/"], ["/search.php?keywords=red+fox", "/?q=red%20fox"],
    ["/viewforum.php?f=99", 404], ["/memberlist.php?mode=viewprofile&u=99", 404], ["/memberlist.php?u=2", 404], ["/index.php?what=ever", 404],
  ],
  xenforo: [
    ["/threads/a-title.12/page-3", 41], ["/threads/12/page-2", 21], ["/index.php?threads/a-title.12/page-2", 21], ["/threads/a-title.12/page-1", 1],
    ["/forums/chatter.3/", "/tag/chatter"], ["/community/forums/chatter.3/page-2", "/tag/chatter"], ["/index.php?forums/chatter.3/", "/tag/chatter"], ["/forums/small-talk/", "/tag/chatter"],
    ["/members/ann.2/", "/users/ann"], ["/members/ann.2/about", "/users/ann"], ["/members/2/", "/users/ann"], ["/index.php?members/ann.2/", "/users/ann"],
    ["/forums/", "/"], ["/whats-new/posts/", "/"], ["/index.php", "/"], ["/forums/nope.99/", 404], ["/members/nope.99/", 404],
  ],
  mybb: [
    ["/showthread.php?tid=12&page=3", 21], ["/thread-12-page-2.html", 11], ["/archive/index.php/thread-12-2.html", 11],
    ["/forumdisplay.php?fid=3", "/tag/chatter"], ["/forumdisplay.php?fid=3&page=2", "/tag/chatter"], ["/forum-3.html", "/tag/chatter"], ["/forum-3-page-2.html", "/tag/chatter"],
    ["/member.php?action=profile&uid=2", "/users/ann"], ["/user-2.html", "/users/ann"], ["/member.php?action=login", 404],
    ["/index.php", "/"], ["/portal.php", "/"], ["/search.php", "/"], ["/forum-99.html", 404],
  ],
  flarum: [
    ["/d/12-a-title/3", 3], ["/d/12/30", 30], ["/d/12-a-title?near=7", 7], ["/d/12-a-title?page=2", 21], ["/d/12-a-title", 1],
    ["/t/small-talk", "/tag/chatter"], ["/u/ann", "/users/ann"], ["/u/Ann/discussions", "/users/ann"], ["/all", "/"], ["/t/nope", 404], ["/u/nope", 404],
  ],
  discourse: [
    ["/t/a-title/12/3", 3], ["/t/12/3", 3], ["/t/a-title/12?page=2", 21], ["/n/a-title/12/3", 3], ["/raw/12/4", 4], ["/t/a-title/12/3.json", 3], ["/t/a-title/12/1", 1], ["/t/a-title/12/900", 60],
    ["/c/small-talk/3", "/tag/chatter"], ["/c/parent/small-talk/3", "/tag/chatter"], ["/c/small-talk", "/tag/chatter"], ["/c/parent/small-talk/3?page=2&utm_source=Forum%20News", "/tag/chatter"], ["/c/small-talk/3/l/latest", "/tag/chatter"], ["/c/small-talk/3/none", "/tag/chatter"],
    ["/u/ann", "/users/ann"], ["/u/ann/summary", "/users/ann"], ["/users/ann/activity", "/users/ann"],
    ["/latest", "/"], ["/categories", "/"], ["/new", "/"], ["/c/nope/99", 404], ["/u/nope", 404],
  ],
  nodebb: [
    ["/topic/12/a-title/3", 3], ["/topic/12/a-title?page=2", 21], ["/community/topic/12/a-title/40", 40],
    ["/category/3/chatter", "/tag/chatter"], ["/category/3", "/tag/chatter"], ["/category/3/chatter/20", "/tag/chatter"],
    ["/user/ann-the-1st", "/users/ann"], ["/user/ann-the-1st/posts", "/users/ann"], ["/uid/2", "/users/ann"], ["/recent", "/"], ["/categories", "/"], ["/user/nope", 404],
  ],
  vbulletin: [
    ["/showthread.php?t=12&page=3", 21], ["/showthread.php?threadid=12&page=2", 11], ["/showthread.php?12-a-title/page2", 11], ["/showthread.php/12-a-title/page2", 11],
    ["/threads/12-a-title/page3", 21], ["/chatter/a-title-12-2.html", 11], ["/chatter/windows-7-12.html", 1], ["/showthread.php?t=12&page=2&pp=40", 41], ["/chatter/t12-a-title/index2.html", 11],
    ["/forumdisplay.php?f=3", "/tag/chatter"], ["/forumdisplay.php?forumid=3", "/tag/chatter"], ["/forumdisplay.php?3-chatter", "/tag/chatter"], ["/forumdisplay.php?3-chatter/page2", "/tag/chatter"],
    ["/forumdisplay.php/3-chatter", "/tag/chatter"], ["/forums/3-chatter", "/tag/chatter"], ["/archive/index.php/f-3.html", "/tag/chatter"], ["/f3/", "/tag/chatter"],
    ["/member.php?u=2", "/users/ann"], ["/member.php?userid=2", "/users/ann"], ["/member.php?2-ann", "/users/ann"], ["/members/2-ann", "/users/ann"], ["/member/2-ann", "/users/ann"], ["/members/ann.html", "/users/ann"],
    ["/index.php", "/"], ["/forum.php", "/"], ["/search.php", "/"], ["/forum/", "/"], ["/forums/99-nope", 404], ["/member.php?u=99", 404],
  ],
  burningboard: [
    ["/index.php/Thread/12-a-title/?pageNo=2", 21], ["/thread/12-a-title/?pageNo=3", 41], ["/index.php?thread/12-a-title/&pageNo=2", 21], ["/index.php?page=Thread&threadID=12&pageNo=2", 21],
    ["/board3-chatter/12-a-title/index2.html", 21],
    ["/board/3-chatter/", "/tag/chatter"], ["/index.php/Board/3-Chatter/", "/tag/chatter"], ["/index.php?board/3-chatter/", "/tag/chatter"], ["/index.php?page=Board&boardID=3", "/tag/chatter"], ["/board3-chatter/", "/tag/chatter"],
    ["/user/2-ann/", "/users/ann"], ["/index.php/User/2-Ann/", "/users/ann"], ["/index.php?user/2-ann/", "/users/ann"], ["/index.php?page=User&userID=2", "/users/ann"],
    ["/wbb/thread.php?threadid=12", 1], ["/thread.php?postid=1205#post1205", 6], ["/wbb/board.php?boardid=3", "/tag/chatter"], ["/profile.php?userid=2", "/users/ann"],
    ["/index.php", "/"], ["/index.php?page=Index", "/"], ["/board-list/", "/"], ["/board/99-nope/", 404],
  ],
  smf: [
    ["/index.php?topic=12.50", 51], ["/index.php?topic=12.0", 1], ["/index.php/topic,12.15.html", 16], ["/index.php?topic=12.msg1205#msg1205", 6], ["/index.php?threadid=12", 1], ["/index.php?board=3;action=display;threadid=12", 1],
    ["/index.php?board=3.0", "/tag/chatter"], ["/index.php?board=3.20", "/tag/chatter"], ["/index.php?board=3", "/tag/chatter"], ["/index.php/board,3.0.html", "/tag/chatter"],
    ["/index.php?action=profile;u=2", "/users/ann"], ["/index.php?action=profile;area=summary;u=2", "/users/ann"], ["/index.php?action=profile&u=2", "/users/ann"],
    ["/index.php", "/"], ["/index.php?action=forum", "/"], ["/index.php?action=recent", "/"], ["/index.php?board=99.0", 404], ["/index.php?action=profile;u=99", 404],
  ],
  invision: [
    ["/index.php?showtopic=12&st=20", 21], ["/index.php?/topic/12-a-title/&page=2", 21], ["/topic/12-a-title/page/2/", 21], ["/topic/12-a-title/?page=3", 41], ["/topic/12-a-title/page__st__40", 41],
    ["/topic/12-a-title/page-2", 21], ["/lofiversion/index.php/t12-50.html", 51], ["/ipb/lofiversion/index.php?t12-0.html", 1], ["/lofiversion/index.php?t12-50.html", 51], ["/lofiversion/index.php?f3.html", "/tag/chatter"],
    ["/index.php?app=forums&module=forums&controller=topic&id=12", 1], ["/index.php?app=forums&module=forums&controller=topic&id=12&do=findComment&comment=1205", 6],
    ["/index.php?app=forums&module=forums&controller=forums&id=3", "/tag/chatter"], ["/index.php?app=core&module=members&controller=profile&id=2", "/users/ann"],
    ["/index.php?showforum=3", "/tag/chatter"], ["/forum/3-chatter/", "/tag/chatter"], ["/index.php?/forum/3-chatter/", "/tag/chatter"], ["/lofiversion/index.php/f3.html", "/tag/chatter"], ["/index.php?act=SF&f=3", "/tag/chatter"],
    ["/index.php?showuser=2", "/users/ann"], ["/user/2-ann/", "/users/ann"], ["/profile/2-ann/", "/users/ann"], ["/index.php?/profile/2-ann/", "/users/ann"],
    ["/index.php", "/"], ["/forums/", "/"], ["/discover/", "/"], ["/forum/99-nope/", 404], ["/profile/99-nope/", 404],
  ],
  vanilla: [
    ["/discussion/12/a-title/p2", 32], ["/discussion/12/a-title/p1", 1], ["/index.php?p=/discussion/12/a-title/p2", 32], ["/showthread.php?t=12", 1], ["/showpost.php?p=1205", 6], ["/viewtopic.php?t=12", 1], ["/forumdisplay.php?f=3", "/tag/chatter"],
    ["/categories/small-talk", "/tag/chatter"], ["/categories/small-talk/p2", "/tag/chatter"], ["/index.php?p=/categories/small-talk", "/tag/chatter"],
    ["/profile/2/ann", "/users/ann"], ["/profile/discussions/2/ann", "/users/ann"], ["/profile/ann", "/users/ann"],
    ["/discussions", "/"], ["/discussions/p2", "/"], ["/categories", "/"], ["/categories/nope", 404], ["/profile/99/nope", 404],
  ],
  bbpress: [
    ["/topic.php?id=12&page=2", 16], ["/topic/12/page/3", 31],
    ["/forums/forum/small-talk/", "/tag/chatter"], ["/forums/forum/small-talk/page/2/", "/tag/chatter"], ["/?forum=small-talk", "/tag/chatter"], ["/?forum=parent/small-talk", "/tag/chatter"], ["/?forum=parent%2Fsmall-talk", "/tag/chatter"], ["/forum.php?id=3", "/tag/chatter"], ["/forum/3", "/tag/chatter"],
    ["/forums/users/ann-the-1st/", "/users/ann"], ["/forums/users/ann-the-1st/replies/", "/users/ann"], ["/profile.php?id=2", "/users/ann"], ["/profile/2", "/users/ann"],
    ["/forums/", "/"], ["/forums/forum/nope/", 404], ["/forums/users/nope/", 404],
  ],
};
const SLUGS = { bbpress: ["forums/forum/small-talk", "?forum=parent/small-talk", "?forum=small-talk"], discourse: ["parent/small-talk", "small-talk"] };

for (const [source, forms] of Object.entries(FORMS)) {
  test(`${source}: old addresses lead where they used to`, async () => {
    const { visit, first } = await world(source, { 12: flat(60), 13: flat(2) }, { slugs: SLUGS[source] ?? ["small-talk"] });
    for (const [path, wanted] of forms) assert.equal(await visit(path), Number.isInteger(wanted) && wanted < 400 ? nth(first, wanted) : wanted, path);
  });
}

test("the old forum's own page size counts", async () => {
  const { visit, first } = await world("mybb", { 12: flat(60) }, { perPage: 25 });
  assert.equal(await visit("/showthread.php?tid=12&page=2"), nth(first, 26));
});

test("replies to replies count in the order they were written, and so do empty ones that stayed behind", async () => {
  // Here: 0, 1, 3 (under 1), 2, 5. Over there: 0, 1, 2, 3, (empty), 5.
  const { visit, first } = await world("phpbb", { 12: [{}, {}, {}, { to: 1 }, null, {}] });
  const at = async (start) => (await visit(`/viewtopic.php?t=12&start=${start}`)).split("-")[1];
  assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map(at)), [1, 3, 2, 4, 4].map((n) => String(first + n)));
});

test("Discourse and Flarum numbers have gaps", async () => {
  for (const [source, path] of [["discourse", "/t/x/12/"], ["flarum", "/d/12-x/"]]) {
    const { visit, first } = await world(source, { 12: [{ number: 1 }, { number: 4 }, { number: 5 }, { number: 9 }], 13: [{ number: 1 }] });
    for (const [number, n] of [[1, 1], [2, 2], [4, 2], [5, 3], [6, 4], [9, 4], [70, 4]]) assert.equal(await visit(path + number), nth(first, n), `${source} ${number}`);
  }
});

test("SMF pages go by message number, not by date", async () => {
  const { visit, first } = await world("smf", { 12: [{ order: 1 }, { order: 9 }, { order: 5 }] });
  assert.equal(await visit("/index.php?topic=12.1"), nth(first, 3));
  assert.equal(await visit("/index.php?topic=12.2"), nth(first, 2));
});

test("a flat topic costs no row for its order", async () => {
  const { env } = await world("phpbb", { 12: flat(60), 13: flat(5) });
  assert.deepEqual(all(env, "SELECT kind FROM packed_links WHERE kind = 'order'"), []);
});

test("a picture's old address leads to the picture, or to its post while it isn't here", async () => {
  const cases = {
    phpbb: [image("5"), ["/download/file.php?id=5", "/download.php?id=5"]],
    xenforo: [image("5"), ["/attachments/x-png.5/", "/index.php?attachments/x-png.5/"]],
    mybb: [image("5"), ["/attachment.php?aid=5", "/attachment.php?thumbnail=5"]],
    vbulletin: [image("5"), ["/attachment.php?attachmentid=5&d=1", "/attachments/5-x", "/filedata/fetch?id=5"]],
    burningboard: [image("5"), ["/attachment/5-x/", "/index.php/Attachment/5-x/", "/index.php?page=Attachment&attachmentID=5"]],
    smf: [image("5"), ["/index.php?action=dlattach;topic=12.0;attach=5;image", "/index.php?action=dlattach;topic=12.0;attach=5"]],
    invision: [image("5"), ["/index.php?app=core&module=attach&section=attach&attach_id=5", "/applications/core/interface/file/attachment.php?id=5", "/index.php?act=attach&type=post&id=5"]],
    discourse: [image("5", `backup-file:uploads/default/original/1X/${SHA}.png`), [`/uploads/default/original/1X/${SHA}.png`, `/uploads/default/optimized/1X/${SHA}_2_690x388.png`, `/secure-uploads/original/1X/${SHA}.png`]],
    flarum: [image("9", "https://old.example.com/assets/files/2024-01-01/1-2-x.png"), ["/assets/files/2024-01-01/1-2-x.png"]],
    nodebb: [image("/assets/uploads/files/1-x.png", "https://old.example.com/assets/uploads/files/1-x.png"), ["/assets/uploads/files/1-x.png", "/uploads/files/1-x.png"]],
    vanilla: [image("9", "https://old.example.com/uploads/2024/X.png"), ["/uploads/2024/X.png"]],
    bbpress: [image("9", "https://old.example.com/wp-content/uploads/2024/01/x.png"), ["/wp-content/uploads/2024/01/x.png", "/wp-content/uploads/2024/01/x-300x200.png"]],
  };
  for (const [source, [picture, paths]] of Object.entries(cases)) {
    const { env, visit, first, firstMember } = await world(source, { 12: [{}, { image: picture }] });
    row(env, "DELETE FROM packed_pictures");
    for (const path of paths) assert.equal(await visit(path), nth(first, 2), `${source} ${path}`);
    assert.equal(await visit(paths[0].replace(/5(?!\d)|x\.png|a1b2/i, "77")), source === "smf" ? nth(first, 1) : 404, `${source} unknown`); // SMF names the topic too
    row(env, "INSERT INTO packed_pictures (post_id, n, member_id, id, mime, hash, version, created_at) VALUES (?, 1, ?, 'abcdefgh', 'image/png', 'hh', 'v', 1)", first + 1, firstMember);
    for (const path of paths) assert.equal(await visit(path), "/api/attachments/abcdefgh", `${source} ${path}`);
    ban(env, firstMember, "ann");
    assert.equal(await visit(paths[0]), 404, `${source} banned`);
  }
});

/** What a visit asks the database, one entry per trip. */
function counted(env) {
  const db = env.FORUM_DB;
  const trips = [];
  let inBatch = false;
  const wrap = (statement, sql) => new Proxy(statement, {
    get(target, name) {
      const value = target[name];
      if (typeof value !== "function") return value;
      return (...args) => {
        if (name === "bind") return wrap(value.apply(target, args), sql);
        if (["first", "all", "run", "raw"].includes(name) && !inBatch) trips.push(sql);
        return value.apply(target, args);
      };
    },
  });
  const { prepare, batch } = db;
  db.prepare = (sql) => wrap(prepare.call(db, sql), sql);
  db.batch = async (list) => {
    trips.push(`batch of ${list.length}`);
    inBatch = true;
    try { return await batch.call(db, list); } finally { inBatch = false; }
  };
  return { trips, stop() { db.prepare = prepare; db.batch = batch; } };
}

test("what a visitor may not see answers like what never was, with the same few questions", async () => {
  const { env, visit, first, firstMember } = await world("phpbb", { 12: [{}, { by: "3" }, { by: "4" }], 13: [{ by: "3" }, {}], 14: flat(2) });
  ban(env, firstMember + 1, "ben");
  row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", firstMember + 2);
  const base = await (async () => { const seen = counted(env); await visit("/nothing-like-a-forum"); seen.stop(); return seen.trips.length; })();
  const asked = async (path) => {
    const seen = counted(env);
    const place = await visit(path);
    seen.stop();
    return { place, trips: seen.trips.length - base };
  };
  const groups = [
    ["/viewtopic.php?p=9901", "/viewtopic.php?p=1201", "/viewtopic.php?p=1202", "/viewtopic.php?p=1301"],
    ["/viewtopic.php?t=99&start=1", "/viewtopic.php?t=13&start=1", "/viewtopic.php?t=13"],
    ["/memberlist.php?mode=viewprofile&u=99", "/memberlist.php?mode=viewprofile&u=3", "/memberlist.php?mode=viewprofile&u=4"],
  ];
  for (const paths of groups) {
    const answers = await Promise.all([]).then(async () => { const list = []; for (const path of paths) list.push(await asked(path)); return list; });
    for (const [index, { place, trips }] of answers.entries()) {
      assert.equal(place, 404, paths[index]);
      assert.equal(trips, answers[0].trips, paths[index]);
      assert.ok(trips <= 3, `${paths[index]}: ${trips}`);
    }
  }
  // Both replies of topic 12 are out of sight, so its pages end up at the topic.
  assert.equal(await visit("/viewtopic.php?t=12&start=1"), `/posts/${first}`);
});

test("a hidden profile and a blocked one stay closed, except for its owner and staff", async () => {
  const { env, owner, visit, firstMember } = await world("phpbb", { 12: [{}, { by: "3" }] });
  const path = "/memberlist.php?mode=viewprofile&u=2";
  const viewer = seedUser(env, { username: "viewer" });
  wakeMember(env, firstMember, "ann");
  const as = await session(env, viewer);
  assert.equal(await visit(path, as), "/users/ann");
  row(env, "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)", firstMember, viewer);
  assert.equal(await visit(path, as), 404);
  assert.equal(await visit(path), "/users/ann");
  row(env, "INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.allow_users_to_hide_profile', 'true', 1), ('hide_profile.' || ?, 'true', 1)", String(firstMember));
  assert.equal(await visit(path), 404);
  assert.equal(await visit(path, owner), "/users/ann");
});

test("positions still hold after a topic wakes", async () => {
  const { env, visit, first } = await world("phpbb", { 12: [{}, {}, {}, { to: 1 }], 13: flat(2) });
  const as = await session(env, seedUser(env, { username: "newcomer" }));
  const saved = await call(env, `/api/posts/${first + 2}/bookmark`, { method: "PUT", as, body: {} });
  assert.ok(saved.ok, await saved.clone().text());
  assert.equal(await visit("/viewtopic.php?t=12&start=2"), nth(first, 4));
  row(env, "UPDATE posts SET visibility = 'hidden' WHERE id = ?", first + 3);
  assert.equal(await visit("/viewtopic.php?t=12&start=2"), nth(first, 3));
  row(env, "UPDATE posts SET visibility = 'hidden' WHERE id = ?", first);
  assert.equal(await visit("/viewtopic.php?t=12&start=2"), 404);
});

test("old addresses that sat on the front page still work, and ours stays ours", async () => {
  const [wordpress, smf, invision] = [await world("bbpress", { 7: [{}, {}] }), await world("smf", { 7: [{}, {}] }), await world("invision", { 7: [{}, {}] })];
  const { first, visit } = wordpress;
  assert.deepEqual([await visit("/?p=700"), await visit("/?post_type=reply&p=701"), await visit("/?p=9999")], [`/posts/${first}`, `/posts/${first}#reply-${first + 1}`, 200]);
  assert.equal(await smf.visit("/?topic=7.msg701"), `/posts/${smf.first}#reply-${smf.first + 1}`);
  assert.equal(await invision.visit("/?showtopic=7"), `/posts/${invision.first}`);
  assert.equal(await invision.visit("/?showtopic=7&view=findpost&p=701"), `/posts/${invision.first}#reply-${invision.first + 1}`);
  for (const path of ["/", "/?q=p&p=700", "/?settings=security&p=700", "/?view=new", "/?utm_source=x"]) assert.equal(await visit(path), 200, path);
});

test("vBulletin's archive without slashes, and a Discourse topic whose title is 0", async () => {
  const old = await world("vbulletin", { 7: [{}, {}] });
  for (const path of ["/archive/index.php?t-7.html", "/forums/archive/index.php?t-7-p-1.html", "/forums/archive/index.php/t-7.html"]) assert.equal(await old.visit(path), `/posts/${old.first}`, path);
  assert.equal(await old.visit("/forums/archive/index.php?f-3.html"), "/tag/chatter");
  const discourse = await world("discourse", { 7: [{}, {}] });
  assert.equal(await discourse.visit("/t/0/7?page=1"), `/posts/${discourse.first}`);
});

test("a post and a topic with other names answer to those too", async () => {
  const more = async (source, name, path) => {
    const made = await importWorld();
    const batches = async function* () {
      for await (const batch of batchesOf({ 7: [{}, {}, {}] })) yield { ...batch, posts: batch.posts.map((post, n) => ({ ...post, ...(n === 1 ? { sourceAliases: [name] } : {}), ...(n === 0 ? { sourceTopicAliases: ["path:?topic=tea-café"] } : {}) })) };
    };
    await sendForum(await readForum(batches()), { ...REQUEST, source }, made.io);
    const first = Number(row(made.env, "SELECT first_post FROM packed_forums").first_post);
    const answered = await call(made.env, path, { headers: { Accept: "text/html", "Sec-Fetch-Dest": "document" } });
    return [answered.headers.get("Location"), first];
  };
  for (const [source, name, path] of [["vbulletin", "old:55", "/showthread.php?p=55#post55"], ["discourse", "path:board/viewtopic.php?p=8800", "/board/viewtopic.php?p=8800"]]) {
    const [to, first] = await more(source, name, path);
    assert.equal(to, `/posts/${first}#reply-${first + 1}`, path);
  }
  const [to, first] = await more("bbpress", "x", "/?topic=tea-caf%C3%A9");
  assert.equal(to, `/posts/${first}`);
});

test("an old address never takes a page of ours", async () => {
  const { visit } = await world("discourse", { 12: flat(2) }, { slugs: ["general"] });
  for (const path of ["/", "/c/general", "/users/ann", "/top", "/search?q=x"]) assert.equal(typeof await visit(path), "number", path);
  assert.equal(await visit("/latest"), "/");
});

test("without an old forum of that kind, nothing changes", async () => {
  const { visit } = await world("phpbb", { 12: flat(2) });
  for (const path of ["/latest", "/forums/", "/u/ann", "/category/3", "/portal.php"]) assert.equal(await visit(path), 404, path);
});
