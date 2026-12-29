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

// What an account is for: a visitor gets no control that writes, and the
// server turns the write down when it is sent anyway.
import assert from "node:assert/strict";
import { after, before } from "node:test";
import { closeBrowser } from "./browser.ts";
import { card, freshMember, postAs, refused, replyAs, unique } from "./kit.ts";
import { userId, visiting } from "./visitor-kit.ts";

const words = unique("quiet");
let author = "";
let authorId = 0;
let threadId = 0;
let replyId = 0;

before(async () => {
  const { person, username } = await freshMember("vis");
  author = username;
  authorId = await userId(person, username);
  threadId = await postAs(person, `${words} post`);
  replyId = await replyAs(person, threadId, `${words} answer`);
  await person.close();
});
after(closeBrowser);

visiting("nothing that needs an account is offered", async (person) => {
  const { page } = person;
  await person.goto(`/posts/${threadId}`);
  await card(person, threadId).waitFor();
  for (const selector of [
    'form[data-form="reply"]', 'form[data-form="post-create"]', '[data-action="edit"]', '[data-action="delete"]',
    '[data-action="report"]', '[data-action="bookmark"]', '[data-action="pin"]', '[data-action="lock"]',
  ]) assert.equal(await page.locator(`main ${selector}`).count(), 0, `a visitor sees ${selector}`);
  assert.equal(await page.locator('main [data-action="reaction"]:not([disabled]), main [data-action="react"]:not([disabled])').count(), 0, "no working like button");
  await person.goto(`/users/${author}`);
  await page.locator("h1", { hasText: author }).first().waitFor();
  assert.equal(await page.locator("main form").count(), 0, "no wall form");
  assert.equal(await page.locator('main [data-action*="follow"], main [data-action*="block"], main [data-action="report-profile"]').count(), 0, "no follow, block or report");
  await person.expectClean("a visitor's view of a post and a profile");
  for (const path of ["/notifications", "/bookmarks", "/mine"]) {
    await person.goto(path);
    await page.locator('main a[href="/signin"], main :text-matches("sign in", "i")').first().waitFor();
    await person.expectClean(path);
  }
});

visiting("the server refuses a visitor's writes", async (person) => {
  await person.goto("/tags");
  const { page } = person;
  for (const [method, path, body] of [
    ["POST", "/api/posts", { body: "sneaky" }],
    ["POST", `/api/posts/${threadId}/replies`, { body: "sneaky" }],
    ["PATCH", `/api/posts/${threadId}`, { body: "sneaky" }],
    ["DELETE", `/api/posts/${replyId}`, {}],
    ["PUT", `/api/posts/${threadId}/reaction`, { reaction: "like" }],
    ["PUT", `/api/posts/${threadId}/tags`, { tagIds: [] }],
    ["POST", `/api/posts/${threadId}/reports`, { reason: "sneaky" }],
    ["POST", `/api/users/${authorId}/follow`, {}],
    ["POST", `/api/users/${authorId}/wall`, { body: "sneaky" }],
    ["PATCH", "/api/me", { bio: "sneaky" }],
    ["POST", "/api/me/passkeys/options", { currentPassword: "sneaky" }],
    ["GET", "/api/me/bookmarks", undefined],
    ["GET", "/api/admin/modules", undefined],
    ["PUT", "/api/admin/settings", { key: "invite_only", value: true }],
    ["POST", "/api/rules", "sneaky"],
  ] as const) await refused(person, `${method} ${path} as a visitor`, method, path, body, 401);
  await person.goto(`/posts/${threadId}`);
  await card(person, threadId).getByText(`${words} post`).waitFor();
  await page.getByText(`${words} answer`).waitFor();
  assert.equal(await page.getByText("sneaky").count(), 0, "nothing was written");
  await person.expectClean("the post after the refusals");
});
