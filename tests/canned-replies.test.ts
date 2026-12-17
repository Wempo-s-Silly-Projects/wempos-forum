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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Canned replies (Discourse-parity C6, the discourse-templates module): off
// by default; staff-only writes; canned_replies_groups (staff by default)
// gates who may insert; a pick lands after the selection, never over it;
// use counts sort the list and never reach members.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { cleanBody, cleanTitle, MAX_CANNED_BODY, MAX_CANNED_TITLE } from "../api/canned-replies.ts";
import {
  cannedRepliesAllowed, createCannedPanel, createCannedRepliesToggle, insertCannedReply, previewOf, searchCannedReplies,
  MAX_CANNED_BODY as CLIENT_MAX_BODY, MAX_CANNED_TITLE as CLIENT_MAX_TITLE,
} from "../public/js/canned-replies.js";
import { createComposerToolbar } from "../public/js/composer-toolbar.js";
import { createCannedRepliesPanel } from "../public/js/desk/canned-replies.js";

let counter = 0;
async function person(env, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "cr" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ADMIN = "/api/admin/canned-replies";
const LIST = "/api/canned-replies";
const setSetting = (env, who, key, value) => call(env, "/api/admin/settings", { method: "PUT", session: who.session, body: { key, value } });
const add = (env, who, body) => call(env, ADMIN, { method: "POST", session: who.session, body });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const member = await person(env, "member");
  if (on) assert.equal((await setSetting(env, owner, "discourse-templates", true)).status, 200);
  return { env, owner, member };
}

test("cleanTitle / cleanBody: control characters go, newlines stay in a body, blanks are empty", () => {
  assert.equal(cleanTitle("  hi\u0000 there\n you  "), "hi there you");
  assert.equal(cleanTitle("x".repeat(500)).length, MAX_CANNED_TITLE);
  assert.equal(cleanBody("\n\nline one\r\nline\u0007 two\t!\n\n"), "line one\nline two\t!");
  assert.equal(cleanBody(" \n\t "), "");
  assert.equal(cleanTitle(null), "");
  assert.equal(CLIENT_MAX_TITLE, MAX_CANNED_TITLE, "client caps match the server");
  assert.equal(CLIENT_MAX_BODY, MAX_CANNED_BODY);
});

test("search covers titles and bodies, every word must match; previews flatten and trim", () => {
  const replies = [
    { id: "a", title: "welcome", body: "hey, glad you're here! read the rules" },
    { id: "b", title: "off topic", body: "this belongs in general" },
  ];
  assert.deepEqual(searchCannedReplies(replies, "").map((r) => r.id), ["a", "b"]);
  assert.deepEqual(searchCannedReplies(replies, "RULES").map((r) => r.id), ["a"]);
  assert.deepEqual(searchCannedReplies(replies, "off general").map((r) => r.id), ["b"]);
  assert.deepEqual(searchCannedReplies(replies, "welcome general"), []);
  assert.equal(previewOf("a\n\nb   c"), "a b c");
  assert.ok(previewOf("x".repeat(400)).length <= 140);
});

test("off by default: every canned replies route 404s", async () => {
  const { env, owner } = await setup({ on: false });
  assert.equal((await call(env, LIST, { session: owner.session })).status, 404);
  assert.equal((await call(env, ADMIN, { session: owner.session })).status, 404);
  assert.equal((await add(env, owner, { title: "t", body: "b" })).status, 404);
});

test("staff add, edit and delete; members can't write; bad input is refused", async () => {
  const { env, owner, member } = await setup();
  assert.equal((await add(env, member, { title: "t", body: "b" })).status, 403);
  assert.equal((await add(env, owner, { title: "  ", body: "b" })).status, 400);
  assert.equal((await add(env, owner, { title: "t", body: "\n \n" })).status, 400);
  assert.equal((await add(env, owner, { title: "t", body: "x".repeat(MAX_CANNED_BODY + 1) })).status, 400);
  const made = await add(env, owner, { title: "welcome", body: "hi <script>alert(1)</script> **there**" });
  assert.equal(made.status, 201);
  const { reply } = await made.json();
  assert.match(reply.id, /^[a-f0-9]{12}$/);
  assert.equal(reply.body, "hi <script>alert(1)</script> **there**", "stored as plain text, never rendered here");
  const edited = await call(env, ADMIN + "?id=" + reply.id, { method: "PUT", session: owner.session, body: { title: "welcome!", body: "hello" } });
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).reply.title, "welcome!");
  assert.equal((await call(env, ADMIN + "?id=" + reply.id, { method: "PUT", session: member.session, body: { title: "x", body: "y" } })).status, 403);
  assert.equal((await call(env, ADMIN + "?id=000000000000", { method: "PUT", session: owner.session, body: { title: "x", body: "y" } })).status, 404);
  assert.equal((await call(env, ADMIN + "?id=" + reply.id, { method: "DELETE", session: member.session })).status, 403);
  assert.equal((await call(env, ADMIN + "?id=" + reply.id, { method: "DELETE", session: owner.session })).status, 200);
  const after = await (await call(env, ADMIN, { session: owner.session })).json();
  assert.deepEqual(after.replies, []);
});

test("canned_replies_groups: staff by default; members only when it says members", async () => {
  const { env, owner, member } = await setup();
  await add(env, owner, { title: "welcome", body: "hi" });
  assert.equal((await call(env, LIST)).status, 401, "guests never get them");
  assert.equal((await call(env, LIST, { session: member.session })).status, 403);
  const staffView = await (await call(env, LIST, { session: owner.session })).json();
  assert.equal(staffView.canManage, true);
  assert.equal((await setSetting(env, owner, "canned_replies_groups", "everyone")).status, 400);
  assert.equal((await setSetting(env, owner, "canned_replies_groups", "members")).status, 200);
  const memberView = await call(env, LIST, { session: member.session });
  assert.equal(memberView.status, 200);
  const data = await memberView.json();
  assert.equal(data.canManage, false);
  assert.deepEqual(Object.keys(data.replies[0]).sort(), ["body", "id", "title"], "no use counts for members");
});

test("a pick bumps the private count; the list sorts by most used, then by title", async () => {
  const { env, owner, member } = await setup();
  const ids = {};
  for (const title of ["b reply", "a reply", "c reply"]) ids[title] = (await (await add(env, owner, { title, body: title })).json()).reply.id;
  const titles = async () => (await (await call(env, LIST, { session: owner.session })).json()).replies.map((r) => r.title);
  assert.deepEqual(await titles(), ["a reply", "b reply", "c reply"]);
  const use = (who, id) => call(env, `${LIST}/${id}/use`, { method: "POST", session: who.session });
  assert.equal((await use(owner, ids["c reply"])).status, 200);
  assert.equal((await use(owner, ids["c reply"])).status, 200);
  assert.equal((await use(owner, ids["b reply"])).status, 200);
  assert.deepEqual(await titles(), ["c reply", "b reply", "a reply"]);
  assert.equal((await use(member, ids["a reply"])).status, 403, "members can't count while the setting is staff");
  assert.equal((await use(owner, "000000000000")).status, 404);
  const admin = await (await call(env, ADMIN, { session: owner.session })).json();
  assert.deepEqual(admin.replies.map((r) => r.uses), [2, 1, 0], "staff see the counts on the desk");
});

function composerDocument({ on = true, groups = "staff" } = {}) {
  return makeFakeDocument({
    querySelector: (selector) => {
      if (selector.includes("site-modules-on")) return { getAttribute: () => (on ? "discourse-templates" : "") };
      if (selector.includes('"site-settings"')) return { getAttribute: () => JSON.stringify({ canned_replies_groups: groups }) };
      return null;
    },
  });
}

test("who gets the button: module on, and staff (or members when the setting says so)", () => {
  const admin = { role: "admin" };
  const member = { role: "member" };
  assert.equal(cannedRepliesAllowed(admin, composerDocument()), true);
  assert.equal(cannedRepliesAllowed({ role: "owner" }, composerDocument()), true);
  assert.equal(cannedRepliesAllowed(member, composerDocument()), false);
  assert.equal(cannedRepliesAllowed(member, composerDocument({ groups: "members" })), true);
  assert.equal(cannedRepliesAllowed(admin, composerDocument({ on: false })), false);
  assert.equal(cannedRepliesAllowed(null, composerDocument({ groups: "members" })), false);
  const doc = composerDocument();
  assert.equal(createComposerToolbar(doc.createElement("textarea"), doc).querySelector("button.composer-tool-canned"), null);
  assert.ok(createComposerToolbar(doc.createElement("textarea"), doc, { cannedReplies: true }).querySelector("button.composer-tool-canned"));
});

test("insert: goes in after the selection, never over what's written", () => {
  const doc = makeFakeDocument();
  const field = doc.createElement("textarea");
  field.value = "keep this text";
  field.selectionStart = 0;
  field.selectionEnd = 4;
  insertCannedReply(field, " [saved]");
  assert.equal(field.value, "keep [saved] this text");
  field.value = "end";
  field.selectionStart = 3;
  field.selectionEnd = 3;
  insertCannedReply(field, "!");
  assert.equal(field.value, "end!");
});

test("picker: opens, searches, picks into the field, counts the use; empty states differ for staff", async () => {
  const doc = makeFakeDocument();
  const wrap = doc.createElement("div");
  const toolbar = doc.createElement("div");
  toolbar.className = "composer-toolbar";
  const field = doc.createElement("textarea");
  field.value = "hi ";
  field.selectionStart = 3;
  field.selectionEnd = 3;
  const calls = [];
  const request = async (path, options = {}) => {
    calls.push([path, options.method ?? "GET"]);
    if (path === "/api/canned-replies") {
      return { canManage: false, replies: [{ id: "aaaaaaaaaaaa", title: "rules", body: "read the **rules** <b>pls</b>" }, { id: "bbbbbbbbbbbb", title: "thanks", body: "ty!" }] };
    }
    return { ok: true };
  };
  const toggle = createCannedRepliesToggle(doc, field, { request });
  toolbar.append(toggle);
  wrap.append(toolbar, field);
  await toggle.fire("click");
  const panel = wrap.querySelector("div.canned-replies");
  assert.ok(panel, "the picker opens after the toolbar");
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  const items = Array.from(panel.querySelectorAll("button"));
  assert.equal(items.length, 2);
  assert.equal(items[0].querySelector("strong").textContent, "rules");
  assert.equal(items[0].querySelector("span").textContent, "read the **rules** <b>pls</b>", "shown as text, never as HTML");
  const search = panel.querySelector("input");
  search.value = "ty";
  await search.fire("input");
  assert.equal(panel.querySelectorAll("button").length, 1);
  await panel.querySelector("button").fire("click");
  assert.equal(field.value, "hi ty!");
  assert.equal(wrap.querySelector("div.canned-replies"), null, "a pick closes the picker");
  assert.deepEqual(calls.at(-1), ["/api/canned-replies/bbbbbbbbbbbb/use", "POST"]);

  const memberEmpty = createCannedPanel(doc, { replies: [], canManage: false });
  const staffEmpty = createCannedPanel(doc, { replies: [], canManage: true });
  assert.equal(memberEmpty.querySelector("p").textContent, "cannedReplies.empty");
  assert.equal(staffEmpty.querySelector("p").textContent, "cannedReplies.emptyStaff");
});

test("a failed load offers a retry instead of a broken picker", async () => {
  const doc = makeFakeDocument();
  const toolbar = doc.createElement("div");
  toolbar.className = "composer-toolbar";
  const wrap = doc.createElement("div");
  const field = doc.createElement("textarea");
  let fail = true;
  const request = async () => {
    if (fail) throw new Error("nope");
    return { replies: [], canManage: true };
  };
  const toggle = createCannedRepliesToggle(doc, field, { request });
  toolbar.append(toggle);
  wrap.append(toolbar);
  await toggle.fire("click");
  const retry = wrap.querySelector("button.canned-replies-retry");
  assert.ok(retry);
  fail = false;
  await retry.fire("click");
  assert.ok(wrap.querySelector("input.canned-replies-search"));
});

test("desk panel: lists with counts, adds, edits and deletes through the admin API", async () => {
  const doc = makeFakeDocument();
  let store = [{ id: "aaaaaaaaaaaa", title: "rules", body: "read them", uses: 3 }];
  const calls = [];
  const request = async (path, options = {}) => {
    const method = options.method ?? "GET";
    calls.push([path, method, options.body]);
    if (method === "POST") store = [...store, { id: "bbbbbbbbbbbb", ...options.body, uses: 0 }];
    if (method === "PUT") store = store.map((r) => (path.endsWith(r.id) ? { ...r, ...options.body } : r));
    if (method === "DELETE") store = store.filter((r) => !path.endsWith(r.id));
    return method === "GET" ? { replies: store } : { ok: true };
  };
  const panel = createCannedRepliesPanel(doc, request);
  await panel.ready;
  assert.equal(panel.querySelector("ul").querySelectorAll("li").length, 1);
  const [title] = Array.from(panel.querySelectorAll("input"));
  const body = panel.querySelector("textarea");
  title.value = "thanks";
  body.value = "ty!";
  const save = panel.querySelector("button");
  await save.fire("click");
  assert.deepEqual(calls.find((c) => c[1] === "POST"), ["/api/admin/canned-replies", "POST", { title: "thanks", body: "ty!" }]);
  assert.equal(panel.querySelector("ul").querySelectorAll("li").length, 2);
  const firstItemButtons = Array.from(panel.querySelector("ul").querySelector("li").querySelectorAll("button"));
  await firstItemButtons[0].fire("click");
  assert.equal(title.value, "rules", "edit fills the form");
  body.value = "read them twice";
  await save.fire("click");
  assert.deepEqual(calls.find((c) => c[1] === "PUT").slice(0, 2), ["/api/admin/canned-replies?id=aaaaaaaaaaaa", "PUT"]);
  const again = Array.from(panel.querySelector("ul").querySelector("li").querySelectorAll("button"));
  await again[1].fire("click");
  assert.ok(calls.some((c) => c[1] === "DELETE"));
  assert.equal(store.length, 1);
});

test("picker previews mask spoilers before the cut", () => {
  const preview = previewOf("hint: ||the butler did it|| ok");
  assert.doesNotMatch(preview, /butler/);
  assert.match(preview, /^hint: /);
});
