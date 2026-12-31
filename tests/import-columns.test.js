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

// Unknown means private: every old-forum backup in fixtures/import-columns is
// read again and again, each time with one column of one table gone, or full of
// NULL. No post that visitors couldn't read may come along because of it. The
// reader may refuse, ask the owner to look first, or leave more behind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { UNLISTED_ADDONS } from "../public/js/import-readers/addons.js";
import { readNodebb } from "../public/js/import-readers/nodebb.js";
import { copyBlock } from "./fixtures/import-discourse/helpers.js";
import { FORUMS } from "./fixtures/import-columns/forums.js";
import { mongoArchive } from "./fixtures/import-nodebb-backup/helpers.js";

const literal = (v) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${v.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`);

function mysql(tables) {
  return Object.entries(tables).map(([name, [columns, ...list]]) => {
    const names = columns.split(" ").map((c) => `\`${c}\``);
    return `CREATE TABLE \`${name}\` (\n${names.map((c) => `  ${c} text`).join(",\n")}\n);\nINSERT INTO \`${name}\` (${names.join(", ")}) VALUES\n${list.map((row) => `(${row.map(literal).join(", ")})`).join(",\n")};\n`;
  }).join("\n");
}

const postgres = (tables) => Object.entries(tables).map(([name, [columns, ...list]]) => copyBlock(name, columns.split(" "), list)).join("\n");

function without(tables, table, column) {
  const [columns, ...list] = tables[table];
  const names = columns.split(" ");
  const at = names.indexOf(column);
  return { ...tables, [table]: [names.filter((c) => c !== column).join(" "), ...list.map((row) => row.filter((_v, i) => i !== at))] };
}

function blanked(tables, table, column) {
  const [columns, ...list] = tables[table];
  const at = columns.split(" ").indexOf(column);
  return { ...tables, [table]: [columns, ...list.map((row) => row.map((v, i) => (i === at ? null : v)))] };
}

/** What came, or why nothing did. */
async function attempt(read, reopen) {
  const texts = [];
  let addons;
  try {
    for await (const { posts } of read(reopen, { oldSiteUrl: "https://old.example/", onAddons: (on) => { addons = on; } })) {
      texts.push(...posts.map((p) => JSON.stringify([p.body, p.images])));
    }
  } catch (error) {
    return { refused: error.message, marks: new Set() };
  }
  const looksFirst = addons === null || addons?.some(({ id }) => id === UNLISTED_ADDONS) === true;
  return { looksFirst, marks: new Set(texts.flatMap((text) => [...text.matchAll(/mk(f?\d+)mk/g)].map((m) => m[1]))) };
}

function readForum(forum, tables) {
  const text = forum.isPostgres ? postgres(tables) : mysql(tables);
  const part = forum.isPostgres ? Buffer.from(text) : text;
  return attempt(forum.read, async function* open() { yield part; });
}

for (const forum of FORUMS) {
  test(`${forum.name}: no column can go missing and open a private post`, async () => {
    const whole = await readForum(forum, forum.tables);
    assert.equal(whole.refused, undefined);
    assert.deepEqual([...whole.marks].sort(), forum.open.map(String).sort(), "the whole backup");
    const leaks = [];
    const odd = [];
    for (const [table, [columns]] of Object.entries(forum.tables)) {
      for (const column of columns.split(" ")) {
        for (const [how, change] of [["gone", without], ["NULL", blanked]]) {
          const name = `${table}.${column}`;
          const r = await readForum(forum, change(forum.tables, table, column));
          if (r.refused !== undefined && !/^(?:This|The) .*backup/.test(r.refused)) odd.push(`${name} ${how}: ${r.refused}`);
          // The owner is shown a sample before anything is sent.
          if (r.looksFirst && !whole.looksFirst) continue;
          const extra = [...r.marks].filter((mark) => !whole.marks.has(mark));
          if (extra.length > 0 && !(how === "NULL" && forum.nullIsAnAnswer?.[name])) leaks.push(`${name} ${how}: ${extra.join(" ")}`);
        }
      }
    }
    assert.deepEqual(leaks, []);
    assert.deepEqual(odd, [], "a refusal says so in plain words");
  });
}

// ------------------------------------------------------------------ NodeBB

const RIGHTS = ["find", "read", "topics:read"];
const TIME = Date.UTC(2020, 0, 1);
const NODEBB = {
  "category:1": { cid: 1, name: "Talk", parentCid: 0, disabled: 0, link: "" }, "category:2": { cid: 2, name: "Off", parentCid: 0, disabled: 1, link: "" }, "category:3": { cid: 3, name: "Under off", parentCid: 2, disabled: 0, link: "" },
  "category:4": { cid: 4, name: "Staff", parentCid: 0, disabled: 0, link: "" },
  "topic:10": { tid: 10, cid: 1, title: "Hi", mainPid: 100, timestamp: TIME, deleted: 0, uid: 1 }, "topic:20": { tid: 20, cid: 1, title: "Bin", mainPid: 200, timestamp: TIME, deleted: 1, deleterUid: 5, uid: 1 },
  "topic:21": { tid: 21, cid: 1, title: "Later", mainPid: 201, timestamp: Date.UTC(2999, 0, 1), deleted: 0, uid: 1 }, "post:201": { pid: 201, tid: 21, uid: 1, content: "mk201mk", timestamp: TIME, deleted: 0 },
  "topic:32": { tid: 32, cid: 2, title: "In", mainPid: 302, timestamp: TIME, deleted: 0, uid: 1 }, "topic:33": { tid: 33, cid: 3, title: "In", mainPid: 303, timestamp: TIME, deleted: 0, uid: 1 }, "topic:34": { tid: 34, cid: 4, title: "In", mainPid: 304, timestamp: TIME, deleted: 0, uid: 1 },
  "post:100": { pid: 100, tid: 10, uid: 1, content: "mk100mk", timestamp: TIME, deleted: 0 }, "post:101": { pid: 101, tid: 10, uid: 1, content: "mk101mk", timestamp: TIME, deleted: 0 }, "post:110": { pid: 110, tid: 10, uid: 1, content: "mk110mk", timestamp: TIME, deleted: 1, deleterUid: 5 },
  "post:200": { pid: 200, tid: 20, uid: 1, content: "mk200mk", timestamp: TIME, deleted: 0 }, "post:302": { pid: 302, tid: 32, uid: 1, content: "mk302mk", timestamp: TIME, deleted: 0 }, "post:303": { pid: 303, tid: 33, uid: 1, content: "mk303mk", timestamp: TIME, deleted: 0 },
  "post:304": { pid: 304, tid: 34, uid: 1, content: "mk304mk", timestamp: TIME, deleted: 0 },
  "user:1": { uid: 1, username: "ann", joindate: TIME },
};

test("NodeBB: no field can go missing and open a private post", async () => {
  const zset = Object.fromEntries([1, 2, 3, 4].flatMap((cid) => RIGHTS.map((right) => [`group:cid:${cid}:privileges:groups:${right}:members`, cid === 4 ? ["registered-users"] : ["guests", "registered-users"]])));
  const read = (hash) => attempt(readNodebb, async function* open() { yield mongoArchive({ nodebb: { hash, zset: { ...zset, "plugins:active": ["nodebb-plugin-markdown"] } } }); });
  const whole = await read(NODEBB);
  assert.equal(whole.refused, undefined);
  assert.deepEqual([...whole.marks].sort(), ["100", "101"]);
  const leaks = [];
  const changes = [["gone", (fields, name) => Object.fromEntries(Object.entries(fields).filter(([key]) => key !== name))], ["NULL", (fields, name) => (name in fields ? { ...fields, [name]: null } : fields)]];
  for (const kind of ["category", "topic", "post", "user"]) {
    const names = new Set(Object.entries(NODEBB).filter(([key]) => key.startsWith(`${kind}:`)).flatMap(([, fields]) => Object.keys(fields)));
    for (const name of names) {
      for (const [how, change] of changes) {
        const r = await read(Object.fromEntries(Object.entries(NODEBB).map(([key, fields]) => [key, key.startsWith(`${kind}:`) ? change(fields, name) : fields])));
        const extra = [...r.marks].filter((mark) => !whole.marks.has(mark));
        if (extra.length > 0) leaks.push(`${kind}.${name} ${how}: ${extra.join(" ")}`);
      }
    }
  }
  assert.deepEqual(leaks, []);
});
