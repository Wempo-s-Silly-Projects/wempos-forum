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

// Thread page declutter (v5.55, ORGANIZE #1; map in docs/ia-map.md): the root
// card keeps Like, Dislike, Share and one "More" button; every other control
// moves, unchanged, into More's groups (Following, Sharing, This
// post) and a nested Staff menu. Controls keep their data-action, so the
// page's one click handler still reaches them. Page view only: nothing is
// stored or fetched here. Menus are disclosure buttons (aria-expanded +
// aria-controls); Escape closes the innermost open one and returns focus.
import { t } from "./i18n.ts";
import { createIcon, vendorIcon } from "./icons.ts";

export const PRIMARY_ACTION_LIMIT = 4;
export const MORE_GROUPS = Object.freeze(["following", "sharing", "post"] as const);
type MoreGroup = typeof MORE_GROUPS[number];
type Slot = "chip" | "primary" | "staff" | "reading" | MoreGroup;

interface DisclosureOptions {
  kind: string;
  id: string;
  label: string;
  content?: Node[];
}

interface DuplicateCheck {
  share: Node | null;
  shareHasCopyLink: boolean;
  currentPath: string | null;
}

export interface OrganizeOptions {
  postId?: string | number | undefined;
  share?: HTMLElement | null | undefined;
  tagEditor?: Node | null | undefined;
  staffForms?: (HTMLElement | null | undefined)[] | undefined;
  currentPath?: string | null | undefined;
  shareHasCopyLink?: boolean | undefined;
}

export interface MoreSnapshot {
  panel: Element;
  moreId: string;
  staffId: string | null;
  action: string | null;
  postId: string | null;
  status: string | null;
}

const GROUP_LABEL_KEYS = Object.freeze({
  following: "threadActions.following",
  sharing: "threadActions.sharing",
  post: "threadActions.thisPost",
});
const CHIP_CLASSES = Object.freeze(["view-count", "reply-count"]);
const FOLLOWING_CLASSES = Object.freeze(["subscribe-toggle", "thread-mute-toggle", "bookmark-toggle"]);
const STAFF_ACTIONS: ReadonlySet<string> = Object.freeze(new Set([
  "thread-pin", "thread-unpin", "thread-lock", "thread-unlock", "suggestion-status",
  "banner-set", "banner-clear", "thread-unlist", "thread-relist", "post-notice-edit",
]));

// Paired toggles: after Pin the same slot reads Unpin (L5 focus follows it).
const PAIRED_ACTIONS: Readonly<Record<string, string>> = Object.freeze({
  "thread-pin": "thread-unpin", "thread-unpin": "thread-pin",
  "thread-lock": "thread-unlock", "thread-unlock": "thread-lock",
  "banner-set": "banner-clear", "banner-clear": "banner-set",
  "thread-unlist": "thread-relist", "thread-relist": "thread-unlist",
});
const LINK_BASE = "https://wempos-forum.invalid";

// Worded controls that come without an icon get one, so every entry in
// More reads the same way: [class, kit, icon name].
const ADDED_ICONS = Object.freeze([
  ["thread-mute-toggle", vendorIcon, "bell-off"],
  ["quote-card-action", vendorIcon, "message-square-quote"],
] as const);

const hasClass = (node: Element, names: readonly string[]): boolean => String(node.className ?? "").split(/\s+/).some((name) => names.includes(name));

// "chip" | "primary" | a MORE_GROUPS name | "staff"
function slotOf(node: HTMLElement): Slot {
  if (hasClass(node, CHIP_CLASSES)) return "chip";
  const action = node.dataset?.action;
  if (action === "reaction") return "primary";
  if (action !== undefined && STAFF_ACTIONS.has(action)) return "staff";
  if (hasClass(node, FOLLOWING_CLASSES)) return "following";
  // A guest's report link sits where a member's report button does.
  if (hasClass(node, ["illegal-report-link"])) return "post";
  if (hasClass(node, ["copy-link-wrap"]) || node.tagName === "A") return "sharing";
  return "post";
}

const childrenOf = (parent: ParentNode | null | undefined): HTMLElement[] => Array.from(parent?.children ?? []) as HTMLElement[];

const actionRowOf = (card: ParentNode | null | undefined): HTMLElement | null => childrenOf(card).find((node) => hasClass(node, ["post-actions"])) ?? null;

function setOpen(toggle: Element, panel: HTMLElement, open: boolean): void {
  toggle.setAttribute("aria-expanded", String(open));
  panel.hidden = !open;
}

// A disclosure: a real button that shows/hides the panel it controls.
export function createDisclosure(document: Document, { kind, id, label, content = [] }: DisclosureOptions): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.className = `thread-${kind}`;
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = `button button-quiet thread-${kind}-toggle`;
  toggle.textContent = label;
  toggle.setAttribute("aria-controls", id);
  const panel = document.createElement("div");
  panel.className = `thread-${kind}-panel`;
  panel.id = id;
  panel.append(...content);
  setOpen(toggle, panel, false);
  toggle.addEventListener("click", () => setOpen(toggle, panel, toggle.getAttribute("aria-expanded") !== "true"));
  wrap.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || toggle.getAttribute("aria-expanded") !== "true") return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(toggle, panel, false);
    toggle.focus();
  });
  wrap.append(toggle, panel);
  return wrap;
}

function addIcon(document: Document, node: HTMLElement): void {
  const button = node.tagName === "BUTTON" ? node : node.querySelector?.("button");
  const match = ADDED_ICONS.find(([name]) => hasClass(node, [name]) || (button && hasClass(button, [name])));
  if (!button || !match || button.querySelector?.("svg, .vicon")) return;
  withIcon(document, button, match[1](document, match[2]));
}

// Icon first, then the button's own words as a real text node.
function withIcon(document: Document, button: Element, icon: Node): void {
  button.replaceChildren(icon, document.createTextNode(button.textContent ?? ""));
}

function createGroup(document: Document, postId: string | number | undefined, name: MoreGroup, items: HTMLElement[]): HTMLDivElement {
  for (const item of items) addIcon(document, item);
  const group = document.createElement("div");
  group.className = "thread-more-group";
  group.dataset.group = name;
  group.setAttribute("role", "group");
  const heading = document.createElement("span");
  heading.className = "thread-more-group-label";
  heading.id = `thread-more-${String(postId)}-${name}`;
  heading.textContent = t(GROUP_LABEL_KEYS[name]);
  group.setAttribute("aria-labelledby", heading.id);
  group.append(heading, ...items);
  return group;
}

// Tags join the card's header area, just above the action row.
export function placeInThreadHeader(card: Element, node: Node | null | undefined): void {
  if (!node) return;
  const row = actionRowOf(card);
  if (row) card.insertBefore(node, row);
  else card.append(node);
}

const linkPath = (node: HTMLElement): string => {
  try {
    return new URL(node.getAttribute?.("href") || String(Reflect.get(node, "href") ?? ""), LINK_BASE).pathname;
  } catch {
    return "";
  }
};

// v5.58 (ia-map §5.1-5.2): two entries the thread page shows twice. The
// card's Copy link goes when Share's own menu already offers one (the
// capability stays, in Share); the Open post link goes when it points at the
// page it sits on. Elsewhere (feed cards) both stay.
function isDuplicateEntry(node: HTMLElement, { share, shareHasCopyLink, currentPath }: DuplicateCheck): boolean {
  if (hasClass(node, ["copy-link-wrap"])) return Boolean(share) && shareHasCopyLink === true;
  return node.tagName === "A" && Boolean(currentPath) && linkPath(node) === currentPath;
}

// organizeThreadActions(document, card, { postId, share, tagEditor, staffForms,
// currentPath, shareHasCopyLink }) regroups the root card's action row in
// place. `share` (the Share wrapper or null) joins the primary row;
// `tagEditor` (author/staff) sits collapsed under This post; `staffForms`
// (staff only, e.g. slow mode) join the Staff menu; `currentPath` and
// `shareHasCopyLink` drop the duplicate entries (isDuplicateEntry).
export function organizeThreadActions(document: Document, card: Element, {
  postId, share = null, tagEditor = null, staffForms = [], currentPath = null, shareHasCopyLink = false,
}: OrganizeOptions = {}): void {
  const row = actionRowOf(card);
  if (!row) return;
  const slots: Record<Slot, HTMLElement[]> = { chip: [], primary: [], staff: [], reading: [], following: [], sharing: [], post: [] };
  for (const node of childrenOf(row)) {
    if (!isDuplicateEntry(node, { share, shareHasCopyLink, currentPath })) slots[slotOf(node)].push(node);
  }
  if (tagEditor) {
    const tags = createDisclosure(document, {
      kind: "tags", id: `thread-tags-${postId}`, label: t("threadActions.editTags"), content: [tagEditor],
    });
    withIcon(document, tags.firstChild as Element, createIcon(document, "tag"));
    slots.post.push(tags);
  }
  const staffItems: HTMLElement[] = [...slots.staff, ...staffForms.filter((form): form is HTMLElement => form != null)];
  const groups: HTMLElement[] = MORE_GROUPS
    .filter((name) => slots[name].length)
    .map((name) => createGroup(document, postId, name, slots[name]));
  if (staffItems.length) {
    const staff = createDisclosure(document, {
      kind: "staff", id: `thread-staff-${postId}`, label: t("threadActions.staff"), content: staffItems,
    });
    withIcon(document, staff.firstChild as Element, createIcon(document, "shield"));
    groups.push(staff);
  }
  const primary = [...slots.primary, ...(share ? [share] : [])];
  const more = groups.length
    ? [createDisclosure(document, {
      kind: "more", id: `thread-more-${postId}`, label: t("threadActions.more"), content: groups,
    })]
    : [];
  row.replaceChildren(...primary.slice(0, 2), ...slots.chip, ...primary.slice(2), ...more);
}

// L5 (v5.57 review): an action inside More re-renders the whole route, which
// rebuilds the card with More closed and drops focus. The page's click
// handler takes a snapshot before the action and restores after it: More
// (and Staff, if the control sat there) reopens and focus returns to the
// same control, its paired toggle (Pin -> Unpin), or else the More button.
// A control outside More, or an action that did not re-render (a dialog
// opened), is left alone. Page view only: nothing stored or fetched.
export function captureMoreFocus(control: Element | null | undefined): MoreSnapshot | null {
  const panel = control?.closest?.(".thread-more-panel");
  if (!control || !panel?.id) return null;
  return {
    panel,
    moreId: panel.id,
    staffId: control.closest(".thread-staff-panel")?.id ?? null,
    action: datasetOf(control)?.action ?? null,
    postId: datasetOf(control)?.postId ?? null,
    status: datasetOf(control)?.status ?? null,
  };
}

const datasetOf = (node: Element): DOMStringMap | undefined => {
  const dataset: unknown = Reflect.get(node, "dataset");
  return dataset && typeof dataset === "object" ? dataset as DOMStringMap : undefined;
};

const toggleFor = (panel: Element): HTMLElement | null => childrenOf(panel.parentNode)
  .find((node) => node.tagName === "BUTTON" && node.getAttribute("aria-controls") === panel.id) ?? null;

function reopen(panel: HTMLElement): HTMLElement | null {
  const toggle = toggleFor(panel);
  if (toggle) setOpen(toggle, panel, true);
  return toggle;
}

function findControl(panel: Element, snapshot: MoreSnapshot): HTMLButtonElement | null {
  const buttons = Array.from(panel.querySelectorAll("button"))
    .filter((node) => (node.dataset?.postId ?? null) === snapshot.postId);
  const same = (action: string): HTMLButtonElement | undefined => buttons.find((node) => node.dataset?.action === action
    && (node.dataset?.status ?? null) === snapshot.status);
  const paired = snapshot.action === null ? undefined : PAIRED_ACTIONS[snapshot.action];
  return (snapshot.action && same(snapshot.action)) || (paired && same(paired)) || null;
}

export function restoreMoreFocus(doc: Document | null | undefined, snapshot: MoreSnapshot | null): void {
  if (!snapshot) return;
  const panel = doc?.getElementById?.(snapshot.moreId);
  // Same panel: the page did not re-render, so focus never left.
  if (!panel || panel === snapshot.panel) return;
  const moreToggle = reopen(panel);
  if (snapshot.staffId) {
    const staff = Array.from(panel.querySelectorAll("div")).find((node) => node.id === snapshot.staffId);
    if (staff) reopen(staff);
  }
  (findControl(panel, snapshot) ?? moreToggle)?.focus?.();
}
