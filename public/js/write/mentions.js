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

// "@" and a letter in a box brings up members to pick from. The arrows go
// through them, Enter or Tab picks, Escape closes.
import { api } from "../core/api.js";
import { el, isPickingWord } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { replaceRange } from "./field.js";

const MOST_SHOWN = 6;
const WAIT_MS = 200;
const LONGEST = 100;
// The same names the server notifies (api/core/mentions.js).
const NAME_AT_END = /(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_]+)$/;

/** The "@name" the caret is in: { start, name }, or null. */
export function mentionAt(text, caret) {
  const before = text.slice(0, caret);
  const name = NAME_AT_END.exec(before)?.[1];
  return name && name.length <= LONGEST ? { start: before.length - name.length - 1, name: name.toLowerCase() } : null;
}

// The name itself, then names that start with it, have it in them, or only
// have its letters.
function closeness(username, wanted) {
  if (username === wanted) return 0;
  if (username.startsWith(wanted)) return 1;
  return username.includes(wanted) ? 2 : 3;
}

/** The best few. scores: a Map from username to how well it fits (bigger is better); without it, whole matches only. */
export function bestMatches(users, wanted, scores = null) {
  const rows = users.map(({ username }) => ({ username, tier: closeness(username.toLowerCase(), wanted), score: scores?.get(username) }));
  return rows.filter(({ tier, score }) => (scores ? score !== undefined : tier < 3))
    .sort((a, b) => a.tier - b.tier || (b.score ?? 0) - (a.score ?? 0) || (a.username.toLowerCase() < b.username.toLowerCase() ? -1 : 1))
    .slice(0, MOST_SHOWN).map(({ username }) => username);
}

async function rank(users, wanted) {
  const { default: fuzzysort } = await import("/js/vendor/fuzzysort.min.js").catch(() => ({}));
  const scores = fuzzysort && new Map(fuzzysort.go(wanted, users, { key: "username", threshold: 0 }).map(({ obj, score }) => [obj.username, score]));
  return bestMatches(users, wanted, scores ?? null);
}

export function attachMentions(field) {
  const id = `${field.id || "composer"}-mentions`;
  const list = el("ul", { id, class: "mention-picker", role: "listbox", "aria-label": t("mentions.listLabel"), hidden: true });
  field.after(list);
  // A text box may not say aria-expanded, but it may say what it opens.
  for (const [name, value] of Object.entries({ "aria-autocomplete": "list", "aria-haspopup": "listbox", "aria-controls": id })) field.setAttribute(name, value);

  let names = [];
  let active = 0;
  let timer = 0;
  // Counts up with every key press, so a slow answer never covers a newer one.
  let turn = 0;

  function paint() {
    list.replaceChildren(...names.map((name, index) => el("li", {
      id: `${id}-${index}`, class: "mention-option", role: "option", "aria-selected": String(index === active),
      // On mousedown: by the time it's a click, the box has lost the keyboard.
      on: { mousedown: (event) => { event.preventDefault(); pick(index); } },
    }, `@${name}`)));
    list.hidden = names.length === 0;
    if (names.length) field.setAttribute("aria-activedescendant", `${id}-${active}`);
    else field.removeAttribute("aria-activedescendant");
  }
  function show(next) {
    names = next;
    active = 0;
    paint();
  }
  function close() {
    turn += 1;
    clearTimeout(timer);
    if (names.length) show([]);
  }
  function pick(index) {
    const name = names[index];
    const mention = mentionAt(field.value, field.selectionStart);
    close();
    if (mention) replaceRange(field, mention.start, field.selectionStart, `@${name} `);
  }
  async function search(wanted) {
    const mine = turn;
    // No answer just means no list; typing goes on.
    const found = await api(`/api/search?q=${encodeURIComponent(wanted)}`).then(({ users }) => rank(users, wanted)).catch(() => []);
    if (mine === turn) show(found);
  }

  field.addEventListener("input", () => {
    const mention = mentionAt(field.value, field.selectionStart);
    if (!mention) {
      close();
      return;
    }
    turn += 1;
    clearTimeout(timer);
    timer = setTimeout(() => search(mention.name), WAIT_MS);
  });
  field.addEventListener("blur", close);
  field.addEventListener("keydown", (event) => {
    if (!names.length || isPickingWord(event) || event.ctrlKey || event.metaKey) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      active = (active + step + names.length) % names.length;
      paint();
    } else if (event.key === "Enter" || event.key === "Tab") pick(active);
    else if (event.key === "Escape") close();
    else return;
    event.preventDefault();
  });
}
