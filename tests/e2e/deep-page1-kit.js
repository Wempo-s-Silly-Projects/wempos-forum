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

// Small helpers for the deep-page1 checks: a page that holds only what the
// check puts on it, and the forum's own functions, asked on that page.
/* global document, getComputedStyle */
import { Person } from "./browser.js";

const EXTRAS = "discourse-details,footnote,discourse-local-dates,checklist,hashtags,discourse-graphviz";

/** Runs a check on a page of its own; as: who's signed in there, nobody without it. */
export async function onAPage(label, check, { as, size, path = "/about" } = {}) {
  const person = await Person.open(label, as);
  await person.run(label, async () => {
    if (size) await person.page.setViewportSize(size);
    await person.goto(path);
    await check(person.page, person);
  });
}

/** What a function of one of the page's own files answers. */
export const answerOf = (page, path, name, ...words) => page.evaluate(async (call) => {
  const answer = await (await import(call.path))[call.name](...call.words);
  return answer instanceof Map ? [...answer] : answer;
}, { path, name, words });

/** Puts a text on the page the way a post card does, with the extras for text switched on. */
export const showText = (page, body, options = {}) => page.evaluate(async (call) => {
  let on = document.querySelector('meta[name="site-modules-on"]');
  if (!on) {
    on = Object.assign(document.createElement("meta"), { name: "site-modules-on" });
    document.head.append(on);
  }
  on.content = call.extras;
  const { renderText } = await import("/js/text/index.js");
  const card = document.createElement("article");
  card.id = "card";
  card.append(...renderText(call.body, call.options));
  document.querySelector("main").replaceChildren(card);
}, { body, options, extras: EXTRAS });

/** Puts pictures on the page the way a post does. */
export const showPictures = (page, attachments) => page.evaluate(async (pictures) => {
  const { emit } = await import("/js/core/bus.js");
  const box = Object.assign(document.createElement("div"), { className: "post-attachments" });
  document.querySelector("main").replaceChildren(box);
  emit("place", "attachments", box, { attachments: pictures });
}, attachments);

/** Whether a finger on the middle of it would really reach it; of every line, when it's a link that wraps. */
export const canBeReached = (locator) => locator.evaluate((node) => {
  const lines = [...node.getClientRects()].filter(({ width, height }) => width > 0 && height > 0);
  return lines.length > 0 && lines.every(({ left, top, width, height }) => {
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return hit === node || node.contains(hit);
  });
});

/** One computed style. */
export const styleOf = (locator, name) => locator.evaluate((node, wanted) => getComputedStyle(node).getPropertyValue(wanted), name);

/** How far the page can be pushed sideways. */
export const sidewaysRoom = (page) => page.evaluate(() => {
  const { scrollWidth, clientWidth } = document.documentElement;
  return Math.max(0, scrollWidth - clientWidth, document.body.scrollWidth - clientWidth);
});

/** Draws one post card on the page, the way every list does. settings: the forum's own, for this page only. */
export const showCard = (page, post, options = {}, settings = null) => page.evaluate(async (call) => {
  if (call.settings) {
    const meta = document.querySelector('meta[name="site-settings"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "site-settings" }));
    meta.content = JSON.stringify(call.settings);
  }
  const { postCard } = await import("/js/read/post-card.js");
  const card = postCard(call.post, call.options);
  document.querySelector("main").replaceChildren(card);
}, { post, options, settings });

/** A post as the server sends it. */
export const aPost = (more = {}) => ({
  id: 901, body: "a drawn post", board: "general", createdAt: "2026-01-02T03:04:05.000Z", lastActivityAt: "2026-01-02T03:04:05.000Z",
  author: { id: 71, username: "drawn_author", role: "member" }, likeCount: 0, dislikeCount: 0, replyCount: 0, viewCount: 0,
  visibility: "public", publicLevel: 0, parent: null, attachments: [], ...more,
});

export const focusIsOn = (locator) => locator.evaluate((node) => node === document.activeElement);

/** Switches optional modules on for this page only. */
export const switchOn = (page, ...modules) => page.evaluate((on) => {
  const meta = document.querySelector('meta[name="site-modules-on"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "site-modules-on" }));
  meta.content = on.join(",");
}, modules);

/** Answers the page's requests to one address with what the check says; answer(request) -> data, or [status, data]. */
export const played = (page, address, answer) => page.route((url) => url.pathname === address, async (route) => {
  const said = await answer(route.request());
  const [status, json] = Array.isArray(said) ? said : [200, said];
  await route.fulfill({ status, json });
});
