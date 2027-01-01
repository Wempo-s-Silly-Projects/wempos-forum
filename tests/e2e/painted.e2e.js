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

// The first posts are in the page before any script has run, and the app takes
// over from them without a gap, a second copy or a second question.
/* global MutationObserver, document, window */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { waitForFocus } from "./kit.js";
import { BASE_URL, PASSWORD, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

// Playwright's own name, HeadlessChrome, counts as a robot here, and robots get a bare page.
const PHONE = {
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
  userAgent: "Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36",
};
const TITLE = "painted before scripts";

let author;
let post;

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
  author = await visitor(PHONE);
  await signUp(author, "e2epaint");
  post = await author.expectStatus(201, "POST", "/api/posts", { body: `# ${TITLE}\n\nhello **there** ||the ending||`, board: "general" });
  await author.expectStatus(201, "POST", `/api/posts/${post.id}/replies`, { body: "first painted reply" });
  // Guests may get a copy of a list that is a minute old, and the spec before
  // this one can have looked at the empty front page. A removed post ends the copies.
  const extra = await author.expectStatus(201, "POST", "/api/posts", { body: "gone again in a moment", board: "general" });
  await author.expectStatus(200, "DELETE", `/api/posts/${extra.id}`);
});
after(closeBrowser);

// A page where the app never starts: what's there is what the server sent.
async function paintedPage(path, cookies = []) {
  const guest = await visitor(PHONE);
  guest.page.setDefaultTimeout(8_000);
  await guest.page.context().addCookies(cookies);
  await guest.page.route("**/js/**", (route) => route.abort());
  await guest.page.goto(BASE_URL + path);
  return guest;
}

test("without the app, a post, its board and the sign-in form can be read", async () => {
  for (const path of ["/", "/c/general", `/posts/${post.id}`]) {
    const { page, close } = await paintedPage(path);
    const text = await page.locator("#main-content .first-screen").innerText();
    assert.match(text, /painted before scripts/, path);
    assert.doesNotMatch(text, /the ending/, path);
    if (path.startsWith("/posts/")) assert.match(text, /first painted reply/);
    await close();
  }
  const { page, close } = await paintedPage("/signin");
  await page.locator("#main-content .first-screen input[type=password]").first().waitFor();
  await close();
});

test("a member's own page is painted too", async () => {
  const { page, close } = await paintedPage("/mine", await author.page.context().cookies());
  assert.match(await page.locator("#main-content .first-screen").innerText(), /painted before scripts/);
  await close();
});

test("the app takes over in one step: never empty, never double, nothing asked twice", async () => {
  for (const path of ["/", "/c/general", `/posts/${post.id}`]) {
    const { page, close } = await visitor(PHONE);
    const asked = [];
    const troubles = [];
    page.on("request", (request) => asked.push(new URL(request.url()).pathname));
    page.on("pageerror", (error) => troubles.push(error.message));
    await page.addInitScript((title) => {
      window.counts = [];
      const count = () => {
        const main = document.querySelector("#main-content");
        if (main) window.counts.push([...main.querySelectorAll("h1, h2, h3, h4")].filter((node) => node.textContent.trim() === title).length);
      };
      new MutationObserver(count).observe(document, { childList: true, subtree: true });
    }, TITLE);
    await page.goto(BASE_URL + path);
    await page.locator(`#main-content article[data-post-id="${post.id}"]`).first().waitFor();
    assert.equal(await page.locator(".first-screen").count(), 0, path);
    const counts = await page.evaluate(() => window.counts);
    const seen = counts.slice(counts.findIndex((count) => count > 0));
    assert.ok(seen.length > 0, path);
    assert.deepEqual([...new Set(seen)], [1], `${path}: ${seen.join(" ")}`);
    // A live connection that came late, or a hub that just started, looks once for replies it may have missed.
    const catchUp = asked.indexOf(`/api${path}/replies`);
    const again = asked.filter((address, at) => at !== catchUp && /^\/api\/(posts|session|categories)/.test(address));
    assert.deepEqual(again, [], path);
    assert.deepEqual(troubles, []);
    await close();
  }
});

// [address, what the page asks for first, whether it needs the member]
const SMALL_PAGES = [
  ["/?q=painted", "/api/search"], ["/users/e2epaint", "/api/users/e2epaint"], ["/users/e2epaint", "/api/users/e2epaint", true], ["/?settings=fun", null, true],
  ["/?settings", null], ["/notifications", "/api/me/notifications", true], ["/bookmarks", "/api/me/bookmarks", true], ["/leaderboard", "/api/leaderboard"], ["/tags", "/api/tags"],
  ["/rules", "/api/rules"], ["/terms", "/api/legal/terms"], ["/take-it-down", "/api/legal/take-it-down"], ["/join?ref=e2epaint", null], ["/.well-known/mcp-setup", null],
];

test("the smaller pages say the same before and after the app is up, and ask nothing twice", async () => {
  const member = await author.page.context().cookies();
  const titles = (root) => root.locator("h1:visible, h2:visible, h3:visible").allInnerTexts();
  for (const [path, first, isMember] of SMALL_PAGES) {
    const cookies = isMember ? member : [];
    const bare = await paintedPage(path, cookies);
    const painted = await titles(bare.page.locator("#main-content .first-screen"));
    await bare.close();
    assert.ok(painted.length > 0, path);
    const { page, close } = await visitor(PHONE);
    await page.context().addCookies(cookies);
    const asked = [];
    page.on("request", (request) => asked.push(new URL(request.url()).pathname));
    await page.goto(BASE_URL + path);
    await page.locator(".first-screen").waitFor({ state: "detached" });
    await page.locator("#main-content").locator("h1, h2").first().waitFor();
    // A guest's way in (js/members/index.js) comes a moment after the rest.
    const deadline = performance.now() + 5000;
    let drawn;
    do drawn = await titles(page.locator("#main-content"));
    while (!isDeepStrictEqual(drawn.slice(0, painted.length), painted) && performance.now() < deadline);
    assert.deepEqual(drawn.slice(0, painted.length), painted, path);
    assert.ok(!asked.includes(first), `${path} asked for ${first} again`);
    await close();
  }
});

test("saved posts, a profile, the leaderboard and an invite: painted once, then the app's own", async () => {
  await author.expectStatus(200, "PUT", `/api/posts/${post.id}/bookmark`);
  const signedIn = await author.page.context().cookies();
  const pages = [
    ["/bookmarks", signedIn, ".post-card", /painted before scripts/, "/api/me/bookmarks"],
    ["/users/e2epaint", [], ".profile-name", /e2epaint/, "/api/users/e2epaint"],
    ["/leaderboard", [], ".leaderboard-table", /e2epaint/, "/api/leaderboard"],
    ["/join?ref=e2epaint", [], ".join-panel", /\S/, null],
  ];
  for (const [path, cookies, part, words, read] of pages) {
    const painted = await paintedPage(path, cookies);
    assert.match(await painted.page.locator(`#main-content .first-screen ${part}`).first().innerText(), words, path);
    await painted.close();
    const { page, close } = await visitor(PHONE);
    await page.context().addCookies(cookies);
    const asked = [];
    page.on("request", (request) => asked.push(new URL(request.url()).pathname));
    await page.goto(BASE_URL + path);
    await page.locator(".first-screen").waitFor({ state: "detached" });
    await page.locator(`#main-content ${part}`).first().waitFor();
    assert.equal(await page.locator(`#main-content ${part}`).count(), 1, path);
    assert.ok(!asked.includes(read), `${path} asked for ${read} again`);
    await close();
  }
});

test("a name typed before the app was ready is still there after", async () => {
  const { page, close } = await visitor(PHONE);
  let letGo;
  const held = new Promise((done) => { letGo = done; });
  await page.route("**/js/core/**", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(BASE_URL + "/signin", { waitUntil: "commit" });
  const field = page.locator(".first-screen input[autocomplete*=username]").first();
  await field.fill("e2epaint");
  letGo();
  await page.locator(".first-screen").waitFor({ state: "detached" });
  const own = page.locator("#main-content input[autocomplete*=username]").first();
  assert.equal(await own.inputValue(), "e2epaint");
  await waitForFocus(own);
  await page.locator("#main-content input[type=password]").first().fill(PASSWORD);
  await page.locator("#main-content button[type=submit]").first().click();
  await page.waitForURL((url) => url.pathname !== "/signin");
  await close();
});
