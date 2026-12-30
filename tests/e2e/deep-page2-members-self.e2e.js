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

// What a member sets for themselves, drawn on its own with the forum's answers
// played: the bar with missing facts, how the forum looks, phone notifications,
// installing it, who sees what, emoji, menu links and "about me".
/* global document, Notification, history */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { answerOf, focusIsOn, switchOn } from "./deep-page1-kit.js";
import { draw, drawPage, lastSent, lists, onAPlayedPage, press, pretendUser, says, sentOf, textsOf, useSettings } from "./deep-page2-kit.js";
import { eventually } from "./kit.js";

after(closeBrowser);

const main = (page) => page.locator("#main-content");
const MEMBER = { id: 9, username: "self_one", role: "member", totpEnabled: false };
const kept = (page, key) => page.evaluate((name) => localStorage.getItem(name), key);
const inHtml = (page, name) => page.evaluate((key) => document.documentElement.dataset[key] ?? null, name);

test("the bar with what the forum still has to know: only what's missing, why it didn't work, and on hold", async () => {
  let answer = [422, { error: "pick a year" }];
  await onAPlayedPage("page2-facts", ({ path }) => (path === "/api/me/facts" ? answer : undefined), async (page, asked) => {
    const bar = page.locator(".member-facts-prompt");
    const show = (status) => page.evaluate(async (what) => {
      document.querySelector(".member-facts-prompt")?.remove();
      (await import("/js/members/about-you.js")).showFactsBar(what);
    }, status);
    const fields = () => bar.locator("select").evaluateAll((all) => all.map(({ name }) => name));
    await show({ missing: [] });
    assert.equal(await bar.count(), 0, "nothing missing, no bar");
    await show({ missing: ["region"] });
    assert.deepEqual(await fields(), ["region"]);
    await show({ missing: ["country", "age"] });
    assert.deepEqual(await fields(), ["country", "birthMonth", "birthYear"]);
    await bar.locator("[name=country]").selectOption("US");
    assert.deepEqual(await fields(), ["country", "region", "birthMonth", "birthYear"], "a state for the U.S.");
    await bar.locator("[name=country]").selectOption("NL");
    assert.deepEqual(await fields(), ["country", "birthMonth", "birthYear"], "and for nowhere else");
    await bar.locator("[name=birthMonth]").selectOption("4");
    await bar.locator("[name=birthYear]").selectOption("1990");
    await press(bar, say("common.save"));
    await says(bar.locator("[role=alert]"), "pick a year");
    assert.deepEqual(lastSent(asked), ["POST /api/me/facts", { country: "NL", region: "", age: { birthYear: 1990, birthMonth: 4 } }]);
    answer = {};
    await press(bar, say("common.save"));
    await eventually("answered, so the bar goes", async () => await bar.count() === 0);
    await show({ missing: ["region"] });
    await bar.locator("select").selectOption("OH");
    answer = { held: true };
    await press(bar, say("common.save"));
    await bar.locator("form").waitFor({ state: "detached" });
    await says(bar.locator("p"), say("errors.ageHold"));
    await show({ held: true, missing: ["age"] });
    await says(bar.locator("p"), say("errors.ageHold"));
    assert.equal(await bar.locator("select").count(), 0);

    assert.equal(await answerOf(page, "/js/members/about-you.js", "signUpHeld"), false);
    await answerOf(page, "/js/members/about-you.js", "holdSignUp");
    assert.equal(await answerOf(page, "/js/members/about-you.js", "signUpHeld"), true, "a refusal stays for a day");
    assert.equal(await answerOf(page, "/js/members/about-you.js", "signUpHeld", Date.now() + 25 * 3_600_000), false);
  });
});

test("how the forum looks: every choice is kept and shown, and one button puts all of it back", async () => {
  await onAPlayedPage("page2-looks", () => undefined, async (page) => {
    await page.evaluate(() => { document.documentElement.dataset.textSize = "larger"; });
    await page.emulateMedia({ contrast: "more" });
    await draw(page, "members/appearance", "appearancePanel");
    const picks = {
      "text-size-pref": ["forum-text-size", "large", "textSize", "default"], "line-spacing-pref": ["forum-line-spacing", "spacious", "lineSpacing", "default"],
      "font-pref": ["forum-font", "standard", "font", "default"], "contrast-pref": ["forum-contrast", "on", "contrast", "auto"],
    };
    const ticks = { "corner-pref": ["forum-corners", "square", "round"], "link-underline-pref": ["forum-link-underline", "on", "off"], "easy-reading-pref": ["forum-easy-reading", "on", "off"] };
    assert.equal(await main(page).locator("#text-size-pref").inputValue(), "larger", "the owner's size, while nobody picked one");
    for (const [id, [key, value, name]] of Object.entries(picks)) {
      await main(page).locator(`#${id}`).selectOption(value);
      assert.deepEqual([await kept(page, key), await inHtml(page, name)], [value, value]);
    }
    for (const [name, [key, value]] of Object.entries(ticks)) {
      await main(page).locator(`.${name} input`).check();
      assert.equal(await kept(page, key), value);
    }
    const classes = () => page.evaluate(() => ["easy-reading", "high-contrast"].filter((name) => document.documentElement.classList.contains(name)));
    assert.deepEqual(await classes(), ["easy-reading", "high-contrast"]);
    await main(page).locator("#contrast-pref").selectOption("off");
    assert.deepEqual(await classes(), ["easy-reading"]);
    await main(page).locator("#contrast-pref").selectOption("auto");
    assert.deepEqual(await classes(), ["easy-reading", "high-contrast"], "auto does what the device asks for");

    await press(main(page), say("feed.resetAppearance"));
    await says(main(page).locator(".appearance-reset-status"), say("feed.appearanceResetDone"));
    for (const [id, [key, , name, usual]] of Object.entries(picks)) {
      assert.deepEqual([await main(page).locator(`#${id}`).inputValue(), await kept(page, key), await inHtml(page, name)], [usual, usual, usual]);
    }
    for (const [name, [key, , usual]] of Object.entries(ticks)) {
      assert.deepEqual([await main(page).locator(`.${name} input`).isChecked(), await kept(page, key)], [false, usual]);
    }
    assert.deepEqual([await inHtml(page, "corners"), await inHtml(page, "linkUnderline")], ["round", "off"]);
  });
});

/** A browser with a service worker and one pass for notifications, or none. */
const playPush = (page, { permission = "granted", hasPass = true } = {}) => page.evaluate(([allowed, has]) => {
  const pass = {
    endpoint: "https://push.example/1", options: {}, toJSON: () => ({ endpoint: "https://push.example/1" }),
    unsubscribe: async () => { globalThis.pushPass = null; globalThis.pushLetGo += 1; return true; },
  };
  globalThis.pushPass = has ? pass : null;
  globalThis.pushWords = [];
  globalThis.pushLetGo = 0;
  const worker = {
    active: { postMessage: (words) => globalThis.pushWords.push(words) },
    pushManager: { getSubscription: async () => globalThis.pushPass, subscribe: async () => { globalThis.pushPass = pass; return pass; } },
  };
  navigator.serviceWorker.getRegistration = async () => worker;
  Object.defineProperty(navigator.serviceWorker, "ready", { configurable: true, get: () => Promise.resolve(worker) });
  Object.defineProperty(Notification, "permission", { configurable: true, get: () => allowed });
  Notification.requestPermission = async () => allowed;
}, [permission, hasPass]);

test("phone notifications: on, off, what may buzz, your devices, and never somebody else's", async () => {
  let devices = [{ id: 1, label: "Firefox · Android" }, { id: 2, label: "" }];
  let fails = false;
  const prefs = { reply: true, mention: false };
  await onAPlayedPage("page2-push", ({ method, path, body }) => {
    if (!path.startsWith("/api/me/push")) return undefined;
    if (fails) return [500, {}];
    if (method === "PUT") return { prefs: body };
    if (method === "DELETE") devices = devices.filter(({ id }) => !path.endsWith(`/${id}`));
    return { configured: true, publicKey: "QUJD", prefs, devices };
  }, async (page, asked) => {
    await pretendUser(page, MEMBER);
    await playPush(page, { permission: "denied", hasPass: false });
    await draw(page, "members/push", "pushPanel");
    const box = main(page).locator(".push-panel");
    const [power, reply, mention] = ["push.toggle", "push.typeReply", "push.typeMention"].map((key) => box.getByLabel(say(key), { exact: true }));
    const status = box.locator(".push-status");
    await lists(box.locator(".push-devices li span"), ["Firefox · Android", say("push.deviceUnknown")], "your devices");
    assert.deepEqual([await power.isChecked(), await power.isEnabled(), await reply.isChecked(), await mention.isChecked()], [false, true, true, false]);
    await power.click();
    await says(status, say("push.denied"));
    await eventually("a no leaves it off", async () => await power.isEnabled() && !await power.isChecked());
    await mention.check();
    await says(status, say("notifPrefs.saved"));
    assert.deepEqual(lastSent(asked), ["PUT /api/me/push/prefs", { reply: true, mention: true }]);
    await press(box.locator(".push-devices li").first(), say("common.remove"));
    await lists(box.locator(".push-devices li span"), [say("push.deviceUnknown")], "one less");
    await press(box, say("push.test"));
    await says(status, say("push.testSent"));
    fails = true;
    await reply.click();
    await says(status, say("notifPrefs.saveError"));
    await eventually("not saved, so still on", () => reply.isChecked());
    fails = false;

    await playPush(page, { hasPass: false });
    await power.click();
    await says(status, say("push.turnedOn"));
    const [address, sent] = sentOf(asked).at(-1);
    assert.equal(address, "POST /api/me/push/subscriptions");
    assert.match(sent.label, / · Linux$/);
    assert.equal((await page.evaluate(() => globalThis.pushWords.at(-1))).owner, 9);
    await eventually("on", async () => await power.isEnabled() && await power.isChecked());
    await power.click();
    await says(status, say("push.turnedOff"));
    assert.deepEqual(lastSent(asked), ["POST /api/me/push/unsubscribe", { endpoint: "https://push.example/1" }]);
    assert.equal(await page.evaluate(() => globalThis.pushPass), null, "the browser lets go too");
    assert.equal(await kept(page, "wempo-push-owner"), null);

    await playPush(page);
    await page.evaluate(() => { Object.assign(globalThis.pushPass, { endpoint: "https://push.example/old", options: { applicationServerKey: new Uint8Array([1, 2]).buffer } }); });
    assert.equal(await answerOf(page, "/js/members/push-device.js", "turnOn", "QUJD"), true);
    assert.equal(await page.evaluate(() => globalThis.pushLetGo), 1, "one made for another key is of no use");

    const visit = async (owner) => {
      await playPush(page);
      await page.evaluate((who) => localStorage.setItem("wempo-push-owner", JSON.stringify(who)), owner);
      const before = sentOf(asked).length;
      await answerOf(page, "/js/members/push-device.js", "keepFresh");
      return { isOn: await page.evaluate(() => globalThis.pushPass !== null), told: sentOf(asked).slice(before).map(([where]) => where) };
    };
    const signIn = await answerOf(page, "/js/core/api.js", "signInMark");
    assert.deepEqual(await visit({ id: 9, signIn }), { isOn: true, told: [] }, "the same sign-in");
    assert.deepEqual(await visit({ id: 9, signIn: "an older one" }), { isOn: true, told: ["POST /api/me/push/subscriptions"] }, "a new sign-in is told once more");
    assert.deepEqual(await visit({ id: 8, signIn }), { isOn: false, told: [] }, "somebody else said yes here");
    for (const [agent, name] of [
      ["Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537 Edg/140", "Edge · Windows"], ["Mozilla/5.0 (iPhone; Mac OS X) Version/26 Safari/604", "Safari · iOS"],
      ["Mozilla/5.0 (Linux; Android 16) SamsungBrowser/28 Chrome/130", "Samsung Internet · Android"], ["curl", ""],
    ]) assert.equal(await answerOf(page, "/js/members/push-device.js", "deviceName", agent), name);
    await page.evaluate(() => { delete globalThis.PushManager; });
    await draw(page, "members/push", "pushPanel");
    await power.waitFor();
    assert.equal(await power.isEnabled(), false, "a browser that can't has nothing to switch");
    assert.ok((await textsOf(box.locator("p"))).includes(say("push.unsupported")));
  });
});

test("installing the forum: a question the browser has, a menu when it hasn't, and done when it's done", async () => {
  await onAPlayedPage("page2-install", () => undefined, async (page) => {
    const box = main(page).locator(".install-panel");
    const [button, status] = [box.locator("button"), box.locator(".push-status")];
    const question = (outcome) => page.evaluate((said) => {
      globalThis.forumInstall = { question: { prompt: async () => {}, userChoice: Promise.resolve({ outcome: said }) } };
      document.querySelector(".install-panel").dispatchEvent(new Event("install-change"));
    }, outcome);
    await page.evaluate(() => { globalThis.forumInstall = { question: null }; });
    await draw(page, "members/install", "installPanel");
    await says(status, say("install.menu"));
    assert.equal(await button.isVisible(), false);
    await question("dismissed");
    await button.click();
    await says(status, say("install.menu"), "after a no");
    await question("accepted");
    await button.click();
    await says(status, say("install.done"));
    assert.equal(await button.isVisible(), false);
    await page.evaluate(() => {
      globalThis.forumInstall = { question: null };
      Object.defineProperty(navigator, "platform", { value: "MacIntel" });
      Object.defineProperty(navigator, "maxTouchPoints", { value: 5 });
    });
    await draw(page, "members/install", "installPanel");
    await says(status, say("push.iosHint"), "an iPad");
  });
});

test("what you hear about and the newcomer cards: what isn't saved goes back", async () => {
  let fails = false;
  await onAPlayedPage("page2-hears", ({ method, path, body }) => {
    if (path !== "/api/me/notification-prefs") return undefined;
    if (method === "GET") return { kinds: ["reply", "mention", "from_the_future"], muted: ["mention"] };
    return fails ? [500, {}] : { muted: body.muted };
  }, async (page, asked) => {
    await draw(page, "members/notify-settings", "notificationPrefsPanel");
    const kinds = main(page).locator(".notification-pref");
    const status = main(page).locator(".notification-prefs-status");
    await lists(kinds, [say("notifPrefs.kindReply"), say("notifPrefs.kindMention")], "the kinds");
    const ticked = () => kinds.locator("input").evaluateAll((all) => all.map(({ checked }) => checked));
    assert.deepEqual(await ticked(), [true, false]);
    await kinds.nth(0).locator("input").uncheck();
    await says(status, say("notifPrefs.saved"));
    assert.deepEqual(lastSent(asked), ["PUT /api/me/notification-prefs", { muted: ["reply", "mention"] }]);
    fails = true;
    await kinds.nth(1).locator("input").click();
    await says(status, say("notifPrefs.saveError"));
    assert.deepEqual(await ticked(), [false, false], "what wasn't saved goes back");

    await page.evaluate(async () => { (await import("/js/core/state.js")).state.unread = 3; });
    const tab = main(page).locator(".tab-unread-pref input");
    const was = await tab.isChecked();
    for (const wanted of [!was, was, !was]) {
      await tab.setChecked(wanted);
      await eventually(`the count in the tab is ${wanted ? "there" : "gone"}`, async () => (await page.title()).includes("3") === wanted);
    }

    await draw(page, "members/notify-settings", "newcomerCardsPanel", MEMBER);
    const cards = main(page).locator(".onboarding-panel input");
    assert.equal(await cards.isChecked(), true);
    await cards.uncheck();
    assert.equal(await answerOf(page, "/js/members/newcomer.js", "cardsOn", 9), false);
    await cards.check();
    assert.equal(await answerOf(page, "/js/members/newcomer.js", "cardsOn", 9), true);
  });
});

test("who sees you: the online list, a hidden profile with its way back, and your invite link", async () => {
  let fails = false;
  let hide = { hidden: false, allowed: true };
  await onAPlayedPage("page2-seen", ({ method, path, body }) => {
    if (path === "/api/presence") return { invisible: body?.invisible ?? true, online: [] };
    if (path !== "/api/me/hide-profile") return undefined;
    if (fails) return [500, {}];
    if (method === "PUT") hide = { ...hide, hidden: body.hidden };
    return hide;
  }, async (page, asked) => {
    await draw(page, "members/privacy", "presencePanel");
    const pressed = () => main(page).locator(".presence-invisible-toggle").evaluateAll((all) => all.map((one) => one.getAttribute("aria-pressed")).join());
    await eventually("hidden, as the forum has it", async () => await pressed() === "false,true");
    await press(main(page), say("feed.presenceVisible"));
    await eventually("to be seen again", async () => await pressed() === "true,false");
    assert.deepEqual(sentOf(asked).filter(([, body]) => "invisible" in (body ?? {})).at(-1), ["POST /api/presence", { invisible: false }]);

    await useSettings(page, {});
    await draw(page, "members/privacy", "hideProfilePanel");
    assert.equal(await main(page).locator(".panel").count(), 0, "the staff don't let people hide");
    await useSettings(page, { allow_users_to_hide_profile: true });
    const box = main(page).locator(".hide-profile-panel input");
    const now = async () => [await box.isChecked(), await box.isEnabled()].join();
    const show = (answer) => {
      hide = answer;
      return draw(page, "members/privacy", "hideProfilePanel");
    };
    await show({ hidden: false, allowed: true });
    await eventually("they may hide", async () => await now() === "false,true");
    await show({ hidden: true, allowed: false });
    await eventually("whoever is hidden can come back", async () => await now() === "true,true");
    fails = true;
    await box.click();
    await says(main(page).locator(".hide-profile-panel [role=status]"), say("hideProfile.saveError"));
    assert.equal(await now(), "true,true", "still hidden");
    fails = false;
    await box.click();
    await eventually("not hidden, and there's no way back in", async () => await now() === "false,false");
    assert.deepEqual(lastSent(asked), ["PUT /api/me/hide-profile", { hidden: false }]);

    await draw(page, "members/privacy", "invitePanel", "self one");
    const link = `${new URL(page.url()).origin}/join?ref=self%20one`;
    assert.equal(await main(page).locator("#invite-link").inputValue(), link);
    for (const [works, words] of [[true, "render.linkCopied"], [false, "render.copyLinkFailed"]]) {
      await page.evaluate((ok) => {
        const writeText = async (text) => {
          if (!ok) throw new Error("no");
          globalThis.copied = text;
        };
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
      }, works);
      await press(main(page), say("invite.copy"));
      await says(main(page).locator(".invite-status"), say(words));
    }
    assert.equal(await page.evaluate(() => globalThis.copied), link);
    await says(main(page).locator(".invite-status"), "", "after a moment that's gone again");
  });
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("your own emoji: what waits, what's refused, and what's taken back", async () => {
  let refuses = false;
  let isIn = "pending";
  let mine = [{ id: 1, name: "waits", url: "/api/emoji/i/1?v=a", status: "pending" }, { id: 2, name: "is_in", url: "/api/emoji/i/2?v=a", status: "approved" }, { id: 3, name: "is_no", url: "/api/emoji/i/3?v=a", status: "refused" }];
  await onAPlayedPage("page2-emoji", ({ method, path }) => {
    if (path === "/api/emoji/mine") return { emoji: mine };
    if (path === "/api/emoji" && method === "POST") return refuses ? [409, { error: "that name is taken" }] : { status: isIn };
    if (method !== "DELETE") return undefined;
    if (refuses) return [409, { error: "too late" }];
    mine = mine.filter(({ id }) => path !== `/api/emoji/${id}`);
    return {};
  }, async (page, asked) => {
    await page.route("**/api/emoji/i/*", (route) => route.fulfill({ contentType: "image/png", body: PNG }));
    await draw(page, "members/my-emoji", "emojiPanel");
    const box = main(page).locator(".community-emoji-panel");
    const rows = box.locator(".community-emoji-item");
    await lists(rows.locator("code"), [":waits:", ":is_in:"], "your emoji");
    assert.deepEqual(await textsOf(rows.locator("span.muted")), [say("communityEmoji.pending"), say("communityEmoji.approved")]);
    assert.equal(await rows.locator("button").count(), 1, "only one that still waits can be taken back");
    const [name, status] = [box.locator(".community-emoji-name"), box.locator(".community-emoji-status")];
    await name.fill("cat");
    await box.locator(".community-emoji-file").setInputFiles({ name: "cat.png", mimeType: "image/png", buffer: PNG });
    refuses = true;
    await press(box, say("communityEmoji.upload"));
    await says(status, "that name is taken");
    await eventually("it can be sent again", () => box.getByRole("button", { name: say("communityEmoji.upload") }).isEnabled());
    assert.equal(await name.inputValue(), "cat", "nothing typed is lost");
    await press(rows.first(), say("communityEmoji.withdraw"));
    await says(status, "too late");
    refuses = false;
    await press(box, say("communityEmoji.upload"));
    await says(status, say("communityEmoji.sentForReview"));
    assert.equal(await name.inputValue(), "");
    assert.equal(lastSent(asked)[0], "POST /api/emoji");
    await press(rows.first(), say("communityEmoji.withdraw"));
    await lists(rows.locator("code"), [":is_in:"], "one taken back");
    isIn = "approved";
    const everybodys = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/emoji" && request.method() === "GET");
    await name.fill("dog");
    await box.locator(".community-emoji-file").setInputFiles({ name: "dog.png", mimeType: "image/png", buffer: PNG });
    await press(box, say("communityEmoji.upload"));
    await says(status, say("communityEmoji.addedNow"));
    await everybodys;
    for (const typed of [":Cat:", " cat "]) assert.equal(await answerOf(page, "/js/members/my-emoji.js", "emojiName", typed), "cat");
  });
});

test("your own menu links: only safe ones, counted, and in the menu's next look", async () => {
  let refuses = false;
  let links = [{ id: 1, label: "Rules", href: "/rules" }, { id: 2, label: "Bad", href: "javascript:alert(1)" }];
  await onAPlayedPage("page2-my-links", ({ method, path }) => {
    if (!path.startsWith("/api/sidebar-links")) return undefined;
    if (method === "POST") return { id: 7 };
    if (method === "DELETE") return refuses ? [500, {}] : {};
    return { mine: links, community: [], max: { mine: 4 } };
  }, async (page, asked) => {
    await draw(page, "members/my-links", "linksPanel");
    const panel = main(page).locator(".menu-links-panel");
    assert.equal(await panel.count(), 0, "the module is off");
    await switchOn(page, "custom-sidebar-sections");
    await draw(page, "members/my-links", "linksPanel");
    const [label, where] = [panel.getByLabel(say("sidebarLinks.label"), { exact: true }), panel.getByLabel(say("sidebarLinks.href"), { exact: true })];
    const labels = panel.locator(".menu-links-label");
    const [said, count] = [panel.locator(".menu-links-status"), panel.locator(".menu-links-count")];
    await lists(labels, ["Rules"], "without the one that isn't safe");
    await says(count, say("sidebarLinks.count", { count: 1, max: 4 }));
    await label.fill("Evil");
    await where.fill("javascript:alert(1)");
    await press(panel, say("sidebarLinks.add"));
    await says(said, say("sidebarLinks.invalid"));
    assert.equal(sentOf(asked).length, 0);
    await label.fill(" Help ");
    await where.fill("/c/help");
    await press(panel, say("sidebarLinks.add"));
    await lists(labels, ["Rules", "Help"], "with the new one");
    assert.deepEqual(lastSent(asked), ["POST /api/sidebar-links", { scope: "mine", label: "Help", href: "/c/help" }]);
    await says(said, say("sidebarLinks.saved"));
    refuses = true;
    const remove = panel.getByRole("button", { name: say("sidebarLinks.removeNamed", { label: "Rules" }) });
    await remove.click();
    await says(said, say("sidebarLinks.failed"));
    refuses = false;
    await remove.click();
    await lists(labels, ["Help"], "one less");
    assert.equal(lastSent(asked)[0], "DELETE /api/sidebar-links/1");
    const reads = () => asked.filter(({ method }) => method === "GET").length;
    const openMenu = () => page.evaluate(async () => (await import("/js/core/menu-links.js")).loadMenuLinks("member:9", () => {}));
    await openMenu();
    const before = reads();
    await openMenu();
    assert.equal(reads(), before, "a menu asks once");
    await label.fill("Boards");
    await where.fill("/boards");
    await press(panel, say("sidebarLinks.add"));
    await lists(labels, ["Help", "Boards"], "one more");
    await openMenu();
    assert.equal(reads(), before + 1, "and again after a change");
    links = [];
    await draw(page, "members/my-links", "linksPanel");
    await says(panel.locator(".menu-links-list"), say("sidebarLinks.none"));
  });
});

test("about me: answers of every kind, the locked and the private, and what a profile shows of it", async () => {
  const fields = [
    { id: "a", label: "Team", kind: "dropdown", options: ["red", "blue"], showOnProfile: true, editable: false }, { id: "b", label: "Plays chess", kind: "checkbox", showOnProfile: false, editable: true },
    { id: "c", label: "Town", kind: "text", showOnProfile: true, editable: false }, { id: "d", label: "New kind", kind: "hologram" },
  ];
  let answer = { fields, values: { a: "red", b: "1" } };
  let refuses = true;
  let shown = { available: true, fields: [{ label: "Team", kind: "dropdown", value: "red" }, { label: "Plays chess", kind: "checkbox", value: "1" }, { label: "Town", kind: "text", value: "" }] };
  await onAPlayedPage("page2-about-me", ({ method, path, body }) => {
    if (path === "/api/user-fields/u/self%20one") return shown;
    if (path !== "/api/me/user-fields") return undefined;
    if (method === "GET") return answer;
    if (refuses) return [422, { error: "too long" }];
    answer = { fields, values: { a: "red", c: body.values.c } };
    return answer;
  }, async (page, asked) => {
    await switchOn(page, "user-fields");
    await draw(page, "members/user-fields", "aboutMePanel");
    const box = main(page).locator(".about-me-panel");
    const rows = box.locator(".about-me-field");
    assert.equal(await rows.count(), 3, "a kind this page doesn't know is left out");
    assert.deepEqual(await textsOf(rows.locator("small")), [say("userFields.locked"), say("userFields.private"), say("userFields.lockOnce")]);
    assert.deepEqual([await rows.nth(0).locator("select").inputValue(), await rows.nth(0).locator("select").isDisabled()], ["red", true]);
    assert.equal(await rows.nth(1).locator("input").isChecked(), true);
    await rows.nth(1).locator("input").uncheck();
    await rows.nth(2).locator("input").fill(" Delft ");
    await press(box, say("userFields.save"));
    await says(box.locator("[role=status]"), "too long");
    refuses = false;
    await press(box, say("userFields.save"));
    await says(box.locator("[role=status]"), say("userFields.saved"));
    assert.deepEqual(lastSent(asked), ["PUT /api/me/user-fields", { values: { b: false, c: "Delft" } }], "a locked one isn't sent");
    assert.equal(await rows.nth(2).locator("input").isDisabled(), true, "locked from now on");

    await draw(page, "members/user-fields", "aboutMe", "self one");
    await lists(main(page).locator(".about-me dt"), ["Team", "Plays chess"], "on the profile");
    assert.deepEqual(await textsOf(main(page).locator(".about-me dd")), ["red", say("userFields.yes")]);
    shown = { available: false, fields: shown.fields };
    await draw(page, "members/user-fields", "aboutMe", "self one");
    await eventually("nothing", async () => await main(page).locator(".about-me, .about-me-slot").count() === 0);
  });
});

test("the settings page: tabs by hand and by key, an address for each, and the box that finds a setting", async () => {
  await onAPlayedPage("page2-settings", ({ method }) => (method === "GET" ? [404, { error: "not here" }] : undefined), async (page) => {
    await drawPage(page, "members/settings", "settings", { user: MEMBER });
    const tab = (key) => page.locator(`#settings-tab-${key}`);
    const openTabs = () => page.locator("[role=tab][aria-selected=true]").evaluateAll((all) => all.map(({ id }) => id));
    const shownPanes = () => page.locator(".settings-group").evaluateAll((all) => all.filter((pane) => !pane.hidden).map((pane) => pane.dataset.settingsGroup));
    assert.deepEqual([await openTabs(), await shownPanes()], [["settings-tab-profile"], ["profile"]]);
    await tab("security").click();
    assert.deepEqual([await openTabs(), await shownPanes()], [["settings-tab-security"], ["security"]]);
    assert.equal(new URL(page.url()).search, "?settings=security");
    for (const [key, there] of [["End", "moderation"], ["ArrowDown", "profile"], ["ArrowUp", "moderation"], ["Home", "profile"], ["ArrowRight", "account"]]) {
      await page.keyboard.press(key);
      assert.ok(await focusIsOn(tab(there)), `${key} goes to ${there}`);
      assert.deepEqual([await shownPanes(), new URL(page.url()).search], [[there], `?settings=${there}`]);
    }
    const find = page.locator("#settings-filter-input");
    await find.fill(say("feed.squareCorners").toUpperCase());
    await eventually("the pane with it", async () => (await shownPanes()).join() === "appearance");
    await find.fill("there is no such thing");
    await says(page.locator(".settings-filter-status"), say("settings.filterEmpty"));
    assert.equal(await page.locator(".settings-filter-empty").isVisible(), true);
    assert.deepEqual(await shownPanes(), []);
    await page.locator(".settings-group").first().evaluate((pane) => {
      pane.append(Object.assign(document.createElement("section"), { className: "panel", id: "a-late-one", textContent: "came in later" }));
    });
    await eventually("a panel that comes in late is searched too", async () => !await page.locator("#a-late-one").isVisible() && await page.locator("#a-late-one").evaluate((node) => node.hidden));
    await page.locator("#a-late-one").evaluate((node) => node.remove());
    await tab("fun").click();
    assert.equal(await find.inputValue(), "", "a tab ends the search");
    assert.deepEqual(await shownPanes(), ["fun"]);
    assert.equal(await page.locator(".settings-filter-empty").isVisible(), false);
    const ids = await page.locator(".settings-panes section.panel").evaluateAll((all) => all.map(({ id }) => id));
    assert.equal(new Set(ids.filter(Boolean)).size, ids.length, "every panel has an address of its own");
    const taken = await page.evaluate(async () => {
      const { anchorFor } = await import("/js/members/settings.js");
      return [anchorFor("Émoji & you!", 1, new Set()), anchorFor("Same", 1, new Set(["settings-same", "settings-same-2"])), anchorFor("日本", 4, new Set())];
    });
    assert.deepEqual(taken, ["settings-e-moji-you", "settings-same-3", "settings-section-4"]);

    await page.setViewportSize({ width: 390, height: 800 });
    const isInRow = (key) => tab(key).evaluate((node) => {
      const [box, row] = [node.getBoundingClientRect(), node.parentElement.getBoundingClientRect()];
      return box.left >= row.left - 1 && box.right <= row.right + 1;
    });
    for (const key of ["moderation", "profile"]) {
      await page.evaluate((name) => history.replaceState(history.state, "", `/?settings=${name}`), key);
      await drawPage(page, "members/settings", "settings", { user: MEMBER });
      await eventually(`on a phone the row of tabs scrolls to ${key}`, () => isInRow(key));
    }

    await drawPage(page, "members/settings", "settings");
    await says(main(page).locator(".settings-sign-in p"), say("settings.signIn"));
  });
});
