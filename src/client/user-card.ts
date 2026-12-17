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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-client.json (docs/typescript.md)
// User cards (Discourse-parity D5; the "user-card" module, api/user-cards.ts).
// A plain click or tap on a post's author name or avatar opens a small card
// right under the author line instead of leaving the page (modifier and
// middle clicks still open the profile). One read per member, kept for a
// minute and shared by repeat clicks. Private, blocked and banned accounts
// get the minimal card (name, avatar, one line), with nothing else sent.
// Escape, the close button or a click outside closes it, and focus goes back
// to the name or avatar. textContent only; no animation.
import { api } from "./api.ts";
import { loadChatWidget } from "./chat-widget-loader.ts";
import { currentLocale, t, tn } from "./i18n.ts";
import { formatJoinedDate } from "./profile-extras.ts";
import { avatarSource, crownOwnerAvatar } from "./profile-identity.ts";
import { siteModuleOn, siteModuleOptedIn } from "./site-modules.ts";

export const USER_CARD_MODULE = "user-card";
export const CARD_TTL_MS = 60 * 1000;

export const userCardOn = (doc = globalThis.document) => siteModuleOptedIn(USER_CARD_MODULE, doc);

// cardCache({ request, now }) -> get(username): one read per member per
// CARD_TTL_MS, repeat clicks share the same promise; a failed read is
// forgotten so the next click retries.
export function cardCache({ request = api, now = () => Date.now() } = {}) {
  const entries = new Map();
  return {
    get(username) {
      const key = String(username).toLowerCase();
      const hit = entries.get(key);
      if (hit && now() - hit.at < CARD_TTL_MS) return hit.promise;
      const promise = request("/api/user-card/" + encodeURIComponent(username));
      entries.set(key, { at: now(), promise });
      promise.catch(() => entries.delete(key));
      return promise;
    },
    clear() { entries.clear(); },
  };
}

const ROLE_LABELS = { owner: "render.roleOwner", admin: "render.roleAdmin", bot: "render.roleBot" };

function text(doc, tag, className, value) {
  const node = doc.createElement(tag);
  node.className = className;
  node.textContent = value;
  return node;
}

// renderUserCard(doc, card, { viewer, chatOn, onMessage, onClose }) -> the
// card's inner nodes (header, details, actions) for card data from the API.
export function renderUserCard(doc, card, { viewer = null, chatOn = true, onMessage = null, onClose = null } = {}) {
  const nodes = [];
  const head = doc.createElement("div");
  head.className = "user-card-head";
  const avatar = doc.createElement("img");
  avatar.className = "avatar user-card-avatar";
  avatar.src = avatarSource(card.avatarUrl ?? null, card.username);
  avatar.alt = "";
  head.append(card.minimal ? avatar : crownOwnerAvatar(doc, avatar, card.role));
  const names = doc.createElement("div");
  names.className = "user-card-names";
  names.append(text(doc, "strong", "user-card-name", "@" + card.username));
  if (!card.minimal && ROLE_LABELS[card.role]) {
    names.append(text(doc, "span", "role-badge role-badge-" + card.role, t(ROLE_LABELS[card.role])));
  }
  head.append(names);
  if (onClose) {
    const close = text(doc, "button", "button button-quiet user-card-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", t("common.close"));
    close.addEventListener("click", onClose);
    head.append(close);
  }
  nodes.push(head);
  if (card.minimal) {
    nodes.push(text(doc, "p", "user-card-note", t(card.reason === "private" ? "userCard.private" : "userCard.unavailable")));
    return nodes;
  }
  if (card.bio) nodes.push(text(doc, "p", "user-card-bio", card.bio));
  const facts = doc.createElement("p");
  facts.className = "user-card-facts";
  facts.append(
    text(doc, "span", "user-card-joined", t("profile.joined", { date: formatJoinedDate(card.joinedAt, currentLocale()) })),
    text(doc, "span", "user-card-posts", tn("userCard.posts", Number(card.postCount) || 0)),
  );
  nodes.push(facts);
  const actions = doc.createElement("div");
  actions.className = "user-card-actions";
  const profile = text(doc, "a", "button button-secondary", t("userCard.viewProfile"));
  profile.href = "/users/" + encodeURIComponent(card.username);
  actions.append(profile);
  if (viewer && !card.self && chatOn && onMessage) {
    const message = text(doc, "button", "button button-secondary", t("userCard.message"));
    message.type = "button";
    message.addEventListener("click", () => onMessage(card));
    actions.append(message);
  }
  nodes.push(actions);
  return nodes;
}

async function openChatWith(card) {
  const thread = await api("/api/dm/threads", { method: "POST", body: { userId: card.id } });
  if (thread?.id == null) throw new Error(t("profile.chatFailed"));
  const { openChatThread } = await loadChatWidget();
  await openChatThread(thread.id);
}

let cache = null;
let open = null;

export function closeUserCard({ restoreFocus = true } = {}) {
  if (!open) return;
  const { panel, trigger, doc, onKey, onOutside } = open;
  open = null;
  doc.removeEventListener?.("keydown", onKey);
  doc.removeEventListener?.("click", onOutside, true);
  panel.remove();
  if (restoreFocus) trigger.focus?.();
}

// openUserCard(trigger, username, { doc, viewer, load }) -> the panel. Shows
// a loading line at once, then the card or an error line (never empty).
export function openUserCard(trigger, username, {
  doc = globalThis.document, viewer = null, load = (name) => (cache ??= cardCache()).get(name),
  chatOn = siteModuleOn("chat", doc), message = openChatWith,
} = {}) {
  closeUserCard({ restoreFocus: false });
  const author = trigger.closest?.(".post-author") ?? trigger;
  const panel = doc.createElement("div");
  panel.className = "user-card";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t("userCard.label", { name: username }));
  panel.tabIndex = -1;
  const status = text(doc, "p", "user-card-status", t("common.loading"));
  status.setAttribute("aria-live", "polite");
  panel.append(status);
  author.after(panel);
  const onKey = (event) => { if (event.key === "Escape") closeUserCard(); };
  const onOutside = (event) => {
    if (panel.contains?.(event.target) || trigger.contains?.(event.target)) return;
    closeUserCard({ restoreFocus: false });
  };
  open = { panel, trigger, doc, onKey, onOutside };
  doc.addEventListener("keydown", onKey);
  doc.addEventListener("click", onOutside, true);
  panel.focus?.();
  const onMessage = async (card) => {
    try {
      await message(card);
      closeUserCard({ restoreFocus: false });
    } catch (error) {
      status.textContent = error?.message || t("userCard.error");
      panel.append(status);
    }
  };
  const done = Promise.resolve().then(() => load(username)).then((card) => {
    if (open?.panel !== panel) return;
    panel.replaceChildren(...renderUserCard(doc, card, { viewer, chatOn, onMessage, onClose: () => closeUserCard() }));
  }, () => {
    if (open?.panel !== panel) return;
    status.textContent = t("userCard.error");
  });
  return { panel, done };
}

// userCardClick(event, { doc, viewer }) -> true when it opened a card (the
// caller then skips its own navigation). Plain left clicks only.
export function userCardClick(event, { doc = globalThis.document, viewer = null } = {}) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  // The name link or the avatar image, inside a post's author line.
  const trigger = event.target?.closest?.("a.author-name") ?? event.target?.closest?.("img");
  const author = trigger?.closest?.(".post-author");
  if (!author || !userCardOn(doc)) return false;
  const link = trigger.matches?.("a") ? trigger : author.querySelector(".author-name");
  const username = link?.textContent?.trim();
  if (!username) return false;
  event.preventDefault();
  if (open?.trigger === trigger) {
    closeUserCard();
    return true;
  }
  openUserCard(trigger, username, { doc, viewer });
  return true;
}
