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

// What goes along with a post: pictures, a poll, and replies that wait for a
// line.
/* global dispatchEvent, document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { BASE_URL, closeBrowser } from "./browser.js";
import { asks, newMember, putPosts } from "./deep-read-kit.js";
import { card, eventually, expectStatus, unique, uniquePicture } from "./kit.js";

after(closeBrowser);

const FIELD = "#post-create-new-body";
const wrongPicture = (key, name, more = {}) => say(key, { name, ...more });

test("pictures: three at most with the library's, ten megabytes, real ones only, and without where they were taken", async () => {
  const { person: me } = await newMember("painter");
  await me.run("deep-app-pictures", async () => {
    const page = me.page;
    const gifs = ["a", "b", "c", "d"].map((letter, index) => ({ id: `${letter.repeat(8)}-0000-4000-8000-000000000000`, url: "/icons/icon-192.png", useCount: index }));
    await page.route("**/api/gifs", (route) => route.fulfill({ json: { gifs } }));
    await page.route("**/api/gifs/*", (route) => route.fulfill({ body: uniquePicture().buffer, contentType: "image/png" }));
    await me.goto("/");
    const form = page.locator(`form:has(${FIELD})`);
    const input = form.locator('[data-composer-input="images"]');
    const files = form.locator(".composer-file");
    const tooMany = (name) => wrongPicture("attachments.tooMany.other", name, { count: 3 });
    // The page's own error line, read and put away.
    const complaint = async () => {
      await eventually("a word about it", async () => (await me.errorLine()) !== "");
      const line = await me.errorLine();
      await page.evaluate(async () => (await import("/js/core/dom.js")).setMessage());
      return line;
    };
    const pickGifs = async (...places) => {
      await form.locator('[data-action="open-gif-picker"]').click();
      const dialog = page.locator("#gif-picker[open]");
      await dialog.waitFor();
      const recent = await dialog.locator("#gif-recents .gif-grid-item").evaluateAll((items) => items.map(({ dataset }) => dataset.gifId[0]));
      for (const place of places) await dialog.locator(`[data-gif-id^="${place}"]`).click();
      await dialog.locator('[data-action="confirm-gif-picker"]').click();
      await dialog.waitFor({ state: "detached" });
      return recent;
    };
    assert.deepEqual(await pickGifs("a"), []);
    assert.deepEqual(await pickGifs("c"), ["a"]);
    await input.setInputFiles([uniquePicture("one.png"), uniquePicture("two.png")]);
    assert.equal(await complaint(), tooMany("two.png"), "two from the library leave one place");
    assert.equal(await files.count(), 1);
    await input.setInputFiles([uniquePicture("three.png")]);
    assert.equal(await complaint(), tooMany("three.png"));
    await form.locator(".gif-remove").first().click();
    assert.deepEqual(await pickGifs("b"), ["c", "a"], "the last one used comes first");
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((name) => name.startsWith("forum-gallery-recents")).map((name) => name.replace(/\d+$/, "N"))), ["forum-gallery-recents:uN"]);
    for (const left of [2, 1, 0]) {
      await form.locator(".gif-remove, .composer-file-remove").first().click();
      assert.equal(await form.locator(".gif-remove, .composer-file-remove").count(), left);
    }

    const megabytes = (count, extra) => Buffer.concat([uniquePicture().buffer, Buffer.alloc(count * 1024 * 1024 + extra - uniquePicture().buffer.length)]);
    await input.setInputFiles([{ name: "ten.png", mimeType: "image/png", buffer: megabytes(10, 0) }]);
    assert.equal(await files.count(), 1, "ten is fine");
    await files.locator(".composer-file-remove").click();
    await input.setInputFiles([{ name: "big.png", mimeType: "image/png", buffer: megabytes(10, 1) }, { name: "drawing.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") }]);
    assert.equal(await complaint(), `${wrongPicture("attachments.tooLarge", "big.png", { limit: "10 MiB" })} ${wrongPicture("attachments.wrongType", "drawing.svg")}`);
    assert.equal(await files.count(), 0);

    // Called a picture, but it's a page: found out before it leaves.
    const sent = [];
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/posts")) sent.push(request.url()); });
    await page.fill(FIELD, unique("fake"));
    await input.setInputFiles([{ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("<html>not a picture</html>") }]);
    await form.locator("button[type=submit]").click();
    assert.equal(await complaint(), wrongPicture("attachments.wrongType", "fake.png"));
    assert.deepEqual(sent, []);

    const photos = await page.evaluate(async () => {
      const { prepareImageUpload } = await import("/js/core/upload-prep.js");
      const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
      canvas.getContext("2d").fillRect(0, 0, 20, 20);
      const drawn = new Uint8Array(await (await new Promise((done) => { canvas.toBlob(done, "image/jpeg"); })).arrayBuffer());
      // What a phone writes in a photo: 52 degrees north, 5 degrees east.
      const long = (number) => [number & 255, (number >> 8) & 255, (number >> 16) & 255, number >>> 24];
      const entry = (tag, type, count, value) => [tag & 255, tag >> 8, type, 0, ...long(count), ...value];
      const places = [52, 1, 0, 1, 0, 1, 5, 1, 0, 1, 0, 1].flatMap(long);
      const tiff = [73, 73, 42, 0, ...long(8), 1, 0, ...entry(0x8825, 4, 1, long(26)), ...long(0),
        4, 0, ...entry(1, 2, 2, [78, 0, 0, 0]), ...entry(2, 5, 3, long(80)), ...entry(3, 2, 2, [69, 0, 0, 0]), ...entry(4, 5, 3, long(104)), ...long(0), ...places];
      const notes = [...new TextEncoder().encode("Exif"), 0, 0, ...tiff];
      const withPlace = (rest) => new File([new Uint8Array([255, 216, 255, 225, (notes.length + 2) >> 8, (notes.length + 2) & 255, ...notes, ...rest])], "walk.jpg", { type: "image/jpeg" });
      const holds = async (file) => new TextDecoder("latin1").decode(await file.arrayBuffer()).includes("Exif");
      const whole = withPlace(drawn.subarray(2));
      const prepared = await prepareImageUpload(whole);
      const broken = await prepareImageUpload(withPlace([255, 217])).then(() => "went on", (error) => error.message);
      const gif = new File([new TextEncoder().encode("GIF89a and more bytes")], "x.gif", { type: "image/gif" });
      const noGif = await prepareImageUpload(gif, { accept: ["image/png"], wrongType: () => "no gifs" }).then(() => "went on", (error) => error.message);
      return { before: await holds(whole), after: await holds(prepared), type: prepared.type, name: prepared.name, broken, noGif };
    });
    assert.deepEqual(photos, { before: true, after: false, type: "image/jpeg", name: "walk.jpg", broken: wrongPicture("attachments.locationKept", "walk.jpg"), noGif: "no gifs" });
    await me.expectClean("the pictures");
  });
});

test("the poll window: a closing time goes along, cancel keeps your words, and a poll that fails is said", async () => {
  const { person: me } = await newMember("pollster");
  await me.run("deep-app-poll", async () => {
    const page = me.page;
    await me.goto("/");
    const dialog = page.locator("#poll-dialog[open]");
    const fill = async (facts) => { for (const [name, text] of Object.entries(facts)) await page.fill(`#poll-${name}`, text); };
    await page.click('[data-action="open-poll-dialog"]');
    await dialog.waitFor();
    assert.equal(await page.locator(".poll-preview-empty").textContent(), say("composer.pollPreviewEmpty"));
    await fill({ question: "tea or coffee?", "option-1": "tea", "option-2": "coffee", "option-4": "neither" });
    await dialog.locator('[data-action="cancel-poll-dialog"]').click();
    await dialog.waitFor({ state: "detached" });
    await page.click('[data-action="open-poll-dialog"]');
    assert.equal(await page.inputValue("#poll-question"), "tea or coffee?", "cancel keeps the words");
    await page.selectOption("#poll-closes", "86400");
    await dialog.locator("button[type=submit]").click();
    await expectStatus(me, say("composer.pollAttached"));
    await page.click('[data-action="open-poll-dialog"]');
    assert.deepEqual([await page.inputValue("#poll-question"), await page.inputValue("#poll-closes")], ["", ""], "one that's on the post is out of the window");
    await dialog.locator('[data-action="cancel-poll-dialog"]').click();
    const send = async (words) => {
      await page.fill(FIELD, words);
      await page.locator(`form:has(${FIELD}) button[type=submit]`).click();
      await page.waitForURL(/\/posts\/\d+$/);
      return Number(new URL(page.url()).pathname.split("/")[2]);
    };
    const id = await send(unique("polled"));
    await expectStatus(me, say("composer.postLive"));
    const { poll } = await asks(me, "GET", `/api/posts/${id}`);
    assert.deepEqual([poll.question, poll.options.map(({ label }) => label)], ["tea or coffee?", ["tea", "coffee", "neither"]]);
    const hours = (Date.parse(poll.closesAt) - Date.now()) / 3_600_000;
    assert.ok(hours > 23.9 && hours <= 24.01, `closes in ${hours} hours`);
    await me.expectClean("the poll");

    await me.goto("/");
    await page.click('[data-action="open-poll-dialog"]');
    await fill({ question: "and now?", "option-1": "yes", "option-2": "no" });
    await dialog.locator("button[type=submit]").click();
    me.allow({ method: "POST", path: /^\/api\/posts\/\d+\/poll$/, status: 400 });
    await page.route(/\/api\/posts\/\d+\/poll$/, (route) => route.fulfill({ status: 400, json: { error: "no" } }));
    const other = await send(unique("polled"));
    await expectStatus(me, say("composer.postLivePollFailed"));
    await card(me, other).waitFor();
    await me.expectClean("a poll that failed");
  });
});

test("a reply that waited: a clear no stays to be thrown away, and one that was deleted since is just gone", async () => {
  const { person: me, id } = await newMember("waiter");
  await me.run("deep-app-waiting", async () => {
    const page = me.page;
    const [post] = await putPosts([{ by: id, body: unique("tunnel") }]);
    await me.goto(`/posts/${post}`);
    const box = page.locator(`#reply-${post}-body`);
    const waiting = page.locator(".pending-reply");
    const status = page.locator(".pending-reply-status");
    const path = new RegExp(`/api/posts/${post}/replies$`);
    // Always the same route: the page sends again by itself, and between two of them it would really be posted.
    let answer = (route) => route.fallback();
    await page.route(path, (route) => (route.request().method() === "POST" ? answer(route) : route.fallback()));
    const answers = (next) => { answer = next; };
    const back = () => page.evaluate(() => { dispatchEvent(new Event("online")); });
    const waits = async (words) => {
      answers((route) => route.abort("internetdisconnected"));
      await box.fill(words);
      await page.locator(`form[data-form="reply"][data-post-id="${post}"] button[type=submit]`).click();
      await waiting.filter({ hasText: words }).waitFor();
      assert.equal(await status.textContent(), say("offline.waitingToSend"));
      assert.equal(await box.inputValue(), "");
    };
    await waits("first words");
    // Trouble on the server's side isn't a no.
    me.allow({ method: "POST", path, status: 503, maybe: true });
    let tries = 0;
    answers((route) => { tries += 1; return route.fulfill({ status: 503, json: { error: "busy" } }); });
    await waiting.evaluate((card) => { card.id = "before-it-was-tried"; });
    await back();
    await eventually("it was tried", async () => tries > 0);
    await page.locator("#before-it-was-tried").waitFor({ state: "detached" });
    assert.equal(await status.textContent(), say("offline.stillWaiting", { reason: "busy" }));
    me.allow({ method: "POST", path, status: 423 });
    answers((route) => route.fulfill({ status: 423, json: { error: "this post is locked." } }));
    // Nothing starts while the page is still sending, so it's told again until it did.
    await eventually("the no is there", async () => (await back(), await status.textContent()) === say("offline.sendFailed", { reason: "this post is locked." }));
    await page.reload();
    await waiting.waitFor();
    assert.equal(await waiting.locator(".pending-reply-body").textContent(), "first words");
    page.once("dialog", (dialog) => dialog.accept());
    await waiting.getByRole("button", { name: say("offline.discard") }).click();
    await waiting.waitFor({ state: "detached" });
    await page.reload();
    await box.waitFor();
    await me.settle();
    assert.equal(await waiting.count(), 0, "thrown away for good");

    await waits("second words");
    me.allow({ method: "POST", path, status: 410 });
    answers((route) => route.fulfill({ status: 410, json: { error: "gone" } }));
    await eventually("the reply is gone", async () => (await back(), await waiting.count()) === 0);
    assert.equal(new URL(page.url()).href, `${BASE_URL}/posts/${post}`);
    await me.expectClean("replies that waited");
  });
});
