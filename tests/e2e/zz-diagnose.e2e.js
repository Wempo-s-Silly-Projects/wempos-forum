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

// Temporary: what Firefox and WebKit do differently. Leaves again.
/* global caches, ClipboardEvent, DataTransfer, document, innerHeight, scrollY */
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";
import { ROOT, startForum } from "./server.js";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const say = (...what) => process.stdout.write(`DIAG ${what.map((one) => (typeof one === "string" ? one : JSON.stringify(one))).join(" ")}\n`);
let forum;
before(async () => {
  forum = await startForum({ COMMIT_SHA: execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim() });
  await openBrowser(forum);
  await ownerIsSetUp();
});
after(async () => {
  await closeBrowser();
  await forum?.stop();
});
const attempt = async (name, run) => {
  try {
    await run();
  } catch (error) {
    say(name, "threw", String(error).slice(0, 400));
  }
};

test("diagnose", async () => {
  const author = await visitor({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const friend = await visitor();
  for (const [name, who] of Object.entries({ author, friend })) {
    who.page.on("console", (message) => say(name, "console", message.type(), message.text().slice(0, 300)));
    who.page.on("pageerror", (error) => say(name, "pageerror", error.message.slice(0, 300)));
    who.page.on("websocket", (socket) => {
      say(name, "ws", socket.url());
      socket.on("framereceived", ({ payload }) => say(name, "got", String(payload).slice(0, 200)));
      socket.on("close", () => say(name, "ws closed"));
      socket.on("socketerror", (error) => say(name, "ws error", String(error)));
    });
  }
  await signUp(author, "diagone");
  await signUp(friend, "diagtwo");
  const post = await author.expectStatus(201, "POST", "/api/posts", { body: "a post", board: "general" });
  const replies = [];
  for (let n = 0; n < 9; n += 1) replies.push(await friend.expectStatus(201, "POST", `/api/posts/${post.id}/replies`, { body: `reply ${n}\n\nmore\n\nmore` }));

  await attempt("scroll", async () => {
    const id = `reply-${replies[4].id}`;
    await friend.page.goto(`${BASE_URL}/posts/${post.id}#${id}`);
    for (let tries = 0; tries < 12; tries += 1) {
      say("scroll", tries, await friend.page.evaluate((name) => {
        const box = document.getElementById(name)?.getBoundingClientRect();
        return { top: box?.top, bottom: box?.bottom, innerHeight, scrollY, height: document.documentElement.scrollHeight, lit: document.getElementById(name)?.className, active: document.activeElement?.id, hidden: document.hidden, focus: document.hasFocus() };
      }, id));
      await friend.page.waitForTimeout(400);
    }
  });
  await attempt("live", async () => {
    await author.page.goto(`${BASE_URL}/posts/${post.id}`);
    await author.page.locator(`#reply-${post.id}-body`).fill("still thinking");
    say("author", await author.page.evaluate(() => ({ hidden: document.hidden, focus: document.hasFocus(), live: document.querySelector("meta[name='live-connection']")?.content })));
    const fresh = await friend.expectStatus(201, "POST", `/api/posts/${post.id}/replies`, { body: "fresh one" });
    say("made", fresh.id);
    for (let tries = 0; tries < 10; tries += 1) {
      await author.page.waitForTimeout(1000);
      say("shown", tries, await author.page.locator(`#reply-${fresh.id}`).count());
    }
  });
  await attempt("paste", async () => {
    say("paste", await author.page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(8)], "shot.png", { type: "image/png" }));
      const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
      const look = ({ files, items, types }) => ({ files: files.length, items: [...items].map(({ kind, type }) => `${kind} ${type}`), types: [...types] });
      return { data: look(data), event: event.clipboardData && look(event.clipboardData), same: event.clipboardData === data };
    }));
  });
  await attempt("requests", async () => {
    const fresh = await visitor();
    fresh.page.context().on("request", (request) => { if (/\.bin|sw\.js/.test(request.url())) say("request", request.url()); });
    await fresh.page.goto(BASE_URL + "/");
    await fresh.page.waitForTimeout(5000);
    say("controller", await fresh.page.evaluate(async () => ({
      controlled: Boolean(navigator.serviceWorker?.controller), caches: await caches.keys(),
      packs: performance.getEntriesByType("resource").filter(({ name }) => /\/js\/|\.bin/.test(name)).map(({ name, transferSize, workerStart }) => `${new URL(name).pathname} ${transferSize} ${Math.round(workerStart)}`),
    })));
  });
});
