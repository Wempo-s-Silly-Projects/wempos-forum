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

// The desk itself and how the forum looks, with the forum's answers played:
// the menu and the counts, the name, rules, word filter, tags and menu links,
// posts that changed boards, whispers, and the "report this" window.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { draw, isRefused, isSaid, lastSent, lists, onAPlayedPage, press, says, sentOf, textsOf } from "./deep-page2-kit.js";
import { focusIsOn, switchOn } from "./deep-page1-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const desk = (page) => page.locator("#main-content");
const OWNER = { id: 1, username: "wempo_owner", role: "owner", totpEnabled: true };
const ADMIN = { id: 2, username: "admin_c", role: "admin", totpEnabled: true };

test("the desk: who gets in, whose menu holds what, how much waits, and where moved pages went", async () => {
  const waiting = {
    reports: { reports: [1, 2] }, "profile-reports": { profileReports: [1] }, appeals: { appeals: [{ status: "pending" }, { status: "denied" }, {}] },
    attachments: { attachments: [] }, avatars: { avatars: [] }, gifs: { gifs: [] }, emoji: { emoji: [] }, css: { cssSubmissions: Array(1200).fill(1) }, hidden: { hidden: [] },
  };
  await onAPlayedPage("page2-desk", ({ path }) => waiting[path.replace("/api/admin/", "")], async (page) => {
    const open = (user, section) => page.evaluate(async (call) => {
      const { PAGES } = await import("/js/desk/admin.js");
      const main = document.querySelector("#main-content");
      main.replaceChildren();
      const went = [];
      await PAGES.admin({ main, route: { name: "admin", section: call.section }, user: call.user, signal: new AbortController().signal, navigate: (...where) => { went.push(where); } });
      return went;
    }, { user, section });
    await open(null);
    assert.equal(await desk(page).getByText(say("admin.staffOnly")).count(), 1);
    assert.equal(await desk(page).getByRole("link").count(), 0, "the way in is on the desk's own address");
    await open({ ...OWNER, totpEnabled: false });
    assert.equal(await page.locator(".desk-two-step").getAttribute("href"), "/?settings=twofactor", "two steps first");
    assert.equal(await page.locator(".desk-nav").count(), 0);

    await open(ADMIN);
    const menu = page.locator(".desk-nav-link");
    const slugs = () => menu.evaluateAll((all) => all.map((one) => one.getAttribute("href").replace(/^\/admin\/?/, "")));
    const everyone = ["", "reports", "appeals", "cases", "media", "css", "hidden", "bans", "automod", "tags", "rules", "filter", "branding", "board-moves", "site-health"];
    assert.deepEqual(await slugs(), everyone);
    await says(page.locator(".desk-signin"), say("admin.signedInAs", { username: "admin_c" }));
    const tiles = page.locator(".desk-tile");
    assert.deepEqual(await tiles.evaluateAll((all) => all.map((one) => [one.getAttribute("href"), one.firstChild.textContent, one.classList.contains("desk-tile-waiting")])), [
      ["/admin/reports", "3", true], ["/admin/appeals", "2", true], ["/admin/media", "0", false], ["/admin/css", "1,200", true], ["/admin/hidden", "0", false],
    ]);
    assert.deepEqual(await menu.evaluateAll((all) => all.filter((one) => one.getAttribute("aria-current") === "page").map((one) => one.className)), ["desk-nav-link desk-nav-active"]);
    const { gifs } = waiting;
    waiting.gifs = [500, { error: "can't count those" }];
    await assert.rejects(open(ADMIN), /can't count those/, "a queue that can't be read isn't an empty one");
    waiting.gifs = gifs;
    await open(OWNER);
    assert.deepEqual(await slugs(), [...everyone, "staff-log", "experiments", "settings"]);
    await switchOn(page, "watched-words", "user-fields", "discourse-assign", "must-approve-users", "approve-post-count", "custom-sidebar-sections", "shared-drafts", "user-silence", "bulk-actions", "move-posts", "site-texts", "community-import");
    await open(ADMIN);
    assert.deepEqual((await slugs()).filter((slug) => !everyone.includes(slug)), ["approvals", "held-posts", "assigned", "watched-words", "sidebar-links", "shared-drafts", "silence", "bulk-actions", "move-reply"]);
    await open(OWNER);
    assert.deepEqual((await slugs()).filter((slug) => !everyone.includes(slug)).slice(-6), ["site-texts", "user-fields", "staff-log", "experiments", "import", "settings"]);

    await open(ADMIN, "bulk-actions");
    await says(desk(page).locator("h1"), say("modules.label.bulkActions"));
    await says(page.locator(".page-lede"), say("modules.desc.bulkActions"));
    assert.equal(await page.locator("[aria-current=page]").getAttribute("href"), "/admin/bulk-actions");
    await open(ADMIN, "settings");
    await says(desk(page).locator("h1"), say("admin.section.dashboard"), "a page for the owner only");
    for (const [from, to] of [["visits", "/admin/site-health"], ["profile-reports", "/admin/reports?view=profiles"], ["images", "/admin/media"], ["avatars", "/admin/media"], ["gifs", "/admin/media"], ["modules", "/admin/settings"]]) {
      assert.deepEqual(await open(ADMIN, from), [[to, { replace: true }]], from);
    }
  });
});

test("the forum's name, its joke, its rules and its word filter: what's in the boxes, and what goes back", async () => {
  let added = { added: 1, skipped: 0 };
  await onAPlayedPage("page2-look", ({ method, path }) => {
    if (path === "/api/admin/filter/entries") return added;
    return method !== "GET" && (path.startsWith("/api/admin/") || path === "/api/rules") ? {} : undefined;
  }, async (page, asked) => {
    const loads = (viewer) => page.evaluate(async (who) => {
      const { branding } = await import("/js/desk/look.js");
      const paths = [];
      const data = await branding.load(async (path) => {
        paths.push(path);
        return path.endsWith("fools") ? { forcedOff: true } : { saved: { name: "My Place", tagline: null }, defaults: { name: "Usual name", tagline: "usual line", footer: "usual end" }, limits: { name: 40, tagline: 90, footer: 200 } };
      }, "", who);
      document.querySelector("#main-content").replaceChildren(...branding.build(data).filter(Boolean));
      return paths;
    }, viewer);
    assert.deepEqual(await loads(ADMIN), ["/api/branding"], "the joke is the owner's");
    assert.equal(await page.locator("[data-form=saturday-fools-save]").count(), 0);
    await loads(OWNER);
    const fields = page.locator("[data-form=branding-save] input");
    assert.deepEqual(await fields.evaluateAll((all) => all.map(({ name, value, placeholder, maxLength }) => [name, value, placeholder, maxLength])), [["name", "My Place", "Usual name", 40], ["tagline", "", "usual line", 90], ["footer", "", "usual end", 200]]);
    await fields.nth(1).fill("a new line");
    await press(desk(page), say("desk.branding.saveButton"));
    await isSaid(page, say("admin.msg.brandingSaved"));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/branding", { name: "My Place", tagline: "a new line", footer: "" }]);
    const off = page.locator("#fools-forced-off");
    assert.equal(await off.isChecked(), true);
    for (const forcedOff of [true, false]) {
      await off.setChecked(forcedOff);
      await press(desk(page), say("desk.fools.save"));
      await eventually("the switch is sent", () => lastSent(asked)[0].endsWith("/saturday-fools") && lastSent(asked)[1].forcedOff === forcedOff);
      await isSaid(page, say("admin.msg.foolsSaved"));
    }

    const filter = (data) => draw(page, "desk/look", "filter", data);
    await filter({ source: "database", totalEntries: 1, updatedAt: "2026-04-05T06:07:08Z", words: "bad\nworse" });
    const lines = page.locator(".filter-editor > .muted");
    assert.equal(await lines.first().textContent(), say("desk.filter.sourceDatabase"));
    assert.match(await lines.nth(1).textContent(), /^1 entry · last saved 4\/5\/2026/);
    assert.equal(await page.locator("#filter-list").inputValue(), "bad\nworse");
    await page.locator("#filter-list").fill("");
    await press(desk(page), say("desk.filter.saveButton"));
    await isSaid(page, say("admin.msg.filterSaved"));
    assert.deepEqual(lastSent(asked), ["PUT /api/admin/filter", { words: "" }]);
    for (const [source, words] of [["secret", "sourceSecret"], ["elsewhere", "sourceNone"]]) {
      await filter({ source, totalEntries: 0, words: "" });
      assert.deepEqual(await textsOf(lines), [say(`desk.filter.${words}`), say("desk.filter.stats.other", { count: 0 })]);
    }
    for (const [answer, wanted] of [[{ added: 1, skipped: 0 }, "1 entry added."], [{ added: 3, skipped: 2 }, "3 entries added · 2 duplicates skipped"]]) {
      added = answer;
      await filter({ source: "database", totalEntries: 1, words: "bad" });
      await page.locator("#filter-bulk").fill("one, two");
      await press(desk(page), say("desk.filter.bulkButton"));
      await isSaid(page, wanted);
      assert.deepEqual(lastSent(asked)[1], { entries: "one, two" });
    }

    await draw(page, "desk/look", "rules", { rules: "be **kind**" });
    assert.equal(await page.locator("#rules-input").inputValue(), "be **kind**");
    await page.locator("#rules-input").fill("be kinder");
    await press(desk(page), say("admin.saveRules"));
    await isSaid(page, say("pages.rulesSaved"));
    assert.equal(new URL(page.url()).pathname, "/rules", "and there they are");
    assert.equal(lastSent(asked)[0], "POST /api/rules");
  });
});

test("tags, menu links and posts that changed boards", async () => {
  let community = [{ id: 1, label: "Wiki", href: "https://wiki.example/" }, { id: 2, label: "Odd", href: "javascript:alert(1)" }];
  await onAPlayedPage("page2-links", ({ method, path }) => {
    if (path.startsWith("/api/sidebar-links")) {
      if (method === "DELETE") community = [];
      return method === "GET" ? { community, mine: [], max: { community: 12 } } : {};
    }
    return path.startsWith("/api/admin/tags") ? {} : undefined;
  }, async (page, asked) => {
    const tags = () => draw(page, "desk/look", "tags", { tags: [{ id: 3, slug: "old-games", label: "Old games" }] });
    await tags();
    assert.equal(await page.locator(".tag-manager-label").getAttribute("href"), "/tag/old-games");
    await page.locator("#tag-manager-slug").fill("new-games");
    await page.locator("#tag-manager-label").fill("New games");
    await press(desk(page), say("tags.create"));
    await isSaid(page, say("tags.created"));
    assert.deepEqual(lastSent(asked), ["POST /api/admin/tags", { slug: "new-games", label: "New games" }]);
    await tags();
    await press(desk(page), say("common.delete"));
    await isSaid(page, say("tags.deleted"));
    assert.equal(lastSent(asked)[0], "DELETE /api/admin/tags/3");
    await draw(page, "desk/look", "tags", { tags: [] });
    await lists(desk(page).locator(".empty-state"), [say("tags.none")]);

    await draw(page, "desk/look", "sidebarLinks", { community, max: { community: 12 } });
    const rows = page.locator(".menu-links-item");
    const status = page.locator(".menu-links-status");
    const count = page.locator(".menu-links-count");
    const [label, href] = ["label", "href"].map((key) => page.getByLabel(say(`sidebarLinks.${key}`)));
    await lists(rows.locator(".menu-links-label"), ["Wiki"], "a link that isn't safe");
    await says(count, say("sidebarLinks.count", { count: 1, max: 12 }));
    const before = sentOf(asked).length;
    for (const [name, where] of [["Bad", "javascript:alert(1)"], ["  ", "/rules"]]) {
      await label.fill(name);
      await href.fill(where);
      await href.press("Enter");
      await says(status, say("sidebarLinks.invalid"));
      await page.evaluate(() => { document.querySelector(".menu-links-status").textContent = ""; });
    }
    assert.equal(sentOf(asked).length, before);
    await label.fill(" Rules ");
    await href.fill(" /rules ");
    await href.press("Enter");
    await says(status, say("sidebarLinks.saved"));
    assert.deepEqual(lastSent(asked), ["POST /api/sidebar-links", { scope: "community", label: "Rules", href: "/rules" }]);
    assert.deepEqual([await label.inputValue(), await href.inputValue()], ["", ""], "ready for the next one");
    await desk(page).getByRole("button", { name: say("sidebarLinks.removeNamed", { label: "Wiki" }) }).click();
    await lists(page.locator(".menu-links-list li"), [say("sidebarLinks.none")]);
    await says(status, say("sidebarLinks.saved"));
    await says(count, say("sidebarLinks.count", { count: 0, max: 12 }));
    assert.equal(lastSent(asked)[0], "DELETE /api/sidebar-links/1");

    const at = Date.UTC(2026, 3, 5, 6, 7) / 1000;
    await draw(page, "desk/look", "boardMoves", { moves: [{ postId: 12, actor: "admin_c", from: "general", to: "help", at }, { postId: 13, from: "help", to: "general", at }],
      boards: [{ board: "help", newPosts: 1200, authors: 3, replies: 4, baseline: 5 }, { board: "nowhere", newPosts: 1 }], since: at });
    const moves = await textsOf(desk(page).locator("li a"));
    const names = await page.evaluate(async () => { const { boardLabel } = await import("/js/core/boards.js"); return ["general", "help"].map(boardLabel); });
    assert.ok(moves[0].startsWith(`admin_c: ${names[0]} → ${names[1]} · Apr 5, 2026`), moves[0]);
    assert.ok(moves[1].startsWith(`?: ${names[1]} → ${names[0]}`), moves[1]);
    assert.deepEqual(await textsOf(desk(page).locator("tbody th, tbody td")), [names[1], "1,200", "3", "4", "5"]);
    await draw(page, "desk/look", "boardMoves", { moves: [], boards: [{ board: "help" }], since: 0 });
    assert.equal(await desk(page).locator("table").count(), 0, "nothing was counted yet");
    await lists(desk(page).locator(".empty-state"), [say("moveBoard.logEmpty")]);
  });
});

test("whispers: only staff with the switch on get them, each with its writer, and the box is empty after one", async () => {
  let whispers = [{ id: 5, author: "admin_c", body: "look at this" }, { id: 6, body: "old one" }];
  await onAPlayedPage("page2-whispers", ({ method, path }) => {
    if (!path.startsWith("/api/whispers")) return undefined;
    if (method === "DELETE") whispers = whispers.slice(1);
    return method === "GET" ? { whispers } : {};
  }, async (page, asked) => {
    const place = (user) => page.evaluate(async (who) => {
      (await import("/js/core/state.js")).state.user = who;
      const box = document.createElement("div");
      document.querySelector("#main-content").replaceChildren(box);
      (await import("/js/core/bus.js")).emit("place", "whispers", box, { id: 12 });
      await import("/js/desk/whispers.js");
      await new Promise((done) => { setTimeout(done); });
      return box.childElementCount;
    }, user);
    assert.equal(await place(ADMIN), 0, "switched off");
    await switchOn(page, "whispers");
    assert.equal(await place({ id: 9, username: "member_a", role: "member" }), 0, "not for members");
    await place(ADMIN);
    const rows = page.locator(".whisper");
    const remove = say("common.delete");
    await lists(rows, [`admin_c: look at this${remove}`, `: old one${remove}`]);
    const words = page.locator(".whisper-body");
    await words.fill("me too");
    await rows.first().evaluate((node) => { node.id = "before-the-new-one"; });
    await press(desk(page), say("whispers.add"));
    await eventually("the box is empty again", async () => await words.inputValue() === "");
    assert.deepEqual(lastSent(asked), ["POST /api/whispers", { rootId: 12, body: "me too" }]);
    await eventually("the list is asked for again", () => asked.at(-1).path === "/api/whispers?root=12");
    await page.locator("#before-the-new-one").waitFor({ state: "detached" });
    await press(rows.first(), remove);
    await lists(rows, [`: old one${remove}`]);
    assert.equal(lastSent(asked)[0], "DELETE /api/whispers/5");
  });
});

test("reporting: the law only for a post, a promise only when it's asked for, and a clean form the next time", async () => {
  await onAPlayedPage("page2-report", ({ path }) => (/\/reports$/.test(path) ? {} : undefined), async (page, asked) => {
    const open = async (action, data) => {
      await page.evaluate((call) => {
        const made = Object.assign(document.createElement("button"), { type: "button", id: "tried", textContent: "try" });
        Object.assign(made.dataset, { action: call.action, ...call.data });
        document.querySelector("#main-content").replaceChildren(made);
      }, { action, data });
      await page.locator("#tried").click();
    };
    const dialog = page.locator("#report-dialog");
    const part = (name) => page.locator(`#report-${name}`);
    await open("report", {});
    await isRefused(page, say("reports.targetGone"));
    await open("report", { postId: "12" });
    await dialog.waitFor();
    assert.equal(await part("title").textContent(), say("reports.titlePost"));
    assert.equal(await part("illegal").isVisible(), false, "not without the switch");
    assert.equal(await part("take-it-down").getAttribute("href"), "/take-it-down?post=12");
    assert.ok(await focusIsOn(part("reason")));
    await dialog.locator("[data-action=close-report]").first().click();
    await dialog.waitFor({ state: "hidden" });
    await switchOn(page, "dsa-reporting");
    await open("report-profile", { profileId: "40" });
    await dialog.waitFor();
    assert.equal(await part("title").textContent(), say("reports.titleProfile"));
    assert.equal(await part("illegal").isVisible(), false, "a profile has no such part");
    assert.equal(await part("take-it-down").getAttribute("href"), "/take-it-down");
    await part("reason").fill("the bio");
    await dialog.locator("[type=submit]").click();
    await isSaid(page, say("reports.sent"));
    assert.deepEqual(lastSent(asked), ["POST /api/users/40/reports", { reason: "the bio" }]);

    await open("report", { postId: "12" });
    await part("illegal").waitFor();
    assert.equal(await part("reason").inputValue(), "", "the last one's words are gone");
    const label = page.locator("label[for=report-reason]");
    assert.equal(await part("illegal-fields").isVisible(), false);
    await part("illegal-toggle").check();
    await part("illegal-fields").waitFor();
    await says(label, say("dsaReports.explain"));
    assert.equal(await part("good-faith").evaluate(({ required }) => required), true);
    await part("good-faith").check();
    await part("illegal-toggle").uncheck();
    await says(label, say("shell.reportReason"));
    assert.deepEqual(await part("good-faith").evaluate(({ required, checked }) => [required, checked]), [false, false], "the promise goes with it");
    await part("illegal-toggle").check();
    await part("law").fill(" Some Act ");
    await part("reason").fill("because");
    const before = sentOf(asked).length;
    await dialog.locator("[type=submit]").click();
    assert.equal(sentOf(asked).length, before, "not without the promise");
    await part("good-faith").check();
    await dialog.locator("[type=submit]").click();
    await dialog.waitFor({ state: "hidden" });
    await eventually("the report is sent", () => sentOf(asked).length === before + 1);
    assert.deepEqual(lastSent(asked), ["POST /api/posts/12/reports", { reason: "because", illegal: { law: "Some Act", goodFaith: true } }]);
    await open("report", { postId: "13" });
    await dialog.waitFor();
    assert.deepEqual([await part("illegal-toggle").isChecked(), await part("law").inputValue()], [false, ""]);
  });
});
