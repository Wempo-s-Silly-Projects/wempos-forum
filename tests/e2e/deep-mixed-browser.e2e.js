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
// SPDX-FileCopyrightText: 2026 ItsWempo

// What the page keeps and says by itself: which buttons are on, which paper a
// colour is hard to read on, whose connection it has, old words next to new
// ones, the newest posts for a trip without a line.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say } from "./account-kit.js";
import { Person, closeBrowser } from "./browser.js";
import { asks, newMember, unique, withPeople } from "./deep-staff-kit.js";
import { card, cardControl, eventually, postAs, replyAs, saves } from "./kit.js";

after(closeBrowser);

test("a button that is on says so to a screen reader, and one that is off says that", async () => {
  const { person } = await newMember("pressed");
  await withPeople("pressed-buttons", [person], async () => {
    const post = await postAs(person, unique("keep this one"));
    await person.goto(`/posts/${post}`);
    const buttons = [[".bookmark-toggle", "PUT", /\/bookmark/], [".subscribe-toggle", "POST", /\/subscribe/], [".thread-mute-toggle", "PUT", /\/mute/]];
    const isOn = (button) => button.evaluate((node) => node.getAttribute("aria-checked") ?? node.getAttribute("aria-pressed"));
    for (const [selector, method, path] of buttons) {
      const before = await isOn(await cardControl(person, post, selector));
      assert.equal(before, "false", `${selector} starts off`);
      await saves(person, `pressing ${selector}`, method, path, async () => (await cardControl(person, post, selector)).click());
      await eventually(`${selector} still says ${before}`, async () => await isOn(card(person, post).locator(selector).first()) === "true");
      await person.goto(`/posts/${post}`);
      assert.equal(await isOn(await cardControl(person, post, selector)), "true", `${selector} after a reload`);
    }
  });
});

test("a colour is checked against what it's painted on: text on both papers, a banner under white", async () => {
  const { person } = await newMember("papers");
  await withPeople("colour-papers", [person], async () => {
    const page = person.page;
    await openSettings(person, "profile");
    const says = async (selector, colour, key) => {
      const field = page.locator(selector);
      const note = page.locator(`${selector} + .profile2-contrast-note, .clr-field:has(${selector}) + .profile2-contrast-note, .clr-field:has(${selector}) .profile2-contrast-note`).first();
      await field.evaluate((box, value) => { box.value = value; box.dispatchEvent(new Event("input", { bubbles: true })); }, colour);
      if (!key) return assert.ok(await note.isHidden(), `${colour} is fine here`);
      const [start] = say(key, { ratio: "#" }).split("#");
      return note.getByText(start).waitFor();
    };
    await page.locator(".profile2-contrast-note").first().waitFor({ state: "attached" });
    await says(".accent-color-input", "#fff2a8", "profile2.contrastLight");
    await says(".accent-color-input", "#1a2a6c", "profile2.contrastDark");
    await says("#profile-banner-color", "#fff2a8", "profile2.contrastBanner");
    await says("#profile-banner-color", "#1a2a6c", null);
  });
});

test("every legal page says when it was last changed", async () => {
  const visitor = await Person.open("visitor");
  await withPeople("legal-dates", [visitor], async () => {
    for (const id of ["terms", "privacy", "copyright", "take-it-down"]) {
      await visitor.goto(`/${id}`);
      const [start] = say("pages.rulesUpdated", { date: "#" }).split("#");
      const line = visitor.page.getByText(start).first();
      await line.waitFor();
      assert.match(await line.innerText(), /[A-Z][a-z]+ \d{1,2}, 20\d\d/, `${id} has a real date`);
    }
  });
});

test("old words from before are replaced by the new ones, in every place a draft is kept", async () => {
  const { person, id } = await newMember("drafting");
  await withPeople("draft-places", [person], async () => {
    const page = person.page;
    const post = await postAs(person, unique("answer me later"));
    const key = `forum-draft:u${id}:reply:${post}`;
    await person.goto("/about");
    // What a browser without a database once kept.
    await page.evaluate((name) => { localStorage.setItem(name, JSON.stringify({ body: "the old words", savedAt: Date.now() - 1000 })); }, key);
    await person.goto(`/posts/${post}`);
    const box = page.locator(`#reply-${post}-body`);
    await eventually("the old words didn't come back", async () => await box.inputValue() === "the old words");
    await box.fill("the new words");
    await eventually("the old words are still on the device", () => page.evaluate((name) => localStorage.getItem(name) === null, key));
    await person.goto(`/posts/${post}`);
    await eventually("the new words didn't come back", async () => await box.inputValue() === "the new words");
    // Both places have something: the last thing that was written wins.
    await page.evaluate((name) => { localStorage.setItem(name, JSON.stringify({ body: "older still", savedAt: Date.now() - 3_600_000 })); }, key);
    await person.goto(`/posts/${post}`);
    await eventually("the older words came back", async () => await box.inputValue() === "the new words");
    await box.fill("");
  });
});

test("fifty posts are kept for a trip without a line: the newest ones", async () => {
  const { person } = await newMember("packing");
  await withPeople("kept-posts", [person], async () => {
    const page = person.page;
    const post = await postAs(person, unique("take me along"));
    await person.goto("/");
    const kept = () => page.evaluate(async () => {
      const store = await import("/js/core/offline-store.js");
      return (await store.savedThreads()).map((thread) => thread.id);
    });
    const [first, count] = [900_000_000, 50];
    // As if this member had opened that many posts before, the first one longest ago.
    await eventually("the page never knew whose copies these are", () => page.evaluate(async () => (await import("/js/core/offline-store.js")).currentOwner() !== null));
    await page.evaluate(async ([from, many]) => {
      const store = await import("/js/core/offline-store.js");
      for (let at = 0; at < many; at += 1) await store.saveThread({ id: from + at, visibility: "public", replies: [] }, Date.now() - (many - at) * 1000);
    }, [first, count]);
    assert.equal((await kept()).length, count);
    // The page's own check that these may still be seen would drop made-up ones.
    await page.route("**/api/posts/still-visible", async (route) => {
      const { threads } = route.request().postDataJSON();
      await route.fulfill({ json: { threads: threads.map((thread) => ({ ...thread, visible: true })) } });
    });
    await person.goto(`/posts/${post}`);
    await eventually("the post that was just opened isn't kept", async () => (await kept())[0] === post);
    const ids = await kept();
    assert.equal(ids.length, count);
    assert.ok(!ids.includes(first), "the oldest one made room");
    assert.ok(ids.includes(first + 1) && ids.includes(first + count - 1));
  });
});

test("whoever asks after a change gets a new answer, not the one that was on its way", async () => {
  const { person } = await newMember("asking");
  await withPeople("shared-answers", [person], async () => {
    const page = person.page;
    await person.goto("/about");
    // Nobody gets an answer until everybody has asked.
    const asked = [];
    let open;
    const opened = new Promise((done) => { open = done; });
    await page.route("**/api/setup/status", async (route) => {
      const answer = asked.push(route);
      await opened;
      await route.fulfill({ json: { answer } });
    });
    await page.route("**/api/a-small-change", (route) => route.fulfill({ json: {} }));
    await page.evaluate(async () => {
      const { api } = await import("/js/core/api.js");
      const ask = () => api("/api/setup/status");
      globalThis.asking = [ask(), ask()];
      await api("/api/a-small-change", { method: "POST", body: {} });
      globalThis.asking.push(ask());
    });
    try {
      await eventually(() => `${asked.length} questions went out, not 2`, () => Promise.resolve(asked.length === 2));
    } finally {
      open();
    }
    const [first, together, after] = await page.evaluate(async () => (await Promise.all(globalThis.asking)).map(({ answer }) => answer));
    // Which of the two questions arrives first is up to the browser.
    assert.deepEqual([first === together, first === after], [true, false], "two that ask together share one, the one after the change doesn't");
  });
});

test("a diagram with a typo stays code, and the next one is still drawn", async () => {
  const { person } = await newMember("diagrams");
  await withPeople("diagram-typo", [person], async () => {
    const page = person.page;
    const post = await postAs(person, "```mermaid\ngraph TD; A--\n```\n\nand\n\n```mermaid\ngraph TD; First-->Second\n```");
    await person.goto(`/posts/${post}`);
    await card(person, post).locator(".post-mermaid").first().waitFor();
    assert.equal(await card(person, post).locator(".post-mermaid").count(), 1);
    await card(person, post).locator("pre:visible", { hasText: "A--" }).waitFor();
    await page.locator(".post-mermaid", { hasText: "First" }).waitFor();
  });
});

test("a page that hears its member signed out elsewhere starts a visitor's connection: no bell for somebody who left", async () => {
  const [me, friend] = [await newMember("leaves"), await newMember("rings")];
  await withPeople("whose-connection", [me.person, friend.person], async () => {
    const page = me.person.page;
    const post = await postAs(me.person, unique("answer this"));
    const hellos = [];
    page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => {
      if (String(payload).includes('"hello"')) hellos.push(JSON.parse(payload));
    }));
    await me.person.goto("/");
    await eventually("no connection", () => Promise.resolve(hellos.length === 1));
    assert.equal(hellos[0].unread, 0, "a member hears how many alerts wait");
    await page.evaluate(() => { globalThis.stillHere = true; });
    await asks(me.person, "POST", "/api/auth/logout", {}, 204);
    await page.locator(`article.post-card[data-post-id="${post}"] a[href="/posts/${post}"]`).first().click();
    await page.locator('a[href^="/signin"]').first().waitFor();
    await eventually("the page kept the connection of who left", () => Promise.resolve(hellos.length === 2));
    assert.equal(hellos[1].unread ?? null, null, "a visitor has no alerts");
    assert.equal(await page.evaluate(() => globalThis.stillHere), true, "no reload");
    await replyAs(friend.person, post, "here you go");
    await page.getByText("here you go").first().waitFor();
    assert.equal(await page.locator("#notification-bell [data-notification-count]").filter({ visible: true }).count(), 0);
  });
});
