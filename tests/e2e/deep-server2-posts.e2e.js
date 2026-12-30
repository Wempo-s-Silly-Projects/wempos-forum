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

// What happens to a post on its way in and out: its pictures lose what they
// said about you, its text keeps its lines, and hidden things stay hidden.
/* global createImageBitmap, document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { guest, headOf } from "./deep-app-kit.js";
import { addGif, asks, idsOf, newMember, putPosts, saysNo } from "./deep-read-kit.js";
import { bells, look, withPeople } from "./deep-staff-kit.js";
import { postAs, replyAs, unique, uniquePicture } from "./kit.js";
import { outside } from "./deep-server2-kit.js";

after(closeBrowser);

const SECRET = "taken at home 51.5N";

/** A real JPEG from this browser, with a comment and an EXIF block put in behind its first two bytes. */
async function jpegWithSecret(person) {
  const base64 = await person.page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const pen = canvas.getContext("2d");
    pen.fillStyle = `rgb(${crypto.getRandomValues(new Uint8Array(3)).join(",")})`;
    pen.fillRect(0, 0, 16, 16);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  const picture = Buffer.from(base64, "base64");
  const block = (marker, text) => {
    const size = Buffer.alloc(2);
    size.writeUInt16BE(text.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), size, Buffer.from(text, "latin1")]);
  };
  return Buffer.concat([picture.subarray(0, 2), block(0xe1, `Exif\0\0${SECRET}`), block(0xfe, SECRET), picture.subarray(2)]);
}

/** The smallest GIF there is, in a colour of its own, with a comment. */
function gifWithSecret() {
  const colour = Array.from({ length: 3 }, () => Math.floor(Math.random() * 256));
  return Buffer.concat([
    Buffer.from("GIF89a", "latin1"), Buffer.from([1, 0, 1, 0, 0x80, 0, 0, ...colour, 0, 0, 0]),
    Buffer.from([0x21, 0xfe, SECRET.length]), Buffer.from(SECRET, "latin1"), Buffer.from([0]),
    Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b]),
  ]);
}

/** A PNG with a text block right before its end. */
function pngWithSecret() {
  const { buffer } = uniquePicture();
  const size = Buffer.alloc(4);
  size.writeUInt32BE(SECRET.length);
  // Nobody checks a checksum on the way in; what matters is that the block is gone after.
  return Buffer.concat([buffer.subarray(0, -12), size, Buffer.from(`tEXt${SECRET}`, "latin1"), Buffer.alloc(4), buffer.subarray(-12)]);
}

test("a picture loses its comments and its place, whatever kind it is, and is still a picture", async () => {
  const me = await newMember("pictures");
  await withPeople("picture-secrets", [me.person], async () => {
    await me.person.goto("/about");
    const kinds = { "image/png": pngWithSecret(), "image/jpeg": await jpegWithSecret(me.person), "image/gif": gifWithSecret() };
    for (const [mimeType, buffer] of Object.entries(kinds)) {
      assert.ok(buffer.includes(SECRET), "the picture that is sent has a secret");
      const id = await addGif(me.person, { name: "mine", mimeType, buffer });
      const kept = await me.person.page.evaluate(async (path) => {
        const file = await (await fetch(path, { cache: "no-store" })).blob();
        const { width } = await createImageBitmap(file);
        return { type: file.type, width, text: new TextDecoder("latin1").decode(await file.arrayBuffer()) };
      }, `/api/gifs/${id}`);
      assert.ok(kept.type === mimeType && kept.width > 0, `${mimeType} is a picture: ${kept.type}`);
      assert.ok(!kept.text.includes(SECRET), `${mimeType} still says where it was taken`);
    }
  });
});

test("text keeps its lines, a title covers a spoiler, a view counts once per opening and never your own", async () => {
  const [me, other, visitor] = [await newMember("lines"), await newMember("viewer"), await guest("lines-visitor")];
  await withPeople("lines", [me.person, other.person, visitor], async () => {
    const tag = unique("lines");
    const id = await postAs(me.person, `${tag} one\r\ntwo\n\n\tthree end`);
    const opened = (who) => asks(who, "GET", `/api/posts/${id}`);
    const first = await opened(me.person);
    assert.equal(first.body, `${tag} one\ntwo\n\n\tthree end`);
    assert.equal(first.viewCount, 0);
    await opened(me.person);
    assert.deepEqual([(await opened(other.person)).viewCount, (await opened(other.person)).viewCount, (await opened(me.person)).viewCount], [1, 2, 2]);

    const covered = await postAs(me.person, `${tag} it was ||the gardener|| all along`);
    const { title, description } = await headOf(visitor, `/posts/${covered}`);
    assert.ok(title.includes(tag) && !title.includes("gardener"), title);
    assert.ok(!String(description).includes("gardener"), description);
    // A cover may go over two lines; the title is only the first.
    const twoLines = await postAs(me.person, `${tag} it was ||the gardener\nand the cook|| all along`);
    const { title: half } = await headOf(visitor, `/posts/${twoLines}`);
    assert.ok(half.includes(tag) && !half.includes("gardener"), half);
  });
});

test("a hidden post hides everything under it, kept copies are checked by thread, and only posts can be muted", async () => {
  const [me, other, blocked] = [await newMember("hider"), await newMember("holder"), await newMember("blockedone")];
  await withPeople("hidden-under", [me.person, other.person, blocked.person], async () => {
    const [open, hidden, theirs] = await putPosts([
      { by: me.id, body: unique("open") }, { by: me.id, body: unique("hidden"), hidden: true }, { by: blocked.id, body: unique("theirs") },
    ]);
    const [answer, lost, strange] = await putPosts([
      { by: me.id, under: open, body: "yes" }, { by: me.id, under: hidden, body: "yes" }, { by: blocked.id, under: open, body: "no" },
    ]);
    const [deep, deepLost] = await putPosts([{ by: me.id, under: answer, body: "deep" }, { by: me.id, under: lost, body: "deep, too" }]);
    const save = (id, status) => asks(other.person, "PUT", `/api/posts/${id}/bookmark`, {}, status);
    await save(deep, 200);
    await save(lost, 404);
    await save(deepLost, 404);
    const page = async (id) => (await outside(`/posts/${id}`, { headers: { Accept: "text/markdown" } })).status;
    assert.deepEqual([await page(deep), await page(lost), await page(deepLost)], [200, 404, 404], "a reply two steps under a hidden post");

    await saysNo(other.person, "PUT", `/api/posts/${answer}/mute`, {}, 400, /only a post can be muted/);
    await saysNo(other.person, "POST", `/api/posts/${answer}/subscribe`, {}, 400, /only a post can be subscribed/);
    await asks(other.person, "PUT", `/api/posts/${open}/mute`);

    await asks(other.person, "POST", `/api/users/${blocked.id}/block`);
    const { threads } = await asks(other.person, "POST", "/api/posts/still-visible", {
      threads: [{ id: open, replies: [answer, strange, deep, lost] }, { id: hidden, replies: [lost] }, { id: theirs, replies: [answer] }],
    });
    assert.deepEqual(threads, [
      { id: open, visible: true, replies: [answer] }, { id: hidden, visible: false, replies: [] }, { id: theirs, visible: false, replies: [] },
    ]);
  });
});

test("one bell per reply, also when it names you, and none for a kind you switched off", async () => {
  const [me, other] = [await newMember("bellme"), await newMember("bellother")];
  await withPeople("one-bell", [me.person, other.person], async () => {
    const post = await postAs(me.person, unique("ring"));
    const reply = await replyAs(other.person, post, `hey @${me.username} hello`);
    const rung = async (id) => (await look("SELECT label FROM notifications WHERE user_id = ? AND reply_id = ?", me.id, id)).length;
    assert.equal(await rung(reply), 1, "a reply that names me rings twice");
    assert.equal(await bells(me.id, "You were mentioned%"), 0);
    // Replies switched off: naming them is no way around it.
    await asks(me.person, "PUT", "/api/me/notification-prefs", { muted: ["reply"] });
    assert.equal(await rung(await replyAs(other.person, post, `again @${me.username}`)), 0, "a switched off kind rings as another one");
    // Somebody else who is named does hear it.
    const named = await replyAs(me.person, post, `ask @${other.username}`);
    assert.equal((await look("SELECT 1 FROM notifications WHERE user_id = ? AND reply_id = ?", other.id, named)).length, 1);
    assert.deepEqual(idsOf((await asks(me.person, "GET", `/api/posts/${post}`)).replies).filter((id) => id === reply || id === named), [reply, named]);
  });
});
