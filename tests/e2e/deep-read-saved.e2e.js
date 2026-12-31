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

// Saved posts and folders with more than one page in them, their order, their
// limits, and what's left when a saved post is hidden. And who you follow.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { asks, cardIds, idsOf, newMember, now, putPosts, saysNo } from "./deep-read-kit.js";
import { answering, card, eventually, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const FOLDERS = "/api/me/bookmark-folders";
const PAGE = 20;

test("saved posts and a folder: newest first, the next page goes on where the last one stopped", async () => {
  const { person: me, id: mine } = await newMember("collector");
  await me.run("deep-read-saved", async () => {
    const page = me.page;
    const posts = await putPosts(Array.from({ length: PAGE + 3 }, (_, index) => ({ by: mine, body: index === 1 ? "giraffe is here" : `saved as number ${index}` })));
    // The first five were saved last, all in one second; the rest at one second, too. Page one ends inside that second.
    const time = now() - 1000;
    const savedAt = (id) => time + (posts.indexOf(id) < 5 ? 500 : 0);
    const wanted = [...posts.slice(0, 5).reverse(), ...posts.slice(5).reverse()];
    await changeRows(...posts.map((id) => ["INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)", mine, id, savedAt(id)]));
    const { folder } = await asks(me, "POST", FOLDERS, { name: "Reading" }, 201);
    await changeRows(...posts.map((id) => ["INSERT INTO bookmark_folder_items (folder_id, post_id, added_at) VALUES (?, ?, ?)", folder.id, id, savedAt(id)]));

    const first = await asks(me, "GET", "/api/me/bookmarks");
    assert.deepEqual(idsOf(first.bookmarks), wanted.slice(0, PAGE), "the last saved first");
    const second = await asks(me, "GET", `/api/me/bookmarks?before=${first.nextBefore}`);
    assert.deepEqual(idsOf(second.bookmarks), wanted.slice(PAGE), "the rest, each once");
    assert.equal(second.nextBefore, null, "and that's all");
    const { posts: inFolder, nextBefore } = await asks(me, "GET", `${FOLDERS}/${folder.id}/items`);
    assert.deepEqual(idsOf(inFolder), wanted.slice(0, PAGE), "the last put in first");
    const rest = await asks(me, "GET", `${FOLDERS}/${folder.id}/items?before=${nextBefore}`);
    assert.deepEqual([idsOf(rest.posts), rest.nextBefore], [wanted.slice(PAGE), null], "the folder goes on, too");
    for (const path of ["/api/me/bookmarks", `${FOLDERS}/${folder.id}/items`]) await asks(me, "GET", `${path}?before=yesterday`, {}, 400);

    for (const [address, heading] of [["/bookmarks", say("feed.savedTitle")], [`/bookmarks?folder=${folder.id}`, "Reading"]]) {
      await me.goto(address);
      await page.getByRole("heading", { name: heading, exact: true }).waitFor();
      assert.deepEqual(await cardIds(me), wanted.slice(0, PAGE), `${address}: the first page`);
      const older = page.locator('[data-action="load-more-bookmarks"]');
      await older.click();
      await older.waitFor({ state: "detached" });
      assert.deepEqual(await cardIds(me), wanted, `${address}: everything, in order`);
    }
    // A picker or a remove button is on the ones that came later as well.
    await card(me, wanted.at(-1)).locator('[data-action="folder-remove-item"]').waitFor();
    await me.expectClean("both lists to the end");

    // Hidden by staff: it's gone from both lists until it's back.
    const lost = wanted[0];
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", lost]);
    for (const [path, field] of [["/api/me/bookmarks", "bookmarks"], [`${FOLDERS}/${folder.id}/items`, "posts"]]) {
      const shown = await asks(me, "GET", path);
      assert.equal(idsOf(shown[field]).includes(lost), false, `${path}: a hidden post isn't listed`);
      assert.equal(shown[field].length, PAGE, "the next one moves up");
    }

    // The search box over the saved ones finds words on the page.
    await me.goto("/bookmarks");
    await page.fill(".saved-search-input", "girafe");
    await eventually("only the matching one is left, a small typo is fine", async () => {
      const left = page.locator(".post-list > .post-card:not([hidden])");
      return await left.count() === 1 && /giraffe/.test(await left.textContent());
    });
    await page.fill(".saved-search-input", unique("zzz"));
    await page.locator(".saved-search-none", { hasText: say("feed.savedSearchNone") }).waitFor();
    await page.fill(".saved-search-input", "");
    await eventually("all of them are back", async () => await page.locator(".post-list > .post-card:not([hidden])").count() === PAGE);
    await me.expectClean("searching the saved ones");
  });
});

test("folders: twenty at most, no two with one name, only for saved posts and only yours", async () => {
  const { person: me, id: mine } = await newMember("folderer");
  const { person: other, id: theirs } = await newMember("nosy");
  await other.run("deep-read-folders-other", () => me.run("deep-read-folders", async () => {
    const make = (name, status = 201) => asks(me, "POST", FOLDERS, { name }, status);
    const { folder: recipes } = await make("  Recipes ");
    assert.equal(recipes.name, "Recipes", "spaces around a name go");
    await saysNo(me, "POST", FOLDERS, { name: "Recipes " }, 409, /^you already have a folder with that name\.$/);
    const { folder: art } = await make("art");
    await saysNo(me, "PATCH", `${FOLDERS}/${art.id}`, { name: "Recipes" }, 409, /already have a folder with that name/);
    await asks(me, "PATCH", `${FOLDERS}/${art.id}`, { name: "Art" });
    await make("x".repeat(40));
    for (const name of ["x".repeat(41), " ", "two\nlines", 7]) await saysNo(me, "POST", FOLDERS, { name }, 400, /1 to 40 characters/);

    // The page says it as well, and nothing was made.
    await me.goto("/bookmarks");
    me.allow({ method: "POST", path: new RegExp(`^${FOLDERS}$`), status: 409 });
    const again = await me.write("POST", new RegExp(`^${FOLDERS}$`), () =>
      answering(me, ["Recipes"], () => me.page.click('[data-action="folder-create"]')));
    assert.equal(again.status, 409);
    assert.match(await me.errorLine(), /you already have a folder with that name/);
    await me.goto("/bookmarks");
    assert.equal(await me.page.locator(".saved-folders a").count(), 4, "all saved, and three folders");

    for (let count = 4; count <= 20; count += 1) await make(`folder ${count}`);
    await saysNo(me, "POST", FOLDERS, { name: "one too many" }, 400, /^you can have up to 20 folders\.$/);
    const { folders } = await asks(me, "GET", FOLDERS);
    assert.equal(folders.length, 20);
    assert.deepEqual(folders.map(({ name }) => name).slice(0, 2), ["Art", "folder 10"], "by name, capitals don't count");
    assert.equal(folders.at(-1).name, "x".repeat(40));

    const [saved, unsaved] = await putPosts([{ by: theirs, body: `${unique("keep")} this one` }, { by: theirs, body: `${unique("skip")} that one` }]);
    await asks(me, "PUT", `/api/posts/${saved}/bookmark`);
    await asks(me, "PUT", `${FOLDERS}/${recipes.id}/items/${unsaved}`, {}, 404);
    await asks(me, "PUT", `${FOLDERS}/${recipes.id}/items/${saved}`);
    await asks(me, "PUT", `${FOLDERS}/${recipes.id}/items/${saved}`);
    const items = async () => idsOf((await asks(me, "GET", `${FOLDERS}/${recipes.id}/items`)).posts);
    assert.deepEqual(await items(), [saved], "put in twice, listed once");

    // Somebody else's folder is a folder that isn't there.
    const theirPath = `${FOLDERS}/${recipes.id}`;
    await asks(other, "PUT", `/api/posts/${saved}/bookmark`);
    await asks(other, "GET", `${theirPath}/items`, {}, 404);
    await asks(other, "PATCH", theirPath, { name: "taken over" }, 404);
    await asks(other, "PUT", `${theirPath}/items/${saved}`, {}, 404);
    await asks(other, "DELETE", `${theirPath}/items/${saved}`, {}, 404);
    await asks(other, "DELETE", theirPath, {}, 404);
    assert.deepEqual((await asks(other, "GET", FOLDERS)).folders, [], "and none of it is on their list");
    assert.deepEqual(await items(), [saved], "nothing changed");

    // Not saved any more: out of the folder. Saved again: a folder keeps its things.
    await asks(me, "DELETE", `/api/posts/${saved}/bookmark`);
    assert.deepEqual(await items(), []);
    assert.equal(typeof mine, "number");
    await me.expectClean("the limits of folders");
    await other.expectClean("somebody else's folders");
  }));
});

test("the list of who you follow: the latest first, not yourself, not twice, and never without signing in", async () => {
  const { person: me, username } = await newMember("follower");
  const names = [];
  for (const prefix of ["followed_a", "followed_b", "followed_c"]) {
    const { person, username: name, id } = await newMember(prefix);
    await person.close();
    names.push({ name, id });
  }
  await me.run("deep-read-follows", async () => {
    await saysNo(me, "POST", `/api/users/${username}/follow`, {}, 400, /^you can't follow yourself, silly\.$/);
    await saysNo(me, "POST", `/api/users/${unique("ghost")}/follow`, {}, 404, /couldn't find that member/);
    for (const { name } of names) await asks(me, "POST", `/api/users/${name}/follow`);
    const [first, second, third] = names;
    const when = (id, at) => ["UPDATE user_follows SET created_at = ? WHERE followee_id = ?", at, id];
    await changeRows(when(first.id, now() - 50), when(second.id, now() - 10), when(third.id, now() - 90));
    await asks(me, "POST", `/api/users/${third.name}/follow`);
    const list = async () => (await asks(me, "GET", "/api/me/following")).following.map((row) => row.username);
    assert.deepEqual(await list(), [second.name, first.name, third.name], "following again changes nothing");
    await asks(me, "DELETE", `/api/users/${first.name}/follow`);
    assert.deepEqual(await list(), [second.name, third.name]);
    assert.equal((await asks(me, "GET", `/api/users/${first.name}/follow`)).following, false);
    assert.equal((await asks(me, "GET", `/api/users/${third.name}/follow`)).following, true);
    await me.expectClean("following and unfollowing");
  });
});
