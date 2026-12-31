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

// Watched words: what a post may not say, and what happens when it does. They
// are plain words, never patterns.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { button, labelled, list, listEditor, muted, picker } from "./parts.js";

const PATH = "/api/admin/watched-words";
const ACTIONS = Object.freeze({ block: "block", require_approval: "requireApproval", flag: "flag", replace: "replace", link: "link" });
const actionLabel = (action) => t(`watchedWords.action.${ACTIONS[action]}`);
const needsReplacement = (action) => action === "replace" || action === "link";

/** [[action, words], ...] in the order above, without the empty ones. */
export const wordsByAction = (words) => Object.keys(ACTIONS)
  .map((action) => [action, list(words).filter((entry) => entry?.action === action && entry.word)])
  .filter(([, found]) => found.length);

const wordRow = (change) => ({ action, word, replacement }) => el("li", {},
  el("code", { text: word }), replacement && [el("span", { text: " → " }), el("code", { text: replacement })],
  button(t("watchedWords.remove"), "trash", change(() => api(`${PATH}?${new URLSearchParams({ action, word })}`, { method: "DELETE" })), "button-link"));

function watchedWordsPage(first) {
  const action = picker(Object.keys(ACTIONS).map((id) => [id, actionLabel(id)]), { class: "watched-words-action" });
  const word = el("input", { type: "text", maxlength: 50, name: "word" });
  const replacement = el("input", { type: "text", maxlength: 500, name: "replacement" });
  const replacementField = labelled("watched-words-field", t("watchedWords.replacement"), replacement);
  const follow = () => {
    replacementField.hidden = !needsReplacement(action.value);
    replacement.placeholder = action.value === "link" ? "https://" : "";
  };
  action.addEventListener("change", follow);
  follow();
  return listEditor({
    name: { panel: "watched-words-panel", form: "watched-words-form", status: "watched-words-status", list: "watched-words-list", listTag: "div" },
    intro: [muted(t("watchedWords.note"))],
    fields: [labelled("watched-words-field", t("watchedWords.actionLabel"), action), labelled("watched-words-field", t("watchedWords.word"), word), replacementField],
    addLabel: t("watchedWords.add"),
    add: async () => {
      const change = { action: action.value, word: word.value.trim(), replacement: needsReplacement(action.value) ? replacement.value.trim() : "" };
      await api(PATH, { method: "PUT", body: change });
      word.value = replacement.value = "";
      return t("watchedWords.saved");
    },
    load: () => api(PATH),
    rows: ({ words }, { change }) => wordsByAction(words).map(([name, found]) => el("section", { class: "watched-words-group" },
      el("h4", { text: actionLabel(name) }), el("ul", {}, found.map(wordRow(change))))),
    none: t("watchedWords.none"),
    failed: "watchedWords.failed",
    first,
  }).node;
}

export const watchedWords = { load: (ask) => ask(PATH), build: watchedWordsPage };
