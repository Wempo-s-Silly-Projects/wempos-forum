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

// Runs in public/offline.html, which the service worker answers with when a
// page can't be reached. It shows this browser's own saved copies: the post in
// the address, else the list, and what waits to go out. A member can write
// here too: it joins the line, and goes out when the real page is back.
import { boardChoices } from "../core/boards.js";
import { el } from "../core/dom.js";
import { inputField, selectField, textareaField } from "../core/forms.js";
import { i18nReady, t } from "../core/i18n.js";
import { currentOwner, lineKey, resumeOwner, savedThread, savedThreads } from "../core/offline-store.js";
import { waiting, writeDown } from "../core/outbox.js";
import { pageAt } from "../shared/routes.js";
import { lineActions } from "./line.js";
import { plainCard, savedList, savedPost, waitingBox, waitingCards } from "./view.js";

// Some browsers say "online" for a moment while a page opens without a line.
const SETTLE_MS = 300;
const main = document.querySelector("#main");
const said = el("p", { class: "form-note", role: "status" });

/** The box to write in: a new post, or a reply to the saved post. */
function writer(threadId) {
  const isReply = threadId !== null;
  const button = el("button", { type: "submit", class: "button button-primary", icon: "send", text: t("offline.putInLine") });
  const form = el("form", { class: "panel offline-writer" },
    textareaField({ id: "offline-body", name: "body", label: t(isReply ? "post.replyPlaceholder" : "feed.composerLabel"), rows: 4 }),
    !isReply && selectField({ id: "offline-board", name: "board", label: t("composer.category"), options: boardChoices(null) }),
    inputField({ id: "offline-pictures", name: "pictures", type: "file", label: t("composer.attachImagesLabel"), multiple: true, accept: "image/*" }),
    button, said);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    try {
      const [{ addPictures }, { prepareImageUploads }] = await Promise.all([import("../core/composer-files.js"), import("../core/upload-prep.js")]);
      const { body, board, pictures } = form.elements;
      const { files, notices } = addPictures([], pictures.files);
      if (notices.length) throw new Error(notices.join(" "));
      if (!body.value.trim() && !files.length) throw new Error(t("offline.nothingWritten"));
      const content = isReply ? { kind: "reply", target: threadId, threadId } : { kind: "post", board: board.value };
      const ready = await prepareImageUploads(files);
      await writeDown({ ...content, body: body.value, gifs: [] }, ready).catch(() => { throw new Error(t("offline.notKept")); });
      form.reset();
      await paint();
      said.textContent = t("offline.queued");
    } catch (error) {
      said.textContent = error.message;
    }
    button.disabled = false;
  });
  return form;
}

let box = null; // kept between two looks, with whatever is typed in it
const actions = lineActions({ redraw: () => paint(), failed: (text) => { said.textContent = text; } });

async function paint() {
  const { name, id } = pageAt(location.pathname, location.search);
  const saved = name === "post" ? await savedThread(id) : null;
  const items = await waiting();
  const canWrite = currentOwner() && await lineKey();
  if (canWrite) box ??= writer(saved ? id : null);
  if (saved) {
    const here = items.filter((item) => item.threadId === id);
    main.replaceChildren(...savedPost(saved, plainCard), ...waitingCards(here, actions), ...(box ? [box] : []), ...waitingBox(items.filter((item) => !here.includes(item)), actions));
  } else main.replaceChildren(...waitingBox(items, actions), ...(box ? [box] : []), ...savedList(await savedThreads(), { isMissing: name === "post" }));
}

addEventListener("online", () => setTimeout(() => { if (navigator.onLine) location.reload(); }, SETTLE_MS));
await i18nReady();
await resumeOwner();
await paint();
