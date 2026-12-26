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

// Who's Online roster: its OWN surface, not inside the chat widget — a
// compact card anchored bottom-left, listing who GET /api/presence currently
// reports (the server already excludes invisible and stale members; invisible
// mode is never exposed here). It renders for signed-OUT visitors too — the
// roster is a light public surface — and hides completely on a failed read.
// The presence BEACON belongs to this module alone (the chat widget must not
// double-send it): when a signed-in session exists, one POST /api/presence on
// boot and every 60s after, sleeping while document.hidden.
// Request budget (docs/request-budget.md): a signed-in tab's heartbeat asks
// for the roster back ({ roster: true }: the roster as it was just before
// the heartbeat, what the old separate GET saw), so it is one request a
// minute, not two. Every open tab of this browser shares that one request
// (shared-poll.ts), and hidden tabs make none.
// A tab with a live connection (live.ts) makes none either: the connection
// itself counts as being here, and it brings the roster.
import { api, fieldOf } from "./api.ts";
import { i18nReady, t } from "./i18n.ts";
import { sessionKnown, state } from "./state.ts";
import { paintRosterGroups } from "./who-online-groups.ts";
import { startSharedPoll, type PollResult } from "./shared-poll.ts";
import { liveConnected, liveSettled, onLive } from "./live.ts";

// The roster refresh and the heartbeat share one 60s timer (same interval as
// before); lengthening it is Wempo's call (docs/request-budget.md).
const ROSTER_REFRESH_MS = 60_000;
const ROSTER_NAME_MAX = 12;

let card: HTMLElement | null = null;
let listEl: HTMLElement | null = null;
let countEl: HTMLElement | null = null;

const el = <K extends keyof HTMLElementTagNameMap>(tagName: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const profileHref = (username: string): string => `/users/${encodeURIComponent(username)}`;

// Beacon eligibility comes from the app's own session read (it has already
// stored the CSRF token the beacon's POST needs by the time it marks the
// session known), like the chat widget. Site health 2026-12-17: this used to
// fetch /api/session again on every page load, one more Worker request.
const probeSession = async (): Promise<boolean> => {
  await sessionKnown();
  return Boolean(state.currentUser);
};

const paintRoster = (online: unknown[]): void => {
  if (!card || !listEl || !countEl) return;
  // Wave 36: grouped by role (Staff, Members) with a count on each heading.
  paintRosterGroups(document, listEl, online, ROSTER_NAME_MAX, profileHref);
  countEl.textContent = String(online.length);
  // v5.96.0 (a11y): the visible "Who's Online" + count badge read as one
  // run-on word ("Who's Online0"); the heading's name carries both instead.
  countEl.parentElement?.setAttribute("aria-label", t("online.headingWithCount", { count: online.length }));
  card.hidden = false;
};

// GET /api/presence: the roster alone (guests, and the fallback below).
const readRoster = async (): Promise<unknown[]> => {
  const online = fieldOf(await api("/api/presence"), "online");
  return Array.isArray(online) ? online : [];
};

// Signed in: the heartbeat carries the roster back. When the heartbeat fails
// (rate limit, a stale Worker that answers without a roster) the roster
// still comes from the plain GET, as when they were two requests.
const beatAndReadRoster = async (): Promise<unknown[]> => {
  try {
    const online = fieldOf(await api("/api/presence", { method: "POST", body: { roster: true } }), "online");
    if (Array.isArray(online)) return online;
  } catch {
    // the next tick re-acks
  }
  return await readRoster();
};

const applyRoster = (result: PollResult<unknown[]>): void => {
  if (!result.ok) {
    hideRoster();
    return;
  }
  if (!card) mount();
  paintRoster(result.value);
};

const mount = () => {
  if (card) return;
  card = el("aside", "who-online");
  card.hidden = true;
  const heading = el("h2", "who-online-heading", t("online.heading"));
  countEl = el("span", "who-online-count", "");
  countEl.setAttribute("aria-hidden", "true");
  heading.append(countEl);
  listEl = el("div", "who-online-list");
  card.append(heading, el("p", "who-online-note", t("online.note")), listEl);
  document.body.append(card);
};

const hideRoster = () => {
  if (card) card.hidden = true;
};

const boot = async () => {
  if (document.querySelector(".who-online")) return;
  await i18nReady();
  const signedIn = await probeSession();
  // The connection's greeting carries the roster, so wait a moment for it.
  let live: PollResult<unknown[]> | null = null;
  let ready = false;
  onLive("roster", ({ online }) => {
    live = { ok: true, value: online };
    if (ready) applyRoster(live);
  });
  await liveSettled();
  ready = true;
  if (live) applyRoster(live);
  // One shared poll per viewer: the roster depends on who is asking (blocks).
  const viewer = signedIn ? "member:" + String(state.currentUser?.id ?? "") : "guest";
  startSharedPoll({
    key: "presence:" + viewer,
    intervalMs: ROSTER_REFRESH_MS,
    load: signedIn ? beatAndReadRoster : readRoster,
    apply: applyRoster,
    paused: liveConnected,
  });
};

await boot();

export { boot as initWhoOnline };
