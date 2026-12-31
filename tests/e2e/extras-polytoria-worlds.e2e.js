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

// A Polytoria world on a post, in a real browser: a member attaches it, staff
// look at it in 3D and say yes, and then everybody can open it.
/* global Image, OffscreenCanvas */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { deskGo, openAdminDesk, seeStatus } from "./admin-kit.js";
import { closeBrowser, Person } from "./browser.js";
import { card, freshMember, saves, unique } from "./kit.js";

after(closeBrowser);

const COMPOSER = "form:has(#post-create-new-body)";
const part = (Name, Position, Color) => ({ ClassName: "Part", Name, Properties: { Size: [4, 4, 4], Position, Color }, Children: [] });
// The bytes differ every time: the forum remembers approved ones.
const ELSEWHERE = "https://elsewhere.example/tracker.png";
const picture = { ClassName: "Decal", Name: "sign", LinkedModel: ELSEWHERE, Properties: { Image: ELSEWHERE, ImageID: ELSEWHERE, Texture: ELSEWHERE }, Children: [] };
const castle = () => JSON.stringify({
  Version: "2.0.29", FileType: 0, NonInstanceObjects: [], Objects: [{
    ClassName: "World", Name: "World", ID: randomUUID(), Properties: {}, Children: [{
      ClassName: "Environment", Name: "Environment", Properties: {},
      Children: [part("Tower", [0, 2, 0], "ff0000ff"), part("<b>Gate</b>", [8, 2, 0], "00ff00ff"), picture],
    }],
  }],
});
const poly = (text, name = "castle.poly") => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(text) });

async function send(member, body, file) {
  await member.goto("/");
  await member.page.fill("#post-create-new-body", body);
  await member.page.locator(`${COMPOSER} input[data-composer-input]`).setInputFiles(file);
  await member.page.locator(`${COMPOSER} .composer-file`, { hasText: file.name }).waitFor();
  return (await saves(member, "posting a world", "POST", /^\/api\/posts$/, () =>
    member.page.click(`${COMPOSER} button:has-text("post message")`))).json().id;
}

async function openIn3D(world) {
  await world.locator(".embed-world-load").click();
  await world.locator(".embed-world-view canvas").waitFor();
  await world.locator(".embed-world-status", { hasText: "5 objects, 3 drawn" }).waitFor();
}

// Drawn means more than one colour on the canvas.
const colours = async (person, canvas) => {
  const shot = (await canvas.screenshot()).toString("base64");
  return person.page.evaluate(async (data) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${data}`;
    await picture.decode();
    const drawn = new OffscreenCanvas(picture.width, picture.height).getContext("2d");
    drawn.drawImage(picture, 0, 0);
    const { data: dots } = drawn.getImageData(0, 0, picture.width, picture.height);
    const seen = new Set();
    for (let at = 0; at < dots.length; at += 4) seen.add(`${dots[at]},${dots[at + 1]},${dots[at + 2]}`);
    return seen.size;
  }, shot);
};

test("a world waits for staff, and then everybody can open it in 3D", async () => {
  const { person: member, username } = await freshMember("builder");
  const reader = await Person.open("member_b", "member_b");
  const admin = await openAdminDesk();
  try {
    await admin.run("polytoria-world", async () => {
      const body = unique("my castle");
      const id = await send(member, body, poly(castle()));
      const worldFor = async (person) => {
        await person.goto(`/posts/${id}`);
        await card(person, id).getByText(body).first().waitFor();
        return card(person, id).locator(".embed-world");
      };
      const mine = await worldFor(member);
      await mine.locator(".attachment-pending").waitFor();
      await openIn3D(mine);
      assert.equal(await (await worldFor(reader)).count(), 0, "nobody else sees it before staff said yes");

      await deskGo(admin, "/admin/media");
      const waiting = admin.page.locator(".attachment-queue .attachment-card", { hasText: username });
      await openIn3D(waiting);
      await saves(admin, "approving a world", "POST", /^\/api\/admin\/attachments\/[0-9a-f-]{36}\/approve$/, () =>
        waiting.locator('form[data-form="admin-attachment-approve"] button').click());
      await seeStatus(admin, "admin.msg.imageApproved");

      const asked = [];
      reader.page.on("request", (request) => asked.push(request.url()));
      const open = await worldFor(reader);
      await open.waitFor();
      assert.ok(!asked.some((path) => /\/polytoria\/|\/api\/attachments|\/three/.test(path)), "nothing loads before the press");
      await openIn3D(open);
      assert.ok(await colours(reader, open.locator("canvas")) > 3, "something is drawn");

      // Words from the file are only words, and picking one shows its details.
      const names = open.locator(".embed-world-tree .label");
      await open.locator(".embed-world-tree .toggle", { hasText: "+" }).first().click();
      const gate = names.filter({ hasText: "<b>Gate</b>" });
      await gate.click();
      await open.locator(".embed-world-props h3", { hasText: "<b>Gate</b> (Part)" }).waitFor();
      assert.equal(await open.locator(".embed-world b").count(), 0);

      assert.deepEqual(asked.filter((url) => url.includes("elsewhere")), [], "an address in a world is never asked");

      const [download] = await Promise.all([reader.page.waitForEvent("download"), open.locator(".embed-original").click()]);
      assert.equal(download.suggestedFilename(), "world.poly");
      await reader.expectClean("a world in 3D");
      await member.expectClean("posting a world");
    });
  } finally {
    await member.close();
    await reader.close();
  }
});

test("a file made to freeze the page opens in a moment", async () => {
  const { person: member } = await freshMember("trickster");
  await member.run("polytoria-world-hostile", async () => {
    const parts = Array.from({ length: 12_000 }, (_, n) => ({ ClassName: "Part", Name: `p${n}`, Properties: { Shape: ["Sphere"], Position: [n % 100, 0, Math.floor(n / 100)] }, Children: [] }));
    const world = JSON.stringify({ Objects: [{ ClassName: "World", Name: randomUUID(), Children: [{ ClassName: "Environment", Name: "Environment", Children: parts }] }] });
    const id = await send(member, unique("too many balls"), poly(world));
    await member.goto(`/posts/${id}`);
    const shown = card(member, id).locator(".embed-world");
    await shown.locator(".embed-world-load").click();
    await shown.locator(".embed-world-status", { hasText: "12002 objects, 10000 drawn" }).waitFor();
    await shown.locator(".embed-world-tree .toggle", { hasText: "+" }).first().click();
    const rows = shown.locator(".embed-world-tree .label");
    assert.equal(await rows.count(), 202, "a big folder comes in pieces");
    await shown.locator(".embed-world-tree .more").click();
    assert.equal(await rows.count(), 402);
    await member.expectClean("a file made to freeze the page");
  });
  await member.close();
});

test("a broken world says so, and one that's too big never leaves the browser", async () => {
  const { person: member } = await freshMember("breaker");
  await member.run("polytoria-world-broken", async () => {
    const id = await send(member, unique("broken castle"), poly(`{"nope":"${randomUUID()}"}`));
    await member.goto(`/posts/${id}`);
    const world = card(member, id).locator(".embed-world");
    await world.locator(".embed-world-load").click();
    await world.locator(".embed-error", { hasText: "couldn't open this world" }).waitFor();

    const deep = Array.from({ length: 200 }).reduce((inside, _, n) => ({ ClassName: "Folder", Name: `f${n}`, Children: [inside] }), {});
    const second = await send(member, unique("deep castle"), poly(JSON.stringify({ Objects: [{ ...deep, ID: randomUUID() }] })));
    await member.goto(`/posts/${second}`);
    const tooDeep = card(member, second).locator(".embed-world");
    await tooDeep.locator(".embed-world-load").click();
    await tooDeep.locator(".embed-error", { hasText: "this world is too big to open here" }).waitFor();

    await member.goto("/");
    await member.page.locator(`${COMPOSER} input[data-composer-input]`).setInputFiles(poly("{".repeat(2 * 1024 * 1024 + 1), "huge.poly"));
    await member.page.getByText('"huge.poly" is bigger than 2 MB').first().waitFor();
    assert.equal(await member.page.locator(`${COMPOSER} .composer-file`).count(), 0);
  });
  await member.close();
});
