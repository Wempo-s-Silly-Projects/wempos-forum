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

// Words the owner writes for everybody (optional features): changed site
// texts, extra "about me" fields on profiles, a board's starting text in the
// composer, and canned replies in the staff composer.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Locator } from "playwright";
import { closeBrowser, Person } from "./browser.ts";
import { card, freshMember, unique } from "./kit.ts";
import { cleanUp, deskPage, ownerAtDesk, pressAndSee, switchPanel } from "./owner-kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

// A new browser each time: a page keeps the wording it already has.
async function formTitle(want: string): Promise<void> {
  const visitor = await Person.open(unique("texts-visitor"));
  await visitor.run("reading a changed text", async () => {
    await visitor.goto("/take-it-down");
    await visitor.page.getByRole("heading", { name: want, exact: true }).waitFor();
    await visitor.expectClean(`reading "${want}"`);
  });
}

test("a changed site text is what a visitor reads, and reset brings the original back", async () => {
  const PATH = /^\/api\/admin\/site-texts$/;
  const KEY = "takeItDown.formTitle";
  const owner = await ownerAtDesk("owner-texts");
  const changed = unique("please take this away");
  try {
    await owner.run("owner-site-texts", async () => {
      const page = owner.page;
      const row = (key: string): Locator => page.locator(".site-texts-results .site-text-row").filter({ has: page.locator(".site-text-key", { hasText: new RegExp(`^${key.replace(".", "\\.")}$`) }) });
      await formTitle("ask for removal");
      await deskPage(owner, "site-texts", "customize text");
      await page.locator(".site-texts-search").fill("zz no such wording");
      await page.getByText("nothing matches that").waitFor();
      await page.locator(".site-texts-search").fill(KEY);
      await row(KEY).getByText("original: ask for removal").waitFor();
      await row(KEY).locator(".site-text-input").fill(changed);
      await pressAndSee(owner, "PUT", PATH, row(KEY).locator(".site-text-save"),
        { status: 200, note: row(KEY).locator(".site-text-status"), text: "saved! people see it within a few minutes." });
      await deskPage(owner, "site-texts", "customize text");
      const listed = page.locator(".site-texts-changed .site-text-row").filter({ hasText: KEY }).locator(".site-text-input");
      assert.equal(await listed.inputValue(), changed, "it's listed under your changes after a reload");
      await owner.expectClean("changing a text");
      await formTitle(changed);

      // Dropping a {placeholder} is refused before it's sent.
      await page.locator(".site-texts-search").fill("takeItDown.sent");
      await row("takeItDown.sent").locator(".site-text-input").fill("got it.");
      await row("takeItDown.sent").locator(".site-text-save").click();
      await row("takeItDown.sent").getByText("keep anything inside curly brackets exactly as it is, brackets too ({id}).").waitFor();

      await page.locator(".site-texts-search").fill(KEY);
      await pressAndSee(owner, "DELETE", PATH, row(KEY).locator(".site-text-reset"), { status: 200 });
      await deskPage(owner, "site-texts", "customize text");
      await page.locator(".site-texts-changed .site-texts-empty, .site-texts-changed .site-text-row").first().waitFor();
      assert.equal(await listed.count(), 0, "the change is gone after a reload");
      await owner.expectClean("resetting a text");
      await formTitle("ask for removal");
    });
  } finally {
    await owner.close();
    await cleanUp(async (owner) => {
      await callAs(owner, "DELETE", `/api/admin/site-texts?locale=en&key=${KEY}`);
    });
  }
});

test("the owner's extra profile fields: members fill them in, profiles show them, private and one-time ones behave", async () => {
  const FIELDS = /^\/api\/admin\/user-fields(\/\d+)?$/;
  const owner = await ownerAtDesk("owner-fields");
  const { person: member, username } = await freshMember("fields");
  const reader = await Person.open("member_b", "member_b");
  const [plain, pick, secret] = [unique("motto"), unique("side"), unique("secret")];
  try {
    await owner.run("owner-user-fields", async () => {
      const page = owner.page;
      const form = page.locator(".user-fields-form");
      const status = page.locator(".user-fields-status");
      const row = (label: string) => page.locator(".user-fields-row", { hasText: label });
      const add = async (label: string, kind: string, want: { status: number; text: string }) => {
        await form.locator("input[name=label]").fill(label);
        await form.locator(".user-fields-kind").selectOption(kind);
        await pressAndSee(owner, "POST", FIELDS, form.getByRole("button", { name: "add field" }), { ...want, note: status });
      };
      await deskPage(owner, "user-fields", "profile fields");
      await add(plain, "text", { status: 201, text: "saved!" });
      await form.locator(".user-fields-kind").selectOption("dropdown");
      await form.locator("textarea[name=options]").fill("left");
      await add(pick, "dropdown", { status: 400, text: "a dropdown needs 2 to 20 different choices" });
      await form.locator("textarea[name=options]").fill("left\nright");
      await add(pick, "dropdown", { status: 201, text: "saved!" });
      await form.getByText("show on profile").click();
      await form.getByText("can change later").click();
      await add(secret, "text", { status: 201, text: "saved!" });
      await deskPage(owner, "user-fields", "profile fields");
      await row(pick).getByText("left · right").waitFor();
      assert.deepEqual(await row(secret).locator("input[type=checkbox]").evaluateAll((boxes) => boxes.map((box) => (box as unknown as { checked: boolean }).checked)), [false, false]);
      await owner.expectClean("adding profile fields");

      const panel = member.page.locator(".about-me-panel");
      await member.goto("/?settings=profile");
      await panel.getByLabel(plain).fill("be kind");
      await panel.getByLabel(pick).selectOption("right");
      await panel.getByLabel(secret).fill("only mine");
      const saved = await member.write("PUT", /^\/api\/me\/user-fields$/, () => panel.getByRole("button", { name: "save" }).click());
      assert.equal(saved.status, 200, saved.text);
      await panel.getByText("saved!").waitFor();
      await member.goto("/?settings=profile");
      assert.equal(await panel.getByLabel(plain).inputValue(), "be kind");
      assert.equal(await panel.getByLabel(pick).inputValue(), "right");
      assert.equal(await panel.getByLabel(secret).isDisabled(), true, "a one-time answer is locked");
      await member.expectClean("filling in the fields");

      const about = reader.page.locator(".about-me");
      await reader.goto(`/users/${username}`);
      await about.getByText("be kind").waitFor();
      await about.getByText("right").waitFor();
      assert.equal(await reader.page.getByText("only mine").count(), 0, "a private answer isn't on the profile");
      await reader.expectClean("reading the fields on a profile");

      // Hiding one, then removing them all, takes them off the profile.
      await deskPage(owner, "user-fields", "profile fields");
      await row(plain).getByText("filled in: 1").waitFor();
      await pressAndSee(owner, "PATCH", FIELDS, row(plain).getByText("show on profile"), { status: 200 });
      await reader.goto(`/users/${username}`);
      await about.getByText("right").waitFor();
      assert.equal(await about.getByText("be kind").count(), 0, "a hidden field leaves the profile");
      for (const label of [plain, pick, secret]) {
        await row(label).getByRole("button", { name: "remove" }).click();
        await pressAndSee(owner, "DELETE", FIELDS, row(label).getByRole("button", { name: "sure? click again" }), { status: 200 });
        await row(label).waitFor({ state: "detached" });
      }
      await owner.expectClean("removing the fields");
      await reader.goto(`/users/${username}`);
      assert.equal(await about.count(), 0, "nothing left on the profile");
      await reader.expectClean("the profile without fields");
    });
  } finally {
    for (const person of [member, reader, owner]) await person.close();
    await cleanUp(async (owner) => {
      const left = (await callAs(owner, "GET", "/api/admin/user-fields")).data as { fields?: { id: number; label: string }[] };
      for (const field of left.fields ?? []) {
        if ([plain, pick, secret].includes(field.label)) await callAs(owner, "DELETE", `/api/admin/user-fields/${field.id}`);
      }
    });
  }
});

test("a board's starting text lands in a member's composer when they pick the board", async () => {
  const PATH = /^\/api\/admin\/board-templates$/;
  const BOARD = "suggestions";
  const owner = await ownerAtDesk("owner-templates");
  const { person: member } = await freshMember("template");
  const text = `${unique("my idea")}:\nwhy it helps:`;
  try {
    await owner.run("owner-board-templates", async () => {
      const panel = await switchPanel(owner, "topic-templates", ".board-templates-admin");
      const box = panel.locator(`#board-template-${BOARD}`);
      const save = panel.locator(".board-templates-row").filter({ has: owner.page.locator(`#board-template-${BOARD}`) }).getByRole("button", { name: "save" });
      const saveText = async (value: string) => {
        await box.fill(value);
        await pressAndSee(owner, "PUT", PATH, save, { status: 200, note: panel.locator(".permalinks-status"), text: "saved!" });
      };
      await saveText(text);
      await switchPanel(owner, "topic-templates", ".board-templates-admin");
      assert.equal(await box.inputValue(), text, "still there after a reload");
      await owner.expectClean("saving a board template");

      const page = member.page;
      const body = page.locator("#post-create-new-body");
      const reset = page.locator("form:has(#post-create-new-body) .board-template-reset");
      const board = page.locator('form:has(#post-create-new-body) select[name="board"]');
      await member.goto("/");
      assert.equal(await body.inputValue(), "", "the usual board has no text of its own");
      await board.selectOption(BOARD);
      assert.equal(await body.inputValue(), text);
      // What someone wrote is kept when they switch, until they ask.
      const DRAFT = /^\/api\/drafts\//;
      await member.write("PUT", DRAFT, () => body.fill("my own words"));
      await board.selectOption("help");
      assert.equal(await body.inputValue(), "my own words");
      await board.selectOption(BOARD);
      // Back to the untouched template: their kept draft goes, it isn't theirs.
      await member.write("DELETE", DRAFT, () => reset.click());
      assert.equal(await body.inputValue(), text, "reset to template (the page asks first)");
      const posted = await member.write("POST", /^\/api\/posts$/, () => page.click('form:has(#post-create-new-body) button:has-text("post message")'));
      assert.equal(posted.status, 201, posted.text);
      const { id } = posted.json() as { id: number };
      await member.goto(`/posts/${id}`);
      await card(member, id).getByText("why it helps:").waitFor();
      await member.expectClean("posting from a template");

      await switchPanel(owner, "topic-templates", ".board-templates-admin");
      await saveText("");
      await owner.expectClean("emptying a board template");
      await member.goto("/");
      await board.selectOption(BOARD);
      assert.equal(await body.inputValue(), "", "no template any more");
      assert.equal(await reset.isVisible(), false);
      await member.expectClean("the composer without a template");
    });
  } finally {
    await member.close();
    await owner.close();
    await cleanUp(async (owner) => {
      await callAs(owner, "PUT", `/api/admin/board-templates?board=${BOARD}`, { template: "" });
    });
  }
});

test("canned replies: the owner writes, uses, edits and deletes one; members don't get the picker", async () => {
  const PATH = /^\/api\/admin\/canned-replies$/;
  const owner = await ownerAtDesk("owner-canned");
  const { person: member } = await freshMember("canned");
  const title = unique("welcome");
  const [body, better] = [`hi! ${unique("read the rules")}`, `hello! ${unique("rules are here")}`];
  try {
    await owner.run("owner-canned-replies", async () => {
      const page = owner.page;
      const panel = await switchPanel(owner, "discourse-templates", ".canned-replies-admin");
      const status = panel.locator(".permalinks-status");
      const row = panel.locator(".permalinks-list > li", { hasText: title });
      owner.allow({ method: "POST", path: PATH, status: 400 });
      const empty = await owner.write("POST", PATH, () => panel.getByRole("button", { name: "add reply" }).click());
      assert.equal(empty.status, 400, "an empty reply is refused");
      assert.ok((await status.innerText()).length > 0, "and the page says why");
      await panel.getByLabel("title").fill(title);
      await panel.getByLabel("reply text").fill(body);
      await pressAndSee(owner, "POST", PATH, panel.getByRole("button", { name: "add reply" }), { status: 201, note: status, text: "saved! it's in the picker now." });
      await row.getByText("used: 0").waitFor();
      await owner.expectClean("writing a canned reply");

      const pickInto = async (want: string) => {
        await owner.goto("/");
        await page.locator("form:has(#post-create-new-body) .composer-tool-canned").click();
        await page.locator(".canned-replies-search:visible").fill(title);
        await page.locator(".canned-replies-item:visible", { hasText: title }).click();
        assert.ok((await page.inputValue("#post-create-new-body")).includes(want), "the reply lands in the composer");
        await owner.expectClean("picking a canned reply");
        await page.fill("#post-create-new-body", "");
      };
      await pickInto(body);
      await switchPanel(owner, "discourse-templates", ".canned-replies-admin");
      await row.getByText("used: 1").waitFor();
      await row.getByRole("button", { name: "edit" }).click();
      assert.equal(await panel.getByLabel("reply text").inputValue(), body, "editing starts from what's saved");
      await panel.getByLabel("reply text").fill(better);
      await pressAndSee(owner, "PUT", PATH, panel.getByRole("button", { name: "save", exact: true }), { status: 200, note: status, text: "saved!" });
      await pickInto(better);

      await member.goto("/");
      await member.page.locator("#post-create-new-body").waitFor();
      assert.equal(await member.page.locator(".composer-tool-canned").count(), 0, "a member has no picker");
      await member.expectClean("a member's composer");

      await switchPanel(owner, "discourse-templates", ".canned-replies-admin");
      await pressAndSee(owner, "DELETE", PATH, row.getByRole("button", { name: "delete" }), { status: 200 });
      await row.waitFor({ state: "detached" });
      await switchPanel(owner, "discourse-templates", ".canned-replies-admin");
      assert.equal(await row.count(), 0, "gone after a reload");
      await owner.expectClean("deleting a canned reply");
    });
  } finally {
    await member.close();
    await owner.close();
    await cleanUp(async (owner) => {
      const left = (await callAs(owner, "GET", "/api/admin/canned-replies")).data as { replies?: { id: number; title: string }[] };
      for (const reply of left.replies ?? []) if (reply.title === title) await callAs(owner, "DELETE", `/api/admin/canned-replies?id=${reply.id}`);
    });
  }
});
