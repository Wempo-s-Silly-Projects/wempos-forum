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

// The fun extras: their switches, the toy, the sketch pad, and confetti.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { guest } from "./deep-app-kit.js";
import { newMember, putPosts } from "./deep-read-kit.js";
import { unique, waitForFocus } from "./kit.js";

after(closeBrowser);

const moves = (page) => page.emulateMedia({ reducedMotion: "no-preference" });

test("the fun switches are remembered, and the secret keys open one toy that Escape takes away", async () => {
  const { person: me } = await newMember("player");
  await me.run("deep-app-toy", async () => {
    const page = me.page;
    const SECRET = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
    const toy = page.locator(".fun-toy");
    const type = async () => { for (const key of SECRET) await page.keyboard.press(key); };
    const typeOnPage = async () => {
      await page.locator("#main-content").evaluate((main) => { main.tabIndex = -1; main.focus({ preventScroll: true }); });
      await type();
      await me.settle();
    };
    await me.goto("/rules");
    await typeOnPage();
    assert.equal(await toy.count(), 0, "nothing that moves for who asked for less motion");
    await moves(page);
    await me.goto("/rules");
    await page.locator("#search-query").focus();
    await type();
    await me.settle();
    assert.equal(await toy.count(), 0, "not while typing");
    await typeOnPage();
    await toy.waitFor();
    await waitForFocus(toy.locator(".fun-toy-close"));
    await typeOnPage();
    assert.equal(await toy.count(), 1, "one is enough");
    await page.keyboard.press("Escape");
    assert.equal(await toy.count(), 0);
    assert.equal(await page.locator("body > canvas").count(), 0, "the sparks behind the mouse stay");
    await typeOnPage();
    await toy.waitFor();
    await toy.locator(".fun-toy-close").click();
    assert.equal(await toy.count(), 0);

    await openSettings(me, "fun");
    const box = (key) => page.locator(`#settings-pane-fun [data-fun-key="${key}"]`);
    await box("easterEggs").uncheck();
    await box("sketch").uncheck();
    await openSettings(me, "fun");
    const keys = ["confetti", "motion", "heroType", "sounds", "easterEggs", "sketch"];
    const on = [];
    for (const key of keys) if (await box(key).isChecked()) on.push(key);
    assert.deepEqual(on, keys.slice(0, 4), "remembered");
    await me.goto("/rules");
    await typeOnPage();
    assert.equal(await toy.count(), 0, "switched off");
    await me.goto("/");
    await page.locator("#post-create-new-body").waitFor();
    await me.settle();
    assert.equal(await page.locator(".fun-sketch-open").count(), 0);
    await me.expectClean("the toy");
  });
});

test("a sketch goes with the other pictures once something is drawn; a cleared one is empty again", async () => {
  const { person: me } = await newMember("artist");
  await me.run("deep-app-sketch", async () => {
    const page = me.page;
    await me.goto("/");
    const board = page.locator("dialog.fun-sketch[open]");
    const waiting = page.locator("form:has(#post-create-new-body) .composer-pending");
    await page.locator(".fun-sketch-open").click();
    await board.waitFor();
    await board.getByRole("button", { name: say("fun.sketchAttach") }).click();
    await me.settle();
    assert.deepEqual([await board.count(), await waiting.isVisible()], [1, false], "an empty one isn't attached");
    const { x, y } = await board.locator("canvas").boundingBox();
    const draw = async () => {
      await page.mouse.move(x + 40, y + 40);
      await page.mouse.down();
      await page.mouse.move(x + 120, y + 90, { steps: 5 });
      await page.mouse.up();
    };
    await draw();
    await board.getByRole("button", { name: say("fun.sketchClear") }).click();
    await board.getByRole("button", { name: say("fun.sketchAttach") }).click();
    await me.settle();
    assert.equal(await board.count(), 1, "cleared is empty again");
    await draw();
    await board.getByRole("button", { name: say("fun.sketchAttach") }).click();
    await board.waitFor({ state: "detached" });
    await waiting.waitFor();
    assert.match(await waiting.locator(".composer-pending-note").textContent(), /sketch\.png/);
    await me.expectClean("sketching");
  });
});

test("the welcome line is read out in one piece while it moves, and confetti comes once, for a higher badge", async () => {
  const { person: me, id } = await newMember("artist");
  await me.run("deep-app-confetti", async () => {
    const page = me.page;
    // The welcome line types itself and is read out in one piece.
    await moves(page);
    const canvas = page.locator(".fun-confetti-canvas");
    const visitor = await guest("hero-guest");
    await visitor.run("deep-app-hero", async () => {
      await moves(visitor.page);
      await visitor.goto("/");
      const title = visitor.page.locator(".personal-intro h1");
      await title.locator(".fun-hero-wave").waitFor();
      const name = await title.getAttribute("aria-label");
      assert.ok(name?.startsWith("Wempo's Forum: "), String(name));
      assert.equal(await visitor.page.getByRole("heading", { name, exact: true }).count(), 1);
    });

    const profile = async () => {
      await me.goto(`/users/${me.name}`);
      await page.locator(".profile-next-badge .fun-badge-art svg").waitFor();
      await me.settle();
    };
    await profile();
    assert.equal(await canvas.count(), 0, "the first badge isn't news");
    await putPosts(Array.from({ length: 20 }, () => ({ by: id, body: unique("many") })));
    await profile();
    await canvas.waitFor({ state: "attached" });
    await profile();
    assert.equal(await canvas.count(), 0, "once is enough");
    await me.expectClean("the party");
  });
});
