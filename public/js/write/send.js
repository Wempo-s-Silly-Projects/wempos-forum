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
import { deliver } from "../core/deliver.js";
import { setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { navigate, rerender } from "../core/router.js";
import { prepareImageUploads } from "../core/upload-prep.js";
import { emptyDraft, finishDraft, pauseDraft } from "./drafts.js";
import { attach, attachedTo } from "./pictures.js";

/** Answers what the forum said, or null when it waits; then the box is empty again. */
async function send(form, content) {
  const { files, gifs } = attachedTo(form);
  let made;
  try {
    // Once it's in the line it's no draft any more, or it could go out twice.
    made = await deliver({ ...content, gifs }, { files: await prepareImageUploads(files), onKept: () => pauseDraft(form) });
  } catch (error) {
    pauseDraft(form, false);
    throw error;
  }
  if (made) await finishDraft(form);
  else {
    attach(form, { files: [], gifs: [], waiting: [], poll: null });
    await emptyDraft(form);
  }
  return made;
}

async function sendPost(form, text) {
  const made = await send(form, { kind: "post", body: text("body"), board: form.dataset.board || text("board") || null, poll: attachedTo(form).poll });
  if (!made) return;
  // A post that waits for staff can't be opened yet.
  await navigate(made.held || !made.id ? "/" : `/posts/${made.id}`);
  setMessage(t(made.held ? "composer.postHeld" : made.isPollRefused ? "composer.postLivePollFailed" : "composer.postLive"));
}

async function sendReply(form, text) {
  const made = await send(form, { kind: "reply", body: text("body"), target: Number(form.dataset.postId), threadId: Number(form.dataset.threadId) });
  if (!made) return;
  await rerender();
  setMessage(t(made.held ? "composer.replyHeld" : "composer.replyAdded"));
}

export const FORMS = { "post-create": sendPost, reply: sendReply };
