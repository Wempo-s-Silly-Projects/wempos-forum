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

// The small card that opens under a name in a post (module user-card). One card
// at a time. members/index.js hears the clicks and the Escape key and calls in.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { avatar, botChip, isBot, profileHref, roleChip } from "../core/people.js";
import { moduleOn } from "../core/site.js";
import { state } from "../core/state.js";
import { longDate } from "./bits.js";

// The same name again within a minute doesn't ask again.
const KEEP_MS = 60_000;
const answers = new Map();
let open = null;

function read(username) {
  const key = username.toLowerCase();
  const kept = answers.get(key);
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.reply;
  const reply = api(`/api/user-card/${encodeURIComponent(username)}`);
  answers.set(key, { at: Date.now(), reply });
  reply.catch(() => answers.delete(key));
  return reply;
}

export function closeCard({ focus = true } = {}) {
  if (!open) return;
  const { card, trigger } = open;
  open = null;
  card.remove();
  if (focus) trigger.focus();
}

/** A click somewhere else on the page puts the card away. */
export function closeIfOutside(target) {
  if (open && !open.card.contains(target) && !open.trigger.contains(target)) closeCard({ focus: false });
}

export const forgetCards = () => answers.clear();

function content({ id, username, avatarUrl, role, minimal, reason, bio, joinedAt, postCount, self }) {
  const close = el("button", { type: "button", class: "button button-quiet user-card-close", "aria-label": t("common.close"), text: "×", on: { click: () => closeCard() } });
  const head = el("div", { class: "user-card-head" },
    avatar({ username, avatarUrl, role: minimal ? null : role }, { class: "avatar user-card-avatar", alt: "" }),
    el("div", { class: "user-card-names" }, el("strong", { class: "user-card-name", text: `@${username}` }),
      !minimal && [roleChip(role), isBot(username) && botChip()]),
    close);
  // Private, blocked or banned: the server sends no more than the name.
  if (minimal) return [head, el("p", { class: "user-card-note", text: t(reason === "private" ? "userCard.private" : "userCard.unavailable") })];
  const count = Number(postCount);
  return [
    head,
    bio && el("p", { class: "user-card-bio", text: bio }),
    el("p", { class: "user-card-facts" },
      el("span", { class: "user-card-joined", text: t("profile.joined", { date: longDate(joinedAt) }) }),
      // No number at all where counts are kept from the reader.
      postCount != null && Number.isFinite(count) && el("span", { class: "user-card-posts", text: tn("userCard.posts", count) })),
    el("div", { class: "user-card-actions" },
      el("a", { class: "button button-secondary", href: profileHref(username), text: t("userCard.viewProfile") }),
      state.user && !self && moduleOn("chat") && el("button", {
        type: "button", class: "button button-secondary", data: { action: "message-member", userId: id }, text: t("userCard.message"),
        on: { click: () => closeCard({ focus: false }) },
      })),
  ].filter(Boolean);
}

/** Opens the card, or closes it when it was this name's. */
export async function toggleCard(trigger, username) {
  const again = open?.trigger === trigger;
  closeCard({ focus: again });
  if (again) return;
  const status = el("p", { class: "user-card-status", "aria-live": "polite", text: t("common.loading") });
  const card = el("div", { class: "user-card", role: "dialog", tabIndex: -1, "aria-label": t("userCard.label", { name: username }) }, status);
  open = { card, trigger };
  (trigger.closest(".post-author") ?? trigger).after(card);
  card.focus();
  try {
    const person = await read(username);
    card.replaceChildren(...content(person));
  } catch {
    status.textContent = t("userCard.error");
  }
}
