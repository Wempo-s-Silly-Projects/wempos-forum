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

// A thread that's much longer than the page: jumps to a word, a member, a
// date and the last place, only nearby replies on the page, half-written
// answers that survive it, the keyboard, and the way back.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { DAY, cardIds, newMember, now, putPosts } from "./deep-read-kit.js";
import { card, eventually, unique } from "./kit.js";

after(closeBrowser);

const LIST = ".replies-list";
const OLDER = '[data-action="load-older-replies"]';
const NEWER = '[data-action="load-newer-replies"]';
const MANY = 400;

/** 400 replies, one every six hours, with a few to look for. */
async function longThread() {
  const { person: me, username: myName, id: mine } = await newMember("reader");
  const { person: other, username: otherName, id: theirs } = await newMember("rarely");
  await other.close();
  const [post] = await putPosts([{ by: theirs, body: `${unique("huge")} talk`, age: 101 * DAY }]);
  const bodies = { 30: "a pangolin walks in", 200: "the pangolin again" };
  const replies = await putPosts(Array.from({ length: MANY }, (_, at) => ({
    by: at === 100 || at === 250 ? theirs : mine, under: post, body: bodies[at] ?? `talk ${at}`, age: 100 * DAY - at * DAY / 4, hidden: at === 120,
  })));
  const [under] = await putPosts([{ by: theirs, under: replies[60], body: "a quokka under a reply" }]);
  return { me, myName, otherName, post, replies, under };
}

const focused = (page) => page.evaluate(() => Number(globalThis.document.activeElement.closest("article.post-card")?.dataset.postId ?? 0));
const isAt = async (me, id) => {
  await eventually(`the page is at ${id}`, async () => await focused(me.page) === id);
  assert.ok(await card(me, id).evaluate((node) => { const { top, bottom } = node.getBoundingClientRect(); return bottom > 0 && top < globalThis.innerHeight; }), "and it's on the screen");
};
const inOrder = async (me) => {
  const ids = await cardIds(me, LIST);
  assert.deepEqual(ids, [...new Set(ids)].sort((one, two) => one - two), "each reply once, in order");
  assert.ok(ids.length <= 120, `${ids.length} replies on the page`);
  return ids;
};

test("jumps to a word, a member, a date, the first and the newest reply, without what's between", async () => {
  const { me, otherName, post, replies, under } = await longThread();
  await me.run("long-jumps", async () => {
    const { page } = me;
    await me.goto(`/posts/${post}`);
    await card(me, replies.at(-1)).waitFor();
    assert.deepEqual(await inOrder(me), replies.slice(-40));
    const form = page.locator(".thread-jump");
    const kind = form.locator("select");
    const what = form.locator("input");
    const status = form.locator(".thread-jump-status");
    const says = (key, params) => eventually(`it says ${key}`, async () => (await status.textContent()).includes(say(key, params)));

    await what.fill("PANGOLIN");
    await what.press("Shift+Enter");
    await isAt(me, replies[200]);
    assert.ok((await inOrder(me)).length <= 40, "only what's around it");
    assert.equal(new URL(page.url()).hash, `#reply-${replies[200]}`);
    if (await page.evaluate(() => Boolean(globalThis.CSS?.highlights))) assert.equal(await page.evaluate(() => globalThis.CSS.highlights.get("thread-jump-hit")?.size), 1);
    await what.press("Shift+Enter");
    await isAt(me, replies[30]);
    await what.press("Shift+Enter");
    await isAt(me, replies[200]);
    await says("threadJumps.around");
    await what.fill("quokka");
    await what.press("Enter");
    await isAt(me, under);
    await what.fill("nobody said this");
    await what.press("Enter");
    await says("threadJumps.nothingWord");

    await kind.selectOption("by");
    await what.fill(otherName);
    await what.press("Shift+Enter");
    await isAt(me, under);
    await kind.selectOption("at");
    const day = new Date((now() - 50 * DAY) * 1000);
    await what.fill([day.getFullYear(), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0")].join("-"));
    await form.locator(".thread-jump-go").click();
    await eventually("a reply of that day", async () => {
      const at = await card(me, await focused(page)).locator("time.post-time").first().getAttribute("datetime").catch(() => 0);
      return new Date(at).toDateString() === day.toDateString();
    });

    await page.locator(".thread-outline-toggle").click();
    await page.locator(".first-reply-jump").click();
    await isAt(me, replies[0]);
    assert.equal(await page.locator(OLDER).count(), 0);
    await page.locator(".latest-reply-jump").click();
    await isAt(me, replies.at(-1));
    assert.equal(await page.locator(NEWER).count(), 0);
    await inOrder(me);
    await page.goBack();
    await isAtScreen(me, replies[0]);
    await me.expectClean("jumping around");
  });
});

const isAtScreen = (me, id) => eventually(`${id} is on the screen`, () => card(me, id).evaluate((node) => {
  const { top, bottom } = node.getBoundingClientRect();
  return bottom > 0 && top < globalThis.innerHeight;
}).catch(() => false));

test("both ends load more and let the far end go, the page holds still, and a half-written answer survives", async () => {
  const { me, post, replies } = await longThread();
  await me.run("long-window", async () => {
    const { page } = me;
    await me.goto(`/posts/${post}#reply-${replies[200]}`);
    await isAt(me, replies[200]);
    const first = await inOrder(me);
    const list = page.locator(LIST);
    assert.equal(await list.getAttribute("role"), "feed");
    assert.deepEqual(await list.locator("> article").first().evaluate((node) => [node.ariaPosInSet, node.ariaSetSize]), ["1", "-1"]);

    await card(me, replies[200]).locator('[data-action="reply-to"]').click();
    const box = page.locator(`form[data-form="reply"][data-post-id="${replies[200]}"] textarea`);
    await box.fill("half an answer");
    const top = page.locator(OLDER);
    await top.scrollIntoViewIfNeeded();
    const held = card(me, first[0]);
    const before = (await held.boundingBox()).y;
    await top.click();
    await eventually("older ones", async () => (await cardIds(me, LIST))[0] < first[0]);
    assert.ok(Math.abs((await held.boundingBox()).y - before) < 3, "the page held still");
    for (let press = 0; press < 3; press += 1) {
      const [oldest] = await inOrder(me);
      await page.locator(OLDER).focus();
      await page.keyboard.press("Enter");
      await eventually("older ones", async () => (await cardIds(me, LIST))[0] < oldest);
    }
    assert.equal(await card(me, replies[200]).count(), 0, "it's far away now");
    assert.equal(await page.locator(NEWER).count(), 1);
    await page.locator(".unsent-reply-jump").click();
    await isAt(me, replies[200]);
    assert.equal(await box.inputValue(), "half an answer");
    assert.equal(await page.locator(".unsent-reply-jump").count(), 0);
    await inOrder(me);

    const newest = (await cardIds(me, LIST)).at(-1);
    await page.locator(NEWER).click();
    await eventually("newer ones", async () => (await cardIds(me, LIST)).at(-1) > newest);
    await inOrder(me);
    await me.expectClean("the edges");
  });
});

test("the next visit offers the last place, and an answer lands where it was sent", async () => {
  const { me, post, replies } = await longThread();
  await me.run("long-place", async () => {
    const { page } = me;
    await me.goto(`/posts/${post}#reply-${replies[150]}`);
    await isAt(me, replies[150]);
    await me.goto("/about");
    await me.goto(`/posts/${post}`);
    await card(me, replies.at(-1)).waitFor();
    await page.locator(".place-jump").click();
    await eventually("near the last place", async () => Math.abs(replies.indexOf(await focused(page)) - 150) <= 2);
    await page.locator(`form[data-form="reply"][data-post-id="${post}"] textarea`).fill("my own last word");
    await page.locator(`form[data-form="reply"][data-post-id="${post}"] button[type="submit"]`).click();
    await eventually("it's there", () => page.locator(LIST).getByText("my own last word").count());
    await inOrder(me);
    await me.expectClean("the last place");
  });
});
