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

// Links the owner manages (optional features): permalinks that send an old
// address somewhere, screened links that count or flag, and the community
// links in everybody's browse menu.
import assert from "node:assert/strict";
import { get } from "node:http";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser, Person } from "./browser.ts";
import { card, freshMember, postAs, unique } from "./kit.ts";
import { cleanUp, deskPage, ownerAtDesk, pressAndSee, switchPanel } from "./owner-kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

// The forum's first answer to an address, without following it.
function firstAnswer(path: string): Promise<{ status: number | undefined; location: string | undefined }> {
  const { host, port } = new URL(BASE_URL);
  return new Promise((resolve, reject) => {
    get({ host: "127.0.0.1", port, path, headers: { host, accept: "text/html" } }, (answer) => {
      answer.resume();
      resolve({ status: answer.statusCode, location: answer.headers.location });
    }).on("error", reject);
  });
}

test("permalinks send visitors from an old address to a post, a page or another site", async () => {
  const PATH = /^\/api\/admin\/permalinks$/;
  const owner = await ownerAtDesk("owner-permalinks");
  const { person: author } = await freshMember("perma");
  const visitor = await Person.open("visitor-permalinks");
  const old = (kind: string) => `/old/${unique(kind)}`;
  const [toPost, toPage, toSite] = [old("post"), old("page"), old("site")];
  try {
    const title = unique("a post with an old address");
    const postId = await postAs(author, title);
    await owner.run("owner-permalinks", async () => {
      const panel = await switchPanel(owner, "permalinks", ".permalinks:not(.screened-urls, .canned-replies-admin, .board-templates-admin)");
      const status = panel.locator(".permalinks-status");
      const add = async (from: string, kind: string, target: string, want: { status: number; text: string }) => {
        await panel.getByLabel("old path").fill(from);
        await panel.getByLabel("send to").selectOption(kind);
        await panel.getByLabel("where").fill(target);
        await pressAndSee(owner, "POST", PATH, panel.getByRole("button", { name: "add permalink" }), { ...want, note: status });
      };
      const saved = { status: 201, text: "saved! that old path redirects now." };
      await add(toPost, "post", String(postId), saved);
      await add(toPage, "path", "/rules", saved);
      await add(toSite, "url", "https://example.com/new-home", saved);
      await add("/about", "path", "/rules", { status: 400, text: "that path is already a page here, so it can't redirect." });
      await add(old("bad"), "url", "http://example.com/", { status: 400, text: "links have to start with https://" });
      await add(toPage, "path", "/about", { status: 409, text: "that old path already has a permalink." });
      await add(old("nopost"), "post", "99999999", { status: 404, text: "that post doesn't seem to exist anymore." });
      await owner.expectClean("adding permalinks");

      await visitor.goto(`${toPost}?from=mail`);
      assert.equal(visitor.page.url(), `${BASE_URL}/posts/${postId}?from=mail`);
      await card(visitor, postId).getByText(title).waitFor();
      await visitor.goto(toPage);
      assert.equal(new URL(visitor.page.url()).pathname, "/rules");
      await visitor.expectClean("following old addresses");
      // The other site isn't opened from here; its address is what counts.
      assert.deepEqual(await firstAnswer(toSite), { status: 301, location: "https://example.com/new-home" });

      await switchPanel(owner, "permalinks", ".permalinks");
      for (const from of [toPost, toPage, toSite]) {
        const row = panel.locator(".permalinks-list li", { hasText: from });
        await pressAndSee(owner, "DELETE", PATH, row.getByRole("button", { name: "delete" }), { status: 200 });
        await row.waitFor({ state: "detached" });
      }
      await owner.expectClean("deleting permalinks");
      await visitor.goto(toPage);
      await visitor.page.getByText("page not found").first().waitFor();
      assert.equal(new URL(visitor.page.url()).pathname, toPage, "the old address stopped redirecting");
      await visitor.expectClean("an old address after its permalink is gone");
    });
  } finally {
    for (const person of [author, visitor, owner]) await person.close();
    await cleanUp(async (owner) => {
      for (const from of [toPost, toPage, toSite]) await callAs(owner, "DELETE", `/api/admin/permalinks?from=${encodeURIComponent(from)}`);
    });
  }
});

test("a screened link is counted or flagged in a member's post, and the post stays up", async () => {
  const PATH = /^\/api\/admin\/screened-urls$/;
  const owner = await ownerAtDesk("owner-screened");
  const { person: member } = await freshMember("screened");
  const domain = (kind: string) => `${unique(kind).replace("_", "-")}.example`;
  const [watched, flagged] = [domain("watch"), domain("flag")];
  try {
    await owner.run("owner-screened-urls", async () => {
      const panel = await switchPanel(owner, "screened-urls", ".screened-urls");
      const row = (url: string) => panel.locator(".permalinks-list > li", { hasText: url });
      const add = async (url: string, action: string, want: { status: number; text: string }) => {
        await panel.getByLabel("link or domain").fill(url);
        await panel.getByLabel("when it shows up").selectOption(action);
        await pressAndSee(owner, "POST", PATH, panel.getByRole("button", { name: "add link" }), { ...want, note: panel.locator(".permalinks-status") });
      };
      await add(watched, "watch", { status: 201, text: "saved! new links in posts get checked against it now." });
      await add(flagged, "flag", { status: 201, text: "saved!" });
      await row(flagged).getByText("matches: 0").waitFor();
      await owner.expectClean("adding screened links");

      const first = await postAs(member, `${unique("look")} https://${watched}/a`);
      const second = await postAs(member, `${unique("look")} https://shop.${flagged}/b`);
      await switchPanel(owner, "screened-urls", ".screened-urls");
      await row(watched).getByText("matches: 1").waitFor();
      await row(watched).getByRole("link", { name: `#${first}` }).waitFor();
      assert.equal(await row(watched).getByText("reported").count(), 0, "a counted link isn't reported");
      await row(flagged).getByText("matches: 1").waitFor();
      await row(flagged).getByRole("link", { name: `#${second}` }).waitFor();
      await row(flagged).getByText("reported").waitFor();
      await deskPage(owner, "automod");
      await owner.page.getByText(new RegExp(`Screened link: .*${flagged.replaceAll(".", "\\.")}`)).first().waitFor();
      await owner.expectClean("seeing the matches");
      await member.goto(`/posts/${second}`);
      await card(member, second).waitFor();
      await member.expectClean("the flagged post is still up");

      await switchPanel(owner, "screened-urls", ".screened-urls");
      for (const url of [watched, flagged]) {
        await pressAndSee(owner, "DELETE", PATH, row(url).getByRole("button", { name: "delete" }), { status: 200 });
        await row(url).waitFor({ state: "detached" });
      }
      await owner.expectClean("deleting screened links");
    });
  } finally {
    await member.close();
    await owner.close();
    await cleanUp(async (owner) => {
      for (const url of [watched, flagged]) await callAs(owner, "DELETE", `/api/admin/screened-urls?url=${url}`);
    });
  }
});

test("a community link shows up in everybody's browse menu until the owner removes it", async () => {
  const owner = await ownerAtDesk("owner-community-links");
  const label = unique("wiki").slice(0, 38);
  let id = 0;
  try {
    await owner.run("owner-community-links", async () => {
      const page = owner.page;
      const form = page.locator(".menu-links-form");
      const status = page.locator(".menu-links-status");
      await deskPage(owner, "sidebar-links", "community links");
      await form.getByLabel("name", { exact: true }).fill(label);
      await form.getByLabel(/^link \(/).fill("javascript:alert(1)");
      await form.getByRole("button", { name: "add link" }).click();
      await status.filter({ hasText: "that link doesn't look right." }).waitFor();
      await form.getByLabel(/^link \(/).fill("/rules");
      const added = await pressAndSee(owner, "POST", /^\/api\/sidebar-links$/, form.getByRole("button", { name: "add link" }),
        { status: 201, note: status, text: "saved!" });
      id = (added.json() as { id: number }).id;
      await owner.expectClean("adding a community link");

      for (const [name, who] of [["member_a", "member_a"], ["links-visitor", undefined]] as const) {
        const person = await Person.open(name, who);
        await person.run("community-link", async () => {
          await person.goto("/about");
          await person.page.getByRole("button", { name: "browse", exact: true }).first().click();
          await person.page.locator(".nav-group-links-community a:visible", { hasText: label }).click();
          await person.page.waitForURL(`${BASE_URL}/rules`);
          await person.expectClean("following a community link");
        });
      }

      await deskPage(owner, "sidebar-links", "community links");
      await pressAndSee(owner, "DELETE", /^\/api\/sidebar-links\/\d+$/, page.getByRole("button", { name: `remove ${label}` }), { status: 200, note: status, text: "saved!" });
      await deskPage(owner, "sidebar-links", "community links");
      assert.equal(await page.getByText(label).count(), 0, "gone after a reload");
      id = 0;
      await owner.expectClean("removing a community link");
    });
  } finally {
    await owner.close();
    await cleanUp(async (owner) => {
      if (id) await callAs(owner, "DELETE", `/api/sidebar-links/${id}`);
    });
  }
});
