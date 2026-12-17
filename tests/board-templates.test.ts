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
// Post templates (Discourse-parity A12, module topic-templates): the server
// store and its gates, the composer fill / swap / reset rules, drafts, and
// the Site settings panel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { cleanTemplate, MAX_BOARD_TEMPLATE } from "../api/board-templates.ts";
import {
  attachBoardTemplates, composerBoard, templateFor, MAX_BOARD_TEMPLATE as CLIENT_MAX,
} from "../public/js/board-templates.js";
import { attachDraftAutosave } from "../public/js/drafts.js";
import { createBoardTemplatesPanel } from "../public/js/desk/board-templates.js";

let counter = 0;
async function person(env, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "bt" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ADMIN = "/api/admin/board-templates";
const LIST = "/api/board-templates";
const put = (env, who, board, template) => call(env, ADMIN + "?board=" + board, { method: "PUT", session: who.session, body: { template } });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const member = await person(env, "member");
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "topic-templates", value: true } });
    assert.equal(res.status, 200);
  }
  return { env, owner, member };
}

test("off by default: every post template route 404s", async () => {
  const { env, owner, member } = await setup({ on: false });
  assert.equal((await call(env, LIST, { session: member.session })).status, 404);
  assert.equal((await call(env, ADMIN, { session: owner.session })).status, 404);
  assert.equal((await put(env, owner, "general", "hi")).status, 404);
});

test("admins set, change and clear a board's template; members only read", async () => {
  const { env, owner, member } = await setup();
  assert.equal((await put(env, member, "general", "nope")).status, 403, "members can't write");
  assert.equal((await put(env, owner, "nowhere", "x")).status, 400, "only real boards");
  assert.equal((await put(env, owner, "help", "x".repeat(MAX_BOARD_TEMPLATE + 1))).status, 400, "length cap");
  assert.equal((await put(env, owner, "help", "**what broke?**\r\n\n**steps:**\n1. \u0007\n")).status, 200);
  assert.equal((await put(env, owner, "general", "hey!")).status, 200);
  assert.equal((await put(env, owner, "general", "hey there!")).status, 200, "a second save updates the row");
  const read = await (await call(env, LIST, { session: member.session })).json();
  assert.deepEqual(read.templates, { help: "**what broke?**\n\n**steps:**\n1.", general: "hey there!" });
  assert.equal((await put(env, owner, "updates", "site news:")).status, 200);
  const memberView = await (await call(env, LIST, { session: member.session })).json();
  assert.equal(memberView.templates.updates, undefined, "members don't get staff-only boards' templates");
  const staffView = await (await call(env, LIST, { session: owner.session })).json();
  assert.equal(staffView.templates.updates, "site news:");
  assert.equal((await call(env, ADMIN + "?board=updates", { method: "DELETE", session: owner.session })).status, 200);
  assert.equal((await put(env, owner, "general", "  \n ")).status, 200, "blank = no template");
  const after = await (await call(env, LIST, { session: member.session })).json();
  assert.deepEqual(Object.keys(after.templates), ["help"]);
  assert.equal((await call(env, ADMIN + "?board=help", { method: "DELETE", session: owner.session })).status, 200);
  assert.deepEqual((await (await call(env, LIST, { session: member.session })).json()).templates, {});
  assert.equal((await call(env, LIST, {})).status, 401, "signed out reads nothing");
});

test("cleanTemplate / templateFor: blanks are none, caps match", () => {
  assert.equal(cleanTemplate(" \t\n"), "");
  assert.equal(cleanTemplate(null), "");
  assert.equal(CLIENT_MAX, MAX_BOARD_TEMPLATE);
  assert.equal(templateFor({ help: "  " }, "help"), "");
  assert.equal(templateFor({ help: "x" }, "general"), "");
  assert.equal(templateFor({ help: "x" }, "help"), "x");
  assert.equal(templateFor({ help: 5 }, "help"), "");
});

function composer(doc, { board = null, choices = null, body = "" } = {}) {
  const form = doc.createElement("form");
  if (board) form.dataset.board = board;
  let select = null;
  if (choices) {
    select = doc.createElement("select");
    select.setAttribute("name", "board");
    select.value = choices;
    form.append(select);
  }
  const field = doc.createElement("textarea");
  field.value = body;
  form.append(field);
  return { form, field, select };
}
const TEMPLATES = { help: "what broke?", general: "hi all", showcase: "look!" };
const request = async () => ({ templates: TEMPLATES });

test("composerBoard: locked board, then the select, then general", () => {
  const doc = makeFakeDocument();
  assert.equal(composerBoard(composer(doc, { board: "help" }).form), "help");
  assert.equal(composerBoard(composer(doc, { choices: "showcase" }).form), "showcase");
  assert.equal(composerBoard(composer(doc).form), "general");
});

test("fills an empty composer on open and announces it; a draft or typed text wins", async () => {
  const doc = makeFakeDocument();
  const { form, field } = composer(doc, { board: "help" });
  const hooked = attachBoardTemplates(form, field, doc, { request, enabled: true });
  await hooked.ready;
  assert.equal(field.value, "what broke?");
  assert.equal(form.dataset.untouchedText, "what broke?");
  assert.ok(form.querySelector("p.board-template-status").textContent, "screen readers hear it");
  assert.equal(hooked.reset.hidden, false);
  const typed = composer(doc, { board: "help", body: "my own words" });
  await attachBoardTemplates(typed.form, typed.field, doc, { request, enabled: true }).ready;
  assert.equal(typed.field.value, "my own words");
  assert.equal(attachBoardTemplates(form, field, doc, { request, enabled: false }), null, "module off: nothing");
});

test("board switch swaps only untouched text; edits are never overwritten", async () => {
  const doc = makeFakeDocument();
  const { form, field, select } = composer(doc, { choices: "help" });
  await attachBoardTemplates(form, field, doc, { request, enabled: true }).ready;
  assert.equal(field.value, "what broke?");
  select.value = "general";
  await select.fire("change");
  assert.equal(field.value, "hi all", "untouched template swapped");
  select.value = "polls";
  await select.fire("change");
  assert.equal(field.value, "", "a board without a template clears the untouched one");
  assert.equal(form.dataset.untouchedText, undefined);
  field.value = "something i wrote";
  select.value = "showcase";
  await select.fire("change");
  assert.equal(field.value, "something i wrote", "typed text stays");
});

test("reset puts the template back, asking first when the text changed", async () => {
  const doc = makeFakeDocument();
  const asked = [];
  let answer = false;
  const { form, field } = composer(doc, { board: "help" });
  const { ready, reset } = attachBoardTemplates(form, field, doc, {
    request, enabled: true, confirm: (text) => { asked.push(text); return answer; },
  });
  await ready;
  field.value = "changed it";
  await reset.fire("click");
  assert.equal(field.value, "changed it", "said no: nothing changes");
  assert.equal(asked.length, 1);
  answer = true;
  await reset.fire("click");
  assert.equal(field.value, "what broke?");
  field.value = "";
  await reset.fire("click");
  assert.equal(asked.length, 2, "an empty box doesn't ask");
  assert.equal(field.value, "what broke?");
});

test("a load failure leaves the composer alone", async () => {
  const doc = makeFakeDocument();
  const { form, field } = composer(doc, { board: "help" });
  const { ready, reset } = attachBoardTemplates(form, field, doc, { request: async () => { throw new Error("down"); }, enabled: true });
  await ready;
  assert.equal(field.value, "");
  assert.equal(reset.hidden, true);
});

test("drafts: an untouched template is not saved as a draft, an edit is", async () => {
  const saved = new Map();
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
  const doc = makeFakeDocument();
  const { form, field } = composer(doc, { board: "help" });
  attachDraftAutosave(form, field, "draft:test", storage);
  await attachBoardTemplates(form, field, doc, { request, enabled: true }).ready;
  await field.fire("input");
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal([...saved.keys()].some((k) => String(saved.get(k)).includes("what broke?")), false);
  field.value = "what broke? my printer";
  await field.fire("input");
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal([...saved.values()].some((v) => String(v).includes("my printer")), true);
});

test("site settings panel: one box per board, saves through PUT", async () => {
  const doc = makeFakeDocument();
  const calls = [];
  const panel = createBoardTemplatesPanel(doc, async (path, options = {}) => {
    calls.push([path, options.method ?? "GET", options.body]);
    if (options.method === "PUT") return { ok: true, template: options.body.template.trim() };
    return { templates: { help: "what broke?" } };
  });
  await panel.ready;
  const boxes = Array.from(panel.querySelectorAll("textarea"));
  assert.equal(boxes.length, 7);
  const help = boxes.find((box) => box.id === "board-template-help");
  assert.equal(help.value, "what broke?");
  help.value = " new text ";
  await help.parentNode.querySelector("button").fire("click");
  assert.deepEqual(calls.at(-1), ["/api/admin/board-templates?board=help", "PUT", { template: " new text " }]);
  assert.equal(help.value, "new text");
});
