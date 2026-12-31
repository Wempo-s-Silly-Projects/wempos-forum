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

// The staff's side of tags and polls, pinned posts in the lists, and the
// owner's settings page: the limits, the order and the end of every list, and
// who may do what.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { idsOf, putPosts } from "./deep-read-kit.js";
import { DAY, asks, inOrder, isTold, newMember, now, openAdmin, unique, withPeople } from "./deep-staff-kit.js";
import { eventually } from "./kit.js";
import { deskPage, ownerAtDesk, settingRow } from "./owner-kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const TAGS = "/api/admin/tags";
const slugOf = (prefix) => unique(prefix).replaceAll("_", "-");

test("tags: names at their longest, the list by name, and a tag's posts page by page to the end", async () => {
  const [admin, me, reader] = [await openAdmin(), await newMember("tagger"), await newMember("tagreader")];
  const made = [];
  const make = async (slug, label) => {
    const { tag } = await asks(admin, "POST", TAGS, { slug, label }, 201);
    made.push(tag.id);
    return tag;
  };
  try {
    await withPeople("tags", [admin, me.person, reader.person], async () => {
      const end = unique("z").slice(2);
      const longest = slugOf("tg").padEnd(24, "v");
      const [b, a, c] = [await make(longest, `b${end}`), await make(slugOf("ta"), `A${end}`), await make(slugOf("tc"), `C${end}`.padEnd(24, "v"))];
      assert.deepEqual([b.slug, c.label.length], [longest, 24], "24 of each fit");
      inOrder(idsOf((await asks(reader.person, "GET", "/api/tags")).tags), [a.id, b.id, c.id], "tags by name, big letters or not");
      const no = (words, slug, label) => isTold(admin, 400, words, "POST", TAGS, { slug, label });
      await no("2 to 24", `${longest}v`, "long name");
      await no("2 to 24", "x", "short name");
      await no("1 to 24", slugOf("tl"), "v".repeat(25));
      await no("1 to 24", slugOf("tl"), "   ");
      await isTold(admin, 409, "already exists", "POST", TAGS, { slug: a.slug, label: "again" });

      // 21 posts: a full page and one more. What's under a spoiler stays there.
      const posts = await putPosts(Array.from({ length: 21 }, (_, index) => ({ by: me.id, body: `tagged ${index} ||the butler did it|| end`, age: 100 - index })));
      await changeRows(["INSERT INTO thread_tags (post_id, tag_id) SELECT value, ? FROM json_each(?)", a.id, JSON.stringify(posts)]);
      const newest = posts.toReversed();
      const list = `/api/tags/${a.slug}/posts`;
      const first = await asks(reader.person, "GET", list);
      assert.deepEqual([idsOf(first.threads), first.nextBefore], [newest.slice(0, 20), newest[19]]);
      assert.equal(JSON.stringify(first).includes("butler"), false, "a spoiler is in a tag's list");
      const second = await asks(reader.person, "GET", `${list}?before=${first.nextBefore}`);
      assert.deepEqual([idsOf(second.threads), second.nextBefore], [[newest[20]], null]);
      await isTold(reader.person, 400, "that page link is broken", "GET", `${list}?before=x`);
      await isTold(reader.person, 404, "tag not found", "GET", "/api/tags/nobody-made-this/posts");

      const { page } = reader.person;
      const shown = async () => (await page.locator(".tag-thread-link").evaluateAll((links) => links.map((link) => link.getAttribute("href")))).map((href) => Number(href.split("/").at(-1)));
      await reader.person.goto(`/tag/${a.slug}`);
      await page.locator(".tag-thread-link").first().waitFor();
      assert.deepEqual(await shown(), newest.slice(0, 20));
      await page.locator('[data-action="load-more-tag"]').click();
      await eventually("the last tagged post", async () => (await shown()).length === 21);
      assert.deepEqual(await shown(), newest);
      assert.equal(await page.locator('[data-action="load-more-tag"]').count(), 0, "there's nothing older to ask for");

      // One hidden: exactly one page is left, so there is no next one.
      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", newest[3]]);
      const left = await asks(reader.person, "GET", list);
      assert.deepEqual([idsOf(left.threads), left.nextBefore], [newest.filter((id) => id !== newest[3]), null]);

      await asks(admin, "DELETE", `${TAGS}/${a.id}`);
      assert.deepEqual((await asks(me.person, "GET", `/api/posts/${newest[0]}/tags`)).tags, [], "a deleted tag is still on its posts");
      await isTold(admin, 404, "tag not found", "DELETE", `${TAGS}/${a.id}`);
      made.splice(made.indexOf(a.id), 1);
    });
  } finally {
    await changeRows(["DELETE FROM forum_tags WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(made)]);
  }
});

test("an admin may close anybody's poll but not add one, and a banned member's vote stops counting", async () => {
  const [admin, me, voter, gone] = [await openAdmin(), await newMember("asker"), await newMember("voter"), await newMember("lostvote")];
  await withPeople("polls", [admin, me.person, voter.person], async () => {
    const [post, other, bare] = await putPosts([{ by: me.id, body: "which one" }, { by: me.id, body: "another one" }, { by: me.id, body: "no poll" }]);
    const poll = `/api/posts/${post}/poll`;
    const read = async (person, id = post) => (await asks(person, "GET", `/api/posts/${id}`)).poll;
    for (const id of [post, other]) await asks(me.person, "POST", `/api/posts/${id}/poll`, { question: "tea?", options: ["yes", "no"] }, 201);
    await isTold(admin, 403, "only the author can add a poll", "POST", `/api/posts/${bare}/poll`, { question: "mine?", options: ["yes", "no"] });

    const [yes, no] = (await read(me.person)).options;
    const elsewhere = (await read(me.person, other)).options[0];
    await asks(voter.person, "PUT", poll, { optionId: yes.id });
    await asks(gone.person, "PUT", poll, { optionId: no.id });
    await asks(voter.person, "PUT", poll, { optionId: elsewhere.id }, 400);
    const counts = async () => (({ options, totalVotes, viewerOption }) => [options.map(({ count }) => count), totalVotes, viewerOption])(await read(voter.person));
    assert.deepEqual(await counts(), [[1, 1], 2, yes.id], "each option has its own votes");
    await changeRows(["INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'made for a check', ?)", gone.id, now()]);
    await gone.person.close();
    assert.deepEqual(await counts(), [[1, 0], 1, yes.id], "a banned member still votes");

    assert.deepEqual([(await read(admin)).canManage, (await read(voter.person)).canManage], [true, false]);
    await admin.goto(`/posts/${post}`);
    const closed = await admin.write("PATCH", new RegExp(`^${poll}$`), () => admin.page.locator('[data-action="poll-close"]').click());
    assert.equal(closed.status, 200, closed.text);
    assert.equal((await read(voter.person)).closed, true);
    await asks(voter.person, "PUT", poll, { optionId: no.id }, 409);
    await asks(voter.person, "DELETE", poll, {}, 409);
    await asks(admin, "PATCH", poll, { closesIn: 3600 }, 409);
    assert.deepEqual([await counts(), (await read(me.person)).closesAt], [[[1, 0], 1, yes.id], null], "nothing changed after it closed");
    await asks(admin, "PATCH", poll, { closed: false });
    await asks(voter.person, "PUT", poll, { optionId: no.id });
    assert.deepEqual(await counts(), [[0, 1], 1, no.id], "a vote moved after it opened again");
  });
});

test("a pinned post is first on its own board, once, and not among the newest", async () => {
  const [admin, me] = [await openAdmin(), await newMember("pinned")];
  await withPeople("pinned posts", [admin, me.person], async () => {
    // Weeks old, so it can only be on a first page because it's pinned.
    const [old, ...rest] = await putPosts([{ by: me.id, body: "old and pinned", age: 60 * DAY, board: "game-dev" },
      ...Array.from({ length: 21 }, (_, index) => ({ by: me.id, body: `newer ${index}`, age: 50 * DAY - index, board: "game-dev" }))]);
    await asks(admin, "POST", `/api/admin/threads/${old}/pin`);
    try {
      const feed = async (more) => asks(me.person, "GET", `/api/posts?${more}`);
      const first = await feed("board=game-dev");
      const ids = idsOf(first.posts);
      assert.ok(ids.includes(old), "the pinned post isn't on its board's first page");
      assert.ok(rest.every((id) => !ids.includes(id) || ids.indexOf(id) > ids.indexOf(old)), "posts nobody pinned stand above it");
      const seen = [...ids];
      for (let before = first.nextBefore; before; ) {
        const next = await feed(`board=game-dev&before=${before}`);
        seen.push(...idsOf(next.posts));
        before = next.nextBefore;
      }
      assert.equal(seen.filter((id) => id === old).length, 1, "it comes back on a later page");
      assert.ok(rest.every((id) => seen.filter((one) => one === id).length === 1), "every other post once");
      assert.equal(idsOf((await feed("board=help")).posts).includes(old), false, "it's on another board");
      assert.deepEqual((await feed("board=help")).posts.filter(({ board }) => board !== "help"), []);
      const newest = idsOf((await feed("board=game-dev&sort=new")).posts);
      assert.deepEqual(newest, [...newest].sort((a, b) => b - a), "newest first, pinned or not");
    } finally {
      await asks(admin, "POST", `/api/admin/threads/${old}/unpin`);
    }
    for (const [query, words] of [
      ["board=suggestions&sort=new", "the newest sort isn't available on Suggestions."], ["mine=1&sort=new", "my posts has no sort or unanswered filter."],
      ["mine=1&unanswered=1", "my posts has no sort or unanswered filter."], ["sort=old", "the sort param must be new."],
      ["unanswered=yes", "the unanswered param must be 0 or 1."], ["board=nowhere", "that board isn't available."],
    ]) await isTold(me.person, 400, words, "GET", `/api/posts?${query}`);
  });
});

test("the settings page finds a setting by any of its words, counts them, and says what hangs together", async () => {
  const owner = await ownerAtDesk("owner-finds-settings");
  await owner.run("finding-settings", async () => {
    const { page } = owner;
    await deskPage(owner, "settings", "site settings");
    const search = page.locator('.desk-settings-search input[type="search"]');
    const keys = () => page.locator(".desk-setting").evaluateAll((rows) => rows.map(({ dataset }) => dataset.key));
    await search.fill("username shortest");
    assert.deepEqual(await keys(), ["min_username_length"], "every word has to be there, in any order");
    const rail = page.locator(".desk-settings-rail");
    assert.equal(await rail.locator('[aria-current="true"]').innerText(), `${say("desk.reports.all")} (1)`);
    await rail.getByRole("button", { name: `${say("siteSettings.category.spam")} (0)` }).click();
    await page.getByText(say("siteSettings.empty")).waitFor();
    assert.equal(await rail.locator('[aria-current="true"]').evaluate((button) => button.matches(":focus")), true, "the keyboard stays where it was");
    await rail.locator("button").first().click();

    const fun = await settingRow(owner, "fun");
    const label = say("modules.label.saturdayFools");
    assert.equal(await fun.locator(".desk-module-note").innerText(), say("modules.alsoOff", { list: label }));
    const fools = await settingRow(owner, "saturday-fools");
    assert.deepEqual(await fools.locator(".desk-module-note").allInnerTexts(), [say("modules.needs", { list: say("fun.title") })]);
    // The captcha is the server's to switch.
    const captcha = await settingRow(owner, "captcha");
    assert.deepEqual(await captcha.locator(".desk-module-note").allInnerTexts(), [say("modules.locked")]);
    assert.equal(await captcha.locator("input[type=checkbox]").isDisabled(), true);
    await isTold(owner, 400, "that one is set on the server, so change it there.", "PUT", "/api/admin/settings", { key: "captcha", value: false });
    await isTold(owner, 400, "that setting doesn't exist.", "PUT", "/api/admin/settings", { key: "nothing_like_it", value: 1 });
    await isTold(owner, 400, "or reset: true", "PUT", "/api/admin/settings", { key: "min_username_length" });
    await owner.expectClean("looking for settings");
  });
});
