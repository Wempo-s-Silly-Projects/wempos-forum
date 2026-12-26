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

// The post on its own page: like, share and "more" in the row, and everything
// else sorted into groups in "more".
import { disclosure, el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { icon, menuIcon } from "../core/icons.js";

const GROUPS = { following: "threadActions.following", sharing: "threadActions.sharing", post: "threadActions.thisPost" };
const STAFF_ACTIONS = ["thread-pin", "thread-unpin", "thread-lock", "thread-unlock", "suggestion-status", "banner-set", "banner-clear", "thread-unlist", "thread-relist", "post-notice-edit"];
// Clicking one of these turns it into its opposite.
const OPPOSITE = Object.fromEntries([["thread-pin", "thread-unpin"], ["thread-lock", "thread-unlock"], ["banner-set", "banner-clear"], ["thread-unlist", "thread-relist"]]
  .flatMap(([one, other]) => [[one, other], [other, one]]));
// Buttons with only words get a picture in here.
const EXTRA_ICONS = [[".thread-mute-toggle", "bell-off"], [".quote-card-action", "message-square-quote"]];

function slotOf(node) {
  if (node.matches(".view-count, .reply-count")) return "chips";
  if (node.dataset.action === "reaction") return "reactions";
  if (STAFF_ACTIONS.includes(node.dataset.action)) return "staff";
  if (node.matches(".subscribe-toggle, .thread-mute-toggle, .bookmark-toggle")) return "following";
  return node.matches(".copy-link-wrap") ? "sharing" : "post";
}

const box = (kind, postId, label, picture, ...content) => disclosure({
  id: `thread-${kind}-${postId}`, label: [picture && icon(picture), label].filter(Boolean),
  wrapClass: `thread-${kind}`, toggleClass: `button button-quiet thread-${kind}-toggle`, panelClass: `thread-${kind}-panel`,
}, ...content).wrap;

function group(name, postId, items) {
  for (const [selector, picture] of EXTRA_ICONS) items.find((item) => item.matches(selector))?.prepend(menuIcon(picture));
  const id = `thread-more-${postId}-${name}`;
  return el("div", { class: "thread-more-group", role: "group", "aria-labelledby": id, data: { group: name } },
    el("span", { class: "thread-more-group-label", id, text: t(GROUPS[name]) }), items);
}

/** share: the share button, or null. staffForms: what only staff gets, under their buttons. */
export function sortRootCard(card, { share = null, shareCopiesLink = false, staffForms = [] } = {}) {
  const { postId } = card.dataset;
  const row = card.querySelector(":scope > .post-actions");
  const slots = { reactions: [], chips: [], following: [], sharing: [], post: [], staff: [] };
  for (const node of row.children) {
    // The link to the page you're on, and a second way to copy its address, are only in the way.
    if (node.matches("a") || (shareCopiesLink && node.matches(".copy-link-wrap"))) continue;
    slots[slotOf(node)].push(node);
  }
  const staff = [...slots.staff, ...staffForms];
  const groups = Object.keys(GROUPS).filter((name) => slots[name].length).map((name) => group(name, postId, slots[name]));
  if (staff.length) groups.push(box("staff", postId, t("threadActions.staff"), "shield", staff));
  row.replaceChildren(...[slots.reactions, slots.chips, share, groups.length > 0 && box("more", postId, t("threadActions.more"), null, groups)].flat().filter(Boolean));
}

/** Tags arrive later: their form goes in with the post's own buttons. */
export function addTagEditor(card, editor) {
  const { postId } = card.dataset;
  const tags = box("tags", postId, t("threadActions.editTags"), "tag", editor);
  const own = card.querySelector(".thread-more-group[data-group='post']");
  if (own) own.append(tags);
  else card.querySelector(".thread-more-panel")?.prepend(group("post", postId, [tags]));
}

/** Puts something above a card's buttons. */
export const aboveButtons = (card, node) => card.querySelector(":scope > .post-actions").before(node);

const openAgain = (id) => {
  const toggle = document.querySelector(`[aria-controls="${CSS.escape(id)}"]`);
  if (toggle?.getAttribute("aria-expanded") === "false") toggle.click();
  return toggle;
};

/** The page was drawn again after a click in "more": opens it there again, with the keyboard on the same button. */
export function backToMore(button) {
  const panel = button.closest(".thread-more-panel");
  const fresh = panel && document.getElementById(panel.id);
  if (!fresh || fresh === panel) return;
  const more = openAgain(panel.id);
  const staff = button.closest(".thread-staff-panel");
  if (staff) openAgain(staff.id);
  const { action, status } = button.dataset;
  const same = (name) => [...fresh.querySelectorAll("button[data-action]")].find((node) => node.dataset.action === name && node.dataset.status === status);
  (same(action) ?? same(OPPOSITE[action]) ?? more).focus();
}
