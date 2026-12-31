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

// What you typed stays until you send it: after a reload, a crash or a walk to
// another page. It's kept in this browser, and with the module server-drafts
// also on the forum, so it follows you to your other devices.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn } from "../core/site.js";
import { state } from "../core/state.js";
import { timeAgo } from "../core/time.js";
import { draftKey, forgetDraft, readDraft, saveDraft, wipeCount } from "./draft-store.js";
import { setText } from "./field.js";

const SAVE_AFTER_MS = 400;
// One request for a pause, not for every word.
const SEND_AFTER_MS = 1500;

const running = new WeakMap();

function later(wait, run) {
  let timer = 0;
  const stop = () => clearTimeout(timer);
  return { stop, start() { stop(); timer = setTimeout(run, wait); } };
}

// The forum's copy. It's only a copy: when a request fails, nothing happens.
function forumCopy(name) {
  if (!state.user || !moduleOptedIn("server-drafts")) return null;
  const path = `/api/drafts/${encodeURIComponent(name)}`;
  return {
    read: () => api(path).then((answer) => answer?.draft ?? null, () => null),
    save: (body) => api(path, { method: "PUT", body: { body } }).catch(() => {}),
    forget: () => api(path, { method: "DELETE" }).catch(() => {}),
  };
}

/**
 * Keeps this composer's text under `name` ("reply:42") and brings back what
 * was there. A board's template nobody touched (form.dataset.untouchedText)
 * isn't a draft. Settles once this browser's copy is back in the box.
 */
export async function keepDraft(form, field, name) {
  const key = draftKey(name, state.user?.id);
  const wipes = wipeCount();
  const forum = forumCopy(name);
  let live = true;
  let restoring = false;
  let notice = null;

  const mayWrite = () => live && wipes === wipeCount();
  const isDraft = () => field.value.trim() !== "" && field.value !== form.dataset.untouchedText;
  const here = later(SAVE_AFTER_MS, () => { if (mayWrite()) (isDraft() ? saveDraft(key, field.value) : forgetDraft(key)); });
  const there = later(SEND_AFTER_MS, () => { if (mayWrite()) (isDraft() ? forum.save(field.value) : forum.forget()); });
  function forget() {
    here.stop();
    there.stop();
    forum?.forget();
    return forgetDraft(key);
  }

  function restore({ body, savedAt }) {
    restoring = true;
    setText(field, body);
    restoring = false;
    delete form.dataset.untouchedText;
    notice?.remove();
    notice = el("div", { class: "draft-notice" },
      el("span", { class: "draft-notice-text", text: t("drafts.restored", { when: timeAgo(savedAt) }) }),
      el("button", { type: "button", class: "button button-quiet draft-notice-discard", icon: "trash", text: t("drafts.discard"), on: { click: discard } }));
    field.closest(".form-field").after(notice);
  }
  function discard() {
    if (!globalThis.confirm(t("drafts.discardConfirm"))) return;
    forget();
    notice.remove();
    restoring = true;
    setText(field, "");
    restoring = false;
    field.focus();
  }

  field.addEventListener("input", () => {
    if (restoring) return;
    here.start();
    if (forum) there.start();
  });
  running.set(form, {
    forget,
    keep: () => here.start(),
    finish() {
      live = false;
      return forget();
    },
  });

  const empty = field.value;
  const local = await readDraft(key);
  if (live && local && field.value === empty) restore(local);
  // Nobody waits for the forum's answer.
  if (forum) followForum(local);

  async function followForum(mine) {
    const before = field.value;
    const other = await forum.read();
    const untouched = field.value === before || field.value === form.dataset.untouchedText;
    if (!mayWrite() || !untouched) return;
    if (other && other.savedAt > (mine?.savedAt ?? 0) && other.body !== field.value) restore(other);
    else if (mine && mine.savedAt > (other?.savedAt ?? 0)) there.start();
  }
}

/** It was sent, so it's no draft any more, and what's still in the box isn't saved again. */
export const finishDraft = (form) => running.get(form)?.finish();

/** It's in the line of things to send, so its saved copy goes. isPaused false: it came back, so it's kept again. */
export const pauseDraft = (form, isPaused = true) => (isPaused ? running.get(form)?.forget() : running.get(form)?.keep());

/** Empties the box, and its draft with it. What's typed next is kept again. */
export async function emptyDraft(form) {
  setText(form.elements.body, "");
  await running.get(form)?.forget();
}
