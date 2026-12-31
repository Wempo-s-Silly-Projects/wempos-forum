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
import { emit } from "../core/bus.js";
import { uploadBody } from "../core/composer-files.js";
import { setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { isNetworkFailure, queueReply } from "../core/outbox.js";
import { navigate, rerender } from "../core/router.js";
import { keepsPictureSizes } from "../core/site.js";
import { prepareImageUploads } from "../core/upload-prep.js";
import { emptyDraft, finishDraft } from "./drafts.js";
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

// One picture after the other: a phone hasn't got room for three big ones at once.
async function smallerOnes(files) {
  if (!files.length || !keepsPictureSizes()) return [];
  const { smallerCopies } = await import("../core/picture-sizes.js");
  const sizes = [];
  for (const file of files) sizes.push(await smallerCopies(file));
  return sizes;
}

async function send(form, path, draft) {
  const idempotencyKey = keyFor(form, draft);
  const files = await prepareImageUploads(draft.files);
  const body = uploadBody({ ...draft, files, sizes: await smallerOnes(files) });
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

/** No line: the reply waits in this browser (core/outbox.js), under the key it was tried with. */
async function keepForLater(form, draft, noAnswer) {
  if (draft.files.length || draft.gifs.length) throw new Error(t("offline.picturesNeedSignal"));
  const threadId = Number(form.dataset.threadId);
  try {
    await queueReply({ threadId, targetId: draft.targetId, body: draft.body, key: keyFor(form, draft) });
  } catch {
    throw noAnswer; // this browser keeps nothing
  }
  tries.delete(form);
  await emptyDraft(form);
  const box = document.querySelector(".waiting-replies");
  if (box) emit("place", "waiting-replies", box, threadId);
  setMessage(t("offline.replyQueued"));
}

async function sendReply(form, text) {
  const { files, gifs } = attachedTo(form);
  const targetId = Number(form.dataset.postId);
  const draft = { body: text("body"), targetId, files, gifs };
  let made;
  try {
    made = await send(form, `/api/posts/${targetId}/replies`, draft);
  } catch (error) {
    if (!isNetworkFailure(error)) throw error;
    await keepForLater(form, draft, error);
    return;
  }
  await rerender();
  setMessage(t(made.held ? "composer.replyHeld" : "composer.replyAdded"));
}

export const FORMS = { "post-create": sendPost, reply: sendReply };
