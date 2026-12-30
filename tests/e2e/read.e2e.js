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

// Reading: the feeds, a post with its replies, search, lists and text pages,
// clicked through like a member would.
/* global document, innerHeight, innerWidth */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { totpAt } from "../../api/core/totp.js";
import { BROWSER, BASE_URL, PASSWORD, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const PHONE = { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" };
const EXTRAS = [
  "discourse-reactions", "discourse-solved", "discourse-post-voting", "discourse-policy", "page-publishing", "wiki-posts", "bookmark-reminders",
  "suggested-topics", "welcome", "search", "about", "user-directory", "list-filter", "top-lists", "discourse-gamification", "topic-timers", "discourse-assign",
];
const PAGES = [
  "/", "/?view=new", "/c/general", "/suggestions", "/mine", "/bookmarks", "/?q=game", "/search?q=game", "/users", "/filter?q=by:e2eread", "/top", "/leaderboard",
  "/tags", "/rules", "/about", "/terms", "/privacy", "/copyright", "/take-it-down", "/.well-known/mcp-setup",
];

let author;
let friend;
let post;
const replies = [];
const troubles = [];

const card = (page, id) => page.locator(`article[data-post-id="${id}"]`).first();
// WebKit's words for a request of ours that ended because the page was left. The code catches it; the browser reports it anyway.
const isCutOff = ({ message }) => BROWSER === "webkit" && message.includes(new URL(BASE_URL).host) && message.endsWith("due to access control checks.");
const follow = (page) => {
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => { if (!isCutOff(error)) troubles.push(error.message); });
};
/** Opens a page and waits until it's drawn. */
async function open({ page }, path) {
  await page.goto(BASE_URL + path);
  // What the server already put in the page doesn't count: a heading, and on a post its text.
  const drawn = path.startsWith("/posts/") ? "article[data-post-id]" : "#main-content > :is(h1, h2, section, nav, article):not([data-i18n])";
  await page.locator(drawn).first().waitFor();
}
async function member(username, options) {
  const made = await visitor(options);
  follow(made.page);
  await signUp(made, username);
  return made;
}
const write = (who, body, more) => who.expectStatus(201, "POST", "/api/posts", { body, board: "general", ...more });
const reply = (who, to, body) => who.expectStatus(201, "POST", `/api/posts/${to}/replies`, { body });

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
  author = await member("e2eread", PHONE);
  friend = await member("e2ereadpal");
  post = await write(author, "Which game should we play tonight?\n\nThe killer is ||the butler||.");
  for (let index = 1; index <= 9; index += 1) replies.push(await reply(index % 3 ? friend : author, post.id, `Reply ${index} about ${index % 2 ? "chess" : "tag"}`));
});
after(async () => {
  await Promise.all([author, friend].map((who) => who?.close()));
  await closeBrowser();
});

test("every page draws for a member on a phone and for a guest, and nothing sticks out", async () => {
  const guest = await visitor();
  follow(guest.page);
  await Promise.all([author, guest].map(async (who) => {
    for (const path of [...PAGES.filter((page) => !["/search?q=game", "/about", "/users", "/filter?q=by:e2eread", "/top"].includes(page)), `/posts/${post.id}`]) {
      await open(who, path);
      assert.ok(await who.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} is too wide`);
    }
  }));
  await guest.close();
  assert.deepEqual(troubles, []);
});

test("home shows the newest replies and Like works from the keyboard", async () => {
  const { page } = friend;
  await open(friend, "/");
  assert.equal(await card(page, post.id).locator(".preview-reply").count(), 3);
  const like = () => card(page, post.id).locator("[data-value='like']");
  await like().focus();
  await page.keyboard.press("Enter");
  await card(page, post.id).locator("[data-value='like'][aria-pressed='true']").waitFor();
  assert.match(await like().textContent(), /1/);
  await like().click();
  await card(page, post.id).locator("[data-value='like'][aria-pressed='false']").waitFor();
});

test("the ... menu: arrows move, Escape gives the keyboard back, and saving lands on the saved page", async () => {
  const { page } = friend;
  await open(friend, "/c/general");
  const toggle = card(page, post.id).locator(".post-more-toggle");
  await toggle.focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("role")?.startsWith("menuitem")), true);
  await page.keyboard.press("End");
  await page.keyboard.press("Escape");
  assert.equal(await toggle.evaluate((node) => node === document.activeElement), true);
  await toggle.click();
  await card(page, post.id).locator(".bookmark-toggle").click();
  await card(page, post.id).locator(".bookmark-toggle[aria-checked='true']").waitFor({ state: "attached" });
  await open(friend, "/bookmarks");
  await card(page, post.id).waitFor();
});

test("a post: the filter, the list of replies, and a linked reply", async () => {
  const { page } = friend;
  await open(friend, `/posts/${post.id}#reply-${replies[4].id}`);
  await page.locator(`#reply-${replies[4].id}.reply-target`).waitFor();
  await page.waitForFunction((id) => {
    const { top, bottom } = document.getElementById(id).getBoundingClientRect();
    return top > -1 && bottom < innerHeight + 1; // browsers land on parts of a pixel
  }, `reply-${replies[4].id}`);
  await page.locator(".reply-filter-input").fill("chess");
  assert.equal(await page.locator(".replies-list > article:visible").count(), 5);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".replies-list > article:visible").count(), 9);
  await page.locator(".thread-outline-toggle").click();
  await page.locator(".thread-outline-entry").nth(1).click();
  assert.equal(await page.evaluate(() => document.activeElement.dataset.postId), String(replies[1].id));
  await page.keyboard.press("j");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.postId), String(replies[2].id));
  await page.keyboard.press("k");
  assert.equal(await page.evaluate(() => document.activeElement.dataset.postId), String(replies[1].id));
});

test("a new reply shows up by itself, and what you're writing stays", async () => {
  const { page } = author;
  await open(author, `/posts/${post.id}`);
  const box = page.locator(`#reply-${post.id}-body`);
  await box.fill("still thinking");
  const fresh = await reply(friend, post.id, "Reply 10, hot off the press");
  await page.locator(`#reply-${fresh.id}`).waitFor();
  assert.equal(await box.inputValue(), "still thinking");
  assert.equal(await box.evaluate((node) => node === document.activeElement), true);
  // Replies to it open under it.
  await reply(author, fresh.id, "an answer to that");
  const open10 = page.locator(`#reply-${fresh.id} [data-action='expand-sub-replies']`);
  await open10.waitFor();
  await open10.click();
  await page.locator(".sub-replies article", { hasText: "an answer to that" }).waitFor();
  await open10.click();
  assert.equal(await page.locator(".sub-replies").isVisible(), false);
});

test("next time, the new ones say so", async () => {
  const { page } = author;
  await open(author, `/posts/${post.id}`);
  await reply(friend, post.id, "one more for later");
  await page.locator(".replies-list > article", { hasText: "one more for later" }).waitFor();
  await open(author, `/posts/${post.id}`);
  await page.locator(".post-new .new-chip").first().waitFor();
  await page.locator(".catch-up-jump").waitFor();
});

test("more on your own post: mute stays open with the keyboard on it, and history shows the first version", async () => {
  const { page } = author;
  await author.expectStatus(200, "PATCH", `/api/posts/${post.id}`, { body: "Which game should we play tomorrow?\n\nThe killer is ||the butler||." });
  await open(author, `/posts/${post.id}`);
  await page.locator(".post-edited-history").click();
  const old = await page.locator(".edit-history-body").textContent();
  assert.ok(old.includes("tonight") && !old.includes("butler"), old);
  await page.locator(".thread-more-toggle").click();
  await page.locator(".thread-mute-toggle").click();
  await page.locator(".thread-mute-toggle[aria-pressed='true']").waitFor();
  assert.equal(await page.locator(".thread-more-toggle").getAttribute("aria-expanded"), "true");
  await page.waitForFunction(() => document.activeElement.matches(".thread-mute-toggle"));
});

test("voting in a poll and taking it back", async () => {
  const asked = await write(author, "a poll for everyone");
  await author.expectStatus(201, "POST", `/api/posts/${asked.id}/poll`, { question: "tea or cocoa?", options: ["tea", "cocoa"] });
  const { page } = friend;
  await open(friend, `/posts/${asked.id}`);
  await page.locator(".poll-vote").nth(1).click();
  await page.locator(".poll-row-yours", { hasText: "cocoa" }).waitFor();
  await page.locator("[data-action='poll-unvote']").click();
  await page.locator(".poll-row-yours").waitFor({ state: "detached" });
});

test("search finds the post and the reply, marks the word and remembers it", async () => {
  const { page } = friend;
  await open(friend, "/");
  await page.locator("#search-query").fill("chess");
  await page.keyboard.press("Enter");
  await page.locator(".reply-search-card mark", { hasText: "chess" }).first().waitFor();
  assert.equal(new URL(page.url()).search, "?q=chess");
  await page.goBack();
  await page.locator(".personal-intro").waitFor();
  assert.ok(await page.evaluate(() => Object.keys(localStorage).some((key) => localStorage[key].includes("chess"))), "the search wasn't remembered");
});

// Telling the language needs a library from outside, which is blocked here, so this starts right after that.
test("a translation takes the place of the original, and both buttons work", async () => {
  const { page } = friend;
  const spanish = await write(author, "Hola a todos");
  await page.route("**/api/posts/*/translation?*", (route) => route.fulfill({ json: { translation: { body: "Hello everyone", from: "es", to: "en" } } }));
  await open(friend, `/posts/${spanish.id}`);
  await page.evaluate(async (body) => {
    const [{ translatable }, { renderText }] = await Promise.all([import("/js/read/translate.js"), import("/js/text/index.js")]);
    const shown = document.querySelector("article.post-card");
    translatable({ post: { id: shown.dataset.postId, body }, blocks: [shown.querySelector(".post-body")], from: "es", to: "en", render: renderText });
  }, "Hola a todos");
  const [original, translated] = [page.locator(".post-body", { hasText: "Hola" }), page.locator(".post-body", { hasText: "Hello" })];
  await translated.waitFor();
  assert.equal(await original.isVisible(), false);
  await page.locator(".post-translation-toggle").click();
  assert.deepEqual([await original.isVisible(), await translated.isVisible()], [true, false]);
  await page.locator(".post-translation-off").click();
  await page.locator(".post-translation-on").waitFor();
  assert.deepEqual([await original.isVisible(), await translated.count()], [true, 0]);
});

test("deleting asks first and doesn't leave you on a page that's gone", async () => {
  const { page } = author;
  const gone = await write(author, "a post that goes away again");
  await open(author, `/posts/${gone.id}`);
  await page.locator(".thread-more-toggle").click();
  await page.locator("[data-action='delete-post']").click();
  await page.locator("#confirm-delete").click();
  await page.waitForURL(`${BASE_URL}/`);
  assert.equal(await page.locator(`article[data-post-id="${gone.id}"]`).count(), 0);
});

test("asking for a picture to be taken down gives a number", async () => {
  const guest = await visitor();
  const { page } = guest;
  await open(guest, `/take-it-down?post=${post.id}`);
  assert.equal(await page.locator("[name='locations']").inputValue(), `${BASE_URL}/posts/${post.id}`);
  await page.locator("[name='actingFor'][value='self']").check();
  await page.locator(".take-it-down-form [name='goodFaith']").check();
  await page.locator("[name='signature']").fill("Test Person");
  await page.locator("[name='contact']").fill("test@example.com");
  await page.locator(".take-it-down-form button[type='submit']").click();
  await page.locator(".take-it-down-receipt").waitFor();
  await guest.close();
});

test("with every extra switched on: the pages, reactions, the answer and staff's own buttons", async () => {
  const owner = await visitor();
  const { page } = owner;
  follow(page);
  // A fresh sign-in, a fresh second step: staff tools want one.
  const signedIn = await owner.expectStatus(200, "POST", "/api/auth/login", { username: "e2eowner", password: PASSWORD });
  assert.ok(!signedIn.totpRequired);
  await owner.expectStatus(200, "POST", "/api/me/facts", { country: "CA", age: { birthYear: 1990, birthMonth: 5 } });
  const { secret } = await owner.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
  await owner.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await totpAt(secret, Math.floor(Date.now() / 1000)) });
  for (const id of EXTRAS) await owner.expectStatus(200, "PUT", "/api/admin/modules", { id, enabled: true });

  await Promise.all([owner, author].map(async (who) => {
    for (const path of PAGES) {
      await open(who, path);
      assert.ok(await who.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} is too wide`);
    }
  }));

  const question = await write(author, "How do I change my picture?", { board: "help" });
  const answer = await reply(friend, question.id, "In your settings!");
  await open(author, `/posts/${question.id}`);
  const first = author.page.locator(`#reply-${answer.id}`);
  await first.locator(".emoji-reaction").first().click();
  await first.locator(".emoji-reaction[aria-pressed='true']").waitFor();
  await first.locator(".solved-button").click();
  await author.page.locator(`#reply-${answer.id}.solved-answer .solved-answer-label`).waitFor();
  await author.page.locator(".post-header .solved-badge").first().waitFor();

  await open(owner, `/posts/${post.id}`);
  await page.locator(".thread-more-toggle").click();
  // Staff has no share button, so the link stays in "more".
  await page.locator(".thread-more-panel .copy-link").waitFor();
  await page.locator(".thread-staff-toggle").click();
  await page.locator(".slow-mode-form select").selectOption("60");
  await page.locator(".slow-mode-form button").click();
  await page.locator(".slow-mode-note").waitFor();
  await page.locator(".published-page-save").click();
  const published = page.locator(".published-page-link");
  await published.waitFor();
  await open(owner, await published.getAttribute("href"));
  assert.match(await page.locator("#main-content").textContent(), /tomorrow/);

  // Left while the staff tools still load: that post must not land on the next page.
  const quick = await visitor({ storageState: await page.context().storageState(), serviceWorkers: "block" });
  follow(quick.page);
  let letGo;
  const held = new Promise((resolve) => { letGo = resolve; });
  await quick.page.route("**/js/read/thread-staff.js*", async (route) => { await held; await route.continue(); });
  await open(quick, "/rules");
  const answered = quick.page.waitForResponse((response) => new URL(response.url()).pathname === `/api/posts/${post.id}`);
  const asked = quick.page.waitForRequest("**/js/read/thread-staff.js*");
  await quick.page.evaluate((path) => {
    document.querySelector("#main-content").append(Object.assign(document.createElement("a"), { href: path, id: "to-post", textContent: "post" }));
    document.querySelector("#to-post").click();
  }, `/posts/${post.id}`);
  await Promise.all([answered, asked]);
  await quick.page.goBack();
  await quick.page.locator("#main-content > :is(h1, h2, section, nav, article)").first().waitFor();
  const arrived = quick.page.waitForResponse("**/js/read/thread-staff.js*");
  letGo();
  await arrived;
  await quick.page.waitForTimeout(300);
  assert.equal(await quick.page.locator(`article[data-post-id="${post.id}"], form[data-form=reply]`).count(), 0);
  await quick.close();

  for (const id of EXTRAS) await owner.expectStatus(200, "PUT", "/api/admin/modules", { id, enabled: false });
  // The other specs sign in as the owner too, without a second step.
  await owner.expectStatus(200, "POST", "/api/me/totp/disable", { code: await totpAt(secret, Math.floor(Date.now() / 1000)) });
  await owner.close();
  assert.deepEqual(troubles, []);
});
