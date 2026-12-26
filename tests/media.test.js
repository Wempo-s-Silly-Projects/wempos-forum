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

// The GIF library, community emoji and the emoji font.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { FACES, FORUM_EMOJI, MORE_FLAGS, PRIDE_FLAGS, shortcodePicture } from "../public/js/shared/shortcodes.js";
import worker from "../worker.js";
import { ANN, NOW, OWNER, forum } from "./helpers/forum.js";
import { png } from "./helpers/png.js";

const PICTURES = new URL("../public/img/", import.meta.url);

function form(fields) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, ArrayBuffer.isView(value) ? new Blob([value]) : value);
  return data;
}

const count = (run, table, where = "1 = 1") => run(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0].n;

// ---- the GIF library --------------------------------------------------------------

test("a member's picture waits for staff, and then it's everyone's", async () => {
  const { run, guest, ann, bob, admin } = await forum();
  const picture = png({ text: "taken at home" });
  const added = await ann("gifs", "POST", form({ gif: picture }));
  assert.deepEqual([added.status, added.body.reuse, added.body.approved], [201, false, undefined]);
  const { id } = added.body;
  const see = async (asker) => (await asker(`gifs/${id}`)).status;
  assert.deepEqual(await Promise.all([guest, bob, ann, admin].map(see)), [404, 404, 200, 200]);
  assert.deepEqual((await guest("gifs")).body.gifs, []);
  assert.equal((await bob(`admin/gifs/${id}/approve`, "POST", {})).status, 403);
  assert.deepEqual((await admin("admin/gifs")).body.gifs.map((row) => [row.id, row.uploader]), [[id, "Ann"]]);

  assert.deepEqual((await admin(`admin/gifs/${id}/approve`, "POST", {})).body, { approved: true, id });
  const served = await guest(`gifs/${id}`);
  assert.deepEqual([served.status, served.headers.get("Content-Type")], [200, "image/png"]);
  assert.doesNotMatch(Buffer.from(served.body).toString("latin1"), /taken at home/);
  assert.equal((await guest("gifs")).body.gifs[0].id, id);

  // The same picture again, with another comment in it, is the same picture.
  assert.deepEqual((await bob("gifs", "POST", form({ gif: png() }))).body, { id, reuse: true });
  run("DELETE FROM gif_chunks WHERE gif_id = ?", id);
  assert.deepEqual((await guest("gifs")).body.gifs, [], "one without bytes isn't offered");
  assert.deepEqual((await bob("gifs", "POST", png())).body, { id, reuse: true, restored: true });
  assert.equal((await guest(`gifs/${id}`)).status, 200);
});

test("two copies of one picture end up as one", async () => {
  const { run, ann, bob, admin, guest } = await forum();
  const [first, second] = [await ann("gifs", "POST", png()), await bob("gifs", "POST", png())].map(({ body }) => body.id);
  assert.notEqual(first, second);
  await admin(`admin/gifs/${second}/approve`, "POST", {});
  assert.deepEqual((await admin(`admin/gifs/${first}/approve`, "POST", {})).body, { approved: true, id: second, merged: true });
  assert.equal(count(run, "gifs"), 1);
  assert.equal((await admin(`admin/gifs/${first}/approve`, "POST", {})).status, 404);
  assert.equal((await guest(`gifs/${second}`)).status, 200);
});

test("staff uploads go straight in, unless the picture was taken down", async () => {
  const { run, admin, ann, guest } = await forum();
  const { id, approved } = (await admin("gifs", "POST", png())).body;
  assert.equal(approved, true);
  const [{ hash }] = run("SELECT hash FROM gifs WHERE id = ?", id);
  run("INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES (?, ?, ?)", hash, NOW, OWNER);
  assert.equal((await guest(`gifs/${id}`)).status, 404);
  assert.deepEqual((await guest("gifs")).body.gifs, []);
  run("DELETE FROM gifs");
  const again = (await admin("gifs", "POST", png())).body;
  assert.equal(again.approved, undefined, "that one waits for a second look");
  assert.equal((await admin(`admin/gifs/${again.id}/approve`, "POST", {})).status, 200);
  assert.equal(count(run, "revoked_attachment_hashes"), 0);

  // A take-down request is for good.
  run("DELETE FROM gifs");
  const waiting = (await ann("gifs", "POST", png())).body.id;
  run("INSERT INTO ncii_hashes (hash, created_at) VALUES (?, 1)", hash);
  assert.equal((await admin(`admin/gifs/${waiting}/approve`, "POST", {})).body.code, "image_blocked");
  assert.equal((await ann("gifs", "POST", png())).body.code, "image_blocked");
  assert.equal((await ann("emoji", "POST", form({ name: "dot", image: png() }))).body.code, "image_blocked");
});

test("a file under a take-down request gets in through no door, and can't be approved or posted later", async () => {
  const { env, run, ann, bob, admin } = await forum();
  env.LEGACY_FORUM_CHAT = "on";
  const waiting = (await ann("gifs", "POST", png())).body.id;
  assert.equal((await ann("me/avatar", "POST", form({ avatar: png() }))).status, 200);
  const [{ hash }] = run("SELECT hash FROM gifs");
  run("INSERT INTO ncii_hashes (hash, created_at) VALUES (?, 1)", hash);

  assert.equal((await admin(`admin/avatars/${ANN}/approve`, "POST", {})).status, 409);
  assert.equal(run("SELECT avatar_status AS s FROM users WHERE id = ?", ANN)[0].s, "pending");
  const chat = (await bob("dm/threads", "POST", { userId: ANN })).body.id;
  for (const member of [bob, admin]) assert.equal((await member("me/avatar", "POST", form({ avatar: png() }))).status, 400);
  assert.equal((await bob(`dm/threads/${chat}/images`, "POST", form({ image: png() }))).status, 400);
  // Approved before the request came in.
  run("UPDATE gifs SET status = 'approved' WHERE id = ?", waiting);
  assert.equal((await bob("posts", "POST", { body: "look", gifIds: [waiting] })).body.code, "gif_unavailable");
  assert.equal((await admin(`admin/avatars/${ANN}/reject`, "POST", {})).status, 200, "saying no still works");
});

test("the library takes pictures only, and staff can turn one down", async () => {
  const { run, ann, admin, guest } = await forum();
  assert.equal((await guest("gifs", "POST", png())).status, 401);
  for (const bad of [new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"), png().slice(0, 40), form({ gif: "text" }), form({ other: png() })]) {
    assert.equal((await ann("gifs", "POST", bad)).status, 400);
  }
  assert.equal((await ann("gifs", "POST", new Uint8Array(10 * 1024 * 1024 + 1))).status, 413);
  const { id } = (await ann("gifs", "POST", png())).body;
  assert.equal((await admin(`admin/gifs/${id}/reject`, "POST", {})).status, 200);
  assert.equal((await admin(`admin/gifs/${id}/reject`, "POST", {})).status, 404);
  assert.deepEqual([count(run, "gifs"), count(run, "gif_chunks")], [0, 0]);
  assert.equal((await ann(`gifs/${id}`, "DELETE")).status, 405);
});

// ---- community emoji ---------------------------------------------------------------

test("a member's emoji waits for staff, and then everyone can use it", async () => {
  const { guest, ann, bob, admin } = await forum();
  const add = (asker, name, image = png()) => asker("emoji", "POST", form({ name, image }));
  const added = await add(ann, " :Dot: ");
  assert.deepEqual([added.status, added.body.name, added.body.status], [201, "dot", "pending"]);
  const { id } = added.body;
  const see = async (asker) => (await asker(`emoji/i/${id}`)).status;
  assert.deepEqual(await Promise.all([guest, bob, ann, admin].map(see)), [404, 404, 200, 200]);
  assert.deepEqual((await guest("emoji")).body.emoji, []);
  assert.deepEqual((await ann("emoji/mine")).body.emoji.map((row) => [row.name, row.status]), [["dot", "pending"]]);
  assert.equal((await add(bob, "dot")).body.code, "emoji_name_taken");
  assert.equal((await add(bob, "trans_flag")).body.code, "emoji_name_taken");

  assert.deepEqual((await admin("admin/emoji")).body.emoji.map((row) => [row.name, row.uploader]), [["dot", "Ann"]]);
  assert.equal((await admin(`admin/emoji/${id}/approve`, "POST", {})).status, 200);
  assert.deepEqual((await guest("emoji")).body.emoji, [{ name: "dot", url: added.body.url }]);
  assert.equal((await guest(`emoji/i/${id}`)).headers.get("Content-Type"), "image/png");

  assert.equal((await ann(`emoji/${id}`, "DELETE")).status, 404, "approved ones are the forum's");
  assert.equal((await admin(`emoji/${id}`, "DELETE")).status, 200);
  assert.equal((await guest(`emoji/i/${id}`)).status, 404);
  assert.equal((await add(admin, "dot")).body.status, "approved");
});

test("emoji names, sizes and the queue have limits", async () => {
  const { run, ann, bob, admin } = await forum();
  const add = async (asker, name, image = png()) => (await asker("emoji", "POST", form({ name, image }))).body;
  for (const name of ["a", "no spaces", "x".repeat(33), "ünder"]) assert.equal((await add(ann, name)).code, "emoji_name_invalid", name);
  assert.equal((await add(ann, "wide", png({ width: 257 }))).code, "emoji_too_wide");
  assert.equal((await add(ann, "text", new TextEncoder().encode("<svg/>"))).code, "emoji_type");
  assert.equal((await add(ann, "big", new Uint8Array(128 * 1024 + 1))).code, "emoji_too_large");
  for (let n = 0; n < 5; n++) assert.equal((await add(ann, `dot_${n}`)).status, "pending");
  assert.equal((await add(ann, "dot_5")).code, "emoji_pending_full");
  const [{ id }] = run("SELECT id FROM community_emoji WHERE name = 'dot_0'");
  assert.equal((await bob(`emoji/${id}`, "DELETE")).status, 404);
  assert.equal((await ann(`emoji/${id}`, "DELETE")).status, 200);
  assert.equal((await add(ann, "dot_5")).status, "pending");
  const [{ id: next }] = run("SELECT id FROM community_emoji WHERE name = 'dot_1'");
  assert.equal((await admin(`admin/emoji/${next}/reject`, "POST", {})).status, 200);
  assert.equal((await add(bob, "dot_1")).status, "pending", "the name is free again");

  run("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000) INSERT INTO community_emoji " +
    "(name, uploader_id, mime, data, hash, status, version, created_at) SELECT 'full_' || i, ?, 'image/png', x'00', 'h', 'approved', 'v', 1 FROM n", ANN);
  assert.equal((await add(admin, "one_more")).code, "emoji_list_full");
});

// ---- the forum's own ----------------------------------------------------------------

test("every shortcode has its picture, and every picture its shortcode", () => {
  const files = (folder) => readdirSync(new URL(folder, PICTURES)).filter((file) => file.endsWith(".svg")).map((file) => file.slice(0, -4)).sort();
  assert.deepEqual([...PRIDE_FLAGS].sort(), files("twemoji-flags/"));
  assert.deepEqual([...FACES, ...MORE_FLAGS].sort(), files("moremoji/"));
  assert.deepEqual([...FORUM_EMOJI].sort(), files("forum-emoji/"));
  assert.ok(existsSync(new URL("../public" + shortcodePicture("colon_three"), import.meta.url)));
  assert.equal(shortcodePicture("constructor"), null);
});

test("/emoji.css follows EMOJI_SET", async () => {
  const { env } = await forum();
  const asked = [];
  env.ASSETS = { fetch: async (request) => {
    asked.push(new URL(request.url).pathname);
    return new Response("@font-face {}");
  } };
  const css = async (set, method = "GET") => {
    env.EMOJI_SET = set;
    const reply = await worker.fetch(new Request("https://forum.test/emoji.css", { method }), env, { waitUntil() {} });
    return [reply.status, await reply.text()];
  };
  assert.deepEqual(await css("twemoji"), [200, "@font-face {}"]);
  assert.deepEqual(await css("nonsense"), [200, "@font-face {}"]);
  assert.deepEqual(asked, ["/fonts/twemoji/twemoji.css", "/fonts/twemoji/twemoji.css"]);
  assert.match((await css("system"))[1], /reader's own/);
  assert.equal((await css("system", "POST"))[0], 405);
});
