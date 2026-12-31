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

// Pictures only move once the flash check said they may (api/flash-checks.js):
// post pictures, the gallery, emoji and avatars, asked from the real Worker.
import assert from "node:assert/strict";
import { test } from "node:test";
import { RULE_VERSION } from "../public/js/shared/flash-rule.js";
import { stillOf } from "../public/js/shared/moving-picture.js";
import worker from "../worker.js";
import { makeGif } from "./helpers/gif.js";
import { forgeSession, makeEnv, movingPng, ORIGIN, png, seedUser, sha } from "./helpers/media.js";

const LIST = "/api/admin/flash-checks";
const COLOURS = [[0, 0, 0], [255, 255, 255], [120, 120, 120]];
const gif = (second = 1) => new Uint8Array(makeGif({ width: 8, height: 8, colours: COLOURS, frames: [{ pixels: 0 }, { pixels: second }] }));
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NUMBERS = { general: 5, red: 0, area: 64, share: 1, rule: RULE_VERSION };

async function forum() {
  const env = makeEnv();
  const sql = (text, ...values) => env.__sqlite.prepare(text).run(...values);
  const member = (username, role) => {
    const id = seedUser(env.__sqlite, { username, role });
    return { id, session: forgeSession(env.__sqlite, id) };
  };
  const [poster, reader, boss] = [member("poster"), member("reader"), member("boss", "admin")];
  const { lastInsertRowid: post } = sql("INSERT INTO posts (author_id, body, board, visibility, created_at) VALUES (?, 'look', 'general', 'public', 1)", poster.id);
  const ask = async (path, who = null, body = null) => worker.fetch(new Request(ORIGIN + path, {
    method: body ? "POST" : "GET",
    headers: { Origin: ORIGIN, ...(body ? { "Content-Type": "application/json" } : {}), ...(who ? { Cookie: who.session.cookie, "X-CSRF-Token": who.session.csrf } : {}) },
    body: body && JSON.stringify(body),
  }), env, { waitUntil() {} });
  const bytesOf = async (path, who) => {
    const answer = await ask(path, who);
    assert.equal(answer.status, 200, path);
    return { bytes: new Uint8Array(await answer.arrayBuffer()), headers: answer.headers };
  };
  return {
    env, sql, ask, bytesOf, poster, reader, boss, post,
    attach(n, bytes, { mime = "image/gif", status = "approved", hash = sha(bytes) } = {}) {
      sql("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, source_kind, hash) VALUES (?, ?, ?, 1, ?, 'v1', ?, 'upload', ?)", uuid(n), post, poster.id, mime, status, hash);
      sql("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, ?, 0, ?)", uuid(n), status, bytes);
      return { path: `/api/attachments/${uuid(n)}`, name: `attachment:${uuid(n)}` };
    },
    check: (picture, verdict, who = boss, more = {}) => ask(LIST, who, { picture, verdict, ...NUMBERS, ...more }),
    list: async () => (await ask(LIST, boss)).json(),
    onPost: async (who = null) => (await (await ask(`/api/posts/${post}`, who)).json()).attachments,
  };
}

test("a GIF on a post stands still for everybody until it's checked, then moves", async () => {
  const { ask, bytesOf, attach, check, onPost, poster, boss } = await forum();
  const moving = gif();
  const { path, name } = attach(1, moving);
  for (const who of [null, poster, boss]) {
    const { bytes, headers } = await bytesOf(path, who);
    assert.deepEqual(bytes, stillOf(moving));
    assert.doesNotMatch(headers.get("cache-control"), /immutable/);
  }
  assert.deepEqual((await onPost()).map(({ version, flash }) => [version, flash]), [["v1-still", "unchecked"]]);
  assert.equal((await check(name, "clear")).status, 200);
  const { bytes, headers } = await bytesOf(path);
  assert.deepEqual(bytes, moving);
  assert.match(headers.get("cache-control"), /immutable/);
  assert.deepEqual((await onPost()).map(({ version, flash }) => [version, flash]), [["v1", null]]);
  assert.equal((await ask(`${path}?raw=1`)).status, 404, "a guest has no use for the raw one");
});

test("a held one stays still, and nobody can talk it free again", async () => {
  const { bytesOf, attach, check, onPost } = await forum();
  const moving = gif();
  const { path, name } = attach(1, moving);
  await check(name, "held");
  await check(name, "clear");
  for (const query of ["", "?v=v1", "?small=1", "?v=v1-held&small=1"]) assert.deepEqual((await bytesOf(path + query)).bytes, stillOf(moving), query);
  assert.deepEqual((await onPost()).map(({ version, flash }) => [version, flash]), [["v1-held", "held"]]);
});

test("a small one moves only for a page that asks", async () => {
  const { bytesOf, attach, check, onPost } = await forum();
  const moving = gif();
  const { path, name } = attach(1, moving);
  await check(name, "small");
  assert.deepEqual((await bytesOf(path)).bytes, stillOf(moving));
  assert.deepEqual((await bytesOf(`${path}?small=1`)).bytes, moving);
  assert.deepEqual((await onPost()).map(({ flash, flashArea }) => [flash, flashArea]), [["small", 64]]);
});

test("old uploads without a hash never share an answer", async () => {
  const { bytesOf, attach, check } = await forum();
  const [first, second] = [attach(1, gif(1), { hash: "" }), attach(2, gif(2), { hash: "" })];
  await check(first.name, "clear");
  assert.deepEqual((await bytesOf(first.path)).bytes, gif(1));
  assert.deepEqual((await bytesOf(second.path)).bytes, stillOf(gif(2)));
});

test("a normal picture is what it was, checked or not", async () => {
  const { bytesOf, attach, onPost } = await forum();
  const { path } = attach(1, png(3), { mime: "image/png" });
  const { bytes, headers } = await bytesOf(path);
  assert.deepEqual(bytes, png(3));
  assert.match(headers.get("cache-control"), /immutable/);
  assert.equal((await onPost())[0].flash, null);
});

test("the raw bytes are a download, for the uploader and staff", async () => {
  const { ask, bytesOf, attach, poster, reader, boss } = await forum();
  for (const [n, status] of [[1, "approved"], [2, "pending"]]) {
    const { path } = attach(n, gif(n), { status });
    for (const who of [poster, boss]) {
      const { bytes, headers } = await bytesOf(`${path}?raw=1`, who);
      assert.deepEqual(bytes, gif(n));
      assert.equal(headers.get("content-type"), "application/octet-stream");
      assert.match(headers.get("content-disposition"), /^attachment/);
      assert.match(headers.get("cache-control"), /no-store/);
    }
    assert.equal((await ask(`${path}?raw=1`, reader)).status, 404);
  }
});

test("the gallery, emoji and avatars follow the same answer, and small isn't enough there", async () => {
  const { sql, ask, bytesOf, check, poster, boss } = await forum();
  const moving = gif();
  sql("INSERT INTO gifs (id, hash, uploader_id, mime, status, version, created_at) VALUES (?, ?, ?, 'image/gif', 'approved', 'g1', 1)", uuid(5), sha(moving), poster.id);
  sql("INSERT INTO gif_chunks (gif_id, seq, data) VALUES (?, 0, ?)", uuid(5), moving);
  sql("INSERT INTO community_emoji (id, name, uploader_id, mime, data, hash, status, version, created_at) VALUES (7, 'blob', ?, 'image/gif', ?, ?, 'approved', 'e1', 1)", poster.id, gif(2), sha(gif(2)));
  sql("UPDATE users SET avatar_mime = 'image/png', avatar_data = ?, avatar_version = 'a1', avatar_status = 'approved', avatar_updated_at = 1 WHERE id = ?", movingPng(), poster.id);
  const places = [[`/api/gifs/${uuid(5)}`, `gif:${uuid(5)}`, moving], ["/api/emoji/i/7", "emoji:7", gif(2)], [`/api/avatars/${poster.id}`, `avatar:${poster.id}:a1`, movingPng()]];
  const read = async (path) => (await (await ask(path)).json());
  assert.deepEqual((await read("/api/gifs")).gifs.map(({ url, flash }) => [url, flash]), [[`/api/gifs/${uuid(5)}?v=g1-still`, "unchecked"]]);
  assert.deepEqual((await read("/api/emoji")).emoji, [{ name: "blob", url: "/api/emoji/i/7?v=e1-still", flash: "unchecked" }]);
  for (const [path, name, whole] of places) {
    assert.notDeepEqual(stillOf(whole), whole);
    assert.deepEqual((await bytesOf(path)).bytes, stillOf(whole), path);
    assert.deepEqual((await bytesOf(`${path}?raw=1`, boss)).bytes, whole, path);
    assert.equal((await ask(`${path}?raw=1`)).status, 404, path);
    assert.equal((await check(name, "small")).status, 200);
    assert.deepEqual((await bytesOf(`${path}?small=1`)).bytes, stillOf(whole), path);
  }
  sql("UPDATE flash_checks SET verdict = 'clear'");
  for (const [path, , whole] of places) {
    assert.deepEqual((await bytesOf(path)).bytes, whole, path);
    assert.deepEqual((await bytesOf(`${path}?still=1`)).bytes, stillOf(whole), path);
  }
});

test("only staff say what was measured, and only about a picture that is there", async () => {
  const { attach, check, reader, boss, ask } = await forum();
  const { name } = attach(1, gif());
  assert.equal((await check(name, "clear", reader)).status, 403);
  assert.equal((await ask(LIST, reader)).status, 403);
  assert.equal((await check(`attachment:${uuid(9)}`, "clear")).status, 404);
  assert.equal((await check("' OR 1=1", "clear")).status, 404);
  for (const wrong of [{ rule: RULE_VERSION - 1 }, { verdict: "fine" }, { share: 2 }, { area: -1 }, { general: "5" }]) {
    assert.equal((await check(name, "clear", boss, wrong)).status, 400, JSON.stringify(wrong));
  }
});

test("the list has the approved ones nobody checked, and leaves waiting and reported ones alone", async () => {
  const { sql, attach, check, list, ask, post, reader, boss } = await forum();
  const [first, copy] = [attach(1, gif()), attach(2, gif())];
  attach(3, gif(2), { status: "pending" });
  assert.deepEqual(await list(), { ready: true, left: 1, pictures: [{ picture: first.name, url: first.path }], held: [], week: { held: 0, wrong: 0 } });
  sql("INSERT INTO reports (post_id, reporter_id, reason, status, created_at) VALUES (?, ?, 'hm', 'open', 1)", post, reader.id);
  assert.equal((await list()).left, 0);
  sql("DELETE FROM reports");
  await check(copy.name, "held");
  const { left, held, week } = await list();
  assert.equal(left, 0);
  assert.deepEqual(held.map(({ checkedAt, ...row }) => [typeof checkedAt, row]), [["string", { picture: first.name, url: first.path, general: 5, red: 0, area: 64, share: 1, wrong: false }]]);
  assert.deepEqual(week, { held: 1, wrong: 0 });
  assert.equal((await ask(`${LIST}/wrong`, boss, { picture: first.name })).status, 200);
  const after = await list();
  assert.deepEqual([after.held[0].wrong, after.week], [true, { held: 1, wrong: 1 }]);
});

test("without the table everything moves like before", async () => {
  const { sql, bytesOf, attach, onPost, list, check } = await forum();
  sql("DROP TABLE flash_checks");
  const { path, name } = attach(1, gif());
  assert.deepEqual((await bytesOf(path)).bytes, gif());
  assert.deepEqual((await onPost()).map(({ version, flash }) => [version, flash]), [["v1", null]]);
  assert.equal((await list()).ready, false);
  assert.equal((await check(name, "clear")).status, 503);
});
