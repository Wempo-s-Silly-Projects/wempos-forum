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

// Pictures from the server's side: the order they wait in, what a refusal
// says, one picture used in many places, and what a browser may keep.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser, Person } from "./browser.js";
import { asks, newMember, now, saysNo } from "./deep-read-kit.js";
import { firstAnswer, pictureOf, sendsFile } from "./deep-server1-kit.js";
import { unique, uniquePicture } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

// These run next to checks that fill the same queues: only the own ones count.
const own = (list, ids, key = "id") => list.map((entry) => entry[key]).filter((id) => ids.includes(id));
const postWith = (person, picture, body) => sendsFile(person, "/api/posts", "images", picture, "POST", { body, board: "general" });
const picturesOf = async (person, post) => (await asks(person, "GET", `/api/posts/${post}`)).attachments;

async function withAdmin(prefix, label, body) {
  const { person: me, username, id } = await newMember(prefix);
  const admin = await Person.open("admin_c", "admin_c");
  try {
    await me.run(label, async () => {
      await me.goto("/about");
      await admin.goto("/about");
      await body({ me, username, id, admin });
      await me.expectClean(label);
    });
  } finally {
    await admin.close();
  }
}

test("post pictures: the oldest waits in front, they keep their order and size, and a picture taken down is gone everywhere for good", () => withAdmin("spics", "deep-server1-pictures", async ({ me, admin }) => {
  const twice = await pictureOf(me, 64, 40);
  const made = await postWith(me, twice, unique("one picture"));
  assert.equal(made.status, 201, JSON.stringify(made));
  const post = made.data.id;
  const other = await postWith(me, uniquePicture(), unique("the other picture"));
  const [[first], [second]] = [await picturesOf(me, post), await picturesOf(me, other.data.id)];
  // Both on one post, the later one first in the table's own order.
  await changeRows(
    ["UPDATE attachments SET created_at = ? WHERE id = ?", now() - 50, first.id],
    ["UPDATE attachments SET created_at = ?, post_id = ? WHERE id = ?", now() - 500, post, second.id],
  );
  const queue = async () => (await asks(admin, "GET", "/api/admin/attachments")).attachments;
  assert.deepEqual(own(await queue(), [first.id, second.id]), [second.id, first.id], "whoever waits longest is first");
  assert.deepEqual((await picturesOf(me, post)).map(({ id }) => id), [second.id, first.id], "in the order they came");
  for (const { id } of [first, second]) await asks(admin, "POST", `/api/admin/attachments/${id}/approve`);
  const shown = (await picturesOf(me, post)).find(({ id }) => id === first.id);
  assert.deepEqual([shown.status, shown.width, shown.height], ["approved", 64, 40], "the page knows how much room it needs");

  // Known pictures need no second look. On a hidden post nobody else may keep a copy.
  const again = await postWith(me, twice, unique("the same picture"));
  const [copy] = await picturesOf(me, again.data.id);
  assert.equal(copy.status, "approved", "a picture that was fine is fine again");
  const cache = async (id, person) => { const { status, headers } = await firstAnswer(`${BASE_URL}/api/attachments/${id}`, { person }); return [status, headers["cache-control"]]; };
  assert.deepEqual(await cache(copy.id, null), [200, "public, max-age=31536000, immutable"]);
  await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", again.data.id]);
  assert.equal((await cache(copy.id, null))[0], 404, "a visitor no longer gets it");
  const [status, kept] = await cache(copy.id, admin);
  assert.equal(status, 200);
  assert.match(kept, /private|no-store/, "and staff keep it to themselves");

  await asks(admin, "POST", `/api/admin/attachments/${first.id}/reject`);
  assert.deepEqual((await picturesOf(me, post)).map(({ id }) => id), [second.id], "taken down");
  const later = await postWith(me, twice, unique("once more"));
  const [waiting] = await picturesOf(me, later.data.id);
  assert.equal(waiting.status, "pending", "it needs a look again");
  await asks(admin, "POST", `/api/admin/attachments/${waiting.id}/approve`);
  assert.deepEqual((await picturesOf(me, post)).map(({ id }) => id), [second.id], "an old copy doesn't come back with the new one");
}));

test("a file that is no picture, or a whole pile of them, gets a no that says why", () => withAdmin("sfiles", "deep-server1-refused-files", async ({ me }) => {
  me.allow({ method: "POST", path: /^\/api\/posts$/, status: 400 });
  const text = await postWith(me, { name: "notes.png", mimeType: "image/png", buffer: Buffer.from("just some words") }, unique("words"));
  assert.deepEqual([text.status, text.data.error], [400, "only JPEG, PNG, WebP and GIF images can be attached."]);
  for (let times = 0; times < 2; times += 1) me.allow({ method: "POST", path: /^\/api\/posts$/, status: 413 });
  const tooMuch = (megabytes) => me.page.evaluate(async (size) => {
    const { csrfToken } = await (await fetch("/api/session")).json();
    const form = new FormData();
    form.append("body", "too much");
    form.append("images", new File([new Uint8Array(size * 1024 * 1024)], "big.png", { type: "image/png" }));
    const answer = await fetch("/api/posts", { method: "POST", headers: { "x-csrf-token": csrfToken }, body: form });
    return { status: answer.status, error: (await answer.json()).error };
  }, megabytes);
  const [pile, one] = [await tooMuch(32), await tooMuch(11)];
  assert.deepEqual([pile.status, one.status], [413, 413]);
  assert.notEqual(pile.error, one.error, "too much at once is something else than one picture that's too big");
}));

test("profile pictures: the longest wait is first, a no brings back the old face, and a browser keeps the approved one", () => withAdmin("sface", "deep-server1-faces", async ({ me, id, username, admin }) => {
  const { person: next, id: nextId } = await newMember("sface2");
  try {
    const upload = async (person) => { const answer = await sendsFile(person, "/api/me/avatar", "avatar", uniquePicture()); assert.equal(answer.status, 200, JSON.stringify(answer)); return answer.data; };
    await upload(me);
    await upload(next);
    await changeRows(["UPDATE users SET pending_avatar_updated_at = pending_avatar_updated_at - 300 WHERE id = ?", nextId]);
    const queue = async () => (await asks(admin, "GET", "/api/admin/avatars")).avatars;
    assert.deepEqual(own(await queue(), [id, nextId], "userId"), [nextId, id]);
    const waiting = (await queue()).find(({ userId }) => userId === id);
    await saysNo(admin, "POST", `/api/admin/avatars/${id}/approve`, { pendingVersion: "another-one" }, 409, /changed since it was reviewed/);
    await asks(admin, "POST", `/api/admin/avatars/${id}/approve`, { pendingVersion: waiting.pendingVersion });
    const face = (await asks(me, "GET", `/api/users/${username}`)).avatarUrl;
    assert.ok(face, "the new face shows");
    assert.equal((await firstAnswer(BASE_URL + face)).headers["cache-control"], "public, max-age=31536000, immutable");
    await upload(me);
    await asks(admin, "POST", `/api/admin/avatars/${id}/reject`);
    const profile = (await asks(me, "GET", "/api/me/export")).profile;
    assert.equal(profile.avatarStatus, "approved", "the old face is still the approved one");
    await asks(admin, "POST", `/api/admin/avatars/${nextId}/reject`);
    assert.equal((await asks(next, "GET", "/api/me/export")).profile.avatarStatus, null, "nothing was approved before");
    await saysNo(admin, "POST", `/api/admin/avatars/${nextId}/reject`, {}, 409, /isn't waiting for review/);
  } finally {
    await next.close();
  }
}));

test("own emoji: small on both sides, a name of their own, colons or not, and the longest wait is first", () => withAdmin("semoji", "deep-server1-emoji", async ({ me, admin }) => {
  const tag = unique("e").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(-12);
  const send = async (name, picture, status = 201) => {
    if (status >= 400) me.allow({ method: "POST", path: /^\/api\/emoji$/, status });
    const answer = await sendsFile(me, "/api/emoji", "image", picture, "POST", { name });
    assert.equal(answer.status, status, `${name}: ${JSON.stringify(answer)}`);
    return answer.data;
  };
  const tall = await send(`t_${tag}`, await pictureOf(me, 60, 300), 400);
  const wide = await send(`w_${tag}`, await pictureOf(me, 300, 60), 400);
  assert.equal(tall.error, wide.error, "too tall is as wrong as too wide");
  const taken = await send("kawaii", uniquePicture(), 400);
  assert.notEqual(taken.error, tall.error, "a built-in emoji keeps its name");
  const first = await send(`:one_${tag}:`, uniquePicture());
  assert.equal(first.name, `one_${tag}`, "the colons aren't part of the name");
  const second = await send(`two_${tag}`, uniquePicture());
  await changeRows(["UPDATE community_emoji SET created_at = created_at - 300 WHERE id = ?", second.id]);
  const queue = (await asks(admin, "GET", "/api/admin/emoji")).emoji;
  assert.deepEqual(own(queue, [first.id, second.id]), [second.id, first.id]);
  for (const { id } of [first, second]) await asks(admin, "POST", `/api/admin/emoji/${id}/reject`);
}));

test("the GIF gallery: newest first, one copy of each picture, who sent it in, and how often it's used", () => withAdmin("sgifs", "deep-server1-gifs", async ({ me, username, admin }) => {
  const [one, two] = [uniquePicture(), uniquePicture()];
  const send = async (person, picture) => { const answer = await sendsFile(person, "/api/gifs", "gif", picture); assert.ok(answer.status < 300, JSON.stringify(answer)); return answer.data; };
  const [first, twin, second] = [await send(me, one), await send(me, one), await send(me, two)];
  assert.notEqual(first.id, twin.id, "nothing is approved yet, so each one waits");
  const queue = (await asks(admin, "GET", "/api/admin/gifs")).gifs.filter(({ id }) => [first.id, twin.id, second.id].includes(id));
  assert.deepEqual(queue.map(({ uploader }) => uploader), [username, username, username]);
  assert.deepEqual(await asks(admin, "POST", `/api/admin/gifs/${first.id}/approve`), { approved: true, id: first.id });
  assert.deepEqual(await asks(admin, "POST", `/api/admin/gifs/${twin.id}/approve`), { approved: true, id: first.id, merged: true }, "the second copy joins the first");
  await asks(admin, "POST", `/api/admin/gifs/${second.id}/approve`);
  await changeRows(["UPDATE gifs SET created_at = created_at - 300 WHERE id = ?", first.id]);
  const library = async () => (await asks(me, "GET", "/api/gifs")).gifs;
  assert.deepEqual(own(await library(), [first.id, second.id]), [second.id, first.id], "newest first");
  assert.deepEqual(await send(me, one), { id: first.id, reuse: true }, "a known picture isn't kept twice");
  await asks(me, "POST", "/api/posts", { body: unique("with a gif"), gifIds: [first.id] }, 201);
  const used = (await library()).find(({ id }) => id === first.id);
  assert.equal(used.useCount, 1, "its use is counted");
  const size = await me.page.evaluate(async (url) => (await (await fetch(url)).arrayBuffer()).byteLength, used.url);
  assert.ok(size > 200, `the picture itself comes too: ${size} bytes`);
}));
