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

// Small things while writing and sharing that only go wrong now and then: a
// slow answer that comes last, a mark that stays, words on a quote card that
// aren't the writer's, a second press, a card that was put away yesterday.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { DAY, HOUR, asks, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { card, cardControl, eventually, postAs, replyAs } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("a slow answer for fewer letters never covers the names for what's typed now", async () => {
  const [me, friend] = [await newMember("typing"), await newMember("mentioned")];
  await withPeople("late-names", [me.person, friend.person], async () => {
    const page = me.person.page;
    const post = await postAs(me.person, unique("say hi"));
    const few = friend.username.slice(0, -3);
    let answerLate;
    const asked = new Promise((resolve) => {
      void page.route(`**/api/search?q=${few.toLowerCase()}`, (route) => {
        answerLate = () => route.fulfill({ json: { users: [{ username: `${few}_too_late` }] } });
        resolve();
      });
    });
    await me.person.goto(`/posts/${post}`);
    const box = page.locator(`#reply-${post}-body`);
    const names = page.locator(".mention-picker:visible .mention-option");
    await box.focus();
    await box.pressSequentially(`hi @${few}`);
    await asked;
    await box.pressSequentially(friend.username.slice(-3));
    await names.getByText(`@${friend.username}`).waitFor();
    const arrived = page.waitForResponse((answer) => answer.url().endsWith(`q=${few.toLowerCase()}`));
    await answerLate();
    await (await arrived).finished();
    // The late names would be drawn within a few frames.
    await page.evaluate(async () => { for (let frame = 0; frame < 10; frame += 1) await new Promise((drawn) => { globalThis.requestAnimationFrame(drawn); }); });
    assert.deepEqual(await names.allTextContents(), [`@${friend.username}`], "the late answer covered the right one");
    await box.fill("");
  });
});

test("a poll marks both options that say the same, and forgets the marks once they differ", async () => {
  const { person } = await newMember("pollmarks");
  await withPeople("poll-marks", [person], async () => {
    const page = person.page;
    await person.goto("/");
    await page.locator('form:has(#post-create-new-body) [data-action="open-poll-dialog"]').click();
    await page.locator("#poll-dialog[open]").waitFor();
    const marked = () => page.locator('#poll-dialog input[aria-invalid="true"]').evaluateAll((boxes) => boxes.map(({ id }) => id));
    const warning = page.locator(".poll-duplicate");
    await page.fill("#poll-question", "which one?");
    await page.fill("#poll-option-1", "Pizza");
    await page.fill("#poll-option-2", "soup");
    await page.fill("#poll-option-3", " pizza ");
    await warning.waitFor();
    assert.deepEqual(await marked(), ["poll-option-1", "poll-option-3"]);
    assert.deepEqual(await page.locator(".poll-preview-option").allInnerTexts(), ["Pizza", "soup", "pizza"]);
    await page.fill("#poll-option-3", "salad");
    await warning.waitFor({ state: "hidden" });
    assert.deepEqual(await marked(), [], "a mark on options that are fine");
    await page.fill("#poll-option-2", "SALAD");
    await warning.waitFor();
    assert.deepEqual(await marked(), ["poll-option-2", "poll-option-3"], "only the two that are the same now");
    await page.locator('#poll-dialog [data-action="cancel-poll-dialog"]').first().click();
  });
});

test("a quote card holds the writer's own words, and staff can't make one of somebody else", async () => {
  const [writer, reader, admin] = [await newMember("quoted"), await newMember("quoter"), await openAdmin()];
  await withPeople("quote-cards", [admin, writer.person, reader.person], async () => {
    const page = reader.person.page;
    // Everything that gets drawn as text on any canvas of the page.
    await page.addInitScript(() => {
      globalThis.drawnText = [];
      const brush = globalThis.CanvasRenderingContext2D.prototype;
      const { fillText } = brush;
      brush.fillText = function drawAndKeep(text, ...where) {
        globalThis.drawnText.push(text);
        return fillText.call(this, text, ...where);
      };
    });
    const post = await postAs(admin, unique("what do you think"));
    const reply = await replyAs(writer.person, post, "> somebody said elephants\n\nbananas **are** better ||than plums||");
    const onlyQuote = await replyAs(writer.person, post, "> nothing but penguins");
    const drawn = async (id) => {
      await reader.person.goto(`/posts/${post}`);
      await (await cardControl(reader.person, id, ".quote-card-action")).click();
      await page.locator("dialog[open] canvas, dialog[open] img").first().waitFor();
      await eventually("nothing was drawn", async () => (await page.evaluate(() => globalThis.drawnText.join(" "))).includes(writer.username));
      return page.evaluate(() => globalThis.drawnText.join(" "));
    };
    const words = await drawn(reply);
    assert.match(words, /bananas/);
    assert.match(words, /\bare\b/);
    assert.doesNotMatch(words, /elephants/, "somebody else's words are on the card as the writer's");
    assert.doesNotMatch(words, /\*|plums/, "marks and covered words stay off it");
    assert.match(await drawn(onlyQuote), /penguins/, "a post of only a quote still has something to show");

    await admin.goto(`/posts/${post}`);
    await card(admin, reply).waitFor();
    assert.equal(await card(admin, reply).locator(".quote-card-action").count(), 0, "staff see more than others, so no card of somebody else");
    await (await cardControl(admin, post, ".quote-card-action")).waitFor();
  });
});

test("replying to a note on your wall counts the name, and a second press of send sends one reply", async () => {
  const [me, friend] = [await newMember("walled"), await newMember("visits")];
  await withPeople("counts-and-presses", [me.person, friend.person], async () => {
    const page = me.person.page;
    await asks(friend.person, "POST", `/api/users/${me.id}/wall`, { body: "hello there" }, 201);
    await me.person.goto(`/users/${me.username}`);
    const box = page.locator('form[data-form="wall-post"] textarea');
    const left = page.locator('form[data-form="wall-post"] [data-char-counter]');
    const full = await left.innerText();
    await page.locator(".wall-post", { hasText: "hello there" }).locator(".wall-reply").click();
    const said = await box.inputValue();
    assert.equal(said, `@${friend.username} `);
    const wanted = say("limits.charsLeft", { remaining: String(280 - said.length) });
    assert.equal(await left.innerText(), wanted, `the counter still says ${full}`);
    await box.fill("");

    const post = await postAs(friend.person, unique("one answer please"));
    await me.person.goto(`/posts/${post}`);
    const words = unique("only once");
    const sent = [];
    await page.route(`**/api/posts/${post}/replies`, async (route) => {
      if (route.request().method() === "POST") sent.push(route.request().url());
      await route.fallback();
    });
    await page.fill(`#reply-${post}-body`, words);
    const form = page.locator(`form[data-form="reply"][data-post-id="${post}"]`);
    // Two presses before the page gets a word in between.
    await me.person.write("POST", new RegExp(`^/api/posts/${post}/replies$`), () =>
      form.evaluate((node) => { node.requestSubmit(); node.requestSubmit(); }));
    await page.locator(".replies-list article.post-card", { hasText: words }).first().waitFor();
    const { replies } = await asks(friend.person, "GET", `/api/posts/${post}/replies`);
    assert.equal(replies.filter(({ body }) => body === words).length, 1, "the reply is there twice");
    assert.equal(sent.length, 1, "the second press asked the forum again");
  });
});

test("a welcome card put away yesterday stays away today, while it would still fit", async () => {
  const { person, id } = await newMember("secondday");
  await withPeople("second-day", [person], async () => {
    const page = person.page;
    const shown = page.locator(".newcomer-card");
    await changeRows(["UPDATE users SET created_at = ? WHERE id = ?", now() - 2 * DAY - HOUR, id]);
    await person.goto("/");
    await page.locator('.newcomer-card[data-card="onboard-say-hi"]').waitFor();
    await page.evaluate(([key, at]) => { localStorage.setItem(key, JSON.stringify({ "onboard-say-hi": at })); },
      [`forum-newcomer-dismissed:u${id}`, Date.now() - DAY * 1000]);
    await person.goto("/");
    await shown.waitFor();
    assert.match(await shown.getAttribute("data-card"), /^tips-/, "the card from yesterday is back");
  });
});

test("the replies on a page say how many answers each has, the hidden ones left out", async () => {
  const [me, owner] = [await newMember("counted"), await openOwner()];
  await withPeople("answers-counted", [owner, me.person], async () => {
    const post = await postAs(me.person, unique("count these"));
    const [busy, quiet] = [await replyAs(me.person, post, "a busy one"), await replyAs(me.person, post, "a quiet one")];
    await replyAs(me.person, busy, "one");
    const gone = await replyAs(me.person, busy, "two");
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", gone]);
    const counts = async (path, list) => (await asks(me.person, "GET", path))[list].map(({ id, subReplyCount }) => [id, subReplyCount]);
    const wanted = [[busy, 1], [quiet, 0]];
    assert.deepEqual(await counts(`/api/posts/${post}/replies`, "replies"), wanted, "a further page of replies");
    assert.deepEqual((await asks(me.person, "GET", `/api/posts/${post}`)).replies.map(({ id, subReplyCount }) => [id, subReplyCount]), wanted, "the opened post");
    assert.deepEqual((await asks(me.person, "GET", `/api/posts/${busy}/replies`)).replies.length, 1);
  });
});

test("the forum's own list masks a swear for everybody, and leaves words alone that only look like one", async () => {
  const [writer, reader] = [await newMember("swears"), await newMember("reads")];
  await withPeople("built-in-words", [writer.person, reader.person], async () => {
    const post = await postAs(writer.person, "well fuck that, said the cocky clock");
    const reply = await replyAs(writer.person, post, "FUCK, once more");
    await reader.person.goto(`/posts/${post}`);
    const words = await card(reader.person, post).innerText();
    assert.match(words, /well #### that, said the cocky clock/);
    assert.match(await card(reader.person, reply).innerText(), /####, once more/);
    const { body, replies } = await asks(reader.person, "GET", `/api/posts/${post}`);
    assert.doesNotMatch(JSON.stringify([body, replies]), /fuck/i, "nor in what the page gets");
  });
});
