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

// Shared drafts desk panel (Discourse-parity A8, module shared-drafts;
// api/shared-drafts.ts). Staff write a post together here; "publish" claims
// the draft (a short lease), sends it through the normal POST /api/posts as
// the publisher so every filter and limit still applies, then deletes it.
// All text goes in with textContent / .value.
import { api, fieldOf,                 } from "./api.js";
import { t } from "./i18n.js";

export const SHARED_DRAFTS_MODULE = "shared-drafts";
export const SHARED_DRAFTS_PATH = "/api/shared-drafts";
export const DRAFT_MAX_CHARS = 50_000; // admin-only: the staff cap (STAFF_BODY_MAX_CHARS)
                                                                                     
                                                                                                    
                                                                

/** The GET /api/shared-drafts answer, checked field by field. */
export function readDrafts(data         )             {
  const list = fieldOf(data, "drafts");
  const drafts = (Array.isArray(list) ? list : []).flatMap((row         )              => {
    const id = Number(fieldOf(row, "id"));
    const body = fieldOf(row, "body");
    if (!Number.isInteger(id) || id <= 0 || typeof body !== "string") return [];
    const board = fieldOf(row, "board");
    const author = fieldOf(row, "author");
    return [{ id, body, board: typeof board === "string" && board ? board : null, author: typeof author === "string" && author ? author : null }];
  });
  return { drafts, max: Number(fieldOf(data, "max")) || 50 };
}

function node                                       (doc          , tag   , className = "", text = "")                           {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

const messageOf = (error         )         => {
  const message = fieldOf(error, "message");
  return typeof message === "string" && message ? message : t("sidebarLinks.failed");
};

function createEditor(doc          , draft                  , request               , status             , reload            )              {
  const form = node(doc, "form", "shared-draft-form");
  const text = node(doc, "textarea", "shared-draft-body");
  text.maxLength = DRAFT_MAX_CHARS;
  text.rows = 5;
  text.required = true;
  text.value = draft?.body ?? "";
  text.setAttribute("aria-label", t("sharedDrafts.body"));
  const board = node(doc, "input", "shared-draft-board");
  board.type = "text";
  board.maxLength = 32;
  board.value = draft?.board ?? "";
  board.setAttribute("aria-label", t("sharedDrafts.board"));
  board.placeholder = t("sharedDrafts.board");
  const save = node(doc, "button", "button", t("common.save"));
  save.type = "submit";
  form.append(text, board, save);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    save.disabled = true;
    const payload = { body: text.value, board: board.value.trim() };
    const send = draft
      ? request(`${SHARED_DRAFTS_PATH}/${draft.id}`, { method: "PUT", body: payload })
      : request(SHARED_DRAFTS_PATH, { method: "POST", body: payload });
    send.then(() => {
      status.textContent = t("sidebarLinks.saved");
      reload();
    }).catch((error         ) => {
      status.textContent = messageOf(error);
    }).finally(() => {
      save.disabled = false;
    });
  });
  return form;
}

// Claim, publish through the normal composer endpoint, then delete the draft.
async function publish(draft           , request               )                {
  const claimed = await request         (`${SHARED_DRAFTS_PATH}/${draft.id}/claim`, { method: "POST" });
  const body = String(fieldOf(claimed, "body") ?? "");
  const board = fieldOf(claimed, "board");
  const payload                                   = { body };
  if (typeof board === "string" && board) payload.board = board;
  await request("/api/posts", { method: "POST", body: payload, idempotencyKey: `shared-draft-${draft.id}-${Date.now()}` });
  await request(`${SHARED_DRAFTS_PATH}/${draft.id}`, { method: "DELETE" });
}

/** The desk's shared-drafts panel. */
export function createSharedDraftsPanel(data         , doc           = globalThis.document, request                = api)              {
  const view = readDrafts(data);
  const box = node(doc, "div", "shared-drafts");
  const status = node(doc, "p", "shared-drafts-status");
  status.setAttribute("role", "status");
  const reload = ()       => {
    request         (SHARED_DRAFTS_PATH).then((fresh) => {
      box.replaceWith(createSharedDraftsPanel(fresh, doc, request));
    }).catch((error         ) => {
      status.textContent = messageOf(error);
    });
  };
  box.append(node(doc, "p", "muted", t("sharedDrafts.count", { count: view.drafts.length, max: view.max })));
  box.append(createEditor(doc, null, request, status, reload));
  const list = node(doc, "ul", "shared-drafts-list");
  for (const draft of view.drafts) {
    const item = node(doc, "li", "shared-draft");
    const meta = node(doc, "p", "muted", [draft.author, draft.board].filter(Boolean).join(" · "));
    const publishButton = node(doc, "button", "button", t("sharedDrafts.publish"));
    publishButton.type = "button";
    publishButton.addEventListener("click", () => {
      publishButton.disabled = true;
      publish(draft, request).then(() => {
        status.textContent = t("sharedDrafts.published");
        reload();
      }).catch((error         ) => {
        status.textContent = messageOf(error);
        publishButton.disabled = false;
      });
    });
    const removeButton = node(doc, "button", "button button-quiet", t("common.delete"));
    removeButton.type = "button";
    removeButton.addEventListener("click", () => {
      removeButton.disabled = true;
      request(`${SHARED_DRAFTS_PATH}/${draft.id}`, { method: "DELETE" }).then(reload).catch((error         ) => {
        status.textContent = messageOf(error);
        removeButton.disabled = false;
      });
    });
    item.append(meta, createEditor(doc, draft, request, status, reload), publishButton, removeButton);
    list.append(item);
  }
  box.append(list, status);
  return box;
}
