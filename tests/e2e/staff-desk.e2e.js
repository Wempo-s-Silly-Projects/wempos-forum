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

// The staff's desk in a real browser: every page opens for the owner without
// an error, and the buttons on it do what they say. All data is made up.
/* global document, innerWidth */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { totpAt } from "../../api/core/totp.js";
import { SECTIONS } from "../../public/js/desk/sections.js";
import { BASE_URL, PASSWORD, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const WAIT = { timeout: 10_000 };
const MODULES = [...new Set(SECTIONS.map(({ module }) => module).filter(Boolean)), "whispers", "dsa-reporting", "pin-options", "post-notices", "banner", "unlist"];
const PHONE = { width: 390, height: 800 };
const WIDE = { width: 1280, height: 900 };

const CHAT_ANSWERS = {
  // The chat is an app of its own, so its answers are made up here.
  "/api/admin/wempo-chat/reports": { reports: [{ id: 1, reporter: "soupfan", between: ["soupfan", null], reason: "cold soup", createdAt: "2026-12-20T10:00:00.000Z" }] },
};

let owner;
let member;
let post;
let switched = [];

// Staff need a second step at sign-in before the desk lets them in.
async function secondStep(asker) {
  const { secret } = await asker.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
  await asker.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await totpAt(secret, Math.floor(Date.now() / 1000)) });
}

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
  [owner, member] = [await visitor({ viewport: WIDE }), await visitor({ viewport: WIDE })];
  await owner.expectStatus(200, "POST", "/api/auth/login", { username: "e2eowner", password: PASSWORD });
  await secondStep(owner);
  await owner.expectStatus(200, "POST", "/api/me/facts", { country: "CA", age: { birthYear: 1980, birthMonth: 5 } });
  await signUp(member, "e2edesk");
  const other = await visitor();
  await signUp(other, "e2ehelper");
  post = await member.expectStatus(201, "POST", "/api/posts", { body: "a made-up post about soup" });
  await other.expectStatus(201, "POST", `/api/posts/${post.id}/reports`, { reason: "cold soup" });
  await other.expectStatus(201, "POST", `/api/users/${await idOf("e2edesk")}/reports`, { reason: "odd profile" });
  await other.close();
  const known = (await owner.get("/api/admin/settings")).settings.map(({ key }) => key);
  switched = MODULES.filter((id) => known.includes(id));
  for (const key of switched) await owner.expectStatus(200, "PUT", "/api/admin/settings", { key, value: true });
  await owner.page.context().route(/\/api\/admin\/wempo-chat\//, (route) => {
    const answer = CHAT_ANSWERS[new URL(route.request().url()).pathname];
    return route.fulfill({ status: answer ? 200 : 404, json: answer ?? { error: "not in this test" } });
  });
  owner.troubles = [];
  owner.page.on("pageerror", (error) => owner.troubles.push(error.message));
  owner.page.on("console", (message) => { if (/Content Security Policy|Refused to/.test(message.text())) owner.troubles.push(message.text()); });
  owner.page.on("dialog", (dialog) => dialog.accept(dialog.type() === "prompt" ? owner.answer : undefined));
});
after(async () => {
  // The next file gets the forum as it was.
  for (const key of switched) await owner.expectStatus(200, "PUT", "/api/admin/settings", { key, reset: true });
  await closeBrowser();
});

async function says(text) {
  const lines = owner.page.locator("#status-message, #error-message");
  await lines.filter({ hasText: text }).waitFor(WAIT).catch(async () => assert.fail(`waited for "${text}", got ${JSON.stringify(await lines.allInnerTexts())}`));
}
const idOf = async (name) => (await owner.get(`/api/admin/users/search?q=${name}`)).members.find(({ username }) => username === name).id;
const form = (name) => owner.page.locator(`form[data-form=${name}]`);
const action = (name) => owner.page.locator(`[data-action=${name}]`);

// Any page will do, once the forum's code has started on it.
async function startedOn(page) {
  await page.goto(`${BASE_URL}/nope`);
  await page.locator(".not-found-code").waitFor(WAIT);
}

// Other parts of the site draw these buttons; what they do is the desk's.
async function pressOnPost(name, data) {
  await owner.page.evaluate(([wanted, dataset]) => {
    const button = document.createElement("button");
    button.type = "button";
    Object.assign(button.dataset, { action: wanted, ...dataset });
    document.querySelector("main").append(button);
    button.click();
    button.remove();
  }, [name, data]);
}

async function openDesk(slug) {
  await owner.page.goto(`${BASE_URL}/admin${slug === "dashboard" ? "" : `/${slug}`}`);
  await owner.page.locator(".desk-content h1, main .error-copy").first().waitFor(WAIT);
  assert.deepEqual(await owner.page.locator("main .error-copy").allInnerTexts(), [], slug);
}

test("a guest and a member are told the desk is for staff", async () => {
  for (const asker of [await visitor(), member]) {
    await asker.page.goto(`${BASE_URL}/admin/bans`);
    await asker.page.locator("main h1", { hasText: "moderation desk" }).waitFor(WAIT);
    assert.equal(await asker.page.locator(".desk-shell").count(), 0);
  }
});

test("every page of the desk opens, wide and on a phone", async () => {
  for (const { slug } of SECTIONS) {
    await openDesk(slug);
    const { page } = owner;
    const link = page.locator(".desk-nav-link[aria-current=page]");
    assert.equal(await link.getAttribute("href"), slug === "dashboard" ? "/admin" : `/admin/${slug}`, slug);
    const words = await page.locator(".desk-content").innerText();
    assert.doesNotMatch(words, /\b(admin|desk|modules|staffTools|siteSettings|experiments)\.[a-z]\w+\.?\w*\b(?!\.com)|undefined|\bNaN\b|\[object/, slug);
    await page.setViewportSize(PHONE);
    const tooWide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(tooWide <= 0, `${slug} is ${tooWide}px too wide on a phone`);
    await page.setViewportSize(WIDE);
  }
  assert.deepEqual(owner.troubles, []);
});

test("old addresses land on their new page", async () => {
  const { page } = owner;
  await page.goto(`${BASE_URL}/admin/dm-reports`);
  await page.waitForURL(`${BASE_URL}/admin/reports?view=dms`, WAIT);
  await page.goto(`${BASE_URL}/admin/nope`);
  await page.locator(".desk-tiles").waitFor(WAIT);
});

test("a report: send it, claim it, look at the member, leave a note, settle it", async () => {
  const { page } = member;
  const mine = await owner.expectStatus(201, "POST", "/api/posts", { body: "the owner's post, about to be reported" });
  await startedOn(page);
  await page.evaluate((postId) => {
    const button = document.createElement("button");
    Object.assign(button.dataset, { action: "report", postId });
    document.querySelector("main").append(button);
    button.click();
  }, mine.id);
  const dialog = page.locator("#report-dialog");
  await dialog.waitFor(WAIT);
  assert.equal(await page.locator("#report-take-it-down").getAttribute("href"), `/take-it-down?post=${mine.id}`);
  assert.equal(await page.locator("#report-illegal-fields").isVisible(), false);
  await page.locator("#report-illegal-toggle").check();
  assert.equal(await page.locator("#report-illegal-fields").isVisible(), true);
  await page.locator("#report-illegal-toggle").uncheck();
  await page.locator("#report-reason").fill("too much soup");
  await dialog.locator("[type=submit]").click();
  await dialog.waitFor({ state: "hidden", ...WAIT });

  await member.expectStatus(201, "POST", "/api/posts", { body: "another post, so there's something to look at" });

  await openDesk("reports");
  const card = owner.page.locator(".report-card", { hasText: "cold soup" });
  await card.locator("[data-action=report-claim]").click();
  await card.locator("[data-action=report-release]").waitFor(WAIT);
  await card.locator("[data-action=member-peek]").click();
  await card.locator(".member-peek-item", { hasText: "made-up post about soup" }).waitFor(WAIT);
  await card.locator("[name=body]").fill("likes soup a lot");
  await card.locator("form[data-form=member-note-add] [type=submit]").click();
  await card.locator(".member-note-body", { hasText: "likes soup a lot" }).waitFor(WAIT);
  await card.locator("[data-action=member-note-delete]").click();
  await card.locator(".member-note").waitFor({ state: "detached", ...WAIT });
  await card.locator("form[data-action=dismiss] button").click();
  await card.waitFor({ state: "detached", ...WAIT });
});

test("bans: find a member, ban them, take the ban back", async () => {
  await openDesk("bans");
  const { page } = owner;
  await page.locator("#member-search-q").fill("e2edesk");
  await form("admin-member-search").locator("[type=submit]").click();
  await page.locator(".member-search-row", { hasText: "e2edesk" }).waitFor(WAIT);
  await openDesk("reports");
  const reported = page.locator(".report-queue-item", { hasText: "odd profile" });
  await reported.locator("form[data-form=admin-ban] [name=reason]").fill("burnt the soup");
  await reported.locator("form[data-form=admin-ban] [type=submit]").click();
  await says("banned");
  await page.locator(".report-queue-item [data-action=resolve-profile-report]").click();
  await reported.waitFor({ state: "detached", ...WAIT });
  await openDesk("bans");
  const banned = page.locator(".ban-card", { hasText: "e2edesk" });
  await banned.locator("[name=reason]").fill("it was the toast");
  await banned.locator("[type=submit]").click();
  await banned.waitFor({ state: "detached", ...WAIT });
  await member.expectStatus(200, "POST", "/api/auth/login", { username: "e2edesk", password: PASSWORD });
});

test("a post's staff buttons change the post", async () => {
  const { page } = owner;
  await startedOn(page);
  const press = async (name, message, answer = "", data = {}) => {
    owner.answer = answer;
    await pressOnPost(name, { postId: String(post.id), ...data });
    await says(message);
  };
  await press("thread-pin", "that date doesn't look right", "tomorrow-ish");
  await press("thread-pin", "post pinned!", `${new Date().getFullYear() + 1}-12-31`);
  await press("thread-unpin", "post unpinned.");
  await press("thread-lock", "post locked.", "enough soup");
  await member.expectStatus(423, "POST", `/api/posts/${post.id}/replies`, { body: "one more spoon" });
  await press("thread-unlock", "post unlocked.");
  await press("post-notice-edit", "notice saved!", "soup is hot");
  await press("post-notice-edit", "notice removed.", " ", { noticeText: "soup is hot" });
  await press("thread-unlist", "unlisted!");
  await press("thread-relist", "back on the lists");
  await press("banner-set", "the banner now!");
  assert.match(await page.locator("body").innerText(), /a made-up post about soup/);
  await press("banner-clear", "banner taken down.");
});

test("lists: silence and lift, tags, watched words, the filter", async () => {
  const { page } = owner;
  await openDesk("silence");
  await page.locator(".silence-name").fill("e2edesk");
  await page.locator(".silence-hours").fill("5");
  await page.locator(".silence-reason").fill("too loud");
  await page.locator(".silence-form [type=submit]").click();
  const row = page.locator(".silence-row", { hasText: "e2edesk" });
  await row.waitFor(WAIT);
  await row.locator("button").click();
  await row.waitFor({ state: "detached", ...WAIT });

  await openDesk("tags");
  await form("tag-create").locator("[name=slug]").fill("soup");
  await form("tag-create").locator("[name=label]").fill("Soup");
  await form("tag-create").locator("[type=submit]").click();
  await page.locator(".tag-manager-item", { hasText: "Soup" }).waitFor(WAIT);
  await action("tag-delete").click();
  await page.locator(".tag-manager-item").waitFor({ state: "detached", ...WAIT });

  await openDesk("watched-words");
  await page.locator(".watched-words-form [name=word]").fill("gruel");
  await page.locator(".watched-words-form button").click();
  await page.locator(".watched-words-group", { hasText: "gruel" }).waitFor(WAIT);
  await page.locator(".watched-words-group .button-link").click();
  await page.locator(".watched-words-group").waitFor({ state: "detached", ...WAIT });
});

test("the owner's pages: a setting and a site text save and go back", async () => {
  const { page } = owner;
  await openDesk("settings");
  await page.locator(".desk-settings-search input").fill("bulk-actions");
  const row = page.locator('.desk-setting[data-key="bulk-actions"]');
  await row.locator("input[type=checkbox]").first().uncheck();
  await page.locator(".desk-settings-status", { hasText: /\S/ }).waitFor(WAIT);
  assert.equal((await owner.get("/api/admin/settings")).settings.find(({ key }) => key === "bulk-actions").value, false);
  await row.locator(".desk-setting-meta .button-link").click();
  await page.locator('.desk-setting[data-key="bulk-actions"]:not(.is-changed)').waitFor(WAIT);

  await openDesk("site-texts");
  await page.locator(".desk-content input[type=search]").fill("common.loading");
  const text = page.locator(".site-text-input").first();
  const original = await text.inputValue();
  await text.fill("soup is coming");
  await page.getByRole("button", { name: "save", exact: true }).first().click();
  await page.locator(".site-text-reset").waitFor(WAIT);
  await page.locator(".site-text-reset").click();
  await page.locator(".site-text-reset").waitFor({ state: "detached", ...WAIT });
  await page.locator(".desk-content input[type=search]").fill("");
  await page.locator(".desk-content input[type=search]").fill("common.loading");
  assert.equal(await page.locator(".site-text-input").first().inputValue(), original);
  assert.deepEqual(owner.troubles, []);
});
