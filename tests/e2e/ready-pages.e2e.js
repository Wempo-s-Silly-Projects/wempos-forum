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

// Ready pages (public/js/core/ready.js): a guest reads the forum from files and
// the Worker never hears of it; a member never sees a guest's page.
/* global document, dispatchEvent, PageTransitionEvent, getComputedStyle, requestAnimationFrame, caches */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";
import { BROWSER_NAME, CAPTCHA, OVER_THE_LIMIT, TOO_MANY, openReadyServer } from "./ready-kit.js";
import { ROOT, startForum } from "./server.js";
import { BASE_URL, PASSWORD, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const REPLIES = 230;
const TEN_MINUTES = 10 * 60_000;
const PEOPLE = { userAgent: BROWSER_NAME, locale: "en-US" };
// The browser asks for these by itself, and /cdn-copy only because no check may reach jsDelivr.
const NOT_THE_PAGES = /^GET \/(?:manifest\.webmanifest|sw\.js|cdn-copy\/)/;

let site;
let forum;
let thread;
let quietThread;
let bob;

const drawn = (page) => page.locator("#main-content > :not(.first-screen)").first().waitFor({ state: "attached" });
const isRunning = (page) => page.waitForFunction(() => document.querySelector("#version-tag")?.textContent);
const settled = (page) => page.waitForLoadState("networkidle");
const asked = () => site.count().filter((one) => !NOT_THE_PAGES.test(one));
const mark = (page) => page.evaluate(() => localStorage.getItem("wf.member"));
const errorLine = (page) => page.locator("#error-message").textContent();

async function open(path, options = PEOPLE) {
  const { page, close } = await visitor(options);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  site.count();
  const begin = async (at = path) => {
    await page.goto(BASE_URL + at);
    await drawn(page);
    await isRunning(page);
    await settled(page);
  };
  return { page, close, problems, begin };
}

/** A member's open page keeps asking things (live, version), which would count for whoever comes next. */
const leave = async (page) => {
  await page.goto("about:blank");
  await page.waitForTimeout(500);
};

/** Writes down whether a painted screen was ever there to see. */
const watchPainted = (page) => page.addInitScript(() => {
  globalThis.sawPainted = false;
  const look = () => {
    const painted = document.querySelector(".first-screen");
    if (painted && getComputedStyle(painted).visibility !== "hidden") globalThis.sawPainted = true;
    requestAnimationFrame(look);
  };
  look();
});

/** Copies the first reply until there are enough for three pages. */
async function writeReplies(id) {
  const statement = `WITH RECURSIVE numbers(n) AS (SELECT 2 UNION ALL SELECT n + 1 FROM numbers WHERE n < ?)
    INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board)
    SELECT author_id, parent_id, 'reply number ' || n || '.', visibility, created_at, last_activity_at, board FROM posts, numbers WHERE id = ?`;
  const answer = await fetch(`${forum.baseUrl}/e2e-rows`, { method: "POST", headers: { "X-E2E-Secret": forum.setupSecret }, body: JSON.stringify([[statement, REPLIES, id]]) });
  assert.equal(answer.status, 200, await answer.text());
}

before(async () => {
  site = await openReadyServer();
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  forum = await startForum({ COMMIT_SHA: commit, SITE_ORIGIN: site.baseUrl });
  site.leadTo(forum.baseUrl);
  await openBrowser({ ...forum, baseUrl: site.baseUrl });
  await ownerIsSetUp();
  const ann = await visitor(PEOPLE);
  await signUp(ann, "annready");
  bob = await visitor(PEOPLE);
  await signUp(bob, "bobready");
  thread = (await ann.expectStatus(201, "POST", "/api/posts", { body: "a walk along the river", board: "general" })).id;
  quietThread = (await bob.expectStatus(201, "POST", "/api/posts", { body: "nobody made a file for this one", board: "general" })).id;
  const { id: reply } = await bob.expectStatus(201, "POST", `/api/posts/${thread}/replies`, { body: "reply number 1." });
  await writeReplies(reply);
  const annId = (await bob.get("/api/users/annready")).id;
  await bob.expectStatus(200, "POST", `/api/users/${annId}/block`);
  await ann.close();
  for (const path of ["/", "/c/general", `/posts/${thread}`, "/users/annready", "/tags", "/rules", "/terms"]) await site.make(path);
});
after(async () => {
  await closeBrowser();
  await site?.close();
  await forum?.stop();
});

test("a guest opens a thread, reads it and leaves it open: the Worker hears nothing", async () => {
  const { page, close, problems, begin } = await open(`/posts/${thread}`);
  await page.clock.install();
  await begin();
  assert.ok(await page.getByText("a walk along the river").first().isVisible());
  assert.ok(await page.getByText(`reply number ${REPLIES}.`).first().isVisible());
  assert.deepEqual(asked(), [], "opening");
  await page.mouse.wheel(0, 20_000);
  await page.clock.runFor(TEN_MINUTES);
  await settled(page);
  assert.deepEqual(asked(), [], "ten minutes");
  assert.equal(await page.locator(".who-online").count(), 0);
  assert.equal(await errorLine(page), "");
  assert.deepEqual(problems, []);
  await page.goto("about:blank");
  assert.deepEqual(asked(), [], "leaving");
  await close();
});

test("older replies come from their own file", async () => {
  const { page, close, begin } = await open(`/posts/${thread}`);
  await begin();
  assert.equal(await page.getByText("reply number 1.", { exact: true }).count(), 0);
  const older = page.locator("[data-action='load-older-replies']");
  while (await older.count()) {
    const [button, before] = [older.first(), await older.first().getAttribute("data-before")];
    await button.click();
    await page.waitForFunction((was) => document.querySelector("[data-action='load-older-replies']")?.dataset.before !== was, before);
  }
  assert.ok(await page.getByText("reply number 1.", { exact: true }).count() > 0);
  assert.deepEqual(asked(), []);
  await close();
});

test("going around inside the app costs nothing either, and neither does going back", async () => {
  const { page, close, problems, begin } = await open("/");
  await begin();
  const go = async (path, words) => {
    await page.evaluate((to) => {
      const link = Object.assign(document.createElement("a"), { href: to, textContent: "go" });
      document.querySelector("#main-content").append(link);
      link.click();
    }, path);
    await page.locator("#main-content").getByText(words).first().waitFor();
    await settled(page);
  };
  await go(`/posts/${thread}`, `reply number ${REPLIES}.`);
  await go("/users/annready", "a walk along the river");
  await go("/c/general", "a walk along the river");
  await go("/tags", /tag/i);
  await go("/rules", /rule/i);
  await page.goBack();
  await page.goBack();
  await page.locator("#main-content").getByText("a walk along the river").first().waitFor();
  await settled(page);
  assert.deepEqual(asked(), []);
  assert.equal(await errorLine(page), "");
  assert.deepEqual(problems, []);
  await close();
});

test("a page without a file, and one with a question in its address, come from the Worker", async () => {
  const { page, close, begin } = await open("/");
  await begin();
  await page.locator(`a[href="/posts/${quietThread}"]`).first().click();
  await page.locator("article").getByText("nobody made a file").first().waitFor();
  await settled(page);
  const paths = asked();
  assert.ok(paths.includes(`GET /api/posts/${quietThread}`), paths.join("\n"));
  assert.ok(!paths.some((one) => /presence|live|vitals/.test(one)), paths.join("\n"));

  await watchPainted(page);
  await begin("/c/general?view=new");
  assert.ok(asked().some((one) => /^GET \/api\/posts\?.*sort=new/.test(one)));
  assert.equal(await page.evaluate(() => globalThis.sawPainted), false, "that was painted for /c/general");
  await begin("/c/general?utm_source=somewhere");
  assert.deepEqual(asked(), [], "an advert's words change nothing");
  await close();
});

test("a browser that was here before asks once who it is", async () => {
  const { page, close, begin } = await open(`/posts/${thread}`);
  await page.goto(BASE_URL + "/robots.txt");
  await page.evaluate(() => localStorage.setItem("forum-theme", "dark"));
  site.count();
  await begin();
  assert.deepEqual(asked(), ["GET /api/session"]);
  assert.equal(await mark(page), "0");
  await begin();
  assert.deepEqual(asked(), []);
  await close();
});

test("a member never sees the guest's page, only their own", async () => {
  const { page } = bob;
  await watchPainted(page);
  // The mark of an ordinary visit.
  await page.goto(`${BASE_URL}/posts/${quietThread}`);
  await drawn(page);
  await settled(page);
  assert.equal(await mark(page), "1");
  for (const path of ["/c/general", "/"]) {
    await page.goto(BASE_URL + path);
    await drawn(page);
    await settled(page);
    assert.equal(await page.evaluate(() => globalThis.sawPainted), false, path);
    assert.equal(await page.getByText("a walk along the river").count(), 0, "bob blocked ann");
    assert.ok(await page.getByText("nobody made a file").first().isVisible());
    assert.ok(await page.locator("#account-actions").getByRole("button").count() > 0);
  }
  assert.ok(asked().includes("GET /api/session"));
  await leave(page);
});

for (const refusal of [OVER_THE_LIMIT, TOO_MANY]) test(`when the Worker refuses everybody (${refusal.type}), a guest reads on and a member gets the public page with a note`, async () => {
  const guest = await open(`/posts/${thread}`);
  const keptThreads = () => bob.page.evaluate(async () => (await (await import("/js/core/offline-store.js")).savedThreads()).map(({ id }) => id));
  await bob.page.goto(`${BASE_URL}/posts/${quietThread}`);
  await drawn(bob.page);
  await settled(bob.page);
  assert.deepEqual(await keptThreads(), [quietThread]);
  site.refuse(refusal);
  try {
    await guest.begin();
    assert.ok(await guest.page.getByText(`reply number ${REPLIES}.`).first().isVisible());
    assert.equal(await errorLine(guest.page), "");
    assert.equal(await guest.page.getByText("taking a break").count(), 0);

    const { page } = bob;
    await page.goto(`${BASE_URL}/c/general`);
    await page.getByText("taking a break").waitFor();
    assert.ok(await page.getByText("a walk along the river").first().isVisible());
    assert.equal(await errorLine(page), "");
    assert.equal(await mark(page), "1", "still a member");
    assert.deepEqual(await keptThreads(), [quietThread], "what's kept for offline is still theirs");
    await page.locator(`a[href="/posts/${thread}"]`).first().click();
    await page.getByText(`reply number ${REPLIES}.`).first().waitFor();
    assert.ok(await page.getByText("taking a break").isVisible());

    // A browser nobody can place reads the public page, without the note.
    await page.evaluate(() => localStorage.setItem("wf.member", "?"));
    await page.goto(`${BASE_URL}/c/general`);
    await page.getByText("a walk along the river").first().waitFor();
    assert.equal(await page.getByText("taking a break").count(), 0);
  } finally {
    site.refuse(null);
  }
  await bob.page.goto(`${BASE_URL}/c/general`);
  await drawn(bob.page);
  await settled(bob.page);
  assert.equal(await mark(bob.page), "1");
  assert.equal(await bob.page.getByText("a walk along the river").count(), 0);
  await leave(bob.page);
  await guest.close();
});

test("the captcha never stands between a guest and a page; a member goes to it", async () => {
  const { page, close, begin } = await open("/c/general");
  site.refuse(CAPTCHA);
  try {
    await begin();
    // Someone who was here before, not known to be a member.
    await page.evaluate(() => localStorage.setItem("wf.member", "?"));
    site.count();
    await begin();
    await page.waitForTimeout(500);
    assert.ok(await page.getByText("a walk along the river").first().isVisible());
    // The boot loader asks which build is live once it's refused the service worker.
    assert.deepEqual(asked().filter((one) => one !== "GET /api/version"), ["GET /api/session"]);
    await page.evaluate(() => localStorage.setItem("wf.member", "1"));
    await page.goto(`${BASE_URL}/c/general`);
    await page.waitForURL((url) => url.pathname === "/.within.website/");
    assert.equal(new URL(page.url()).searchParams.get("redir"), `${BASE_URL}/c/general`);
  } finally {
    site.refuse(null);
  }
  await close();
});

test("a mark that's wrong is put right, and the guest page shows", async () => {
  const { page, close, begin } = await open("/c/general");
  await begin();
  await page.evaluate(() => localStorage.setItem("wf.member", "1"));
  await begin();
  assert.ok(asked().includes("GET /api/session"));
  assert.equal(await mark(page), "0");
  assert.ok(await page.getByText("a walk along the river").first().isVisible());
  assert.ok(await page.locator('#account-actions a[href="/signin"]').count() > 0);
  await close();
});

test("signing in from a ready page and out again, in every tab", async () => {
  const { page, close, begin } = await open("/");
  await begin();
  const other = await page.context().newPage();
  await other.goto(`${BASE_URL}/c/general`);
  await drawn(other);
  await page.locator('#account-actions a[href="/signin"]').first().click();
  await page.fill('form[data-form="signin"] [name="username"]', "annready");
  await page.fill('form[data-form="signin"] [name="password"]', PASSWORD);
  await Promise.all([page.waitForURL(`${BASE_URL}/`), page.locator('form[data-form="signin"] button[type="submit"]').click()]);
  await page.locator("#post-create-new-body").waitFor();
  assert.equal(await mark(page), "1");
  // The other tab was a guest's; its next page is a member's.
  await other.locator('a[href="/"]').first().click();
  await other.locator("#post-create-new-body").waitFor();
  await page.locator(".nav-account .nav-menu-toggle").click();
  await Promise.all([page.waitForNavigation(), page.locator('.nav-account [data-action="logout"]').click()]);
  await page.locator('#account-actions a[href="/signin"]').first().waitFor();
  await other.locator('#account-actions a[href="/signin"]').first().waitFor();
  assert.equal(await mark(page), "0");
  await settled(page);
  await settled(other);
  site.count();
  await begin("/");
  assert.deepEqual(asked(), []);
  await close();
});

test("what a guest sends goes out with a real session", async () => {
  const { page, close, begin } = await open("/");
  await begin();
  const status = await page.evaluate(async (password) => {
    const { api } = await import("/js/core/api.js");
    return api("/api/auth/login", { method: "POST", body: { username: "annready", password } }).then(({ user }) => user.username, ({ message }) => message);
  }, PASSWORD);
  assert.equal(status, "annready");
  assert.deepEqual(asked(), ["GET /api/session", "POST /api/auth/login"]);
  assert.equal(await mark(page), "1");
  await close();
});

test("a file that lacks the page's own answer isn't used", async () => {
  await site.make("/terms", (answers) => { for (const path of Object.keys(answers)) if (path.includes("terms")) delete answers[path]; });
  await site.make("/tags", (answers) => { delete answers["/api/tags"]; });
  const { page, close, begin } = await open("/tags");
  await begin();
  assert.ok(asked().includes("GET /api/tags"));
  assert.equal(await errorLine(page), "");
  await site.make("/tags");
  await close();
});

test("the back button never brings an older copy", async () => {
  const { page, close, begin } = await open("/c/general");
  await begin();
  await page.goto(`${BASE_URL}/robots.txt`);
  await site.make("/c/general", (answers) => {
    for (const answer of Object.values(answers)) answer.b = answer.b.replaceAll("a walk along the river", "a swim in the river");
  });
  await page.goBack();
  await page.locator("#main-content > :not(.first-screen)").getByText("a swim in the river").first().waitFor();
  assert.equal(await page.getByText("a walk along the river").count(), 0);
  await site.make("/c/general");
  await close();
});

test("a page the browser kept as it was is looked at again", async () => {
  const { page, close, begin } = await open("/c/general");
  await begin();
  const back = async () => {
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await page.waitForTimeout(500);
  };
  await page.evaluate(() => { document.querySelector(".post-list").dataset.kept = "yes"; });
  await back();
  assert.equal(await page.locator(".post-list[data-kept]").count(), 1, "nothing changed");
  await site.make("/c/general", (answers) => {
    for (const answer of Object.values(answers)) answer.b = answer.b.replaceAll("a walk along the river", "a swim in the river");
  });
  await back();
  await page.locator("#main-content").getByText("a swim in the river").first().waitFor();
  assert.equal(await page.getByText("a walk along the river").count(), 0);
  assert.deepEqual(asked(), []);
  await site.make("/c/general");
  await close();
});

test("a guest whose browser still has the service worker asks nothing", async () => {
  const { page, close, begin } = await open(`/posts/${thread}`);
  // An ordinary page starts the worker.
  await begin(`/posts/${quietThread}`);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.waitForFunction(async () => (await caches.keys()).length > 0);
  await page.waitForTimeout(6000);
  await leave(page);
  site.count();
  await begin();
  await page.waitForTimeout(5000);
  assert.deepEqual(asked(), []);
  await close();
});
