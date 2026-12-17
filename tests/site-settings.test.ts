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
// Site settings (Discourse-parity G1): the typed registry, the owner's
// GET/PUT /api/admin/settings, the public shell meta, the global notice and
// the desk page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker.ts";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, makeRequest, seedBan, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { MODULES } from "../api/core/modules.ts";
import {
  SETTINGS, SETTING_CATEGORIES, cleanValue, readSettingRows, resolveSettings, storedKey,
} from "../api/core/site-settings.ts";
import {
  PUBLIC_SETTING_DEFAULTS, paintGlobalNotice, readSiteSettings, siteSetting,
} from "../public/js/site-settings.js";
import { createSettingsPanel } from "../public/js/desk/settings.js";

const ROOT = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");
const en = JSON.parse(read("public/locales/en.json"));

async function member(env, role = "member") {
  const id = await seedUser(env.__sqlite, { username: "s" + role + Math.floor(Math.random() * 1e9), role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const owner = (env) => member(env, "admin"); // stored 'admin' = public owner
const staff = (env) => member(env, "moderator"); // stored 'moderator' = public admin
const put = (env, session, body) => call(env, "/api/admin/settings", { method: "PUT", session, body });
const storedRow = (env, key) => env.__sqlite.prepare("SELECT value FROM site_settings WHERE key = ?").get(storedKey(key));
const shell = async (env) => (await worker.fetch(new Request("https://wempos-forum.com/"), env, {})).text();

// ------------------------------------------------------------------ registry

test("registry: unique keys that never collide with module ids, known categories, translated copy", () => {
  const keys = SETTINGS.map((entry) => entry.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const module of MODULES) assert.ok(!keys.includes(module.id), module.id);
  const categories = new Set(SETTING_CATEGORIES.map((category) => category.id));
  for (const row of [...SETTINGS, ...MODULES]) {
    assert.ok(categories.has(row.category), (row.key ?? row.id) + " has a known category");
  }
  for (const category of SETTING_CATEGORIES) assert.equal(typeof en[category.labelKey], "string", category.labelKey);
  for (const entry of SETTINGS) {
    assert.equal(typeof en[entry.labelKey], "string", entry.labelKey);
    assert.equal(typeof en[entry.descriptionKey], "string", entry.descriptionKey);
    assert.doesNotThrow(() => cleanValue(entry, entry.default), entry.key + " default is valid");
  }
  for (const key of ["admin.section.siteSettings", "admin.lede.siteSettings",
    "siteSettings.onlyChanged", "siteSettings.empty", "siteSettings.default",
    "siteSettings.blank", "siteSettings.reset"]) {
    assert.equal(typeof en[key], "string", key);
  }
});

test("the browser's public defaults mirror the registry's public settings", () => {
  const publicEntries = Object.fromEntries(SETTINGS.filter((e) => e.public).map((e) => [e.key, e.default]));
  assert.deepEqual({ ...PUBLIC_SETTING_DEFAULTS }, publicEntries);
});

test("cleanValue: types, ranges, lengths and one-line text", () => {
  const notice = SETTINGS.find((entry) => entry.key === "global_notice");
  assert.equal(cleanValue(notice, "  hi there  "), "hi there");
  assert.throws(() => cleanValue(notice, 5), { status: 400 });
  assert.throws(() => cleanValue(notice, "a\nb"), { status: 400 });
  assert.throws(() => cleanValue(notice, "x".repeat(301)), { status: 400 });
  const number = { type: "int", min: 1, max: 10 };
  assert.equal(cleanValue(number, 3), 3);
  for (const bad of [0, 11, 2.5, "3"]) assert.throws(() => cleanValue(number, bad), { status: 400 });
  assert.equal(cleanValue({ type: "bool" }, false), false);
  assert.throws(() => cleanValue({ type: "bool" }, "true"), { status: 400 });
  assert.equal(cleanValue({ type: "enum", choices: ["a", "b"] }, "b"), "b");
  assert.throws(() => cleanValue({ type: "enum", choices: ["a", "b"] }, "c"), { status: 400 });
});

test("stored rows: valid ones win, garbage and unknown keys fall back to the default", async () => {
  const env = makeEnv();
  const insert = env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 1)");
  insert.run(storedKey("global_notice"), "x".repeat(400));
  insert.run(storedKey("nope"), "1");
  insert.run("site_name", "not a setting row");
  const states = resolveSettings(await readSettingRows(env));
  assert.deepEqual(states.get("global_notice"), { value: "", changed: false });
  env.__sqlite.prepare("UPDATE site_settings SET value = ? WHERE key = ?").run("hello", storedKey("global_notice"));
  assert.deepEqual(resolveSettings(await readSettingRows(env)).get("global_notice"), { value: "hello", changed: true });
  const broken = { FORUM_DB: { prepare() { throw new Error("no table"); } } };
  // A broken read keeps only the access switches, closed (security audit primitive).
  assert.deepEqual(Object.fromEntries(await readSettingRows(broken)), { login_required: true, invite_only: true });
});

// ------------------------------------------------------------------ owner API

test("GET /api/admin/settings is owner-only and lists modules + settings by category", async () => {
  const env = makeEnv({ CAPTCHA: "anubis" });
  assert.equal((await call(env, "/api/admin/settings")).status, 401);
  assert.equal((await call(env, "/api/admin/settings", { session: (await member(env)).session })).status, 403);
  assert.equal((await call(env, "/api/admin/settings", { session: (await staff(env)).session })).status, 403);
  const response = await call(env, "/api/admin/settings", { session: (await owner(env)).session });
  assert.equal(response.status, 200);
  const data = await response.json();
  const used = new Set(data.settings.map((row) => row.category));
  assert.deepEqual(data.categories.map((c) => c.id), SETTING_CATEGORIES.map((c) => c.id).filter((id) => used.has(id)));
  assert.deepEqual(data.settings.map((row) => row.key), [...MODULES.map((m) => m.id), ...SETTINGS.map((e) => e.key)]);
  const chat = data.settings.find((row) => row.key === "chat");
  assert.deepEqual({ kind: chat.kind, type: chat.type, value: chat.value, default: chat.default, changed: chat.changed,
    locked: chat.locked }, { kind: "module", type: "bool", value: true, default: true, changed: false, locked: false });
  assert.equal(data.settings.find((row) => row.key === "captcha").locked, true, "read-only is locked");
  assert.equal(data.settings.find((row) => row.key === "search").default, false, "new modules default off");
  const notice = data.settings.find((row) => row.key === "global_notice");
  assert.deepEqual({ kind: notice.kind, type: notice.type, value: notice.value, maxLength: notice.maxLength },
    { kind: "setting", type: "string", value: "", maxLength: 300 });
});

test("PUT: guests, members and admins refused; CSRF and same-origin required", async () => {
  const env = makeEnv();
  const body = { key: "global_notice", value: "hi" };
  assert.equal((await call(env, "/api/admin/settings", { method: "PUT", body })).status, 403);
  assert.equal((await put(env, (await member(env)).session, body)).status, 403);
  assert.equal((await put(env, (await staff(env)).session, body)).status, 403);
  const boss = await owner(env);
  const noCsrf = makeRequest("/api/admin/settings", { method: "PUT", body, session: boss.session });
  noCsrf.headers.delete("X-CSRF-Token");
  assert.equal((await worker.fetch(noCsrf, env, {})).status, 403);
  const crossSite = makeRequest("/api/admin/settings", { method: "PUT", body, session: boss.session });
  crossSite.headers.set("Origin", "https://evil.example");
  assert.equal((await worker.fetch(crossSite, env, {})).status, 403);
  assert.equal(storedRow(env, "global_notice"), undefined);
});

test("PUT: the owner saves and resets a typed setting", async () => {
  const env = makeEnv();
  const boss = await owner(env);
  const saved = await put(env, boss.session, { key: "global_notice", value: "  maintenance at 5pm :3  " });
  assert.equal(saved.status, 200);
  const data = await saved.json();
  assert.equal(data.saved, true);
  assert.deepEqual(data.settings.find((row) => row.key === "global_notice").value, "maintenance at 5pm :3");
  assert.equal(storedRow(env, "global_notice").value, "maintenance at 5pm :3");
  const reset = await (await put(env, boss.session, { key: "global_notice", reset: true })).json();
  assert.equal(reset.settings.find((row) => row.key === "global_notice").changed, false);
  assert.equal(storedRow(env, "global_notice"), undefined);
  assert.equal((await put(env, boss.session, { key: "global_notice", reset: true })).status, 200, "reset twice is fine");
});

test("PUT: module switches save and reset through the same endpoint", async () => {
  const env = makeEnv();
  const boss = await owner(env);
  const off = await (await put(env, boss.session, { key: "wall", value: false })).json();
  assert.deepEqual(off.settings.find((row) => row.key === "wall").value, false);
  const row = env.__sqlite.prepare("SELECT enabled, updated_by FROM instance_modules WHERE id = 'wall'").get();
  assert.deepEqual({ ...row }, { enabled: 0, updated_by: boss.id });
  const reset = await (await put(env, boss.session, { key: "wall", reset: true })).json();
  assert.deepEqual(reset.settings.find((r) => r.key === "wall").value, true);
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM instance_modules").get().n, 0);
});

test("PUT: bad bodies, locked modules and a banned owner are refused; writes are rate limited", async () => {
  const env = makeEnv({ CAPTCHA: "anubis" });
  const boss = await owner(env);
  for (const body of [{ key: "nope", value: 1 }, { key: "global_notice" }, { value: "x" }, ["global_notice"],
    { key: "global_notice", value: "a\u0000b" }, { key: "global_notice", value: 3 },
    { key: "chat", value: "false" }, { key: "captcha", value: false }, { key: "captcha", reset: true }]) {
    assert.equal((await put(env, boss.session, body)).status, 400, JSON.stringify(body));
  }
  seedBan(env.__sqlite, boss.id);
  assert.equal((await put(env, boss.session, { key: "global_notice", value: "hi" })).status, 403);
  assert.equal(storedRow(env, "global_notice"), undefined);
  const limited = makeEnv({ WRITE_RATE_LIMITER: { limit: async () => ({ success: false }) } });
  assert.equal((await put(limited, (await owner(limited)).session, { key: "global_notice", value: "x" })).status, 429);
});

// ------------------------------------------------------------- public side

test("shell + /api/site carry only the public settings the owner changed, escaped", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  assert.doesNotMatch(await shell(env), /name="site-settings"/);
  assert.deepEqual((await (await call(env, "/api/site")).json()).settings, {});
  await put(env, (await owner(env)).session, { key: "global_notice", value: 'say "hi" <b>& bye</b>' });
  const html = await shell(env);
  const meta = html.match(/<meta name="site-settings" content="([^"]*)">/);
  assert.ok(meta, "meta present");
  assert.doesNotMatch(meta[1], /[<>"]/, "attribute-escaped");
  assert.deepEqual((await (await call(env, "/api/site")).json()).settings, { global_notice: 'say "hi" <b>& bye</b>' });
});

const metaDoc = (content, extra = {}) => makeFakeDocument({
  querySelector: (selector) => (content !== null && selector === 'meta[name="site-settings"]'
    ? { getAttribute: () => content } : null),
  ...extra,
});

test("site-settings.js: no meta, broken meta and wrong types fall back to the defaults", () => {
  assert.deepEqual(readSiteSettings(metaDoc(null)), {});
  assert.deepEqual(readSiteSettings(metaDoc("{oops")), {});
  assert.deepEqual(readSiteSettings(metaDoc("[1]")), {});
  assert.equal(siteSetting("global_notice", metaDoc('{"global_notice":"hey"}')), "hey");
  assert.equal(siteSetting("global_notice", metaDoc('{"global_notice":5}')), "");
  assert.throws(() => siteSetting("nope", metaDoc(null)));
});

test("global notice: painted under the header as plain text, gone when empty", () => {
  const doc = makeFakeDocument();
  const body = doc.createElement("body");
  const header = doc.createElement("header");
  header.className = "site-header";
  const main = doc.createElement("main");
  body.append(header, main);
  let content = '{"global_notice":"<b>heads up</b>"}';
  doc.querySelector = (selector) => {
    if (selector === 'meta[name="site-settings"]') return { getAttribute: () => content };
    return body.querySelector(selector);
  };
  const notice = paintGlobalNotice(doc);
  assert.equal(notice.textContent, "<b>heads up</b>");
  assert.equal(notice.getAttribute("role"), "note");
  assert.deepEqual(Array.from(body.children).map((node) => node.className || node.tagName), ["site-header", "global-notice", main.className || main.tagName]);
  content = "";
  assert.equal(paintGlobalNotice(doc), null);
  assert.equal(body.querySelector(".global-notice"), null);
});

// ------------------------------------------------------------------ desk

const sampleRows = () => [
  { key: "fun", kind: "module", category: "basic", type: "bool", labelKey: "fun.title",
    descriptionKey: "modules.desc.fun", default: true, value: true, changed: false, locked: false,
    deps: [], dependents: ["saturday-fools"] },
  { key: "captcha", kind: "module", category: "spam", type: "bool", labelKey: "modules.label.captcha",
    descriptionKey: "modules.desc.captcha", default: true, value: true, changed: false, locked: true,
    deps: [], dependents: [] },
  { key: "global_notice", kind: "setting", category: "basic", type: "string", labelKey: "siteSettings.label.globalNotice",
    descriptionKey: "siteSettings.desc.globalNotice", default: "", value: "hi", changed: true, locked: false, maxLength: 300 },
];
const categories = [{ id: "basic", labelKey: "siteSettings.category.basic" }, { id: "spam", labelKey: "siteSettings.category.spam" }];
const rowOf = (panel, key) => Array.from(panel.querySelectorAll("li")).find((li) => li.dataset.key === key);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("desk Site settings: category rail, search and only-changed filter the rows", () => {
  const panel = createSettingsPanel({ categories, settings: sampleRows() }, makeFakeDocument(), async () => ({}));
  const keys = () => Array.from(panel.querySelectorAll("li")).map((li) => li.dataset.key).filter(Boolean);
  assert.deepEqual(keys(), ["fun", "captcha", "global_notice"]);
  const rail = Array.from(panel.querySelectorAll("button")).filter((b) => b.dataset.category);
  assert.deepEqual(rail.map((b) => b.dataset.category), ["all", "basic", "spam"]);
  rail.find((b) => b.dataset.category === "spam").dispatch("click");
  assert.deepEqual(keys(), ["captcha"]);
  Array.from(panel.querySelectorAll("button")).find((b) => b.dataset.category === "all").dispatch("click");
  const search = Array.from(panel.querySelectorAll("input")).find((input) => input.type === "search");
  search.value = "global_notice";
  search.dispatch("input");
  assert.deepEqual(keys(), ["global_notice"]);
  search.value = "";
  search.dispatch("input");
  const onlyChanged = Array.from(panel.querySelectorAll("input")).find((input) => input.type === "checkbox" && !input.parentNode?.parentNode?.dataset?.key);
  onlyChanged.checked = true;
  onlyChanged.dispatch("change");
  assert.deepEqual(keys(), ["global_notice"]);
});

test("desk Site settings: toggles, saves and resets PUT and repaint; locked rows are disabled", async () => {
  const calls = [];
  const request = async (path, options) => {
    calls.push([path, options]);
    return { categories, settings: sampleRows().map((row) => (row.key === "fun" ? { ...row, value: false, changed: true } : row)) };
  };
  const panel = createSettingsPanel({ categories, settings: sampleRows() }, makeFakeDocument(), request);
  const box = (key) => rowOf(panel, key).querySelectorAll("input")[0];
  assert.equal(box("captcha").disabled, true);
  assert.equal(box("fun").disabled, false);
  box("fun").checked = false;
  box("fun").dispatch("change");
  await tick();
  assert.deepEqual(calls.at(-1), ["/api/admin/settings", { method: "PUT", body: { key: "fun", value: false } }]);
  assert.equal(box("fun").checked, false, "repainted from the answer");
  const noticeRow = rowOf(panel, "global_notice");
  noticeRow.querySelectorAll("input")[0].value = "new text";
  Array.from(noticeRow.querySelectorAll("button")).find((b) => [en["common.save"], "common.save"].includes(b.textContent)).dispatch("click");
  await tick();
  assert.deepEqual(calls.at(-1)[1].body, { key: "global_notice", value: "new text" });
  Array.from(rowOf(panel, "global_notice").querySelectorAll("button")).find((b) => [en["siteSettings.reset"], "siteSettings.reset"].includes(b.textContent)).dispatch("click");
  await tick();
  assert.deepEqual(calls.at(-1)[1].body, { key: "global_notice", reset: true });
});

test("desk: Site settings is the owner-only section and /admin/modules redirects to it", () => {
  const admin = read("public/js/routes/admin.js");
  assert.match(admin, /\{ slug: "settings", labelKey: "admin\.section\.siteSettings", ownerOnly: true \}/);
  assert.match(admin, /load: \(\) => api\("\/api\/admin\/settings"\)/);
  assert.match(read("public/js/desk/merged-sections.js"), /"modules": "\/admin\/settings"/);
});

test("docs/site-settings.md documents the page, the API and every typed setting", () => {
  const doc = read("docs/site-settings.md");
  for (const needle of ["/admin/settings", "GET /api/admin/settings", "PUT /api/admin/settings", "reset", "site-settings"]) {
    assert.ok(doc.includes(needle), needle);
  }
  for (const entry of SETTINGS) assert.ok(doc.includes("`" + entry.key + "`"), entry.key);
});
