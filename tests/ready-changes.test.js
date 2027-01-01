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

// The change log behind the ready-made pages (migration 0310): whatever can
// take something away from a guest leaves a row, whichever code did it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MODULES } from "../api/core/modules.js";
import { wordsOf } from "../scripts/sql-words.js";
import { ANN, BOB, forum } from "./helpers/forum.js";
import { readyForum } from "./helpers/ready.js";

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
  // Copying an old forum saves its permit with every step, for hours on end.
  f.setting("import.crawl", "{}");
  f.setting("import.crawl", '{"used":5}');
  f.run("DELETE FROM site_settings WHERE key = 'import.crawl'");
  assert.deepEqual(news(), []);
});

// Tables a guest's page reads that may change without a row in the log, and why.
const NOT_WATCHED = Object.freeze({
  attachment_chunks: "a picture's bytes never change under the same id; attachments is watched",
  gif_chunks: "the same, with gifs",
  image_dimensions: "a width and a height",
  automatic_maintenance_state: "every look asks again whether the forum is open (source.js)",
  blocks: "between two members; a guest has none",
  guest_cache_gen: "the log follows it",
  import_jobs: "says how to find an imported tag, shows nothing of its own",
  import_posts: "the same",
  import_topics: "the same",
  packed_forums: "opening one or taking it out writes an \"all\" row itself (packed/upload.js)",
  presence: "who's online is left out of the file (build.js)",
  reactions: "counts are left out of the file (feedback-counts.js)",
  thread_reply_tally: "a count that follows posts",
  thread_reply_totals: "the same",
});

test("everything a guest's page reads is in the log, or on the list above", async () => {
  const f = await readyForum();
  for (const { id } of MODULES) f.switchOn(id);
  const id = "0123456789abcdef0123456789abcdef";
  f.run("INSERT INTO forum_tags (id, slug, label, created_by, created_at) VALUES (1, 'tools', 'tools', 1, 1)");
  f.post(10, ANN, { body: `hi @Bob :cat: ![a](/api/attachments/${id})` });
  f.post(11, BOB, { parent: 10 });
  f.post(12, ANN, { parent: 11 });
  f.run("INSERT INTO thread_tags (post_id, tag_id) VALUES (10, 1)");
  const read = new Set();
  const database = f.env.FORUM_DB;
  const prepare = database.prepare.bind(database);
  database.prepare = (sql) => {
    for (const word of wordsOf(sql)) read.add(word);
    return prepare(sql);
  };
  for (const address of ["/", "/c/general", "/posts/10", "/users/Ann", "/tags", "/tag/tools", "/rules", "/about", "/feed.xml", "/c/general/feed.xml", "/sitemap.xml"]) assert.ok(await f.make.page(address), address);
  await f.make.picture(`/api/attachments/${id}?v=1`);
  await f.make.picture(`/api/avatars/${ANN}?v=1`);
  const names = (sql) => prepare(sql).runSync().results.map(({ name }) => name.toLowerCase());
  const watched = new Set(names("SELECT DISTINCT tbl_name AS name FROM sqlite_master WHERE type = 'trigger' AND sql LIKE '%INTO page_changes%'"));
  const unwatched = names("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").filter((name) => read.has(name) && !watched.has(name));
  assert.deepEqual(unwatched.filter((name) => !Object.hasOwn(NOT_WATCHED, name)), [], "give these a trigger like the ones in 0310_page_changes.sql, or a reason above");
  assert.ok(["posts", "users", "bans", "site_settings"].every((name) => watched.has(name) && read.has(name)));
});
