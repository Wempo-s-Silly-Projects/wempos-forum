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

// Polytoria previews in posts, in a real browser: a ```polytoria script runs
// in the sealed frame and prints, and an endless loop is stopped.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.ts";

after(closeBrowser);

async function post(me: Person, body: string): Promise<void> {
  await me.goto("/");
  await me.page.fill("#post-create-new-body", body);
  const created = await me.write("POST", /^\/api\/posts$/, () =>
    me.page.click('form:has(#post-create-new-body) button:has-text("post message")'));
  assert.equal(created.status, 201, `posting: ${created.text}`);
  const { id } = created.json() as { id: number };
  await me.goto(`/posts/${id}`);
}

test("a posted Polytoria script runs and prints; an endless one is stopped", async () => {
  const me = await Person.open("member_a", "member_a");
  await me.run("polytoria-script", async () => {
    await post(me, '```polytoria\nprint("hello from the box", 1 + 2)\n```');
    const panel = me.page.locator(".polytoria-preview").first();
    await panel.locator(".polytoria-run").click();
    await panel.locator(".polytoria-line-print", { hasText: /hello from the box\s+3/ }).waitFor();
    await me.page.locator(".polytoria-sandbox-frame").waitFor({ state: "detached" });

    await post(me, "```polytoria\nwhile true do end\n```");
    await me.page.locator(".polytoria-preview .polytoria-run").first().click();
    await me.page.locator(".polytoria-sandbox-frame").waitFor({ state: "attached" });
    await me.page.locator(".polytoria-sandbox-frame").waitFor({ state: "detached" });
    await me.expectClean("running scripts");
  });
});
