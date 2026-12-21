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

// User cards (Discourse-parity D5; the "user-card" module, api/user-cards.ts).
// A plain click or tap on a post's author name or avatar opens a small card
// right under the author line instead of leaving the page (modifier and
// middle clicks still open the profile). One read per member, kept for a
// minute and shared by repeat clicks. Private, blocked and banned accounts
// get the minimal card (name, avatar, one line), with nothing else sent.
// Escape, the close button or a click outside closes it, and focus goes back
// to the name or avatar. textContent only; no animation.
import { api, fieldOf } from "./api.ts";
import { currentLocale, t, tn } from "./i18n.ts";
import { formatJoinedDate } from "./profile-extras.ts";
import { avatarSource, crownOwnerAvatar } from "./profile-identity.ts";
import { siteModuleOn, siteModuleOptedIn } from "./site-modules.ts";
import { createAiBadge, isBotUsername } from "./bots.ts";

export const USER_CARD_MODULE = "user-card";
export const CARD_TTL_MS = 60 * 1000;

// The card as /api/user-card/:name sends it (api/user-cards.ts).
export interface UserCard {
  id?: unknown;
  username: string;
  avatarUrl?: string | null;
  minimal?: boolean;
  reason?: string;
  role?: string;
  bio?: string | null;
  joinedAt?: string | null;
  postCount?: unknown;
  self?: boolean;
}

type CardRequest = (path: string) => Promise<UserCard>;
type CardLoad = (username: string) => Promise<UserCard>;

export interface RenderCardOptions {
  viewer?: unknown;
  chatOn?: boolean;
  onMessage?: ((card: UserCard) => unknown) | null;
  onClose?: (() => void) | null;
}

export interface OpenCardOptions {
  doc?: Document;
  viewer?: unknown;
  load?: CardLoad;
  chatOn?: boolean;
  message?: (card: UserCard) => Promise<void>;
}

interface OpenCard {
  panel: HTMLElement;
  trigger: HTMLElement;
  doc: Document;
  onKey: (event: KeyboardEvent) => void;
  onOutside: (event: MouseEvent) => void;
}

type OpenChatThread = (id: unknown) => Promise<void>;
const isOpenChatThread = (value: unknown): value is OpenChatThread => typeof value === "function";
const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null;
const isElement = (value: unknown): value is Element => isNode(value) && "closest" in value;

export const userCardOn = (doc: Document = globalThis.document): boolean => siteModuleOptedIn(USER_CARD_MODULE, doc);

// cardCache({ request, now }) -> get(username): one read per member per
// CARD_TTL_MS, repeat clicks share the same promise; a failed read is
// forgotten so the next click retries.
export function cardCache({ request = api, now = () => Date.now() }: { request?: CardRequest; now?: () => number } = {}) {
  const entries = new Map<string, { at: number; promise: Promise<UserCard> }>();
  return {
    get(username: string): Promise<UserCard> {
      const key = String(username).toLowerCase();
      const hit = entries.get(key);
      if (hit && now() - hit.at < CARD_TTL_MS) return hit.promise;
      const promise = request("/api/user-card/" + encodeURIComponent(username));
      entries.set(key, { at: now(), promise });
      promise.catch(() => entries.delete(key));
      return promise;
    },
    clear(): void { entries.clear(); },
  };
}

const ROLE_LABELS: Readonly<Record<string, string>> = { owner: "render.roleOwner", admin: "render.roleAdmin" };

function text<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
  value: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  node.textContent = value;
  return node;
}

// renderUserCard(doc, card, { viewer, chatOn, onMessage, onClose }) -> the
// card's inner nodes (header, details, actions) for card data from the API.
export function renderUserCard(
  doc: Document,
  card: UserCard,
  { viewer = null, chatOn = true, onMessage = null, onClose = null }: RenderCardOptions = {},
): HTMLElement[] {
  const nodes: HTMLElement[] = [];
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
  const roleLabel = card.role ? ROLE_LABELS[card.role] : undefined;
  if (!card.minimal && roleLabel) {
    names.append(text(doc, "span", "role-badge role-badge-" + card.role, t(roleLabel)));
  }
  // The forum's AI agents (bots.ts) wear the "AI" chip here too.
  if (!card.minimal && isBotUsername(card.username)) names.append(createAiBadge(doc));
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

async function openChatWith(card: UserCard): Promise<void> {
  const thread = await api("/api/dm/threads", { method: "POST", body: { userId: card.id } });
  const threadId = fieldOf(thread, "id");
  if (threadId == null) throw new Error(t("profile.chatFailed"));
  // Legacy forum chat only (LEGACY_FORUM_CHAT=on): loaded on click, so the
  // widget loader stays off the first page load now that chat is on Wempo Chat.
  const { loadChatWidget } = await import("./chat-widget-loader.ts");
  const openChatThread = fieldOf(await loadChatWidget(), "openChatThread");
  if (!isOpenChatThread(openChatThread)) throw new Error(t("profile.chatFailed"));
  await openChatThread(threadId);
}

let cache: ReturnType<typeof cardCache> | null = null;
let open: OpenCard | null = null;

export function closeUserCard({ restoreFocus = true }: { restoreFocus?: boolean } = {}): void {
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
export function openUserCard(trigger: HTMLElement, username: string, {
  doc = globalThis.document, viewer = null, load = (name) => (cache ??= cardCache()).get(name),
  chatOn = siteModuleOn("chat", doc), message = openChatWith,
}: OpenCardOptions = {}): { panel: HTMLDivElement; done: Promise<void> } {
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
  const onKey = (event: KeyboardEvent): void => { if (event.key === "Escape") closeUserCard(); };
  const onOutside = (event: MouseEvent): void => {
    const target = event.target;
    if (isNode(target) && (panel.contains?.(target) || trigger.contains?.(target))) return;
    closeUserCard({ restoreFocus: false });
  };
  open = { panel, trigger, doc, onKey, onOutside };
  doc.addEventListener("keydown", onKey);
  doc.addEventListener("click", onOutside, true);
  panel.focus?.();
  const onMessage = async (card: UserCard): Promise<void> => {
    try {
      await message(card);
      closeUserCard({ restoreFocus: false });
    } catch (error) {
      const reason = fieldOf(error, "message");
      status.textContent = (typeof reason === "string" && reason) || t("userCard.error");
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
export function userCardClick(
  event: MouseEvent,
  { doc = globalThis.document, viewer = null }: { doc?: Document; viewer?: unknown } = {},
): boolean {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  // The name link or the avatar image, inside a post's author line.
  const target = isElement(event.target) ? event.target : null;
  const trigger = target?.closest?.<HTMLElement>("a.author-name") ?? target?.closest?.<HTMLElement>("img");
  const author = trigger?.closest?.(".post-author");
  if (!trigger || !author || !userCardOn(doc)) return false;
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
