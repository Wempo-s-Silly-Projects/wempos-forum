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

// Post notices (Discourse-parity A9; opt-in module "post-notices"). The
// server decides who sees which notice (api/post-notices.ts); this only
// paints the one it sent, as plain text, above the post body. Staff get a
// "notice" control that writes or clears a custom one. Never markup.
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const POST_NOTICES_MODULE = "post-notices";
export const postNoticesOn = (doc = globalThis.document) => siteModuleOptedIn(POST_NOTICES_MODULE, doc);

// The words for a notice payload, or "" for anything unknown.
/** The notice a post carries, as the feed sends it. */
                             
                
                 
 

/** The parts of a post the notice helpers read. */
                             
               
                             
                                        
 

export function noticeText(notice                               , authorName          = "")         {
  if (!notice || typeof notice !== "object") return "";
  const name = String(authorName || "");
  if (notice.type === "new_user") return t("postNotices.newUser", { name });
  if (notice.type === "returning_user") return t("postNotices.returningUser", { name });
  if (notice.type === "custom") return String(notice.text ?? "");
  return "";
}

// <p class="post-notice post-notice-<type>" role="note">, or null.
export function createPostNotice(document          , post                               )                              {
  const text = noticeText(post?.notice, post?.author?.username);
  if (!text) return null;
  const node = document.createElement("p");
  node.className = "post-notice post-notice-" + String(post?.notice?.type);
  node.setAttribute("role", "note");
  node.textContent = text;
  return node;
}

// The staff control: data-notice-text carries the current custom text so the
// prompt starts from it.
export function createPostNoticeButton(document          , post            )                    {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button button-quiet";
  button.textContent = t("postNotices.edit");
  button.dataset.action = "post-notice-edit";
  button.dataset.postId = String(post.id);
  button.dataset.noticeText = post?.notice?.type === "custom" ? String(post.notice.text ?? "") : "";
  return button;
}

// What the prompt answer means: null = cancelled or unchanged, "" = clear,
// anything else = save that text.
export function planNoticeEdit(current         , answer         )                {
  if (answer === null || answer === undefined) return null;
  const next = String(answer).trim();
  if (next === String(current ?? "").trim()) return null;
  return next;
}
