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

// "About me" fields (Discourse-parity D7, module user-fields): off by default;
// the owner alone defines fields (capped inside the insert); members answer
// their own; public answers show on the profile behind the summary's gates;
// private answers never reach anyone else, staff included (the Discourse
// CVE-2026-26265 leak); a locked field can't change once filled; answers ride
// the member's export and go away with the field.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { MAX_USER_FIELDS, USER_FIELDS_MODULE, parseLabel, parseOptions, parseValue } from "../api/user-fields.ts";
import type { UserField } from "../api/user-fields.ts";
import { buildExport } from "../api/export.ts";
import { answerText, createAboutMe, readAnswers, readFields } from "#client/user-fields.js";
import { readDeskFields, splitOptions } from "#client/desk/user-fields.js";

interface Person { id: number; name: string; session: ForgedSession }
let counter = 0;
async function person(env: TestEnv, role = "member"): Promise<Person> {
  counter += 1;
  const name = "uf" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username: name, role });
  return { id, name, session: forgeSession(env.__sqlite, id) };
}
const ADMIN = "/api/admin/user-fields";
const put = (env: TestEnv, who: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: who.session, body: { key, value } });
const create = (env: TestEnv, who: Person, body: Record<string, unknown>) => call(env, ADMIN, { method: "POST", session: who.session, body });
const answer = (env: TestEnv, who: Person, values: Record<string, unknown>) => call(env, "/api/me/user-fields", { method: "PUT", session: who.session, body: { values } });
const profile = async (env: TestEnv, target: Person, viewer?: Person): Promise<{ available: boolean; fields: { label: string; value: string }[] }> => {
  const res = await call(env, "/api/user-fields/u/" + target.name, viewer ? { session: viewer.session } : {});
  assert.equal(res.status, 200);
  return (await res.json()) as { available: boolean; fields: { label: string; value: string }[] };
};
const idOf = async (res: Response): Promise<number> => {
  assert.equal(res.status, 201);
  return Number(((await res.json()) as { id: unknown }).id);
};

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const admin = await person(env, "moderator");
  const ann = await person(env);
  const bob = await person(env);
  if (on) assert.equal((await put(env, owner, USER_FIELDS_MODULE, true)).status, 200);
  return { env, owner, admin, ann, bob };
}

async function twoFields(env: TestEnv, owner: Person): Promise<{ pets: number; secret: number }> {
  const pets = await idOf(await create(env, owner, { label: "pets", kind: "text" }));
  const secret = await idOf(await create(env, owner, { label: "secret", kind: "text", showOnProfile: false }));
  return { pets, secret };
}

test("parsers trim, bound and check answers against the field", () => {
  assert.equal(parseLabel("  favourite snack "), "favourite snack");
  assert.equal(parseLabel("a".repeat(51)), null);
  assert.equal(parseLabel("two\nlines"), null);
  assert.deepEqual(parseOptions("text", ["ignored"]), []);
  assert.deepEqual(parseOptions("dropdown", ["cats", "dogs"]), ["cats", "dogs"]);
  assert.equal(parseOptions("dropdown", ["only one"]), null);
  assert.equal(parseOptions("dropdown", ["Cats", "cats"]), null);
  const dropdown: UserField = { id: 1, label: "pet", kind: "dropdown", options: ["cats", "dogs"], showOnProfile: true, editable: true };
  const box: UserField = { ...dropdown, kind: "checkbox", options: [] };
  assert.equal(parseValue(dropdown, "cats"), "cats");
  assert.equal(parseValue(dropdown, "ferrets"), null);
  assert.equal(parseValue(dropdown, ""), "");
  assert.equal(parseValue(box, true), "1");
  assert.equal(parseValue(box, false), "");
  assert.equal(parseValue(box, "yes please"), null);
  assert.equal(parseValue({ ...box, kind: "text" }, "x".repeat(201)), null);
});

test("off by default: every route 404s", async () => {
  const { env, owner, ann } = await setup({ on: false });
  assert.equal((await call(env, "/api/user-fields")).status, 404);
  assert.equal((await call(env, "/api/user-fields/u/" + ann.name)).status, 404);
  assert.equal((await call(env, "/api/me/user-fields", { session: ann.session })).status, 404);
  assert.equal((await call(env, ADMIN, { session: owner.session })).status, 404);
});

test("only the owner defines fields; bad input is a 400", async () => {
  const { env, owner, admin, ann } = await setup();
  assert.equal((await create(env, admin, { label: "pets", kind: "text" })).status, 403);
  assert.equal((await create(env, ann, { label: "pets", kind: "text" })).status, 403);
  assert.equal((await call(env, ADMIN, { session: admin.session })).status, 403);
  assert.equal((await create(env, owner, { label: "pets", kind: "essay" })).status, 400);
  assert.equal((await create(env, owner, { label: "", kind: "text" })).status, 400);
  assert.equal((await create(env, owner, { label: "pet", kind: "dropdown", options: ["cats"] })).status, 400);
  const id = await idOf(await create(env, owner, { label: "pet", kind: "dropdown", options: ["cats", "dogs"] }));
  const list = (await (await call(env, ADMIN, { session: owner.session })).json()) as { fields: { id: number; filled: number }[]; max: number };
  assert.equal(list.max, MAX_USER_FIELDS);
  assert.deepEqual(list.fields.map((field) => [field.id, field.filled]), [[id, 0]]);
  assert.equal((await call(env, ADMIN + "/" + id, { method: "PATCH", session: admin.session, body: { editable: false } })).status, 403);
  assert.equal((await call(env, ADMIN + "/" + id, { method: "PATCH", session: owner.session, body: { label: "" } })).status, 400);
  assert.equal((await call(env, ADMIN + "/999", { method: "PATCH", session: owner.session, body: { editable: false } })).status, 404);
});

test("the field cap holds inside the insert", async () => {
  const { env, owner } = await setup();
  const insert = env.__sqlite.prepare("INSERT INTO user_fields (label, kind, options, show_on_profile, editable, position, created_at) VALUES (?, 'text', '[]', 1, 1, 0, 1)");
  for (let index = 0; index < MAX_USER_FIELDS; index += 1) insert.run("field " + index);
  assert.equal((await create(env, owner, { label: "one more", kind: "text" })).status, 409);
});

test("members save and read their own answers; locked fields stick once filled", async () => {
  const { env, owner, ann } = await setup();
  const { pets, secret } = await twoFields(env, owner);
  const locked = await idOf(await create(env, owner, { label: "birth town", kind: "text", editable: false }));
  assert.equal((await answer(env, ann, { [pets]: "a cat", [secret]: "shh", [locked]: "leeds" })).status, 200);
  const mine = (await (await call(env, "/api/me/user-fields", { session: ann.session })).json()) as { values: Record<string, string> };
  assert.deepEqual(mine.values, { [pets]: "a cat", [secret]: "shh", [locked]: "leeds" });
  assert.equal((await answer(env, ann, { [locked]: "york" })).status, 403);
  assert.equal((await answer(env, ann, { [pets]: "two\ncats" })).status, 400);
  assert.equal((await answer(env, ann, { [pets]: "" })).status, 200);
  const after = (await (await call(env, "/api/me/user-fields", { session: ann.session })).json()) as { values: Record<string, string> };
  assert.deepEqual(after.values, { [secret]: "shh", [locked]: "leeds" });
  const anonymous = (await call(env, "/api/me/user-fields", { method: "PUT", body: { values: {} } })).status;
  assert.ok(anonymous === 401 || anonymous === 403, "signed-out saves are refused, got " + anonymous);
});

test("profiles show public answers only, and private ones reach nobody else, staff included", async () => {
  const { env, owner, admin, ann, bob } = await setup();
  const { pets, secret } = await twoFields(env, owner);
  await answer(env, ann, { [pets]: "a cat", [secret]: "shh" });
  for (const viewer of [undefined, bob, admin, owner, ann]) {
    const seen = await profile(env, ann, viewer);
    assert.equal(seen.available, true);
    assert.deepEqual(seen.fields.map((field) => [field.label, field.value]), [["pets", "a cat"]]);
  }
  const definitions = (await (await call(env, "/api/user-fields")).json()) as { fields: Record<string, unknown>[] };
  assert.ok(definitions.fields.every((field) => !("options" in field) && !("editable" in field)));
  const desk = JSON.stringify(await (await call(env, ADMIN, { session: owner.session })).json());
  assert.ok(!desk.includes("shh"), "the desk lists counts, never answers");
});

test("blocks, hidden profiles and bans close the profile block like the summary", async () => {
  const { env, owner, admin, ann, bob } = await setup();
  const { pets } = await twoFields(env, owner);
  await answer(env, ann, { [pets]: "a cat" });
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(ann.id, bob.id);
  assert.equal((await profile(env, ann, bob)).available, false);
  assert.equal((await profile(env, ann, admin)).available, true);
  env.__sqlite.prepare("DELETE FROM blocks").run();
  env.__sqlite.prepare("INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (?, 'r', 1, NULL)").run(ann.id);
  assert.equal((await profile(env, ann, bob)).available, false);
  assert.equal((await profile(env, ann)).available, false);
  assert.equal((await profile(env, ann, admin)).available, true);
  assert.equal((await profile(env, ann, ann)).available, true);
  env.__sqlite.prepare("DELETE FROM bans").run();
  assert.equal((await put(env, owner, "allow_users_to_hide_profile", true)).status, 200);
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', 1)").run("hide_profile." + ann.id);
  assert.equal((await profile(env, ann, bob)).available, false);
});

test("a dropdown answer whose option was removed stops showing", async () => {
  const { env, owner, ann } = await setup();
  const pet = await idOf(await create(env, owner, { label: "pet", kind: "dropdown", options: ["cats", "dogs", "fish"] }));
  await answer(env, ann, { [pet]: "fish" });
  assert.deepEqual((await profile(env, ann)).fields.map((field) => field.value), ["fish"]);
  assert.equal((await call(env, ADMIN + "/" + pet, { method: "PATCH", session: owner.session, body: { options: ["cats", "dogs"] } })).status, 200);
  assert.deepEqual((await profile(env, ann)).fields, []);
  assert.equal((await answer(env, ann, { [pet]: "fish" })).status, 400);
});

test("answers ride the member's export, and removing a field clears them", async () => {
  const { env, owner, ann } = await setup();
  const { pets, secret } = await twoFields(env, owner);
  await answer(env, ann, { [pets]: "a cat", [secret]: "shh" });
  const exported = (await buildExport(env, ann.id)) as unknown as { aboutMe: { field: string; value: string }[] };
  assert.deepEqual(exported.aboutMe.map((row) => [row.field, row.value]).sort(), [["pets", "a cat"], ["secret", "shh"]]);
  assert.equal((await call(env, ADMIN + "/" + secret, { method: "DELETE", session: owner.session })).status, 200);
  const left = env.__sqlite.prepare("SELECT COUNT(*) AS n FROM user_field_values WHERE field_id = ?").get(secret) as { n: number };
  assert.equal(Number(left.n), 0);
  assert.equal((await call(env, ADMIN + "/" + secret, { method: "DELETE", session: owner.session })).status, 404);
});

test("browser helpers read defensively and paint with textContent", () => {
  assert.deepEqual(readFields({ fields: [{ id: 3, label: "pet", kind: "dropdown", options: ["a", "b"], showOnProfile: false, editable: true }, { id: "x", label: "bad", kind: "text" }, { id: 4, label: "", kind: "text" }] }),
    [{ id: 3, label: "pet", kind: "dropdown", options: ["a", "b"], showOnProfile: false, editable: true }]);
  assert.deepEqual(readAnswers({ available: false, fields: [{ label: "pets", kind: "text", value: "cat" }] }), []);
  assert.deepEqual(readAnswers({ available: true, fields: [{ label: "pets", kind: "text", value: "cat" }, { label: "x", kind: "essay", value: "y" }] }),
    [{ label: "pets", kind: "text", value: "cat" }]);
  assert.notEqual(answerText({ label: "likes tea", kind: "checkbox", value: "1" }), "1");
  assert.equal(answerText({ label: "pets", kind: "text", value: "<b>cat</b>" }), "<b>cat</b>");
  assert.deepEqual(splitOptions(" cats \n\n dogs\n"), ["cats", "dogs"]);
  assert.deepEqual(readDeskFields({ fields: [{ id: 2, label: "pet", kind: "text", options: [], showOnProfile: true, editable: false, filled: 5 }, { id: 0, label: "x", kind: "text" }] }),
    [{ id: 2, label: "pet", kind: "text", options: [], showOnProfile: true, editable: false, filled: 5 }]);
  const doc = makeFakeDocument() as unknown as Parameters<typeof createAboutMe>[0];
  const block = createAboutMe(doc, [{ label: "pets", kind: "text", value: "<img src=x onerror=alert(1)>" }]);
  assert.equal(block.className, "about-me");
  const cells: { tag: string; text: string }[] = [];
  const walk = (node: FakeNode): void => {
    cells.push({ tag: node.tagName, text: String(node.textContent) });
    for (const child of node.children) walk(child);
  };
  walk(block as unknown as FakeNode);
  const values = cells.filter((cell) => cell.tag === "DD").map((cell) => cell.text);
  assert.deepEqual(values, ["<img src=x onerror=alert(1)>"], "the answer lands as plain text");
  assert.ok(!cells.some((cell) => cell.tag === "IMG"), "no element was parsed out of the answer");
});
