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

// The live connection on the real engine: a real WebSocket through the whole
// Worker into the Durable Object, and a reply arriving in another browser.
/* global window, location */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
});
after(closeBrowser);

// Opens the page's live connection and keeps what arrives in window.heard.
const connect = (member, watch) => member.page.evaluate((post) => new Promise((done, failed) => {
  window.heard = [];
  const socket = new WebSocket(location.origin.replace("http", "ws") + "/api/live");
  socket.addEventListener("error", () => failed(new Error("the live connection didn't open")));
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    window.heard.push(message);
    if (message.t !== "hello") return;
    socket.send(JSON.stringify({ watch: post }));
    done(message);
  });
}), watch);

const hears = (member, kind) => member.page.waitForFunction((t) => window.heard.find((message) => message.t === t), kind, { timeout: 10_000 })
  .then((found) => found.jsonValue());

test("a reply and its bell reach another browser over the live connection", async () => {
  const [writer, reader, guest] = [await visitor(), await visitor(), await visitor()];
  await signUp(writer, "e2ewriter");
  await signUp(reader, "e2ereader");
  const post = await reader.expectStatus(201, "POST", "/api/posts", { body: "is anyone here?", board: "general" });
  const hello = await connect(reader, post.id);
  assert.equal(hello.unread, 0);
  assert.ok(hello.online.some(({ username }) => username === "e2ereader"));
  await connect(guest, post.id);
  const made = await writer.expectStatus(201, "POST", `/api/posts/${post.id}/replies`, { body: "yes, me!" });
  const signal = { t: "reply", id: made.id, parent: post.id, root: post.id, n: 2 };
  assert.deepEqual(await hears(reader, "reply"), signal);
  assert.deepEqual(await hears(guest, "reply"), signal);
  assert.equal((await hears(reader, "unread")).count, 1);
  await Promise.all([writer, reader, guest].map((member) => member.close()));
});
