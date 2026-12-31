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

// Shared steps for the member-posts specs (not a spec itself: no .e2e.js).
// Setup helpers call the API straight from a person's page and are only for
// preconditions; every action a spec checks goes through the real buttons.
import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { crc32, deflateSync } from "node:zlib";
import { applyWordFilter, containsFilteredWord } from "../../api/filter.js";
import { BUILTIN_FILTER_WORDS } from "../../api/filterstore.js";
import { ADMIN_URL, Person, STEP_MS } from "./browser.js";
import { callAs, signUp } from "./people.js";
import { ROOT } from "./server.js";

export const PICTURE = join(ROOT, "tests", "e2e", "files", "pic.png");

// No digits: seven in a row look like a phone number, which a post may not have.
// No b or c: those two alone can spell a word the filter refuses, and a spec that cuts
// or glues a name does it after the look below.
const TAG_LETTERS = "dfghjklmnpqrvwxz";
const TAG_LENGTH = 10;
const HARMLESS_TAG = "dfdfdfdfdf";

// A username or body tag that no other spec (or rerun) will pick. Random letters
// are a swear to the word filter now and then, and then sign-up says no: draw again.
// Tags get the stricter look (a word anywhere inside), so the random part may not add
// one. A prefix it refuses with any ending ("shared pass") is only used where that's fine.
export function unique(prefix) {
  const tag = Array.from({ length: TAG_LENGTH }, () => TAG_LETTERS[randomInt(TAG_LETTERS.length)]).join("");
  const name = `${prefix}_${tag}`;
  const refused = (text) => containsFilteredWord(text, BUILTIN_FILTER_WORDS);
  const fine = applyWordFilter(name, BUILTIN_FILTER_WORDS) === name && (!refused(name) || refused(`${prefix}_${HARMLESS_TAG}`));
  return fine ? name : unique(prefix);
}

// A brand-new member, signed up through the real form, for anything whose
// state other specs could disturb (notifications, bookmarks, reports).
export async function freshMember(prefix) {
  const username = unique(prefix);
  const person = await Person.open(username);
  await signUp(person, username);
  return { person, username };
}

// Setup only: a root post or a reply made through the API.
export async function postAs(person, body, board = "general") {
  const made = await callAs(person, "POST", "/api/posts", { body, board });
  assert.equal(made.status, 201, `setup post: ${JSON.stringify(made)}`);
  return Number(made.data.id);
}

export async function replyAs(person, targetId, body) {
  const made = await callAs(person, "POST", `/api/posts/${targetId}/replies`, { body });
  assert.equal(made.status, 201, `setup reply: ${JSON.stringify(made)}`);
  return Number(made.data.id);
}

// A visitor's lists may be up to a minute old (api/core/edge-cache.js), so one
// that another spec's visitor just read can miss what this spec made. A
// deleted post makes the forum drop those copies at once.
export async function freshForVisitors(person) {
  const id = await postAs(person, "gone in a second");
  const gone = await callAs(person, "DELETE", `/api/posts/${id}`);
  assert.equal(gone.status, 200, `setup delete: ${JSON.stringify(gone)}`);
}

/**
 * Runs in the page: the status an address answers with. Always read the whole
 * answer, too: to the browser one nobody read is still on its way, and then
 * settle() waits for it until time is up.
 */
export async function statusAt(address) {
  const answer = await fetch(address, { cache: "no-store" });
  await answer.arrayBuffer();
  return answer.status;
}

export function card(person, postId) {
  return person.page.locator(`article.post-card[data-post-id="${postId}"]`).first();
}

// Opens a list of posts and says whether this one is in it. Other specs post at
// the same time and a page holds twenty, so it loads older posts until a whole
// page is older than this one: then a "no" is a real no. (One old post further up
// doesn't count, a new reply lifts those.)
export async function isListed(person, postId, path = "/") {
  await person.goto(path);
  const cards = person.page.locator("article.post-card");
  const older = person.page.locator('[data-action="load-more"]');
  for (let seen = 0; ;) {
    await cards.nth(seen).waitFor();
    const ids = await cards.evaluateAll((all) => all.map((one) => Number(one.dataset.postId)));
    if (ids.includes(postId)) return true;
    if (ids.slice(seen).every((id) => id < postId) || await older.count() === 0) return false;
    seen = ids.length;
    await older.click();
  }
}

// A control on a card: in sight, or tucked into the card's More menu (the
// thread root's grouped More or a reply's ⋯ menu). Opens the menu if needed.
// After an action the page redraws the card and may open More again by itself,
// so the menu is only clicked while it says it's closed.
export async function cardControl(person, postId, selector) {
  const target = card(person, postId).locator(selector).first();
  await card(person, postId).waitFor();
  await target.waitFor({ state: "attached" });
  await openUntilSeen(target, card(person, postId).locator(':is(.post-more-toggle, .thread-more-toggle)[aria-expanded="false"]').first());
  return target;
}

// Opens closed menus until the target is in sight. The page can open one by
// itself between the look and the click: then there's nothing closed left to
// click, and the next look finds the target.
export async function openUntilSeen(target, closedMenu) {
  const deadline = Date.now() + STEP_MS;
  while (!(await target.isVisible()) && Date.now() < deadline) {
    if (await closedMenu.isVisible()) await closedMenu.click({ timeout: 1000 }).catch(() => undefined);
    await target.waitFor({ state: "visible", timeout: 250 }).catch(() => undefined);
  }
  await target.waitFor({ state: "visible" });
}

// Posts a reply through the thread's own reply box; returns the new id.
export async function replyInThread(person, threadId, body) {
  const page = person.page;
  const form = page.locator(`form[data-form="reply"][data-post-id="${threadId}"]`);
  await page.fill(`#reply-${threadId}-body`, body);
  const made = await person.write("POST", new RegExp(`^/api/posts/${threadId}/replies$`), () =>
    form.locator("button[type=submit]").click());
  assert.equal(made.status, 201, `replying: ${made.text}`);
  return Number((made.json()).id);
}

export async function expectStatus(person, text) {
  await person.page.locator("#status-message", { hasText: text }).waitFor();
}

// Looks again until it's so, for what no locator can wait for (a box's value).
export async function eventually(what, check) {
  const deadline = Date.now() + STEP_MS;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, typeof what === "string" ? what : what());
    await delay(50);
  }
}

/** Waits until the keyboard is on this. A closing window hands it back a moment after it's gone. */
export const waitForFocus = (locator, what = `the keyboard isn't on ${locator}`) =>
  eventually(what, () => locator.evaluate((node) => node === node.ownerDocument.activeElement));

// What's in every box a locator finds.
export async function valuesOf(boxes) {
  return await boxes.evaluateAll((found) => found.map((box) => box.value));
}

// Clicks something that opens a browser prompt or confirm, and answers it the
// way a person would: text for a prompt, true/false for a confirm, null to
// cancel. (browser.js says yes to every other dialog with an empty answer.)
export async function answering(person, answers, step) {
  const waiting = [...answers];
  person.page.removeAllListeners("dialog");
  const reply = (dialog) => {
    const answer = waiting.shift();
    void (answer === undefined || answer === null || answer === false
      ? dialog.dismiss() : dialog.accept(typeof answer === "string" ? answer : undefined));
  };
  person.page.on("dialog", reply);
  try {
    const result = await step();
    // Some buttons load their part of the page first, then ask.
    await eventually(() => `questions the page never asked: ${JSON.stringify(waiting)}`, () => Promise.resolve(waiting.length === 0));
    return result;
  } finally {
    person.page.off("dialog", reply);
    person.page.on("dialog", (dialog) => { void dialog.accept(); });
  }
}

// A write that must have worked, with the page clean afterwards.
export async function saves(person, step, method, path, action) {
  const answer = await person.write(method, path, action);
  assert.ok(answer.ok, `${step}: ${answer.status} ${answer.text}`);
  await person.expectClean(step);
  return answer;
}

// Waits until a field holds what a click puts there: the code behind a button
// is fetched on its first click.
export async function holds(field, wanted, message) {
  const deadline = Date.now() + STEP_MS;
  while (!wanted.test(await field.inputValue()) && Date.now() < deadline) await field.page().waitForTimeout(50);
  assert.match(await field.inputValue(), wanted, message);
}

// The server's own no: a person with no button for it calls the route anyway.
export async function refused(person, step, method, path, body, status) {
  person.allow({ method, path: new RegExp(`^${path.split("?")[0]}$`), status });
  const answer = await callAs(person, method, path, body);
  assert.equal(answer.status, status, `${step} must be refused: ${JSON.stringify(answer)}`);
  await person.settle();
  await person.expectClean(step);
}

// Signs a staff member in on the admin host and opens one desk page.
export async function openDeskPage(person, path) {
  await person.page.goto(ADMIN_URL + path, { waitUntil: "domcontentloaded" });
  await person.settle();
  const signIn = person.page.locator('a[href^="/admin-handoff/start"]');
  await signIn.or(person.page.locator(".desk-shell")).first().waitFor();
  if (await signIn.count()) {
    await signIn.first().click();
    await person.page.locator(".desk-shell").waitFor();
    await person.page.goto(ADMIN_URL + path, { waitUntil: "domcontentloaded" });
  }
  await person.page.locator(".desk-shell").waitFor();
  await person.settle();
}

// The alerts page of a person: its rows, unread ones first told apart.
export function alertRow(person, text) {
  return person.page.locator(".notifications-panel .notification-item", { hasText: text });
}

// A small real PNG nobody has uploaded before (the forum keeps one copy per
// picture, so a second upload of the same bytes takes another path).
export function uniquePicture(name = "mine.png") {
  const side = 24;
  const chunk = (type, data) => {
    const typed = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(typed));
    return Buffer.concat([size, typed, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Array.from({ length: side }, () => Buffer.concat([Buffer.from([0]), randomBytes(side * 3)]));
  const buffer = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
  return { name, mimeType: "image/png", buffer };
}

// Writes a post in the front page's composer; returns the new id.
export async function postInBrowser(person, body, board) {
  await person.goto("/");
  if (board) await person.page.selectOption("#post-create-new-board", board);
  await person.page.fill("#post-create-new-body", body);
  const made = await person.write("POST", /^\/api\/posts$/, () =>
    person.page.click('form:has(#post-create-new-body) button:has-text("post message")'));
  assert.equal(made.status, 201, `posting: ${made.text}`);
  const { id } = made.json();
  await person.page.waitForURL(new RegExp(`/posts/${id}$`));
  await card(person, id).waitFor();
  return id;
}

// A post this person may not see (anymore): the server says 404. If they had it
// open and their live connection came late, the page looks once for replies it
// missed (public/js/read/live-replies.js); 404 is the right answer to that too.
export async function expectGone(person, postId) {
  person.allow({ method: "GET", path: new RegExp(`^/api/posts/${postId}(/replies)?$`), status: 404, maybe: true });
  assert.equal((await callAs(person, "GET", `/api/posts/${postId}`)).status, 404, `post ${postId} is not for ${person.name}`);
  person.problems = person.problems.filter((problem) => problem !== `GET /api/posts/${postId}/replies answered 404`);
}

// The same, and its page is the not-found page. The page arrives with its first
// answers built in (api/boot-island.js), so its own 404s may or may not show up
// as requests.
export async function openMissingPost(person, postId) {
  await expectGone(person, postId);
  await person.goto(`/posts/${postId}`);
  await person.page.locator("h1", { hasText: "page not found :(" }).waitFor();
  assert.equal(await card(person, postId).count(), 0, `post ${postId} is on nobody's screen`);
}
