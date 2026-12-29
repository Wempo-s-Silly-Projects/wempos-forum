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

// Watched words (an optional feature): the owner adds a word for each of the
// five actions on the desk and a member's post shows what each one does.
// "hold for approval" really holds only while post approval is on, which is
// forum-wide, so that half is in solo-owner-approval.e2e.ts.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Locator } from "playwright";
import { closeBrowser, Person } from "./browser.ts";
import { card, freshMember, postAs, unique } from "./kit.ts";
import { cleanUp, deskPage, ownerAtDesk, pressAndSee } from "./owner-kit.ts";
import { callAs } from "./people.ts";

after(closeBrowser);

const WORDS = /^\/api\/admin\/watched-words$/;
const word = (prefix: string): string => unique(prefix).replace("_", "");

async function addWord(owner: Person, action: string, term: string, replacement: string | null, want = { status: 200, text: "saved!" }): Promise<void> {
  const page = owner.page;
  await page.locator(".watched-words-action").selectOption(action);
  await page.locator(".watched-words-form input[name=word]").fill(term);
  if (replacement !== null) await page.locator(".watched-words-form input[name=replacement]").fill(replacement);
  await pressAndSee(owner, "PUT", WORDS, page.getByRole("button", { name: "add word" }), { ...want, note: page.locator(".watched-words-status") });
}

const wordRow = (owner: Person, term: string): Locator => owner.page.locator(".watched-words-list li", { hasText: term });

async function send(member: Person, body: string) {
  await member.goto("/");
  await member.page.fill("#post-create-new-body", body);
  return member.write("POST", /^\/api\/posts$/, () => member.page.click('form:has(#post-create-new-body) button:has-text("post message")'));
}

test("each watched-word action does what it says to a member's post, and stops once removed", async () => {
  const owner = await ownerAtDesk("owner-watched");
  const { person: member } = await freshMember("watched");
  const reader = await Person.open("member_b", "member_b");
  const admin = await Person.open("admin_c", "admin_c");
  const [block, hold, flag, swap, link] = [word("blockme"), word("holdme"), word("flagme"), word("swapme"), word("linkme")];
  const swappedTo = `nicer ${word("words")}`;
  const address = `https://example.com/${word("page")}`;
  const added: [string, string][] = [["block", block], ["require_approval", hold], ["flag", flag], ["replace", swap], ["link", link]];
  try {
    await owner.run("owner-watched-words", async () => {
      await deskPage(owner, "watched-words", "watched words");
      await addWord(owner, "block", block, null);
      await addWord(owner, "require_approval", hold, null);
      await addWord(owner, "flag", flag, null);
      await addWord(owner, "replace", swap, swappedTo);
      await addWord(owner, "link", word("bad"), "javascript:alert(1)", { status: 400, text: "the link needs to be a plain https:// address." });
      await addWord(owner, "link", link, address);
      await deskPage(owner, "watched-words", "watched words");
      for (const [, term] of added) await wordRow(owner, term).waitFor();
      await owner.expectClean("adding watched words");

      // block: refused, and what they wrote stays in the box. The page's own
      // (translated) line doesn't name the word; the server's answer does.
      member.allow({ method: "POST", path: /^\/api\/posts$/, status: 422 });
      const refused = await send(member, `hello ${block.toUpperCase()} there`);
      assert.equal(refused.status, 422, refused.text);
      assert.ok(refused.text.includes(block), `the answer names the word: ${refused.text}`);
      assert.equal(await member.errorLine(), "that has a word this forum doesn't allow. take it out and try again.");
      assert.equal(await member.page.inputValue("#post-create-new-body"), `hello ${block.toUpperCase()} there`, "the text is still there to fix");

      // replace + link + flag in one post that goes up.
      const tag = unique("watched post");
      const posted = await send(member, `${tag} ${swap} and ${link} and ${flag} and ${hold}`);
      assert.equal(posted.status, 201, posted.text);
      const { id } = posted.json() as { id: number };
      await member.expectClean("posting watched words");
      await reader.goto(`/posts/${id}`);
      const seen = card(reader, id);
      await seen.getByText(tag).waitFor();
      const text = await seen.innerText();
      assert.ok(text.includes(swappedTo) && !text.includes(swap), `the word was swapped: ${text}`);
      // A new account's links are there to read, not to click (src/client/plain-links.ts).
      assert.equal(await seen.locator(".plain-link", { hasText: address }).count(), 1, `the word shows its address: ${text}`);
      assert.equal(await seen.locator(`a[href="${address}"]`).count(), 0, "a new member's link can't be clicked");
      const fromAdmin = await postAs(admin, `${unique("admin says")} ${link}`);
      await reader.goto(`/posts/${fromAdmin}`);
      await card(reader, fromAdmin).locator(`a[href="${address}"]`).waitFor();
      await reader.expectClean("reading a post with watched words");

      // flag: staff see it in the AutoMod log (hold falls back to a flag).
      await deskPage(owner, "automod");
      await owner.page.getByText(new RegExp(`Watched words: .*${flag}`)).first().waitFor();
      await owner.page.getByText(new RegExp(`Watched words: .*${hold}`)).first().waitFor();
      await owner.expectClean("reading the AutoMod log");

      // Removing the words ends all of it.
      await deskPage(owner, "watched-words", "watched words");
      for (const [, term] of added) {
        await pressAndSee(owner, "DELETE", WORDS, wordRow(owner, term).getByRole("button", { name: "remove" }), { status: 200 });
        await wordRow(owner, term).waitFor({ state: "detached" });
      }
      await deskPage(owner, "watched-words", "watched words");
      for (const [, term] of added) assert.equal(await wordRow(owner, term).count(), 0, `${term} is gone after a reload`);
      await owner.expectClean("removing watched words");
      const plain = `${unique("free again")} ${block} ${swap}`;
      const free = await send(member, plain);
      assert.equal(free.status, 201, free.text);
      await member.goto(`/posts/${(free.json() as { id: number }).id}`);
      await card(member, (free.json() as { id: number }).id).getByText(plain).waitFor();
      await member.expectClean("posting once the words are off the list");
    });
  } finally {
    for (const person of [member, reader, admin, owner]) await person.close();
    await cleanUp(async (owner) => {
      for (const [action, term] of added) await callAs(owner, "DELETE", `/api/admin/watched-words?action=${action}&word=${term}`);
    });
  }
});

test("the form only shows the boxes the chosen action or field type uses", async () => {
  const owner = await ownerAtDesk("owner-form-boxes");
  await owner.run("owner-form-boxes", async () => {
    const page = owner.page;
    const wrong: string[] = [];
    await deskPage(owner, "watched-words", "watched words");
    for (const [action, shown] of [["block", false], ["require_approval", false], ["flag", false], ["replace", true], ["link", true]] as const) {
      await page.locator(".watched-words-action").selectOption(action);
      if (await page.locator(".watched-words-form input[name=replacement]").isVisible() !== shown) wrong.push(`watched words, ${action}: the "swap it for" box`);
    }
    await deskPage(owner, "user-fields", "profile fields");
    for (const [kind, shown] of [["text", false], ["dropdown", true], ["checkbox", false]] as const) {
      await page.locator(".user-fields-kind").selectOption(kind);
      if (await page.locator(".user-fields-form textarea[name=options]").isVisible() !== shown) wrong.push(`profile fields, ${kind}: the "choices" box`);
    }
    assert.deepEqual(wrong, [], "shown when it isn't used, or hidden when it is");
    await owner.expectClean("choosing in the forms");
  });
});
