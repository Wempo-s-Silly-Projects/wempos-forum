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

// The box you write in: for a post, a reply or a message.
import { form, textareaField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { moduleOn, moduleOptedIn } from "../core/site.js";
import { capsNote } from "./caps.js";
import { keepDraft } from "./drafts.js";
import { growWithText } from "./field.js";
import { longestText } from "./limits.js";
import { attachMentions } from "./mentions.js";
import { catchPictures, pictureParts } from "./pictures.js";
import { attachRichPaste } from "./rich-paste.js";
import { toolbar } from "./toolbar.js";

const FOR_POSTS = ["post-create", "reply"];

/**
 * name: the form's name; fields go above the box. "post-create" and "reply"
 * get everything a post can have. For those, put data-post-id, data-thread-id
 * and data-board on the form right after this call.
 */
export function composer({ name, id, label, value = "", maxlength, submitLabel = t("common.save"), fields = [] }) {
  if (!FOR_POSTS.includes(name)) return form(name, [...fields, textareaField({ id, name: "body", label, value, maxlength, counter: true, shortcut: true })], submitLabel);
  const box = textareaField({
    id, name: "body", label, value, rows: 4, maxlength: maxlength ?? longestText(), required: true, counter: true, shortcut: true, help: true,
  });
  const field = box.querySelector("textarea");
  const whole = form(name, [...fields, box, capsNote(field), ...pictureParts({ withPoll: name === "post-create" && moduleOn("polls") })], submitLabel);
  field.before(toolbar(field));
  attachMentions(field);
  attachRichPaste(field);
  growWithText(field);
  catchPictures(whole, field);
  // The caller says what it answers once it has the form.
  queueMicrotask(() => follow(whole, field));
  return whole;
}

/** The parts that depend on what's being answered. */
function follow(whole, field) {
  const { form: name, postId, threadId = postId, board } = whole.dataset;
  const ready = keepDraft(whole, field, `${name}:${postId ?? "new"}${board ? `:${board}` : ""}`);
  if (name === "post-create" && moduleOptedIn("topic-templates")) import("./templates.js").then(({ attachTemplates }) => attachTemplates(whole, field, ready)).catch(() => {});
  if (name === "reply" && postId === threadId && moduleOptedIn("composer-messages")) import("./hints.js").then(({ attachHints }) => attachHints(whole, field, postId)).catch(() => {});
}
