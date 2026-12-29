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

// What somebody without an account can see: every public page opens clean
// with its content, older posts load, and search finds things.
import assert from "node:assert/strict";
import { after, before } from "node:test";
import { BASE_URL, closeBrowser, Person } from "./browser.ts";
import { card, freshMember, postAs, replyAs, unique } from "./kit.ts";
import { callAs } from "./people.ts";
import { visiting } from "./visitor-kit.ts";

const PAGE = 20;
const word = unique("vista").replace("_", "");
const tag = { slug: word, label: `tag ${word}` };
let author = "";
let threadId = 0;
const posts: number[] = [];

before(async () => {
  const owner = await Person.open("visitor-setup-owner", "owner");
  const made = await callAs(owner, "POST", "/api/admin/tags", tag);
  assert.equal(made.status, 201, `setup tag: ${JSON.stringify(made)}`);
  const tagId = (made.data as { tag: { id: number } }).tag.id;
  await owner.close();
  const { person, username } = await freshMember("vis");
  author = username;
  // One more than a page, so the oldest is only behind "load older posts".
  for (let n = 0; n <= PAGE; n += 1) {
    const id = await postAs(person, `${word} number ${n} of the pile`);
    posts.push(id);
    const tagged = await callAs(person, "PUT", `/api/posts/${id}/tags`, { tagIds: [tagId] });
    assert.equal(tagged.status, 200, `setup tagging: ${JSON.stringify(tagged)}`);
  }
  threadId = posts[PAGE] as number;
  await replyAs(person, threadId, `${word} first answer`);
  await replyAs(person, threadId, `${word} second answer`);
  await replyAs(person, threadId, "something else entirely");
  await person.close();
});
after(closeBrowser);

visiting("home, older posts, boards and a profile", async (person) => {
  const { page } = person;
  const oldest = posts[0] as number;
  await person.goto("/");
  await page.locator(".panel", { hasText: "come join the conversation!" }).locator('a[href="/signin"]').waitFor();
  await page.locator("article.post-card").first().waitFor();
  await person.expectClean("home");

  // Other specs post meanwhile, so the pile sits a few pages down at most.
  const older = page.locator('button[data-action="load-more"]');
  let clicks = 0;
  while (!(await card(person, oldest).count())) {
    assert.ok(clicks < 12, "the oldest post of the pile never came up");
    const shown = await page.locator("article.post-card").count();
    await older.click();
    clicks += 1;
    await page.locator("article.post-card").nth(shown).waitFor();
    await person.expectClean(`older posts, page ${clicks + 1}`);
  }
  assert.ok(clicks > 0, "older posts were behind the button");
  for (const id of posts) {
    assert.equal(await page.locator(`article.post-card[data-post-id="${id}"]`).count(), 1, `post ${id} is in the feed exactly once`);
  }

  await person.goto("/c/general");
  await page.locator("article.post-card").first().waitFor();
  await person.expectClean("a board");

  await person.goto(`/users/${author}`);
  await page.locator("h1", { hasText: author }).first().waitFor();
  await page.locator(".profile-post-counts", { hasText: `${PAGE + 1} posts · 3 replies` }).waitFor();
  const latest = page.locator(".recent-thread-link").first();
  await latest.waitFor();
  assert.equal(await latest.innerText(), `${word} number ${PAGE} of the pile`, "the member's newest post comes first");
  await latest.click();
  await page.waitForURL(new RegExp(`/posts/${threadId}$`));
  await card(person, threadId).waitFor();
  await person.settle();
  await person.expectClean("a profile and its newest post");
});

visiting("a post with replies, filtering them, and its share menu", async (person) => {
  const { page } = person;
  await person.goto(`/posts/${threadId}`);
  await card(person, threadId).getByText(`${word} number ${PAGE} of the pile`).waitFor();
  await page.getByText(`${word} first answer`).waitFor();
  await page.getByText("something else entirely").waitFor();
  await person.expectClean("a post with replies");

  await page.getByRole("searchbox", { name: "filter replies" }).fill(word);
  await page.getByText("2 of 3 replies match").waitFor();
  await page.getByText("something else entirely").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "clear", exact: true }).click();
  await page.getByText("something else entirely").waitFor();
  await person.expectClean("filtering replies");

  await person.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE_URL });
  await card(person, threadId).locator(".share-button").click();
  await page.locator(".share-copy").first().click();
  const copied = await page.evaluate<string>("navigator.clipboard.readText()");
  assert.ok(copied.startsWith(`${BASE_URL}/posts/${threadId}`), `the copied link: ${copied}`);
  await person.expectClean("copying a post's link");
});

visiting("tags, the rules and the legal pages", async (person) => {
  const { page } = person;
  await person.goto("/tags");
  await page.locator(`main a[href="/tag/${tag.slug}"]`).click();
  await page.locator("h2", { hasText: `posts tagged ${tag.label}` }).waitFor();
  const threads = page.locator(".tag-thread");
  await threads.nth(PAGE - 1).waitFor();
  assert.equal(await threads.count(), PAGE, "one page of tagged posts");
  await page.locator('button[data-action="load-more-tag"]').click();
  await threads.nth(PAGE).waitFor();
  assert.equal(await threads.count(), PAGE + 1, "every tagged post once");
  await person.expectClean("a tag's posts");

  for (const [path, heading, least] of [
    ["/rules", "forum rules", 40], ["/terms", "terms of service", 2000], ["/privacy", "privacy policy", 2000],
    ["/copyright", "copyright and DMCA", 500], ["/take-it-down", "take it down", 500],
  ] as const) {
    await person.goto(path);
    await page.locator("main h1, main h2", { hasText: heading }).first().waitFor();
    const words = (await page.locator("main").innerText()).length;
    assert.ok(words > least, `${path} shows its text (${words} letters)`);
    await person.expectClean(path);
  }
});

visiting("the leaderboard counts posts and replies", async (person) => {
  const { page } = person;
  await person.goto("/leaderboard");
  const row = page.locator(".leaderboard-row", { has: page.locator(`a[href="/users/${author}"]`) });
  await row.waitFor();
  assert.deepEqual(await row.locator(".leaderboard-count").allInnerTexts(), [String(PAGE + 1), "3", "0"], "posts, replies, reactions");
  await person.expectClean("the leaderboard");
  await page.locator("main h2", { hasText: "leaderboard" }).waitFor();
});

visiting("the header search finds posts, replies and people", async (person) => {
  const { page } = person;
  await person.goto("/tags");
  await page.fill("#search-query", `${word} first`);
  await page.press("#search-query", "Enter");
  await page.waitForURL(/\/\?q=/);
  await page.locator(".reply-search-card, article.post-card", { hasText: `${word} first answer` }).first().waitFor();
  await person.expectClean("searching for a reply");
  await page.fill("#search-query", author);
  await page.press("#search-query", "Enter");
  await page.locator(`.result-list a[href="/users/${author}"]`).first().waitFor();
  await person.expectClean("searching for a member");
  await page.fill("#search-query", unique("nobodywrotethis"));
  await page.press("#search-query", "Enter");
  await page.getByText("it's pretty empty here....").first().waitFor();
  await person.expectClean("a search with no matches");
});

visiting("the look and the language stick after a reload", async (person) => {
  const { page } = person;
  await person.goto("/tags");
  const look = () => page.locator("html").getAttribute("data-theme");
  const first = await look();
  await page.locator("#theme-toggle").click();
  const second = await look();
  assert.notEqual(second, first, "the look changed");
  await page.reload();
  await person.settle();
  assert.equal(await look(), second, "the look after a reload");
  const signInText = await page.locator('#account-actions a[href="/signin"]').innerText();
  await page.locator(".language-picker select[name=language]").first().selectOption("fr");
  await page.locator('html[lang^="fr"]').waitFor({ state: "attached" });
  await person.settle();
  assert.notEqual(await page.locator('#account-actions a[href="/signin"]').innerText(), signInText, "the header is in French");
  await page.reload();
  await person.settle();
  assert.match(await page.locator("html").getAttribute("lang") ?? "", /^fr/, "the language after a reload");
  await person.expectClean("changing the look and the language");
});
