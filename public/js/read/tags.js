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

// Tags as links, for the tag pages and the top of a post.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

const SLUG = /^[a-z0-9-]{2,24}$/;
export const usableTags = (tags) => (tags ?? []).filter(({ slug }) => SLUG.test(slug));

/** The tags as links, or null when there are none. */
export function tagChips(tags) {
  const shown = usableTags(tags);
  return shown.length ? el("ul", { class: "tag-chips", "aria-label": t("tags.chipsLabel") }, shown.map(({ slug, label }) =>
    el("li", { class: "tag-chip-item" }, el("a", { class: "tag-chip", href: `/tag/${slug}`, text: label ?? "" })))) : null;
}

const MOST_TAGS = 3;

/** The form to pick a post's tags, or null when there are none to pick. */
export function tagEditor(postId, tags, chosen) {
  const shown = usableTags(tags);
  if (!shown.length) return null;
  const option = ({ id, label }) => el("span", { class: "tag-editor-option" },
    el("input", { type: "checkbox", class: "tag-editor-box", name: "tagId", id: `tag-editor-${postId}-${id}`, value: id, checked: chosen.includes(id) }),
    el("label", { class: "tag-editor-label", for: `tag-editor-${postId}-${id}`, text: label ?? "" }));
  return el("form", { class: "tag-editor", data: { form: "thread-tags", postId } },
    el("fieldset", { class: "tag-editor-fields" }, el("legend", { class: "tag-editor-legend", text: t("tags.editLabel", { count: MOST_TAGS }) }), shown.map(option)),
    el("button", { type: "submit", class: "button button-quiet", icon: "save", text: t("common.save") }));
}
