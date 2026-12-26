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

// The optional public pages, switched on: the member list, the post filter,
// top posts, the points board, the about page, full-text search with the
// owner's rebuild, and the welcome banner.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { card, freshMember, postAs, replyAs, unique } from "./kit.ts";
import { callAs } from "./people.ts";
import { exactly, onForumDatabase, visiting } from "./visitor-kit.ts";

const word = unique("lantern").replace("_", "");
const FULL_PAGE = 21;
const DIRECTORY_PAGE = 50;
let author = "";
let threadId = 0;

before(async () => {
  const { person, username } = await freshMember("xvis");
  author = username;
  threadId = await postAs(person, `${word} glows by the river`);
  await replyAs(person, threadId, `${word} an answer`);
  await postAs(person, `${word} nobody answered this one`);
  await person.close();
  const fan = await Person.open("visitor-fan", "member_b");
  const liked = await callAs(fan, "PUT", `/api/posts/${threadId}/reaction`, { value: "like" });
  assert.equal(liked.status, 200, `setup like: ${JSON.stringify(liked)}`);
  await fan.close();
});
after(closeBrowser);

visiting("the member list: search, sort and time range", async (person) => {
  const { page } = person;
  await person.goto("/users");
  const names = page.locator(".user-directory-name");
  await names.first().waitFor();
  const form = page.locator('form[data-form="user-directory-search"]');
  await form.locator('input[name="name"]').fill(author.slice(0, -1));
  await form.locator("button[type=submit]").click();
  await page.waitForURL(/name=/);
  const row = page.locator(".user-directory-table tbody tr");
  await exactly(row, 1, "only the member searched for");
  assert.equal(await names.innerText(), author);
  assert.deepEqual(await row.locator(".user-directory-count").evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-sort"))), ["1", "0", "2", "1"], "likes received, likes given, posts, replies");
  await person.expectClean("searching the member list");
  await page.locator(".user-directory-period", { hasText: "past week" }).click();
  await page.locator('.user-directory-period[aria-current="true"]', { hasText: "past week" }).waitFor();
  assert.equal(await names.innerText(), author, "the search is kept in another time range");
  await person.expectClean("another time range");

  await person.goto("/users");
  await page.locator(".user-directory-sort", { hasText: "posts" }).click();
  await page.locator('th[aria-sort="descending"]', { hasText: "posts" }).waitFor();
  await person.settle();
  const counts = await page.locator(".user-directory-table tbody tr td:nth-child(4)").evaluateAll((cells) => cells.map((cell) => Number(cell.getAttribute("data-sort"))));
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a), "most posts first");
  await form.locator('input[name="name"]').fill(unique("nope").slice(0, 20));
  await form.locator("button[type=submit]").click();
  await page.getByText("no members match that.").waitFor();
  await person.expectClean("sorting the list, and a search with no matches");
});

visiting("the member list goes on to a next page and back", async (person) => {
  const crowd = unique("cr").slice(0, 12);
  // Setup: more members than one page holds, copied from the author's row.
  onForumDatabase((db) => {
    const add = db.prepare("INSERT INTO users (username, username_key, password_salt, password_hash, created_at) SELECT ?, ?, password_salt, password_hash, created_at FROM users WHERE username = ?");
    for (let n = 10; n < 10 + DIRECTORY_PAGE + 1; n += 1) add.run(`${crowd}${n}`, `${crowd}${n}`.toLowerCase(), author);
  });
  const { page } = person;
  await person.goto(`/users?name=${crowd}`);
  const names = page.locator(".user-directory-name");
  await names.nth(DIRECTORY_PAGE - 1).waitFor();
  const first = await names.allInnerTexts();
  assert.equal(first.length, DIRECTORY_PAGE, "one page of members");
  await page.locator(".user-directory-next").click();
  await page.locator(".user-directory-prev").waitFor();
  const rest = await names.allInnerTexts();
  assert.equal(new Set([...first, ...rest]).size, DIRECTORY_PAGE + 1, "every member once over the two pages");
  assert.equal(await page.locator(".user-directory-next").count(), 0, "no page after the last");
  await page.locator(".user-directory-prev").click();
  await names.nth(DIRECTORY_PAGE - 1).waitFor();
  await person.settle();
  await person.expectClean("paging the member list");
});

visiting("the post filter finds what was asked and says what it skipped", async (person) => {
  const { page } = person;
  await person.goto("/filter");
  const form = page.locator('form[data-form="list-filter"]');
  const rows = page.locator(".user-summary-item");
  const ask = async (query: string): Promise<void> => {
    await form.locator('input[name="q"]').fill(query);
    await form.locator("button[type=submit]").click();
    await page.waitForURL((url) => url.searchParams.get("q") === query);
    await person.settle();
  };
  await ask(`by:${author}`);
  await exactly(rows, 2, "both posts by the author");
  await ask(`by:${author} replies:none wibble:wobble`);
  await page.getByText("skipped: wibble:wobble").waitFor();
  assert.equal(await rows.count(), 1, "only the post nobody answered");
  await rows.getByText(`${word} nobody answered this one`).waitFor();
  await ask(`by:${author} replies:some`);
  await rows.getByText(`${word} glows by the river`).waitFor();
  assert.equal(await rows.count(), 1, "only the answered post");
  await rows.locator("a").click();
  await card(person, threadId).waitFor();
  await person.settle();
  await person.expectClean("filtering posts");
});

visiting("top posts and the points board", async (person) => {
  const { page } = person;
  await person.goto("/top");
  const mine = page.locator(".user-summary-item", { hasText: `${word} glows by the river` });
  await mine.getByText(`${author} · 1 · likes received 1`).waitFor();
  assert.equal(await page.locator(".user-summary-item", { hasText: `${word} nobody answered` }).count(), 0, "a post without likes isn't a top post");
  await page.locator("a.leaderboard-period").first().click();
  await mine.waitFor();
  await person.settle();
  await person.expectClean("top posts");

  await person.goto("/leaderboard");
  await page.locator("main h2", { hasText: "leaderboard" }).waitFor();
  await page.locator(".leaderboard-points", { hasText: "each post is worth" }).waitFor();
  const month = page.locator("button.leaderboard-period", { hasText: "last 30 days" });
  const read = page.waitForResponse((r) => /leaderboard/.test(r.url()));
  await month.click();
  assert.equal((await read).status(), 200);
  await page.locator('button.leaderboard-period[aria-pressed="true"]', { hasText: "last 30 days" }).waitFor();
  await page.locator(".leaderboard-row").first().waitFor();
  await page.locator('main a[href="/users"]', { hasText: "see all members" }).click();
  await page.locator(".user-directory-table").waitFor();
  await person.settle();
  await person.expectClean("the points board");
});

visiting("the about page names the staff and counts the posts", async (person) => {
  const { page } = person;
  await person.goto("/about");
  await page.locator(".about-staff", { hasText: "wempo_owner" }).waitFor();
  assert.match(await page.locator(".about-staff").innerText(), /admin_c/);
  assert.match(await page.locator(".about-stats").innerText(), /[1-9]\d* posts \([1-9]\d* this week\)\s+[1-9]\d* replies .*\s+[1-9]\d* members/s);
  await person.expectClean("the about page");
});

visiting("the welcome banner goes away for good once dismissed", async (person) => {
  const { page } = person;
  await person.goto("/");
  await page.locator(".welcome-banner-text", { hasText: "have a look around" }).waitFor();
  await page.locator(".welcome-banner-dismiss").click();
  await page.locator(".welcome-banner").waitFor({ state: "detached" });
  await page.reload();
  await page.locator("article.post-card").first().waitFor();
  await person.settle();
  assert.equal(await page.locator(".welcome-banner").count(), 0, "still gone after a reload");
  await person.expectClean("dismissing the welcome banner");
});

test("the owner rebuilds the search index and a visitor searches every word", async () => {
  const needle = unique("compass").replace("_", "");
  const { person: writer } = await freshMember("writer");
  // A full page of posts would push other checks' posts off the general board.
  for (let n = 0; n < FULL_PAGE; n += 1) await postAs(writer, `${needle} points north, try ${n}`, "help");
  await writer.close();
  const owner = await Person.open("owner-search", "owner");
  await owner.run("search-rebuild", async () => {
    await owner.goto("/search");
    const built = await owner.write("POST", /^\/api\/search\/backfill$/, () =>
      owner.page.getByRole("button", { name: "build the search index" }).click());
    assert.equal(built.status, 200, built.text);
    await owner.page.getByText("the search index is up to date!").waitFor();
    await owner.expectClean("rebuilding the search index");
  });
  const visitor = await Person.open("visitor-search");
  await visitor.run("full-search", async () => {
    const { page } = visitor;
    await visitor.goto("/tags");
    await page.fill("#search-query", `north ${needle}`);
    await page.press("#search-query", "Enter");
    await page.waitForURL(/\/search\?q=/);
    const results = page.locator(".full-search-result");
    await results.nth(FULL_PAGE - 2).waitFor();
    assert.equal(await results.count(), FULL_PAGE - 1, "one page of results");
    assert.match(await results.first().locator("mark.search-hit").first().innerText(), new RegExp(`north|${needle}`, "i"));
    assert.equal(await page.getByRole("button", { name: "build the search index" }).count(), 0, "a visitor can't rebuild");
    await page.getByRole("button", { name: "show more" }).click();
    await results.nth(FULL_PAGE - 1).waitFor();
    await visitor.expectClean("searching every word, and the next page");
    await page.locator("a.search-filter", { hasText: "newest" }).click();
    await page.locator('a.search-filter[aria-current="page"]', { hasText: "newest" }).waitFor();
    await results.first().getByText(`try ${FULL_PAGE - 1}`).waitFor();
    await page.fill("#full-search-query", `${needle} southwards`);
    await page.press("#full-search-query", "Enter");
    await page.getByText("no posts have all of those words.").waitFor();
    await visitor.settle();
    await visitor.expectClean("newest first, and a search with no matches");
    visitor.allow({ method: "POST", path: /^\/api\/search\/backfill$/, status: 401 });
    const refusedBuild = await callAs(visitor, "POST", "/api/search/backfill", { after: 0 });
    assert.equal(refusedBuild.status, 401, JSON.stringify(refusedBuild));
  });
});
