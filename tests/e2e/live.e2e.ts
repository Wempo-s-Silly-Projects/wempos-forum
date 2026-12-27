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

// The live connection in real browsers on the real local engine: a reply
// posted in one shows up in another within a second, with no reload; a reply
// the reader may not see never does; and it stops the polling.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";
import { freshMember } from "./kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

const LIMIT_MS = 1_000;
// How long a page may take to open. How fast a reply arrives is LIMIT_MS alone.
const OPEN_MS = 30_000;

async function post(person: Person, path: string, body: string): Promise<number> {
  const made = await callAs(person, "POST", path, { body });
  assert.equal(made.status, 201, `${path}: ${JSON.stringify(made.data)}`);
  return Number((made.data as { id: number }).id);
}
async function idOf(person: Person, username: string): Promise<number> {
  const { data } = await callAs(person, "GET", "/api/users/" + username);
  return Number((data as { user?: { id?: number }; id?: number }).user?.id ?? (data as { id?: number }).id);
}
// Opens a page and waits until its live connection has said hello.
async function openLive(person: Person, path: string): Promise<void> {
  // Loading the page and hearing the hello share one wait, and a miss is this
  // test's own failure: left alone it ended the test before its cleanup, and
  // the block one test makes then broke every later run on the same forum.
  await Promise.all([
    person.page.waitForEvent("websocket", { timeout: OPEN_MS }).then((socket) => socket.waitForEvent("framereceived",
      { predicate: (frame) => String(frame.payload).includes('"hello"'), timeout: OPEN_MS })),
    person.goto(path),
  ]);
  // The page has said which post it shows.
  await person.page.waitForTimeout(300);
}
const card = (person: Person, id: number) => person.page.locator(`article.post-card[data-post-id="${id}"]`);

test("a reply typed in one browser shows up in the others within a second, no reload", async () => {
  const [writer, reader, guest] = [await Person.open("writer", "member_a"), await Person.open("reader", "member_b"), await Person.open("guest")];
  await writer.goto("/");
  const root = await post(writer, "/api/posts", `live root ${Date.now()}`);
  await Promise.all([writer.goto(`/posts/${root}`), openLive(reader, `/posts/${root}`), openLive(guest, `/posts/${root}`)]);
  for (const person of [reader, guest]) await person.page.evaluate(() => { (globalThis as unknown as Record<string, unknown>).stillHere = true; });
  await reader.page.fill(`#reply-${root}-body`, "a draft i am still writing");

  // The first reply replaces the "no replies yet" line, the second joins the list.
  for (const text of ["first live reply", "second live reply"]) {
    await writer.page.fill(`#reply-${root}-body`, text);
    const seen = [reader, guest].map((person) => person.page.getByText(text).first().waitFor().then(() => Date.now()));
    const answer = await writer.write("POST", new RegExp(`^/api/posts/${root}/replies$`), () =>
      writer.page.click(`form[data-form="reply"][data-post-id="${root}"] button[type=submit]`));
    const savedAt = Date.now();
    assert.equal(answer.status, 201, answer.text);
    for (const at of await Promise.all(seen)) {
      console.error(`live: "${text}" on another screen ${at - savedAt} ms after it was saved`);
      assert.ok(at - savedAt < LIMIT_MS, `took ${at - savedAt} ms`);
    }
    await writer.page.getByText(text).first().waitFor();
  }
  for (const person of [reader, guest]) {
    assert.equal(await person.page.evaluate(() => (globalThis as unknown as Record<string, unknown>).stillHere), true, "no reload");
    assert.equal(await person.page.locator(".replies-list > article.post-card").count(), 2, "each reply once");
    await person.expectClean("live replies");
  }
  assert.equal(await reader.page.inputValue(`#reply-${root}-body`), "a draft i am still writing");
  await writer.expectClean("replying");

  // A reply to a reply: the button counts it, and an open group grows.
  const first = Number(await reader.page.locator(".replies-list > article.post-card").first().getAttribute("data-post-id"));
  await post(writer, `/api/posts/${first}/replies`, "nested one");
  const button = card(reader, first).locator('[data-action="expand-sub-replies"]');
  await button.waitFor();
  await button.click();
  await reader.page.getByText("nested one").waitFor();
  await post(writer, `/api/posts/${first}/replies`, "nested two");
  await reader.page.getByText("nested two").waitFor({ timeout: LIMIT_MS + 1_000 });
  assert.equal(await reader.page.locator(`[data-sub-replies-for="${first}"] > article.post-card`).count(), 2);
  await reader.expectClean("sub-replies");
});

test("the bell lights up by itself, and a connected tab stops polling", async () => {
  // Ben is brand new, so no check running next to this one rings his bell.
  const { person: ben } = await freshMember("ben");
  const ana = await Person.open("ana", "member_a");
  await ben.goto("/");
  const root = await post(ben, "/api/posts", `bell root ${Date.now()}`);
  await callAs(ben, "POST", "/api/me/notifications/read-all", {});
  await openLive(ben, "/rules");
  const dot = ben.page.locator("#notification-bell [data-notification-count]");
  const polls: string[] = [];
  ben.page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (["/api/presence", "/api/dm/threads", "/api/notifications"].includes(pathname)) polls.push(request.method() + " " + pathname);
  });
  assert.equal(await dot.isVisible(), false);
  await ana.goto("/");
  await post(ana, `/api/posts/${root}/replies`, "ding");
  await dot.waitFor({ timeout: LIMIT_MS + 1_000 });
  // The roster came over the connection too.
  await ben.page.locator(".who-online-name").first().waitFor();
  assert.deepEqual(polls, []);
  await ben.expectClean("live bell");
});

test("a reply by someone you blocked never reaches your screen, not even its id", async () => {
  // Ana is brand new: blocking a shared member would hide their posts in the
  // checks that run next to this one.
  const { person: ana, username: anaName } = await freshMember("ana");
  const [ben, admin, guest] = [await Person.open("ben", "member_b"),
    await Person.open("admin", "admin_c"), await Person.open("guest")];
  await Promise.all([ana.goto("/"), admin.goto("/")]);
  const root = await post(admin, "/api/posts", `visibility root ${Date.now()}`);
  await ben.goto("/");
  const anaId = await idOf(ben, anaName);
  const blocked = await callAs(ben, "POST", `/api/users/${anaId}/block`, {});
  assert.ok(blocked.status < 300, JSON.stringify(blocked));
  try {
    const frames: string[] = [];
    ben.page.on("websocket", (socket) => socket.on("framereceived", (frame) => frames.push(String(frame.payload))));
    await Promise.all([openLive(ben, `/posts/${root}`), openLive(guest, `/posts/${root}`)]);
    const fromAna = await post(ana, `/api/posts/${root}/replies`, "ben must not see this");
    await card(guest, fromAna).waitFor({ timeout: LIMIT_MS + 1_000 });
    const fromAdmin = await post(admin, `/api/posts/${root}/replies`, "ben may see this");
    await card(ben, fromAdmin).waitFor({ timeout: LIMIT_MS + 1_000 });
    assert.equal(await card(ben, fromAna).count(), 0);
    assert.equal(frames.some((frame) => frame.includes(`"id":${fromAna}`)), false, "not even its id");
  } finally {
    await callAs(ben, "DELETE", `/api/users/${anaId}/block`, {});
  }
});

test("without a live connection the page polls like before", async () => {
  const me = await Person.open("me", "member_a");
  await me.page.routeWebSocket("**/api/live", (socket) => socket.close());
  await Promise.all([
    me.page.waitForRequest((request) => new URL(request.url()).pathname === "/api/presence", { timeout: OPEN_MS }),
    me.goto("/"),
  ]);
  await me.page.locator(".who-online-name").first().waitFor();
});
