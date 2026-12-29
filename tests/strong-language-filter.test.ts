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

// Dec 2026: the "Hide strong language" reader setting is gone and its whole
// bad-words-next list (nine languages) sits in the server word filter for
// everyone. Built-in entries mask with "#" like the owner's own entries, match
// whole words only (the old blur's rule), stay out of the desk editor, and
// skip the username substring check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyWordFilter } from "../api/filter.ts";
import { BUILTIN_FILTER_WORDS, deskFilterWords, filterWords } from "../api/filterstore.ts";
import { asEnv, makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";

const mask = (text: string, env: Readonly<Record<string, unknown>> = {}) => applyWordFilter(text, filterWords(asEnv(env)));

test("every language's list is in, and every built-in pattern stays under the filter's complexity guards", () => {
  const entries = BUILTIN_FILTER_WORDS.split("\n");
  assert.ok(entries.length > 800, String(entries.length));
  for (const entry of entries.filter((item) => item.startsWith("/"))) {
    assert.match(entry, /^\/.+\/u$/, entry);
    assert.doesNotThrow(() => new RegExp(entry.slice(1, -2), "giu"), entry);
    // The filter refuses a pattern with more than six unbounded quantifiers.
    assert.ok((entry.match(/[+*]|\{[0-9]+,\}/g) || []).length <= 6, entry);
  }
});

test("strong language is masked for everyone, across languages, with no secret or desk list", () => {
  assert.equal(mask("well fuck this"), "well #### this");
  assert.equal(mask("What a motherfucker!"), "What a ############!");
  assert.equal(mask("sh1t happens"), "#### happens");
  assert.equal(mask("das ist scheiße"), "das ist #######");
  assert.equal(mask("какой пиздец"), "какой ######");
  assert.equal(mask("傻瓜你好"), "##你好");
});

test("whole words only: innocent carriers stay untouched", () => {
  for (const text of ["a classic assessment of grass", "Barsch und Hering", "Scunthorpe", "конфета", "This is fine."]) {
    assert.equal(mask(text), text);
  }
});

test("the owner's list still applies alongside, and the desk only ever sees the owner's list", () => {
  const env = { FILTERED_WORDS: "badword" };
  assert.equal(mask("badword and fuck", env), "####### and ####");
  assert.equal(deskFilterWords(asEnv(env)), "badword");
  assert.equal(deskFilterWords(asEnv()), "");
});

test("a post body is stored masked; the desk editor never lists the built-in words", async () => {
  const env = makeEnv();
  const db = env.__sqlite;
  const member = await seedUser(db, { username: "plainmember" });
  const res = await call(env, "/api/posts", { method: "POST", body: { body: "this is fucking great", board: "general" }, session: forgeSession(db, member) });
  assert.equal(res.status, 201);
  const stored = db.prepare("SELECT body FROM posts ORDER BY id DESC LIMIT 1").get()?.body;
  assert.equal(stored, "this is ####### great");

  const boss = await seedUser(db, { username: "deskboss", role: "admin" });
  const desk = await (await call(env, "/api/admin/filter", { session: forgeSession(db, boss) })).json<{ words?: unknown; totalEntries?: unknown }>();
  assert.equal(desk.words, "");
  assert.equal(desk.totalEntries, 0);
});
