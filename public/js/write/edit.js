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

// Changing your own post, right in its card. Pictures stay as they are.
import { deliver } from "../core/deliver.js";
import { el, main, setMessage } from "../core/dom.js";
import { form, submitButton, textareaField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { baseOf } from "../core/outbox.js";
import { rerender } from "../core/router.js";
import { moduleOptedIn } from "../core/site.js";
import { state } from "../core/state.js";
import { SPOILER_MASK } from "../shared/markdown-core.js";
import { longestText } from "./limits.js";
import { selectedIn } from "./quotes.js";

// The parts of a card that its text turns into; the editor stands in for them.
const TEXTS = [
  "post-body", "post-quote", "post-heading", "md-list", "post-body-fold", "post-mermaid", "post-translation-note", "post-codeblock", "code-toolbar",
  "polytoria-preview",
].map((name) => `:scope > .${name}`).join(", ");

const hiddenFor = new WeakMap();
const cardOf = ({ dataset }) => main().querySelector(`article[data-post-id="${CSS.escape(dataset.postId)}"]`);
const editorIn = (card) => card.querySelector(':scope > form[data-form="post-edit"]');
// A text box makes every line end "\n", whatever the post had.
const lines = (text) => text.replace(/\r\n?/g, "\n");

/** What this member wrote last: an edit that still waits counts (offline/marks.js). */
const wordsOf = (card) => card.waitingBody ?? card.postBody;

async function save(card, body) {
  const base = await baseOf(card.postBody, card.postEditedAt ?? null);
  const threadId = state.page.name === "post" ? state.page.id : null;
  if (!await deliver({ kind: "edit", target: Number(card.dataset.postId), threadId, body, base })) {
    if (editorIn(card)) close(card);
    return;
  }
  await rerender();
  setMessage(t("post.editSaved"));
}

function openEditor(card) {
  if (editorIn(card)) return;
  const { postId } = card.dataset;
  const editor = form("post-edit", [
    textareaField({
      id: `post-edit-${postId}-body`, name: "body", label: t("render.editPostLabel"), rows: 4, maxlength: longestText(), required: true, value: wordsOf(card),
      counter: true, shortcut: true, help: true,
    }),
    el("div", { class: "post-actions form-actions" }, submitButton(t("common.save")),
      el("button", { type: "button", class: "button button-quiet", icon: "x", data: { action: "cancel-edit", postId }, text: t("common.cancel") })),
  ]);
  editor.className = "edit-composer";
  editor.dataset.postId = postId;
  // Something hidden already (a drawing's source) stays hidden afterwards too.
  const shown = [...card.querySelectorAll(TEXTS)].filter((part) => !part.hidden);
  hiddenFor.set(editor, shown);
  if (shown.length) shown[0].before(editor);
  else card.append(editor);
  for (const part of shown) part.hidden = true;
  editor.elements.body.focus();
}

/** Where the selected words are in the post as it was typed, or -1 when that isn't clear. */
export function placeOf(body, selected) {
  const at = selected.includes(SPOILER_MASK) ? -1 : body.indexOf(selected);
  return body.indexOf(selected, at + 1) === -1 ? at : -1;
}

/** Only the words you selected (module fast-edit). False: they couldn't be found, so it takes the whole editor. */
async function editSelected(card, selected) {
  const words = wordsOf(card);
  const at = placeOf(words, selected);
  if (at === -1) return false;
  const next = globalThis.prompt(t("fastEdit.prompt"), selected);
  if (next !== null && next !== selected) await save(card, words.slice(0, at) + next + words.slice(at + selected.length));
  return true;
}

async function edit(button) {
  const card = cardOf(button);
  if (typeof card?.postBody !== "string") return;
  const selected = moduleOptedIn("fast-edit") ? selectedIn(card) : "";
  if (selected) {
    if (await editSelected(card, selected)) return;
    setMessage(t("fastEdit.useFullEditor"));
  }
  openEditor(card);
}

function close(card) {
  const editor = editorIn(card);
  for (const part of hiddenFor.get(editor)) part.hidden = false;
  editor.remove();
  card.querySelector('[data-action="edit-post"]')?.focus();
}

function cancel(button) {
  const card = cardOf(button);
  const editor = card && editorIn(card);
  if (!editor) return;
  if (lines(editor.elements.body.value) !== lines(wordsOf(card)) && !globalThis.confirm(t("render.discardEditConfirm"))) return;
  close(card);
}

export const ACTIONS = { "edit-post": edit, "cancel-edit": cancel };
export const FORMS = { "post-edit": (editor, text) => save(cardOf(editor), text("body")) };
