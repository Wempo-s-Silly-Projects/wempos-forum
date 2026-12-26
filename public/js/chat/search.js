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

// Searching inside one conversation. The server looks and hides spoilers in
// what it answers; pressing a result jumps to the message.
import { api } from "../core/api.js";
import { el, isPickingWord } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { shortTimeAgo } from "../core/time.js";

const QUERY_MIN = 2;
const QUERY_MAX = 100;
const TYPING_MS = 300;

/** The text in pieces, [text, found]. Some letters change length in lower case; then nothing is marked. */
export function markedPieces(text, query) {
  const [low, wanted] = [text.toLowerCase(), query.trim().toLowerCase()];
  if (!wanted || low.length !== text.length) return [[text, false]];
  const pieces = [];
  let from = 0;
  for (let at = low.indexOf(wanted); at !== -1; at = low.indexOf(wanted, from)) {
    pieces.push([text.slice(from, at), false], [text.slice(at, at + wanted.length), true]);
    from = at + wanted.length;
  }
  return [...pieces, [text.slice(from), false]].filter(([piece]) => piece);
}

const result = ({ id, authorUsername, createdAt, maskedExcerpt }, query, jump) =>
  el("button", { type: "button", class: "chat-widget-search-hit", on: { click: () => jump(Number(id)) } },
    el("span", { class: "chat-widget-search-who", text: authorUsername ?? "" }),
    el("span", { class: "chat-widget-search-time", text: shortTimeAgo(createdAt) }),
    el("span", { class: "chat-widget-search-excerpt" },
      markedPieces(maskedExcerpt ?? "", query).map(([text, found]) => (found ? el("mark", { class: "search-hit", text }) : text))));

/** path: the conversation's address. jump(id): show that message. */
export function searchBox(path, jump) {
  const input = el("input", { type: "search", class: "chat-widget-search-input", maxlength: QUERY_MAX, "aria-label": t("chat.searchLabel"), placeholder: t("chat.searchPlaceholder") });
  const results = el("div", { class: "chat-widget-search-results" });
  let latest = 0;
  let timer = null;

  async function search() {
    clearTimeout(timer);
    latest += 1;
    const [mine, query] = [latest, input.value.trim()];
    // Nothing to say when it fails: the box stays and typing tries again.
    const answer = query.length < QUERY_MIN ? null : await api(`${path}/search?${new URLSearchParams({ q: query })}`).catch(() => null);
    if (mine !== latest) return;
    const found = answer?.results.map((hit) => result(hit, query, jump)) ?? [];
    if (answer && !found.length) found.push(el("p", { class: "chat-widget-search-empty", text: t("chat.searchNoMatches") }));
    results.replaceChildren(...found);
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(search, TYPING_MS);
  });
  input.addEventListener("keydown", (event) => {
    if (isPickingWord(event)) return;
    if (event.key === "Enter") event.preventDefault();
    else if (event.key === "Escape" && input.value) {
      // Empties the box first; the next Escape closes the panel.
      event.preventDefault();
      input.value = "";
    } else return;
    search();
  });
  return el("div", { class: "chat-widget-search" }, input, results);
}
