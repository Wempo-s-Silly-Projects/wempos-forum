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

// v5.95 (owner plan items 1, 4, 6): a vendored Lucide icon set, one "More"
// (⋯) menu per post card, an icon composer toolbar, and pin/lock icons.
// Nothing is removed: every moved control keeps its data-action and name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { asFake, makeFakeDocument, toDom, type FakeNode } from "./helpers/fake-dom.ts";
import { mayKeepEnglish } from "./helpers/i18n-expectations.ts";

if (Reflect.get(globalThis, "speechSynthesis") === undefined) Reflect.set(globalThis, "speechSynthesis", { speak() {}, cancel() {}, getVoices: () => [] });
if (Reflect.get(globalThis, "SpeechSynthesisUtterance") === undefined) Reflect.set(globalThis, "SpeechSynthesisUtterance", function Utterance() {});

const { createPostCard, appendPostList, createSubReplyContainer } = await import("#client/render.js");
const { VENDOR_ICON_NAMES, vendorIcon } = await import("#client/icons.js");
const { organizePostActions, MOVED_ACTION_LABEL } = await import("#client/post-more.js");
const { createComposerToolbar } = await import("#client/composer-toolbar.js");
const { FORMAT_KINDS } = await import("#client/composer-format.js");
const { t } = await import("#client/i18n.js");

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const fakeDoc = makeFakeDocument();
const doc = toDom(fakeDoc);
const need = <T>(value: T | null | undefined, what = "value"): T => value ?? assert.fail(what);
const OWNER = { id: 1, username: "boss", role: "owner" };
const AUTHOR = { id: 9, username: "alice", role: null };
const MEMBER = { id: 3, username: "bob", role: null };
const ICON_DIR = new URL("../public/icons/lucide/", import.meta.url);

function rootPost(overrides: Record<string, unknown> = {}) {
  return {
    id: 12, body: "thread root", parent: null, visibility: "public", board: "general",
    createdAt: "2026-11-22T10:00:00.000Z", author: { id: 9, username: "alice", role: null, avatarUrl: null },
    likeCount: 1, dislikeCount: 0, viewerReaction: null, viewCount: 4, replyCount: 2, subReplyCount: 0,
    pinnedAt: null, locked: false, subscribed: false, viewerMuted: false,
    viewerBookmarked: false, ...overrides,
  };
}
const replyPost = (overrides: Record<string, unknown> = {}) => rootPost({
  id: 40, body: "a reply", parent: { id: 12, body: "thread root" }, publicLevel: 1, subscribed: undefined,
  viewerMuted: undefined, ...overrides,
});

// The client builders are typed for the real DOM; the tests drive them with fake nodes.
const postCard = (post: unknown, viewer: unknown) => asFake(createPostCard(post as never, doc, viewer as never));
const actionRow = (card: FakeNode) => need(card.querySelector(".post-actions"), "action row");
const more = (card: FakeNode) => card.querySelector(".post-more");
const trigger = (card: FakeNode) => need(card.querySelector(".post-more-toggle"), "More toggle");
const menu = (card: FakeNode) => need(card.querySelector(".post-more-menu"), "More menu");
const items = (card: FakeNode) => Array.from(menu(card).querySelectorAll("button"));
const nameOf = (node: FakeNode) => (node.getAttribute("aria-label") || node.textContent).trim();
const names = (root: FakeNode) => Array.from(root.querySelectorAll("button, a")).map(nameOf).sort();
const actionsIn = (root: FakeNode) => Array.from(root.querySelectorAll("button")).map((node) => node.dataset.action).filter(Boolean).sort();
const key = (name: string, extra: Record<string, unknown> = {}) => ({ key: name, preventDefault() {}, stopPropagation() {}, ...extra });
const resetFocus = (card: FakeNode) => {
  for (const node of [trigger(card), ...items(card)]) node.ownerFocused = false;
};
function organized(post: unknown, viewer: unknown) {
  const card = postCard(post, viewer);
  organizePostActions(doc, toDom(card));
  return card;
}

// --- vendored icon set -------------------------------------------------------

test("the Lucide set is vendored verbatim with its upstream LICENSE and a REUSE override", () => {
  const files = readdirSync(ICON_DIR);
  assert.ok(files.includes("LICENSE"), "upstream LICENSE beside the SVGs");
  const license = readFileSync(new URL("LICENSE", ICON_DIR), "utf8");
  assert.match(license, /^ISC License/);
  assert.match(license, /Lucide Icons and Contributors/);
  const svgs = files.filter((name) => name.endsWith(".svg")).map((name) => name.slice(0, -4)).sort();
  assert.deepEqual(svgs, [...VENDOR_ICON_NAMES].sort(), "only the icons in use are vendored");
  for (const name of svgs) {
    const svg = readFileSync(new URL(name + ".svg", ICON_DIR), "utf8");
    assert.match(svg, /^<svg\n {2}xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, name + " is upstream-shaped");
    assert.match(svg, /stroke="currentColor"/, name);
    assert.doesNotMatch(svg, /<script|\bon[a-z]+=|href=|<foreignObject/i, name + " is inert");
  }
  const reuse = read("REUSE.toml");
  const block = reuse.slice(reuse.indexOf('path = "public/icons/lucide/**"'));
  assert.ok(reuse.includes('path = "public/icons/lucide/**"'), "REUSE annotation for the folder");
  assert.match(block, /^path = "public\/icons\/lucide\/\*\*"\nprecedence = "override"\nSPDX-FileCopyrightText = "2026 Lucide Icons and Contributors"\nSPDX-License-Identifier = "ISC"/);
  assert.match(reuse, /SPDX-FileCopyrightText = \["2026 Lucide Icons and Contributors", "2013-present Cole Bemis"\]\nSPDX-License-Identifier = "ISC AND MIT"/,
    "Feather-derived icons carry the MIT notice too");
});

test("vendorIcon paints a decorative span from a same-origin mask; every icon has a CSS rule", () => {
  const css = read("public/styles.css");
  for (const name of VENDOR_ICON_NAMES) {
    const icon = asFake(vendorIcon(doc, name));
    assert.equal(icon.tagName, "SPAN");
    assert.equal(icon.getAttribute("aria-hidden"), "true");
    assert.equal(icon.className, "vicon vicon-" + name);
    assert.ok(css.includes(`.vicon-${name} { -webkit-mask-image: url("/icons/lucide/${name}.svg"); mask-image: url("/icons/lucide/${name}.svg"); }`),
      name + " CSS rule");
  }
  assert.throws(() => vendorIcon(doc, "nope"), /No such icon/);
  assert.match(css, /\.vicon \{[^}]*background-color: currentColor;/);
  const module = read("public/js/icons.js");
  assert.doesNotMatch(module, /\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML\(|fetch\(|XMLHttpRequest/);
});

// --- the per-post More menu -------------------------------------------------

test("Reply, Like and Quote stay visible as named icon buttons with tooltips", () => {
  const card = organized(replyPost(), MEMBER);
  const row = actionRow(card);
  const visible = Array.from(row.children);
  const like = visible.find((node) => node.dataset.value === "like");
  const reply = need(visible.find((node) => node.dataset.action === "reply-to"), "reply");
  const quote = need(visible.find((node) => node.dataset.action === "quote"), "quote");
  const named: [string, FakeNode | undefined, string | null][] = [["like", like, null], ["reply", reply, t("common.reply")], ["quote", quote, t("render.quote")]];
  for (const [label, node, expected] of named) {
    assert.ok(node, label + " is in the visible row");
    assert.ok(node.getAttribute("aria-label")?.trim(), label + " has an accessible name");
    assert.ok(String(node.title || node.getAttribute("title") || "").trim(), label + " has a tooltip");
    if (expected) assert.equal(node.getAttribute("aria-label"), expected);
  }
  assert.ok(String(reply.className).split(" ").includes("icon-button"));
  assert.ok(reply.querySelector(".vicon-reply"), "reply icon");
  assert.ok(quote.querySelector(".vicon-quote"), "quote icon");
  assert.equal(reply.textContent.trim(), "", "no visible word on the icon button");
});

test("More is a WAI-ARIA menu button, closed by default, holding every moved action", () => {
  const card = organized(rootPost(), AUTHOR);
  const toggle = trigger(card);
  const list = menu(card);
  assert.equal(toggle.tagName, "BUTTON");
  assert.equal(toggle.type, "button");
  assert.equal(toggle.getAttribute("aria-haspopup"), "menu");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(toggle.getAttribute("aria-controls"), list.id);
  assert.ok(list.id);
  assert.equal(toggle.getAttribute("aria-label"), t("threadActions.more"));
  assert.equal(toggle.title, t("threadActions.more"));
  assert.ok(toggle.querySelector(".vicon-ellipsis"));
  assert.equal(list.getAttribute("role"), "menu");
  assert.equal(list.getAttribute("aria-labelledby"), toggle.id);
  assert.equal(list.hidden, true);
  // Every moved action, by class or data-action.
  for (const cls of ["copy-link", "quote-card-action", "bookmark-toggle", "subscribe-toggle", "thread-mute-toggle"]) {
    assert.ok(list.querySelector("." + cls), cls + " is in More");
  }
  // Report shows for every signed-in viewer of a visible post, the author too.
  assert.deepEqual(actionsIn(list), ["delete-post", "edit-post", "report", "toggle-bookmark", "toggle-subscribe",
    "toggle-thread-mute"].sort());
  for (const item of items(card)) {
    assert.match(String(item.getAttribute("role")), /^menuitem(checkbox)?$/, nameOf(item));
    assert.equal(item.tabIndex, -1, nameOf(item) + " roves");
    assert.ok(nameOf(item), "named");
  }
  const bookmark = need(list.querySelector(".bookmark-toggle"), "bookmark");
  assert.equal(bookmark.getAttribute("role"), "menuitemcheckbox");
  assert.equal(bookmark.getAttribute("aria-checked"), "false");
  // The moved actions are no longer loose in the row.
  for (const node of Array.from(actionRow(card).children)) {
    assert.ok(!["toggle-bookmark", "edit-post", "delete-post", "report"].includes(node.dataset.action ?? ""));
  }
  assert.equal(MOVED_ACTION_LABEL, "threadActions.more");
});

test("report lands in More for a member; staff tools stay on the card", () => {
  const card = organized(rootPost(), MEMBER);
  assert.ok(actionsIn(menu(card)).includes("report"));
  const staff = organized(rootPost(), OWNER);
  const row = actionRow(staff);
  assert.ok(Array.from(row.children).some((node) => node.dataset.action === "thread-pin"));
});

test("nothing is removed: every control keeps its name and data-action after organizing", () => {
  const cases: [string, unknown, unknown][] = [
    ["guest root", rootPost(), null],
    ["member root", rootPost(), MEMBER],
    ["author root", rootPost(), AUTHOR],
    ["owner root", rootPost({ pinnedAt: "2026-11-22T00:00:00Z", locked: true }), OWNER],
    ["member reply", replyPost(), MEMBER],
    ["author reply", replyPost({ author: { id: 3, username: "bob", role: null, avatarUrl: null } }), MEMBER],
  ];
  for (const [label, post, viewer] of cases) {
    const before = postCard(post, viewer);
    const after = organized(post, viewer);
    const added = more(after) ? [t("threadActions.more")] : [];
    assert.deepEqual(names(after), [...names(before), ...added].sort(), label);
    assert.deepEqual(actionsIn(after), actionsIn(before), label);
  }
});

test("Enter, Space and ArrowDown open on the first item; ArrowUp opens on the last", () => {
  for (const opener of ["Enter", " ", "ArrowDown"]) {
    const card = organized(rootPost(), AUTHOR);
    let prevented = false;
    trigger(card).dispatch("keydown", key(opener, { preventDefault() { prevented = true; } }));
    assert.equal(menu(card).hidden, false, opener);
    assert.equal(trigger(card).getAttribute("aria-expanded"), "true", opener);
    assert.equal(items(card)[0]?.ownerFocused, true, opener + " focuses the first item");
    assert.equal(prevented, true, opener + " is handled");
    menu(card).dispatch("keydown", key("Escape"));
  }
  const card = organized(rootPost(), AUTHOR);
  trigger(card).dispatch("keydown", key("ArrowUp"));
  assert.equal(items(card).at(-1)?.ownerFocused, true);
  menu(card).dispatch("keydown", key("Escape"));
});

test("Escape closes and returns focus to the trigger; other keys rove the items", () => {
  const card = organized(rootPost(), AUTHOR);
  trigger(card).dispatch("keydown", key("Enter"));
  const list = items(card);
  resetFocus(card);
  menu(card).dispatch("keydown", key("ArrowDown", { target: list[0] }));
  assert.equal(list[1]?.ownerFocused, true, "ArrowDown moves to the next item");
  resetFocus(card);
  menu(card).dispatch("keydown", key("ArrowUp", { target: list[0] }));
  assert.equal(list.at(-1)?.ownerFocused, true, "ArrowUp wraps to the last item");
  resetFocus(card);
  menu(card).dispatch("keydown", key("End", { target: list[0] }));
  assert.equal(list.at(-1)?.ownerFocused, true);
  resetFocus(card);
  menu(card).dispatch("keydown", key("Home", { target: list.at(-1) }));
  assert.equal(list[0]?.ownerFocused, true);
  resetFocus(card);
  let stopped = false;
  menu(card).dispatch("keydown", key("Escape", { target: list[0], stopPropagation() { stopped = true; } }));
  assert.equal(menu(card).hidden, true);
  assert.equal(trigger(card).getAttribute("aria-expanded"), "false");
  assert.equal(trigger(card).ownerFocused, true, "focus back on More");
  assert.equal(stopped, true, "Escape stops at the menu");
  // Escape on the trigger of a closed menu lets the key through.
  let stoppedClosed = false;
  trigger(card).dispatch("keydown", key("Escape", { stopPropagation() { stoppedClosed = true; } }));
  assert.equal(stoppedClosed, false);
});

test("Tab closes the menu; a click toggles it; choosing an item closes it and refocuses More", () => {
  const card = organized(rootPost(), AUTHOR);
  trigger(card).dispatch("keydown", key("Enter"));
  menu(card).dispatch("keydown", key("Tab", { target: items(card)[0] }));
  assert.equal(menu(card).hidden, true);
  trigger(card).dispatch("click", { detail: 1 });
  assert.equal(menu(card).hidden, false);
  assert.equal(items(card)[0]?.ownerFocused, true);
  trigger(card).dispatch("click", { detail: 1 });
  assert.equal(menu(card).hidden, true);
  trigger(card).dispatch("click", { detail: 1 });
  resetFocus(card);
  const edit = items(card).find((node) => node.dataset.action === "edit-post");
  menu(card).dispatch("click", { target: edit });
  assert.equal(menu(card).hidden, true);
  assert.equal(trigger(card).ownerFocused, true);
});

test("opening one card's menu closes another's (one open menu at a time)", () => {
  const first = organized(rootPost(), AUTHOR);
  const second = organized(rootPost({ id: 13 }), AUTHOR);
  trigger(first).dispatch("keydown", key("Enter"));
  trigger(second).dispatch("keydown", key("Enter"));
  assert.equal(menu(first).hidden, true);
  assert.equal(menu(second).hidden, false);
  assert.notEqual(menu(first).id, menu(second).id, "ids are unique");
  menu(second).dispatch("keydown", key("Escape"));
});

test("live status regions stay outside the hidden menu so they are announced", () => {
  const card = organized(rootPost(), AUTHOR);
  const statuses = Array.from(need(more(card), "More").querySelectorAll("span")).filter((node) => node.getAttribute("role") === "status");
  assert.ok(statuses.length >= 1);
  for (const status of statuses) assert.ok(!menu(card).contains(status), "status outside the menu");
});

test("lists, sub-reply cascades and thread replies get the menu; the thread root keeps its grouped More", () => {
  const container = fakeDoc.createElement("main");
  appendPostList(toDom(container), [rootPost()] as never, doc, AUTHOR);
  assert.ok(container.querySelector(".post-more"), "feed card has More");
  const cascade = asFake(createSubReplyContainer(12, [replyPost({ publicLevel: 2 })] as never, doc, MEMBER));
  assert.ok(cascade.querySelector(".post-more"), "sub-reply has More");
  const route = read("public/js/routes/post.js");
  assert.match(route, /import \{ organizePostActions \} from "\.\.\/post-more\.js";/);
  assert.equal(route.match(/organizePostActions\(document, card\)/g)?.length, 1, "first paint");
  assert.match(read("public/js/reply-cards.js"), /organizePostActions\(document, card\)/, "older and live replies");
  assert.match(route, /if \(post\.parent\) organizePostActions\(document, rootCard\)/);
});

test("the menu drops over the page (no layout shift) and its targets are at least 24px", () => {
  const css = read("public/styles.css");
  assert.match(css, /\.post-more \{ position: relative;/);
  assert.match(css, /\.post-more-menu \{[^}]*position: absolute;/);
  assert.match(css, /\.post-more-menu\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.post-more-menu \[role\^="menuitem"\] \{[^}]*min-height: 2\.75rem;/);
  assert.match(css, /\.post-more-menu \.icon-button::after \{ content: attr\(aria-label\); \}/);
  // .icon-button is 2.5rem square (40px) and the composer tools 2.25rem.
  assert.match(css, /\.icon-button \{\n {2}width: 2\.5rem;\n {2}height: 2\.5rem;/);
  assert.match(css, /\.composer-tool \{\n {2}min-width: 2\.25rem;\n {2}min-height: 2\.25rem;/);
  const module = read("public/js/post-more.js");
  assert.doesNotMatch(module, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser/);
  assert.doesNotMatch(module, /localStorage|sessionStorage|indexedDB|\bapi\(|fetch\(/);
  assert.match(read("public/index.html"), /<link rel="modulepreload" href="\/js\/post-more\.js">/);
});

// --- pin and lock ---------------------------------------------------------------

test("staff Pin/Lock controls are named icon buttons; pinned and locked chips are icons", () => {
  const open = postCard(rootPost(), OWNER);
  const pin = need(Array.from(open.querySelectorAll("button")).find((node) => node.dataset.action === "thread-pin"), "pin");
  const lock = need(Array.from(open.querySelectorAll("button")).find((node) => node.dataset.action === "thread-lock"), "lock");
  assert.equal(pin.getAttribute("aria-label"), t("render.pin"));
  assert.equal(pin.title, t("render.pin"));
  assert.ok(pin.querySelector(".vicon-pin"));
  assert.equal(lock.getAttribute("aria-label"), t("threadLock.lock"));
  assert.equal(lock.title, t("threadLock.lock"));
  assert.ok(lock.querySelector(".vicon-lock"));
  for (const node of [pin, lock]) assert.ok(String(node.className).split(" ").includes("icon-button"));

  const shut = postCard(rootPost({ pinnedAt: "2026-11-22T00:00:00Z", locked: true }), OWNER);
  const unpin = need(Array.from(shut.querySelectorAll("button")).find((node) => node.dataset.action === "thread-unpin"), "unpin");
  const unlock = need(Array.from(shut.querySelectorAll("button")).find((node) => node.dataset.action === "thread-unlock"), "unlock");
  assert.equal(unpin.getAttribute("aria-label"), t("render.unpin"));
  assert.ok(unpin.querySelector(".vicon-pin-off"));
  assert.equal(unlock.getAttribute("aria-label"), t("threadLock.unlock"));
  assert.ok(unlock.querySelector(".vicon-lock-open"));

  const header = need(shut.querySelector(".post-header"), "header");
  const pinned = need(header.querySelector(".post-pinned"), "pinned chip");
  assert.ok(pinned.querySelector(".vicon-pin"));
  assert.equal(need(pinned.querySelector(".visually-hidden")).textContent, t("render.pinned"));
  const locked = need(header.querySelector(".post-locked"), "locked chip");
  assert.ok(locked.querySelector(".vicon-lock"));
  assert.equal(need(locked.querySelector(".visually-hidden")).textContent, t("threadLock.note"));
  assert.equal(locked.title, t("threadLock.note"));
  // A reply never carries a lock chip; an open thread has none.
  assert.equal(postCard(rootPost(), null).querySelector(".post-locked"), null);
  assert.equal(postCard(replyPost({ locked: true }), null).querySelector(".post-locked"), null);
});

// --- composer ------------------------------------------------------------------

test("the formatting toolbar shows icons, each with a name and a tooltip", () => {
  const field = fakeDoc.createElement("textarea");
  const toolbar = asFake(createComposerToolbar(toDom(field), doc, { emoji: false }));
  const buttons = Array.from(toolbar.children).filter((node) => node.tagName === "BUTTON");
  assert.equal(buttons.length, FORMAT_KINDS.length);
  for (const [index, button] of buttons.entries()) {
    const entry = need(FORMAT_KINDS[index], "format kind");
    assert.ok(VENDOR_ICON_NAMES.includes(entry.icon), entry.kind + " icon is vendored");
    assert.ok(button.querySelector(".vicon-" + entry.icon), entry.kind);
    assert.equal(button.getAttribute("aria-label"), t(entry.labelKey));
    assert.equal(button.title, t(entry.labelKey));
    assert.equal(button.textContent.trim(), "", entry.kind + " has no glyph text");
  }
});

test("attach images stays (Gallery is the shared library, not a per-post upload) and the row is iconified", () => {
  const composer = read("public/js/routes/composer.js");
  assert.match(composer, /attach\.dataset\.action = "composer-attach";/, "attach images is kept");
  assert.match(composer, /iconAction\("paperclip", t\("composer\.attachImagesLabel"\)\)/);
  assert.match(composer, /iconAction\("images", t\("composer\.gallery"\)\)/);
  assert.match(composer, /iconAction\("chart-column", t\("composer\.pollLabel"\)\)/);
  assert.doesNotMatch(composer, /t\("composer\.attachImages"\)\)|t\("composer\.poll"\)\)/);
});

test("the new labels exist in en and every locale, translated", () => {
  const files = readdirSync(new URL("../public/locales/", import.meta.url)).filter((name) => name.endsWith(".json"));
  const en = JSON.parse(read("public/locales/en.json"));
  for (const file of files) {
    const table = JSON.parse(read("public/locales/" + file));
    for (const name of ["composer.attachImagesLabel", "composer.pollLabel"]) {
      assert.equal(typeof table[name], "string", file + " " + name);
      assert.ok(table[name].trim(), file + " " + name);
      assert.doesNotMatch(table[name], /\p{Extended_Pictographic}/u, file + " " + name + " has no emoji");
      if (file !== "en.json" && !mayKeepEnglish(file, name)) assert.notEqual(table[name], en[name], file + " " + name + " is translated");
    }
  }
});


test("menu cleanup: a divider keeps report, edit and delete below the everyday items", () => {
  const card = organized(replyPost(), OWNER);
  const rows = Array.from(menu(card).children).filter((node) => node.getAttribute("role") !== "status");
  const at = rows.findIndex((node) => node.className === "post-more-divider");
  assert.ok(at > 0, "divider after the everyday items");
  assert.equal(need(rows[at]).getAttribute("role"), "separator");
  const actionOf = (node: FakeNode) => (node.tagName === "BUTTON" ? node : node.querySelector("button"))?.dataset.action;
  const risky = new Set(["report", "edit-post", "delete-post"]);
  assert.ok(rows.slice(0, at).every((node) => !risky.has(actionOf(node) ?? "")), "nothing risky above it");
  assert.ok(rows.slice(at + 1).length && rows.slice(at + 1).every((node) => risky.has(actionOf(node) ?? "")), "only risky below it");
  assert.ok(!items(card).includes(need(rows[at])), "the divider is not a menu item");
});
