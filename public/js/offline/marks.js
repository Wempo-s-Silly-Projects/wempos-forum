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
// A card shows what this member did to it while that still waits to go out.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

const NOTE = "pending-note";

function press(button, isOn) {
  button.setAttribute("aria-pressed", String(isOn));
  button.classList.toggle("reaction-active", isOn);
}

// How a card looks once it went out. The next press starts from there.
const LOOKS = {
  reaction(card, { data }) {
    for (const button of card.querySelectorAll(":scope > .post-actions [data-action='reaction']")) {
      const isOn = button.dataset.value === data?.value;
      press(button, isOn);
      if (isOn) button.dataset.state = "active";
      else delete button.dataset.state;
    }
  },
  bookmark(card, { method }) {
    const isOn = method === "PUT";
    for (const button of card.querySelectorAll(":scope .bookmark-toggle")) {
      button.dataset.bookmarked = isOn ? "1" : "0";
      button.setAttribute("aria-pressed", String(isOn));
      button.setAttribute("aria-label", t(isOn ? "render.unsavePost" : "render.savePost"));
      button.title = button.getAttribute("aria-label");
    }
  },
  poll(card, { data }) {
    for (const button of card.querySelectorAll(":scope .poll-vote")) {
      const isOn = Number(button.dataset.optionId) === data?.optionId;
      button.setAttribute("aria-pressed", String(isOn));
      button.closest(".poll-row").classList.toggle("poll-row-yours", isOn);
    }
  },
};

const textOf = ({ kind, state }) => {
  if (state === "failed") return t("offline.markFailed");
  return t({ edit: "offline.markEdit", delete: "offline.markDelete" }[kind] ?? "offline.markWaiting");
};

/** Puts what waits on the cards in root; what's gone from the line goes from the cards. */
export function markCards(root, items) {
  for (const card of root.querySelectorAll("article.post-card[data-post-id]")) {
    const mine = items.filter(({ target, kind }) => target === Number(card.dataset.postId) && !["reply", "poll"].includes(kind));
    for (const old of card.querySelectorAll(`:scope > .${NOTE}`)) old.remove();
    delete card.waitingBody;
    for (const item of mine) {
      if (item.kind === "edit") card.waitingBody = item.body;
      if (item.state === "waiting") LOOKS[item.slot]?.(card, item);
    }
    const last = mine.find(({ state }) => state === "failed") ?? mine.at(-1);
    if (last) card.append(el("p", { class: `${NOTE} form-note`, role: "note", text: textOf(last) }));
  }
}
