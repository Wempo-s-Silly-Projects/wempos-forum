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

// Auto-translate off switch + AI transparency (owner OK 2026-12-20): readers
// (guests too) can turn AI translation off; with it off no translation is
// ever requested. Members also save it on their account. Translated posts say
// "translated by AI", and the forum's AI agents (WemposClaude, WempoGPT) wear
// an "AI" chip on posts, cards, profiles and the flags they file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument, findByClass, toDom, type FakeNode } from "./helpers/fake-dom.ts";
import { attachAutoTranslate, applyTranslation } from "#client/post-translate.js";
import {
  AUTO_TRANSLATE_PATH, autoTranslateOn, createAutoTranslatePanel, resetAutoTranslateState, setAutoTranslate,
  syncAutoTranslateFromSession,
} from "#client/auto-translate-pref.js";
import { aiAgentForReason, createAiBadge, isBotUsername } from "#client/bots.js";
import { createAutoModLog } from "#client/desk/automod.js";
import { t } from "#client/i18n.js";
import { AI_AGENT_USERNAMES, isAiAgentLookalike } from "../api/core/username-rules.ts";
import { BOT_USERNAMES } from "#client/bots.js";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
  };
}

// ---- the preference ------------------------------------------------------------

test("pref: on by default, the browser copy decides, blocked storage still works for the page", async () => {
  resetAutoTranslateState();
  assert.equal(autoTranslateOn(memoryStorage()), true);
  assert.equal(autoTranslateOn(memoryStorage({ "wempo-auto-translate": "off" })), false);
  const store = memoryStorage();
  const asked: unknown[] = [];
  assert.equal(await setAutoTranslate(false, { storage: store, request: async (...a) => { asked.push(a); } }), true);
  assert.equal(store.data.get("wempo-auto-translate"), "off");
  assert.deepEqual(asked, [], "a guest's choice never goes to the server");
  const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  await setAutoTranslate(false, { storage: blocked });
  assert.equal(autoTranslateOn(blocked), false, "the page view remembers it");
  resetAutoTranslateState();
});

test("pref: a member's account choice wins on a new device, and flips are saved to the account", async () => {
  resetAutoTranslateState();
  const store = memoryStorage({ "wempo-auto-translate": "on" });
  syncAutoTranslateFromSession({ autoTranslate: false }, store);
  assert.equal(autoTranslateOn(store), false);
  const asked: [string, unknown][] = [];
  const ok = await setAutoTranslate(true, { storage: store, request: async (path, options) => { asked.push([path, options]); } });
  assert.equal(ok, true);
  assert.deepEqual(asked, [[AUTO_TRANSLATE_PATH, { method: "PUT", body: { on: true } }]]);
  const failed = await setAutoTranslate(false, { storage: store, request: async () => { throw new Error("nope"); } });
  assert.equal(failed, false);
  assert.equal(autoTranslateOn(store), false, "the browser copy still holds when the save fails");
  syncAutoTranslateFromSession(null, store);
  assert.equal(autoTranslateOn(store), false, "signing out keeps this browser's choice");
  resetAutoTranslateState();
});

// ---- the cards ------------------------------------------------------------------

const doc = makeFakeDocument();
function cardWith(texts: string[]) {
  const article = doc.createElement("article");
  const nodes = texts.map((text) => {
    const p = doc.createElement("p");
    p.className = "post-body";
    p.textContent = text;
    article.append(p);
    return p;
  });
  return { article, nodes };
}
const renderInto = (target: FakeNode, body: string) => {
  for (const line of body.split("\n")) {
    const p = doc.createElement("p");
    p.className = "post-body";
    p.textContent = line;
    target.append(p);
  }
};
const notes = (article: FakeNode) => Array.from(article.children).filter((node) => node.className === "post-translation-note");

test("switch off: a foreign post asks nothing and gets the off line; turning it on translates", async () => {
  let on = false;
  const asked: string[] = [];
  const request = async (p: string) => { asked.push(p); return { translation: { body: "Hello friends", from: "es", to: "en" } }; };
  const { article, nodes } = cardWith(["Hola amigos"]);
  attachAutoTranslate(toDom(doc), toDom(article), { id: 41, body: "Hola amigos de todo el mundo, ¿qué tal?" },
    toDom(nodes), toDom(renderInto), { locale: "en", detect: async () => "es", request, moduleOn: () => true, enabled: () => on });
  await tick();
  assert.deepEqual(asked, [], "no translation request while the switch is off");
  const [offNote] = notes(article);
  assert.equal(offNote?.dataset.autoTranslate, "off");
  assert.equal(need(findByClass(need(offNote), "post-translation-label")).textContent,
    t("autoTranslate.offNote", { language: "Spanish" }));
  on = true;
  await need(findByClass(need(offNote), "post-translation-on")).fire("click");
  await tick();
  assert.deepEqual(asked, ["/api/posts/41/translation?from=es&to=en"]);
  const [note] = notes(article);
  assert.equal(note?.dataset.autoTranslate, undefined);
  assert.ok(nodes.every((node) => node.hidden), "the translation is showing");
  resetAutoTranslateState();
});

test("switch on: the translated note says AI and its off button puts every original back", async () => {
  let on = true;
  const asked: string[] = [];
  const request = async (p: string) => { asked.push(p); return { translation: { body: "Hello", from: "fr", to: "en" } }; };
  const options = { locale: "en", detect: async () => "fr", request, moduleOn: () => true, enabled: () => on };
  const one = cardWith(["Bonjour"]);
  const two = cardWith(["Salut"]);
  attachAutoTranslate(toDom(doc), toDom(one.article), { id: 51, body: "Bonjour tout le monde, ça va bien ?" },
    toDom(one.nodes), toDom(renderInto), options);
  attachAutoTranslate(toDom(doc), toDom(two.article), { id: 52, body: "Salut tout le monde, ça va bien ?" },
    toDom(two.nodes), toDom(renderInto), options);
  await tick();
  const [note] = notes(one.article);
  assert.equal(need(findByClass(need(note), "post-translation-label")).textContent,
    t("autoTranslate.translatedByAi", { language: "French" }));
  on = false;
  await need(findByClass(need(note), "post-translation-off")).fire("click");
  for (const card of [one, two]) {
    assert.equal(card.article.children.length, 2, "only the original and the off line are left");
    assert.ok(card.nodes.every((node) => !node.hidden));
    assert.equal(notes(card.article)[0]?.dataset.autoTranslate, "off");
  }
  assert.equal(asked.length, 2, "turning it off asks nothing new");
  resetAutoTranslateState();
});

test("applyTranslation's note keeps its toggle and adds the off button", () => {
  const { nodes } = cardWith(["Hola"]);
  const note = need(applyTranslation(doc, nodes, { body: "Hello", from: "es", to: "en" }, renderInto));
  assert.ok(findByClass(note, "post-translation-toggle"));
  assert.equal(findByClass(note, "post-translation-off").textContent, t("autoTranslate.turnOff"));
});

test("settings panel: a checkbox showing this device's choice", async () => {
  resetAutoTranslateState();
  const store = memoryStorage({ "wempo-auto-translate": "off" });
  const panel = createAutoTranslatePanel(toDom(doc), { storage: store }) as unknown as FakeNode;
  const box = need(findInput(panel));
  assert.equal(box.checked, false);
  box.checked = true;
  await box.fire("change");
  await tick();
  assert.equal(store.data.get("wempo-auto-translate"), "on");
  resetAutoTranslateState();
});

// ---- the server ------------------------------------------------------------------

test("route: members store their choice, /api/session carries it, account deletion removes it", async () => {
  const env = makeEnv();
  const db = env.__sqlite;
  const id = await seedUser(db, { username: "carla" });
  const session = forgeSession(db, id);
  const get = async () => (await (await call(env, AUTO_TRANSLATE_PATH, { session })).json<{ on: boolean }>()).on;
  assert.equal(await get(), true);
  const off = await call(env, AUTO_TRANSLATE_PATH, { method: "PUT", body: { on: false }, session });
  assert.equal(off.status, 200);
  assert.equal(await get(), false);
  const me = await (await call(env, "/api/session", { session })).json<{ user: { autoTranslate: boolean } }>();
  assert.equal(me.user.autoTranslate, false);
  assert.equal((await call(env, AUTO_TRANSLATE_PATH, { method: "PUT", body: { on: "no" }, session })).status, 400);
  assert.notEqual((await call(env, AUTO_TRANSLATE_PATH, { method: "PUT", body: { on: false } })).status, 200, "guests can't write");
  assert.equal((await call(env, "/api/me/delete", { method: "POST", session })).status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM site_settings WHERE key = ?").get("translate_off." + id)?.n, 0);
  await call(env, AUTO_TRANSLATE_PATH, { method: "PUT", body: { on: true }, session: forgeSession(db, await seedUser(db, { username: "dora" })) });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM site_settings WHERE key LIKE 'translate_off.%'").get()?.n, 0,
    "turning it back on leaves no row");
});

// ---- AI badges -------------------------------------------------------------------

test("AI badge: both agents are marked, by name on posts and by reason on desk flags", () => {
  assert.ok(isBotUsername("WemposClaude"));
  assert.ok(isBotUsername("WempoGPT"));
  assert.ok(!isBotUsername("wempogpt"), "exact stored names only");
  assert.equal(aiAgentForReason("WempoGPT first pass (Clef-flash): spam 0.9"), "WempoGPT");
  assert.equal(aiAgentForReason("WemposClaude review (spam): looks like spam"), "WemposClaude");
  assert.equal(aiAgentForReason("matched watched word"), null);
  const badge = createAiBadge(toDom(doc)) as unknown as FakeNode;
  assert.equal(badge.textContent, t("render.roleAi"));
  assert.equal((badge as unknown as { title: string }).title, t("render.roleAiTitle"));
  const log = createAutoModLog([
    { action: "report", target: { username: "spammer" }, reason: "WempoGPT first pass (Clef-flash): spam 0.9", createdAt: 0 },
    { action: "hide", target: { username: "rude" }, reason: "matched watched word", createdAt: 0 },
  ], toDom(doc)) as unknown as FakeNode;
  const [ai, rule] = Array.from(log.children);
  assert.ok(findByClass(need(ai), "role-badge-bot"));
  assert.equal(findByClass(need(rule), "role-badge-bot"), null);
});

test("AI agent names: lookalikes are caught, real names still fine", () => {
  assert.deepEqual([...AI_AGENT_USERNAMES].sort(), [...BOT_USERNAMES].sort(), "server and badge lists match");
  for (const name of ["WempoGPT", "wempogpt", "Wemp0GPT", "Wempo_GPT", "WEMPO-GPT", "WemposClaude", "WemposC1aude",
    "wemposclaude", "W\u0435mpoGPT", "Wempo\u200bGPT"]) {
    assert.ok(isAiAgentLookalike(name), name);
  }
  for (const name of ["wempo", "WempoFan", "Claude", "GPTlover", "carla"]) assert.ok(!isAiAgentLookalike(name), name);
});

test("wiring: post cards, user cards and profiles use the AI badge; Settings lists the panel", () => {
  for (const file of ["src/client/render.ts", "src/client/user-card.ts", "src/client/routes/profile.ts"]) {
    assert.match(read(file), /createAiBadge\(/, file);
  }
  assert.match(read("src/client/routes/feed.ts"), /createAutoTranslatePanel\(document/);
  assert.match(read("src/client/settings-groups.ts"), /"autoTranslate\.title"/);
  assert.doesNotMatch(read("public/js/auto-translate-pref.js"), /innerHTML|fetch\(/);
});

function need<T>(value: T | null | undefined): T {
  return value ?? assert.fail("missing");
}
function findInput(root: FakeNode): FakeNode | null {
  for (const child of Array.from(root.children)) {
    if (child.tagName?.toLowerCase() === "input") return child;
    const found = findInput(child);
    if (found) return found;
  }
  return null;
}
