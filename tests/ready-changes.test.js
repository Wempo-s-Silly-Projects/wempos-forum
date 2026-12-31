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

// The change log behind the ready-made pages (migration 0300): whatever can
// take something away from a guest leaves a row, whichever code did it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ANN, BOB, forum } from "./helpers/forum.js";

const SAVES = "generation and log";

function watcher({ run }) {
  let last = run("SELECT COALESCE(MAX(id), 0) AS id FROM page_changes")[0].id;
  let gen = run("SELECT gen FROM guest_cache_gen")[0].gen;
  return () => {
    const rows = run("SELECT id, kind, ref, root, word, bumps FROM page_changes WHERE id > ? ORDER BY id", last);
    const now = run("SELECT gen FROM guest_cache_gen")[0].gen;
    assert.equal(rows.reduce((sum, row) => sum + row.bumps, 0), now - gen, SAVES);
    last = rows.at(-1)?.id ?? last;
    gen = now;
    return rows;
  };
}
const has = (rows, wanted) => assert.ok(rows.some((row) => Object.entries(wanted).every(([key, value]) => row[key] === value)), `${JSON.stringify(wanted)} in ${JSON.stringify(rows)}`);

test("every trigger that drops guest copies has a twin that logs why", async () => {
  const { run } = await forum();
  const triggers = new Map(run("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'").map(({ name, sql }) => [name, sql]));
  const when = (sql) => sql.slice(sql.indexOf("AFTER"), sql.search(/\bBEGIN\b/)).replace(/\s+/g, " ").trim();
  const bumping = [...triggers].filter(([, sql]) => /UPDATE\s+guest_cache_gen/.test(sql));
  assert.ok(bumping.length >= 24);
  for (const [name, sql] of bumping) {
    const twin = triggers.get(name.replace("guest_cache_gen_", "page_changes_"));
    assert.ok(twin, `${name} has no page_changes twin`);
    assert.equal(when(twin), when(sql), name);
  }
});

test("hiding, deleting, moving and unlisting name the post and its thread", async () => {
  const f = await forum();
  f.post(10, ANN);
  f.post(11, BOB, { parent: 10 });
  f.post(12, ANN, { parent: 11 });
  f.switchOn("unlist");
  const news = watcher(f);
  f.post(13, BOB, { parent: 10 });
  has(news(), { kind: "fresh", ref: 13, root: 10, word: "general" });
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 12");
  has(news(), { kind: "post", ref: 12, root: 10, bumps: 1 });
  assert.equal((await f.admin("admin/threads/10/unlist", "PUT", {})).status, 200);
  has(news(), { kind: "post", ref: 10 });
  assert.equal((await f.admin("admin/threads/10/unlist", "DELETE")).status, 200);
  has(news(), { kind: "post", ref: 10 });
  f.run("UPDATE posts SET board = 'suggestions' WHERE id = 10");
  const moved = news();
  has(moved, { kind: "post", ref: 10, word: "suggestions" });
  has(moved, { kind: "fresh", ref: 10, word: "general" });
  f.run("DELETE FROM posts WHERE id = 10");
  const gone = news();
  for (const ref of [10, 11, 12, 13]) has(gone, { kind: "post", ref });
});

test("bans, hidden profiles, names and pictures name the member", async () => {
  const f = await forum();
  const news = watcher(f);
  f.setting("setting.allow_users_to_hide_profile", "true");
  news();
  f.run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', 1, 1)", BOB);
  has(news(), { kind: "user", ref: BOB, word: "bob" });
  f.run("UPDATE users SET username = 'Robin', username_key = 'robin' WHERE id = ?", BOB);
  has(news(), { kind: "user", ref: BOB, word: "bob" });
  assert.equal((await f.ann("me/hide-profile", "PUT", { hidden: true })).status, 200);
  has(news(), { kind: "user", ref: ANN, word: "ann" });
  f.run("UPDATE users SET bio = 'new' WHERE id = ?", ANN);
  has(news(), { kind: "user", ref: ANN, bumps: 0 });
});

test("seeing members online takes no page away, a site setting takes them all", async () => {
  const f = await forum();
  const news = watcher(f);
  assert.equal((await f.ann("presence", "POST", { invisible: true })).status, 200);
  assert.deepEqual(news().map(({ kind }) => kind), ["presence"]);
  f.setting("setting.login_required", "true");
  has(news(), { kind: "all" });
  for (const key of ["maintenance_mode", "site_lock", "something_nobody_thought_of"]) {
    f.setting(key, "1");
    has(news(), { kind: "all", word: key });
  }
  f.setting("member_counts.at", "5");
  f.setting("translate_usage.3", "5");
  assert.deepEqual(news(), []);
});
