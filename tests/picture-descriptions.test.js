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

// Descriptions of pictures, over HTTP: stored with the post, shown wherever the
// picture is, hidden wherever it's hidden, and changed only by who may.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanDescription, MAX_DESCRIPTION_CHARS } from "../api/picture-descriptions.js";
import { ANN, NOW, forum } from "./helpers/forum.js";
import { png } from "./helpers/png.js";

const NO_ID = "00000000-0000-4000-8000-000000000000";
const form = (body, pictures, fields = {}) => {
  const data = new FormData();
  data.append("body", body);
  for (const [name, value] of Object.entries(fields)) data.append(name, typeof value === "string" ? value : JSON.stringify(value));
  for (const bytes of pictures) data.append("images", new File([bytes], "p.png", { type: "image/png" }));
  return data;
};
const PICTURES = [2, 3, 4].map((width) => png({ width, height: 2 }));
const approveAll = ({ run }) => { run("UPDATE attachments SET status = 'approved'"); run("UPDATE attachment_chunks SET kind = 'approved'"); };
const totals = ({ run }) => ({ ...run("SELECT pictures, described, drafts_kept, drafts_changed FROM picture_description_totals")[0] });

/** Ann's post with these descriptions, its pictures approved: { f, postId, ids }. */
async function described(descriptions, { drafts, pictures = PICTURES.slice(0, descriptions.length) } = {}) {
  const f = await forum();
  const made = await f.ann("posts", "POST", form("look", pictures, { descriptions, ...(drafts && { descriptionDrafts: drafts }) }));
  assert.equal(made.status, 201, JSON.stringify(made.body));
  approveAll(f);
  const { attachments } = (await f.guest(`posts/${made.body.id}`)).body;
  return { f, postId: made.body.id, attachments };
}
const change = (who, id, description, extra = {}) => who(`attachments/${id}/description`, "PUT", { description, ...extra });

test("a description is one line of plain text, up to a limit", () => {
  assert.equal(cleanDescription("  a cat\n\non a\u202e keyboard\u0000 "), "a cat on a keyboard");
  assert.equal(cleanDescription(null), "");
  assert.equal(cleanDescription(" \n "), "");
  assert.throws(() => cleanDescription(5), /has to be text/);
  assert.throws(() => cleanDescription("x".repeat(MAX_DESCRIPTION_CHARS + 1)), /up to 1000 characters/);
});

test("each picture keeps its own description, and a missing one says so", async () => {
  const { attachments } = await described(["a red square", null, "a <b>blue</b> square"]);
  const byWidth = new Map(attachments.map((one) => [one.width, one]));
  assert.equal(byWidth.get(2).description, "a red square");
  assert.equal(byWidth.get(3).description, null);
  assert.equal(byWidth.get(4).description, "a <b>blue</b> square");
  assert.ok(attachments.every(({ canDescribe }) => canDescribe === undefined), "a guest is never offered to change one");
});

test("GIFs from the gallery can be described too, also without a form", async () => {
  const f = await forum();
  const id = "11111111-1111-4111-8111-111111111111";
  f.run("INSERT INTO gifs (id, uploader_id, created_at, status, mime, hash, version) VALUES (?, ?, 1, 'approved', 'image/gif', 'h', 'v1')", id, ANN);
  f.run("INSERT INTO gif_chunks (gif_id, seq, data) VALUES (?, 0, X'00')", id);
  const made = await f.ann("posts", "POST", { body: "hi", gifIds: [id], descriptions: ["a dancing banana"] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal((await f.guest(`posts/${made.body.id}`)).body.attachments[0].description, "a dancing banana");
});

test("a draft nobody touched stays marked as a draft, and only totals are counted", async () => {
  const { f, attachments } = await described(["kept as it was", "made better", "looked right"], { drafts: ["kept", "changed", "agreed"], pictures: PICTURES });
  const drafts = new Map(attachments.map((one) => [one.description, one.descriptionIsDraft]));
  assert.deepEqual([drafts.get("kept as it was"), drafts.get("made better"), drafts.get("looked right")], [true, false, false]);
  assert.deepEqual(totals(f), { pictures: 3, described: 3, drafts_kept: 2, drafts_changed: 1 });
});

test("wrong lists are refused and leave no post behind", async () => {
  const f = await forum();
  for (const descriptions of [["a", "b"], "{\"a\":1}", "nope", [5], ["x".repeat(1001)]]) {
    assert.equal((await f.ann("posts", "POST", form("x", PICTURES.slice(0, 1), { descriptions }))).status, 400, JSON.stringify(descriptions).slice(0, 40));
  }
  assert.equal(f.run("SELECT COUNT(*) AS n FROM posts")[0].n, 0);
  assert.equal(totals(f).pictures, 0);
});

test("the same try with another description isn't the same post", async () => {
  const f = await forum();
  const key = { "Idempotency-Key": "picture-words-0001" };
  const send = (descriptions) => f.ann("posts", "POST", form("x", PICTURES.slice(0, 1), { descriptions }), key);
  assert.equal((await send(["one"])).status, 201);
  assert.equal((await send(["one"])).status, 200);
  assert.equal((await send(["two"])).status, 409);
});

test("watched words and the word filter read descriptions like any other words", async () => {
  const f = await forum();
  f.switchOn("watched-words");
  const watch = (action, word) => f.owner("admin/watched-words", "PUT", { action, word });
  assert.equal((await watch("block", "bananaphone")).status, 200);
  assert.equal((await watch("flag", "pineapple")).status, 200);
  assert.equal((await f.ann("posts", "POST", form("x", PICTURES.slice(0, 1), { descriptions: ["a bananaphone"] }))).status, 422);
  assert.equal((await f.ann("posts", "POST", form("x", PICTURES.slice(0, 1), { descriptions: ["a pineapple"] }))).status, 201);
  assert.match(f.run("SELECT reason FROM automod_actions")[0].reason, /pineapple/);
});

test("the writer changes it, a stranger can't, and guests see the new one at once", async () => {
  const { f, postId, attachments: [{ id }] } = await described(["a cat"]);
  assert.equal((await change(f.guest, id, "x")).status, 401);
  assert.equal((await change(f.bob, id, "x")).status, 403);
  const saved = await change(f.ann, id, "a cat\nwearing a hat");
  assert.deepEqual([saved.status, saved.body], [200, { id, description: "a cat wearing a hat", descriptionIsDraft: false }]);
  assert.equal((await f.guest(`posts/${postId}`)).body.attachments[0].description, "a cat wearing a hat");
  assert.equal((await change(f.ann, id, "")).body.description, null);
  assert.equal((await change(f.ann, NO_ID, "x")).status, 404);
  assert.equal((await f.ann(`attachments/${id}/description`, "GET")).status, 405);
});

test("staff fill in a missing one or a draft, but never change what a person wrote", async () => {
  const { f, postId, attachments: [{ id }] } = await described(["a cat"]);
  assert.equal((await change(f.admin, id, "a dog")).status, 403);
  f.run("UPDATE attachments SET description = NULL");
  assert.equal((await change(f.ann, id, "x", { isDraft: true })).status, 409, "only staff add drafts");
  const draft = await change(f.admin, id, "maybe a cat", { isDraft: true });
  assert.deepEqual([draft.status, draft.body.descriptionIsDraft], [200, true]);
  assert.equal((await change(f.admin, id, "another guess", { isDraft: true })).status, 409);
  assert.equal((await f.admin(`posts/${postId}`)).body.attachments[0].canDescribe, true);
  assert.equal((await change(f.admin, id, "a cat, checked")).body.descriptionIsDraft, false);
  assert.equal((await f.admin(`posts/${postId}`)).body.attachments[0].canDescribe, undefined);
});

test("an old post keeps what a person wrote, and still takes a missing one", async () => {
  const { f, attachments: [{ id }] } = await described(["a cat"]);
  f.setting("setting.post_edit_time_limit", 10);
  f.run("UPDATE posts SET created_at = ?", NOW - 86400);
  assert.equal((await change(f.ann, id, "a dog")).status, 403);
  f.run("UPDATE attachments SET description = NULL");
  assert.equal((await change(f.ann, id, "a dog")).status, 200);
});

test("a hidden post, a waiting picture and a removed one give nothing away and take nothing", async () => {
  const { f, postId, attachments: [{ id }] } = await described(["a secret cat"]);
  f.run("UPDATE attachments SET status = 'pending'");
  f.run("UPDATE attachment_chunks SET kind = 'pending'");
  assert.doesNotMatch(JSON.stringify((await f.guest(`posts/${postId}`)).body), /secret/);
  assert.equal((await change(f.bob, id, "x")).status, 404);
  assert.equal((await change(f.ann, id, "a cat")).status, 200, "its sender may");
  approveAll(f);
  f.run("UPDATE posts SET visibility = 'hidden'");
  assert.equal((await change(f.admin, id, "x")).status, 403, "ann wrote that one");
  f.run("UPDATE attachments SET description = NULL");
  assert.equal((await change(f.bob, id, "x")).status, 404);
  for (const [who, status] of [[f.ann, 404], [f.admin, 409]]) assert.equal((await change(who, id, "x")).status, status);
  f.run("UPDATE posts SET visibility = 'public'");
  f.run("INSERT INTO ncii_hashes (hash, created_at) SELECT hash, 1 FROM attachments");
  assert.equal((await change(f.ann, id, "x")).status, 404);
});

test("a banned member can't change one, and a block hides it", async () => {
  const { f, attachments: [{ id }] } = await described(["a cat"]);
  assert.equal((await change(f.blocked, id, "x")).status, 404);
  f.run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', 1, ?)", ANN, NOW);
  assert.equal((await change(f.ann, id, "x")).status, 403);
});

test("staff read it with a report and in the picture queue, and it goes with your data", async () => {
  const { f, postId } = await described(["a cat"]);
  assert.equal((await f.bob(`posts/${postId}/reports`, "POST", { reason: "hm" })).status, 201);
  assert.deepEqual((await f.admin("admin/reports")).body.reports[0].post.pictureDescriptions, ["a cat"]);
  const queue = async () => (await f.admin("admin/attachments")).body;
  assert.deepEqual((await queue()).descriptions, { pictures: 1, described: 1, draftsKept: 0, draftsChanged: 0 });
  f.run("UPDATE attachments SET status = 'pending'");
  f.run("UPDATE attachment_chunks SET kind = 'pending'");
  assert.equal((await queue()).attachments[0].description, "a cat");
  assert.equal((await f.ann("me/export")).body.uploads[0].description, "a cat");
  assert.equal((await f.ann(`posts/${postId}`, "DELETE")).status, 200);
  assert.equal(f.run("SELECT COUNT(*) AS n FROM attachments")[0].n, 0);
});
