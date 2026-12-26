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

// Sending a post or a reply.
import { api } from "../core/api.js";
import { setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { navigate, rerender } from "../core/router.js";
import { prepareImageUploads } from "../core/upload-prep.js";
import { finishDraft } from "./drafts.js";
import { attachedTo } from "./pictures.js";

const GONE = 410;
const CONFLICT = 409;
const OTHER_WORDS = /Idempotency-Key was already used for a different submission/i;

// Every try of the same post carries the same key, so a shaky connection
// can't post it twice. A changed post gets a new one.
const tries = new WeakMap();

/** What makes it the same post. Pictures count as they were picked, before they're made smaller. */
export const signature = ({ body, board = null, targetId = null, files, gifs }) =>
  JSON.stringify([body, board, targetId, files.map(({ name, size, type, lastModified }) => [name, size, type, lastModified]), gifs]);

function keyFor(form, draft) {
  const signed = signature(draft);
  if (tries.get(form)?.signed !== signed) tries.set(form, { signed, key: crypto.randomUUID() });
  return tries.get(form).key;
}

/** Plain JSON, or a form when there are pictures. */
export function requestBody({ body, board, gifs }, images) {
  if (!images.length && !gifs.length) return { body, ...(board ? { board } : {}) };
  const parts = new FormData();
  parts.append("body", body);
  if (board) parts.append("board", board);
  for (const image of images) parts.append("images", image, image.name);
  for (const id of gifs) parts.append("gifIds", id);
  return parts;
}

async function send(form, path, draft) {
  const idempotencyKey = keyFor(form, draft);
  const body = requestBody(draft, await prepareImageUploads(draft.files));
  try {
    const made = await api(path, { method: "POST", body, idempotencyKey });
    tries.delete(form);
    await finishDraft(form);
    return made;
  } catch (error) {
    if (error.status === GONE || (error.status === CONFLICT && OTHER_WORDS.test(error.message))) tries.delete(form);
    throw error;
  }
}

async function addPoll(postId, poll) {
  try {
    await api(`/api/posts/${postId}/poll`, { method: "POST", body: poll });
    return true;
  } catch {
    return false;
  }
}

async function sendPost(form, text) {
  const { files, gifs, poll } = attachedTo(form);
  const made = await send(form, "/api/posts", { body: text("body"), board: form.dataset.board || text("board") || null, files, gifs });
  const pollIsOn = !poll || await addPoll(made.id, poll);
  // A post that waits for staff can't be opened yet.
  await navigate(made.held ? "/" : `/posts/${made.id}`);
  setMessage(t(made.held ? "composer.postHeld" : pollIsOn ? "composer.postLive" : "composer.postLivePollFailed"));
}

async function sendReply(form, text) {
  const { files, gifs } = attachedTo(form);
  const targetId = Number(form.dataset.postId);
  const made = await send(form, `/api/posts/${targetId}/replies`, { body: text("body"), targetId, files, gifs });
  await rerender();
  setMessage(t(made.held ? "composer.replyHeld" : "composer.replyAdded"));
}

export const FORMS = { "post-create": sendPost, reply: sendReply };
