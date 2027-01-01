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

// Bugs the optional tools for readers once had, so they can't come back:
// answers and reminders on posts you can't read, and a post with a picture that
// skipped the queue.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Person, closeBrowser } from "./browser.js";
import { putPosts } from "./deep-read-kit.js";
import { DAY, asks, isTold, newMember, now, openAdmin, unique, withPeople } from "./deep-staff-kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const hide = (id, visibility = "hidden") => changeRows(["UPDATE posts SET visibility = ? WHERE id = ?", visibility, id]);

test("an answer: none is picked on a hidden post, a banned asker's isn't listed, and across a block it's only solved", async () => {
  const [asker, helper, reader, admin] = [await newMember("pastask"), await newMember("pasthelp"), await newMember("pastsolved"), await openAdmin()];
  const visitor = await Person.open("visitor");
  await withPeople("past-solved", [asker.person, helper.person, reader.person, admin, visitor], async () => {
    const [post] = await putPosts([{ by: asker.id, body: unique("how?"), board: "help" }]);
    const [answer] = await putPosts([{ by: helper.id, body: unique("like so"), under: post, board: "help" }]);
    const one = `/api/solved?post=${post}`;
    const mark = (status = 200) => asks(asker.person, "PUT", one, { replyId: answer }, status);
    await hide(post);
    await isTold(admin, 400, "while this post is hidden", "PUT", one, { replyId: answer });
    await mark(404);
    await hide(post, "public");
    await mark();
    const read = (person) => asks(person, "GET", one);
    assert.deepEqual(await read(reader.person), { eligible: true, canMark: false, solved: true, answerId: answer });
    await asks(reader.person, "POST", `/api/users/${helper.id}/block`);
    assert.deepEqual(await read(reader.person), { eligible: true, canMark: false, solved: true, answerId: null }, "the answer of somebody you blocked");
    const listed = async () => (await asks(visitor, "GET", `/api/solved?posts=${post}`)).solved;
    assert.deepEqual(await listed(), [post]);
    await changeRows(["INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (?, 'for a test', ?, ?)", asker.id, now(), now() + DAY]);
    assert.deepEqual(await listed(), [], "a banned member's post is listed");
  });
});

test("reminders: fifty posts at once, and nothing about a post that's hidden", async () => {
  const [me, author] = [await newMember("pastremind"), await newMember("pastremindby")];
  await withPeople("past-reminders", [me.person, author.person], async () => {
    // From yesterday, so they don't push what other checks post off the front page.
    const ids = await putPosts(Array.from({ length: 51 }, () => ({ by: author.id, body: unique("remind me"), age: DAY })));
    const [post, second] = ids;
    const list = (some) => `/api/bookmark-reminders?posts=${some}`;
    const remind = (id) => ["PUT", `/api/bookmark-reminders?post=${id}`, { at: now() + DAY }];
    for (const id of [post, second]) await asks(me.person, "PUT", `/api/posts/${id}/bookmark`);
    await asks(me.person, ...remind(post));
    assert.deepEqual(Object.keys((await asks(me.person, "GET", list(ids.slice(0, 50)))).reminders), [String(post)]);
    await isTold(me.person, 400, "too many posts", "GET", list(ids));
    await hide(post);
    await hide(second);
    assert.deepEqual((await asks(me.person, "GET", list([post]))).reminders, {}, "a hidden post's reminder is shown");
    await asks(me.person, ...remind(second), 404);
  });
});
