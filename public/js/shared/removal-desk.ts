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

// The removal request desk on /take-it-down (47 USC 223a): every request with
// its 48-hour countdown, for the owner and their second responders. Loaded
// only for people who might be allowed (routes/pages.ts); the server decides
// who is. Server side: api/removal-desk.ts and api/removal-people.ts.
import { api, fieldOf } from "./api.ts";
import { t } from "./i18n.ts";
import { node } from "./safety-notices.ts";
import { FOCUS_KEY, actionButton, errorText, paintClock, type Desk, type DeskRequest, type DeskTools } from "./removal-desk-parts.ts";
import { drillTable, readDrills } from "./removal-desk-drills.ts";
import { requestItem } from "./removal-desk-request.ts";
import { alertsBox, holdForm, holdItem, unreachableWarning, type AlertReport, type Hold, type SearchState } from "./removal-desk-owner.ts";

export interface RemovalPanel extends HTMLElement { ready?: Promise<void>; refused?: boolean }

const CLOCK_TICK_MS = 60_000;
const FORBIDDEN = 403;
const TOUCHED = "data-touched";
const TOOLS: DeskTools = Object.freeze({
  send: api,
  now: () => Date.now(),
  every: (ms: number, run: () => void) => setInterval(run, ms),
  stop: (timer: unknown) => { clearInterval(timer as ReturnType<typeof setInterval>); },
  urls: URL,
  clipboard: () => globalThis.navigator?.clipboard ?? null,
});

interface DeskReply { readonly next: number | null; readonly owner: boolean; readonly requests: DeskRequest[]; readonly search: SearchState | null; readonly alerts: AlertReport | null }

// A heading the focus can fall back to when a control is gone.
function heading(doc: Document, text: string, focusKey: string): HTMLElement {
  const title = node(doc, "h3", text);
  title.setAttribute("tabindex", "-1");
  title.setAttribute(FOCUS_KEY, focusKey);
  return title;
}

const listOf = <T>(value: unknown): T[] => (Array.isArray(value) ? value as T[] : []);

const DESK_PATH = "/api/admin/take-it-down";
const nextOf = (reply: unknown): number | null => {
  const next = fieldOf(reply, "next");
  return typeof next === "number" ? next : null;
};

// The first `pages` pages of requests, soonest deadline first.
async function readDesk(tools: DeskTools, pages: number): Promise<DeskReply> {
  const reply = await tools.send(DESK_PATH);
  const requests = listOf<DeskRequest>(fieldOf(reply, "requests"));
  let next = nextOf(reply);
  for (let page = 1; page < pages && next !== null; page += 1) {
    const more = await tools.send(`${DESK_PATH}?skip=${next}`);
    requests.push(...listOf<DeskRequest>(fieldOf(more, "requests")));
    next = nextOf(more);
  }
  return {
    next,
    owner: fieldOf(reply, "owner") === true,
    // Somebody deciding one meanwhile can shift a request onto two pages.
    requests: requests.filter((one, at) => requests.findIndex((other) => other.id === one.id) === at),
    search: (fieldOf(reply, "search") ?? null) as SearchState | null,
    alerts: (fieldOf(reply, "alerts") ?? null) as AlertReport | null,
  };
}

// ---- keeping somebody's place ----------------------------------------------

interface Kept { readonly key: string; readonly value: string; readonly checked: boolean }
const controls = (panel: HTMLElement): HTMLInputElement[] => [...panel.querySelectorAll<HTMLInputElement>("input")];

// What somebody already ticked or typed, so answering one request doesn't
// undo their work on another.
const touchedControls = (panel: HTMLElement): Kept[] => controls(panel)
  .filter((input) => input.hasAttribute(TOUCHED) && (input.type !== "radio" || input.checked))
  .map((input) => ({ key: input.getAttribute(FOCUS_KEY) ?? "", value: input.value, checked: input.checked }));

function restoreControls(panel: HTMLElement, kept: readonly Kept[]): void {
  for (const input of controls(panel)) {
    const before = kept.find((one) => one.key === input.getAttribute(FOCUS_KEY));
    if (!before) continue;
    if (input.type === "text") input.value = before.value;
    input.checked = before.checked;
    input.setAttribute(TOUCHED, "");
  }
}

const findKey = (panel: HTMLElement, key: string): HTMLElement | undefined =>
  [...panel.querySelectorAll<HTMLElement>(`[${FOCUS_KEY}]`)].find((element) => element.getAttribute(FOCUS_KEY) === key);

// The same control, else the request it belonged to, else the desk's title.
function restoreFocus(panel: HTMLElement, key: string | null): void {
  if (key === null) return;
  (findKey(panel, key) ?? findKey(panel, key.split(":")[0] ?? "") ?? findKey(panel, "desk"))?.focus();
}

const focusedKey = (panel: HTMLElement, doc: Document): string | null => {
  const active = doc.activeElement;
  return active && panel.contains(active) ? active.getAttribute(FOCUS_KEY) : null;
};

function keepPlace(panel: HTMLElement, doc: Document, paint: () => void): void {
  const key = focusedKey(panel, doc);
  const kept = touchedControls(panel);
  paint();
  restoreControls(panel, kept);
  restoreFocus(panel, key);
}

// ---- the panel -------------------------------------------------------------

interface Sections {
  readonly warning: HTMLElement; readonly requests: HTMLElement; readonly alerts: HTMLElement;
  readonly drills: HTMLElement; readonly holdBox: HTMLElement; readonly holds: HTMLElement; readonly status: HTMLElement;
}

function buildSections(doc: Document, panel: HTMLElement): Sections {
  const warning = node(doc, "div");
  const alerts = node(doc, "div", undefined, "removal-alerts");
  const drills = node(doc, "div");
  const holdBox = node(doc, "div");
  const requests = node(doc, "ul", undefined, "take-it-down-requests");
  const holds = node(doc, "ul", undefined, "take-it-down-holds");
  // Last on purpose: it sticks to the bottom of the screen while the desk is
  // in view, so the answer shows next to whatever button was pressed.
  const status = node(doc, "p", "", "removal-status");
  status.setAttribute("role", "status");
  panel.append(heading(doc, t("takeItDown.ownerTitle"), "desk"), node(doc, "p", t("takeItDown.ownerNote"), "muted"), warning, requests, alerts, drills, holdBox, status);
  return { warning, requests, alerts, drills, holdBox, holds, status };
}

function paintHolds(desk: Desk, parts: Sections, holds: readonly Hold[]): void {
  const { doc } = desk;
  if (!parts.holdBox.firstChild) {
    parts.holdBox.append(heading(doc, t("takeItDown.holdsTitle"), "hold"), node(doc, "p", t("takeItDown.holdsNote"), "muted"), parts.holds, holdForm(desk));
  }
  parts.holds.replaceChildren(...(holds.length ? holds.map((hold) => holdItem(desk, hold)) : [node(doc, "li", t("takeItDown.holdsEmpty"), "muted")]));
}

function paintDesk(desk: Desk, parts: Sections, reply: DeskReply, showMore: () => Promise<void>): void {
  const { doc } = desk;
  parts.warning.replaceChildren(...(reply.alerts ? unreachableWarning(doc, reply.alerts) : []));
  parts.requests.replaceChildren(...(reply.requests.length
    ? reply.requests.map((request) => requestItem(desk, request))
    : [node(doc, "li", t("takeItDown.ownerEmpty"), "muted")]));
  if (reply.next !== null) {
    const item = node(doc, "li");
    item.append(actionButton(desk, t("longPost.showMore"), "desk:more", "secondary", showMore));
    parts.requests.append(item);
  }
  parts.alerts.replaceChildren(...(reply.alerts && reply.search
    ? [heading(doc, t("takeItDown.alertsTitle"), "responder"), ...alertsBox(desk, reply.alerts, reply.search)]
    : []));
}

// The owner's extras come after the requests: if one can't load, the
// requests are still there to answer.
async function paintOwnerExtras(desk: Desk, parts: Sections): Promise<void> {
  const holds = listOf<Hold>(fieldOf(await desk.tools.send("/api/admin/legal-holds"), "holds"));
  keepPlace(parts.holdBox, desk.doc, () => paintHolds(desk, parts, holds));
  const report = await readDrills(desk.tools);
  parts.drills.replaceChildren(...(report ? drillTable(desk.doc, report) : []));
}

// One timer for every countdown; it ends itself once the desk left the page.
function startClocks(panel: HTMLElement, doc: Document, tools: DeskTools): void {
  const timer = tools.every(CLOCK_TICK_MS, () => {
    if (!panel.isConnected) {
      tools.stop(timer);
      return;
    }
    for (const clock of panel.querySelectorAll<HTMLElement>(".removal-clock")) paintClock(doc, clock, tools.now());
  });
}

// The desk itself: loads once, and again after every action.
export function createTakeItDownOwnerPanel(doc: Document, overrides: Partial<DeskTools> = {}): RemovalPanel {
  const tools: DeskTools = { ...TOOLS, ...overrides };
  const panel: RemovalPanel = node(doc, "section", undefined, "take-it-down-owner");
  const parts = buildSections(doc, panel);
  const say = (text: string): void => { parts.status.textContent = text; };
  let pages = 1;
  const showMore = (): Promise<void> => {
    pages += 1;
    return reload();
  };
  const reload = async (): Promise<void> => {
    try {
      const reply = await readDesk(tools, pages);
      const desk: Desk = { doc, tools, owner: reply.owner, say, reload };
      keepPlace(panel, doc, () => paintDesk(desk, parts, reply, showMore));
      if (!reply.owner) return;
      await paintOwnerExtras(desk, parts);
    } catch (error) {
      panel.refused = fieldOf(error, "status") === FORBIDDEN;
      say(errorText(error));
    }
  };
  const touch = (event: Event): void => { (event.target as Element | null)?.setAttribute(TOUCHED, ""); };
  panel.addEventListener("input", touch);
  panel.addEventListener("change", touch);
  startClocks(panel, doc, tools);
  panel.ready = reload();
  return panel;
}

// Second responders are admins, and only the server knows which ones: an
// admin who isn't one gets a 403 and sees nothing at all.
export async function openRemovalDesk(doc: Document, role: unknown, overrides: Partial<DeskTools> = {}): Promise<RemovalPanel | null> {
  const panel = createTakeItDownOwnerPanel(doc, overrides);
  if (role === "owner") return panel;
  await panel.ready;
  return panel.refused ? null : panel;
}
