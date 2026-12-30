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

// What must stay shut or whole when somebody asks past the page: a hidden
// post's page, a passkey without the second step, a picture nobody looked at
// yet, the desk without two steps, and a profile look as it was written.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say, seenBy } from "./account-kit.js";
import { BASE_URL, PASSWORD, Person, closeBrowser } from "./browser.js";
import { asks, isTold, newMember, openAdmin, unique, withPeople } from "./deep-staff-kit.js";
import { card, postAs, saves, uniquePicture } from "./kit.js";
import { turnOnTwoSteps } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

// The page as it comes from the forum, before any script runs.
async function pageSource(person, path) {
  person.allow({ path: new RegExp(`^/api${path}(/.*)?$`), status: 404, maybe: true });
  const answer = await person.page.goto(BASE_URL + path, { waitUntil: "domcontentloaded" });
  const source = await answer.text();
  await person.settle();
  return { status: answer.status(), source };
}

test("a hidden post's page has none of its words in it, not for a visitor, a member or its writer", async () => {
  const [author, other] = [await newMember("hidpage"), await newMember("hidother")];
  const visitor = await Person.open("visitor");
  await withPeople("hidden-page-source", [visitor, author.person, other.person], async () => {
    const word = unique("walrus");
    const [open, hidden] = [await postAs(author.person, `${word} open`), await postAs(author.person, `${word} hidden`)];
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", hidden]);
    for (const person of [visitor, other.person]) {
      assert.ok((await pageSource(person, `/posts/${open}`)).source.includes(word), "an open post's page starts with its words");
      const { source } = await pageSource(person, `/posts/${hidden}`);
      assert.ok(!source.includes(word), `a hidden post's page tells ${person.name} what it says`);
      assert.ok(!source.includes(author.username), "or who wrote it");
    }
  });
});

test("a passkey needs the password, and the code too once the second step is on", async () => {
  const careful = await newMember("twostep");
  await withPeople("passkey-door", [careful.person], async () => {
    const options = "/api/me/passkeys/options";
    await asks(careful.person, "POST", options, { currentPassword: PASSWORD });
    await isTold(careful.person, 401, "", "POST", options, { currentPassword: "not my password at all" });
    await turnOnTwoSteps(careful.person);
    await isTold(careful.person, 400, "6-digit code", "POST", options, { currentPassword: PASSWORD });
    await isTold(careful.person, 401, "isn't right", "POST", options, { currentPassword: PASSWORD, code: "000000" });
  });
});

test("a profile's own CSS arrives as it was written, waits for an admin, and then shows", async () => {
  const [member, admin] = [await newMember("stylish"), await openAdmin()];
  await withPeople("profile-css", [admin, member.person], async () => {
    const css = '.profile-card { color: rgb(1, 2, 3); content: "hi"; }';
    assert.deepEqual(await asks(member.person, "POST", "/api/me/css", css), { pending: css, serving: "none" });
    const queue = async () => (await asks(admin, "GET", "/api/admin/css")).cssSubmissions.find(({ userId }) => userId === member.id);
    const waiting = await queue();
    assert.deepEqual([waiting.css, waiting.bytes], [css, css.length], "what the admin reads is what was written");
    await asks(admin, "POST", `/api/admin/css/${member.id}/approve?version=${waiting.version}`);
    assert.equal(await queue(), undefined, "a decided one is still waiting");
    await seenBy("member_a", "css-of-another", async (reader) => {
      await reader.goto("/about");
      const sheet = await reader.page.evaluate(async (path) => (await fetch(path)).text(), `/api/users/${member.id}/profile.css`);
      assert.match(sheet, /color:\s*rgb\(1, ?2, ?3\)/);
      await reader.expectClean("somebody's own style");
    });
  });
});

test("the people settings say when a list couldn't be read, and when it's really empty", async () => {
  const { person } = await newMember("listless");
  await withPeople("people-lists", [person], async () => {
    const page = person.page;
    const panes = [["/api/me/following", ".following-list", "follow"], ["/api/me/blocks", ".blocked-list", "blocks"]];
    await person.goto("/?settings=people");
    for (const [, list, words] of panes) await page.locator(list).getByText(say(`${words}.empty`)).waitFor();
    for (const [path] of panes) {
      await page.route(`**${path}`, (route) => route.fulfill({ status: 400, contentType: "application/json", body: '{"error":"no"}' }));
      person.allow({ method: "GET", path: new RegExp(`^${path}$`), status: 400 });
    }
    await person.goto("/?settings=people");
    for (const [, list, words] of panes) await page.locator(list).getByText(say(`${words}.loadError`)).waitFor();
    assert.equal(await page.getByText(say("blocks.empty")).count(), 0);
  });
});

test("a picture that waits for a look shows to its writer and to staff, and to nobody who has its address", async () => {
  const [writer, other, admin, visitor] = [await newMember("snaps"), await newMember("peeks"), await openAdmin(), await Person.open("visitor")];
  await withPeople("waiting-picture", [admin, writer.person, other.person, visitor], async () => {
    const page = writer.person.page;
    const composer = "form:has(#post-create-new-body)";
    await writer.person.goto("/");
    await page.fill("#post-create-new-body", unique("look at this"));
    await page.locator(`${composer} input[data-composer-input]`).setInputFiles(uniquePicture());
    const made = await saves(writer.person, "posting a picture", "POST", /^\/api\/posts$/, () => page.click(`${composer} button:has-text("post message")`));
    const { id } = made.json();
    await writer.person.goto(`/posts/${id}`);
    const source = await card(writer.person, id).locator("img.post-attachment").getAttribute("src");
    const path = new URL(source, BASE_URL).pathname;
    const seenAs = async (person) => {
      if (person.page.url() === "about:blank") await person.goto("/about");
      person.allow({ method: "GET", path: new RegExp(`^${path}$`), status: 404, maybe: true });
      return person.page.evaluate(async (address) => (await fetch(address)).status, path);
    };
    assert.equal(await seenAs(writer.person), 200);
    assert.equal(await seenAs(admin), 200);
    assert.equal(await seenAs(other.person), 404, "another member with the address");
    assert.equal(await seenAs(visitor), 404, "a visitor with the address");
  });
});

test("an admin without the second step reads nothing on the desk, and a visitor is asked to sign in", async () => {
  const [fresh, visitor] = [await newMember("newadmin"), await Person.open("visitor")];
  await withPeople("reading-the-desk", [fresh.person, visitor], async () => {
    const pages = ["/api/admin/appeals", "/api/admin/css", "/api/admin/filter"];
    for (const path of pages) await asks(fresh.person, "GET", path, undefined, 403);
    await changeRows(["UPDATE users SET role = 'moderator' WHERE id = ?", fresh.id]);
    for (const path of pages) await isTold(fresh.person, 403, "two-factor", "GET", path);
    await turnOnTwoSteps(fresh.person);
    for (const path of pages) await asks(fresh.person, "GET", path);
    for (const path of [...pages, "/api/me/following", "/api/me/blocks", "/api/me/notifications"]) await asks(visitor, "GET", path, undefined, 401);
  });
});
