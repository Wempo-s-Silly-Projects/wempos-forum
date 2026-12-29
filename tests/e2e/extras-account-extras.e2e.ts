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

// Account features that ship switched off: API keys, a member's own menu
// links and the "about me" fields the owner invents.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say, seenBy } from "./account-kit.ts";
import { closeBrowser, type Person } from "./browser.ts";
import { freshMember, refused, saves } from "./kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

// Uses a key the way a script would: no cookies, only the key itself.
const withKey = (person: Person, path: string, token: string): Promise<{ status: number; data: unknown }> =>
  person.page.evaluate(async ({ path, token }) => {
    const browserFetch = fetch as unknown as (url: string, init: Record<string, unknown>) => Promise<{ status: number; json(): Promise<unknown> }>;
    const answer = await browserFetch(path, { credentials: "omit", headers: { authorization: `Bearer ${token}` } });
    return { status: answer.status, data: await answer.json().catch(() => null) };
  }, { path, token });

test("an API key works for what it may do, and stops once it's deleted", async () => {
  const { person, username } = await freshMember("keys");
  await person.run("api-keys", async () => {
    const page = person.page;
    const panel = page.locator(".api-keys-panel");
    await openSettings(person, "security");
    await panel.locator(".api-keys-name").fill("my script");
    for (const box of await panel.locator(".api-keys-scope input").all()) await box.uncheck();
    await panel.locator(".api-keys-scope", { hasText: say("apiKeys.scope.whoami") }).locator("input").check();
    await saves(person, "making a key", "POST", /^\/api\/api-keys$/, () => panel.getByRole("button", { name: say("apiKeys.create") }).click());
    const token = await panel.locator(".api-keys-token").inputValue();
    assert.match(token, /^wk_/);

    const me = await withKey(person, "/api/key/whoami", token);
    assert.equal(me.status, 200, JSON.stringify(me));
    assert.equal((me.data as { username: string }).username, username);
    person.allow({ path: /^\/api\/key\/unread$/, status: 403 });
    assert.equal((await withKey(person, "/api/key/unread", token)).status, 403, "a key does more than it was made for");
    await person.settle();
    await person.expectClean("using a key");

    await openSettings(person, "security");
    await panel.locator(".api-key", { hasText: "my script" }).waitFor();
    assert.equal(await panel.locator(".api-keys-token").count(), 0, "the key is shown a second time");
    await saves(person, "deleting a key", "DELETE", /^\/api\/api-keys\/\d+$/, () =>
      panel.locator(".api-key", { hasText: "my script" }).getByRole("button", { name: say("common.delete") }).click());
    await panel.locator(".api-key").waitFor({ state: "detached" });
    person.allow({ path: /^\/api\/key\/whoami$/, status: 401 });
    assert.equal((await withKey(person, "/api/key/whoami", token)).status, 401, "a deleted key still works");
    await person.settle();
    await person.expectClean("using a deleted key");
  });
});

test("a member adds a link to their own menu and removes it, and nobody else sees it", async () => {
  const { person, username } = await freshMember("menu");
  await person.run("menu-links", async () => {
    const page = person.page;
    const panel = page.locator(".menu-links-panel");
    const label = `my corner ${username}`;
    const mine = page.locator(".nav-group-links-mine .nav-menu-item", { hasText: label }).first();
    const inputs = panel.locator(".menu-links-form input");
    await openSettings(person, "appearance");
    await inputs.nth(0).fill(label);
    await inputs.nth(1).fill("javascript:alert(1)");
    await panel.locator(".menu-links-form button").click();
    await panel.locator(".menu-links-status", { hasText: say("sidebarLinks.invalid") }).waitFor();
    await inputs.nth(1).fill("/bookmarks");
    await saves(person, "adding a menu link", "POST", /^\/api\/sidebar-links$/, () => panel.locator(".menu-links-form button").click());
    await panel.locator(".menu-links-item", { hasText: label }).waitFor();

    await person.goto("/");
    await mine.waitFor({ state: "attached" });
    assert.equal(await mine.getAttribute("href"), "/bookmarks");
    await seenBy("member_a", "menu-links-other", async (other) => {
      await other.goto("/");
      const theirs = await callAs(other, "GET", "/api/sidebar-links");
      assert.equal(theirs.status, 200);
      assert.ok(!JSON.stringify(theirs.data).includes(label), "somebody else gets this member's link");
      assert.equal(await other.page.locator(".nav-menu-item", { hasText: label }).count(), 0);
      await other.expectClean("a menu without other people's links");
    });

    await openSettings(person, "appearance");
    await saves(person, "removing a menu link", "DELETE", /^\/api\/sidebar-links\/\d+$/, () =>
      panel.locator(".menu-links-item", { hasText: label }).locator("button").click());
    await panel.locator(".menu-links-status", { hasText: say("sidebarLinks.saved") }).waitFor();
    await person.goto("/");
    await page.locator("article.post-card").first().waitFor();
    assert.equal(await mine.count(), 0, "the removed link is still in the menu");
    await person.expectClean("the menu after removing a link");
  });
});

test("a member fills in the owner's fields: shared ones show, private ones don't, once-only ones lock", async () => {
  const { person, username } = await freshMember("about");
  const tag = username.slice(-6);
  const labels = { open: `snack ${tag}`, secret: `shoe ${tag}`, once: `town ${tag}`, tick: `likes tea ${tag}` };
  const ids: number[] = [];
  await seenBy("owner", "about-me-setup", async (owner) => {
    for (const field of [
      { label: labels.open, kind: "dropdown", options: ["crisps", "grapes"] },
      { label: labels.secret, kind: "text", showOnProfile: false },
      { label: labels.once, kind: "text", editable: false },
      { label: labels.tick, kind: "checkbox" },
    ]) {
      const made = await callAs(owner, "POST", "/api/admin/user-fields", field);
      assert.ok(made.status === 200 || made.status === 201, `setup field: ${JSON.stringify(made)}`);
    }
    const all = JSON.stringify((await callAs(owner, "GET", "/api/admin/user-fields")).data);
    const rows = (JSON.parse(all) as { fields: { id: number; label: string }[] }).fields;
    ids.push(...rows.filter((row) => row.label.endsWith(tag)).map((row) => row.id));
    assert.equal(ids.length, 4, all);
  });
  await person.run("about-me", async () => {
    const page = person.page;
    const panel = page.locator(".about-me-panel");
    const field = (label: string) => panel.locator(".about-me-field", { hasText: label });
    await openSettings(person, "profile");
    await field(labels.open).locator("select").selectOption("grapes");
    await field(labels.secret).locator("input").fill("size nine");
    await field(labels.once).locator("input").fill("Moncton");
    await field(labels.tick).locator("input").check();
    const save = () => panel.getByRole("button", { name: say("userFields.save"), exact: true }).click();
    await saves(person, "saving the about me fields", "PUT", /^\/api\/me\/user-fields$/, save);
    await panel.getByText(say("userFields.saved")).waitFor();

    await openSettings(person, "profile");
    assert.equal(await field(labels.open).locator("select").inputValue(), "grapes");
    assert.equal(await field(labels.secret).locator("input").inputValue(), "size nine");
    assert.equal(await field(labels.once).locator("input").isDisabled(), true, "a once-only answer can be changed");
    const once = ids[2] as number;
    await refused(person, "changing a once-only answer", "PUT", "/api/me/user-fields", { values: { [once]: "Halifax" } }, 403);
    await seenBy("member_a", "about-me-seen", async (other) => {
      await other.goto(`/users/${username}`);
      const about = other.page.locator("section.about-me");
      await about.waitFor();
      const text = await about.innerText();
      assert.ok(text.includes("grapes") && text.includes("Moncton") && text.includes(labels.tick), text);
      assert.ok(!text.includes("size nine") && !text.includes(labels.secret), "a private answer shows to others");
      const raw = JSON.stringify((await callAs(other, "GET", `/api/user-fields/u/${username}`)).data);
      assert.ok(!raw.includes("size nine"), "a private answer is sent to others");
      await other.expectClean("reading somebody's about me");
    });
    await field(labels.open).locator("select").selectOption("");
    await saves(person, "taking an answer back", "PUT", /^\/api\/me\/user-fields$/, save);
    await person.goto(`/users/${username}`);
    const mine = page.locator("section.about-me");
    await mine.waitFor();
    assert.ok(!(await mine.innerText()).includes("grapes"), "the removed answer still shows");
    await person.expectClean("the about me section afterwards");
  });
  await seenBy("owner", "about-me-cleanup", async (owner) => {
    for (const id of ids) assert.ok((await callAs(owner, "DELETE", `/api/admin/user-fields/${id}`)).status < 300);
  });
});
