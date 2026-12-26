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

// Chat widget: the floating launcher in the bottom-right corner and the panel
// that expands above it. The widget is its own little client — it rides the
// shared api() wrapper (fetch only), it mounts itself on import, and it stays
// INERT for signed-out visitors: the single boot probe GET /api/dm/threads
// decides everything (a 401/404/503 leaves no DOM and no polling behind).
// The panel carries the two-tab interior: the old /chat page's Lobby stream
// (the retired endpoint shapes, the .chat-message class family, the 15s poll
// rhythm) and the DMs rail (the shipped conversation + New-chat strip). The
// Lobby tab degrades to hidden until its own boot probe GET /api/chat
// succeeds — the original boot-probe law, one more door.
// Polling while the panel is open refreshes the thread list and the open
// conversation every 5s; while closed, an unread-counter refresh rides every
// 30s. Every timer sleeps while document.hidden — background tabs make no
// requests. With a live connection (live.ts) the badge isn't polled at all and
// an open panel only double-checks now and then: a new message says so itself.
// Sends are single-flight: the in-flight flag and the disabled
// button both gate the action, so Enter and a double click can never queue
// two POSTs for one message (the 11-12 double-send defect, killed at the UI).
// Split by feature (wave 2026-11-21-5): this module keeps the boot law, the
// panel shell, the tabs and the profile door; the Lobby tab, the thread list,
// the conversation + composer, the GIF helpers and the shared state live in
// the chat-widget-*.js modules beside it.
import { api, fieldOf } from "./api.ts";
import { createIcon } from "./icons.ts";
import { currentLocale, i18nReady, t } from "./i18n.ts";
import { formatRelative } from "./reltime.ts";
import { buildEffectsToggle, buildNewGroupForm, effectsEnabled } from "./dm-extras.ts";
import { el, isWidgetUser, ui } from "./chat-widget-state.ts";
import { buildLobby, paintLobbyLog, pollLobbySafely, seedLobby, syncLobbyLimit } from "./chat-widget-lobby.ts";
import {
  applyConversations, buildListFilter, buildNewChatForm, loadThreads, paintBadge, paintThreadList, refreshUnread,
  showNewChatError,
} from "./chat-widget-threads.ts";
import { openThread, paintConversation } from "./chat-widget-composer.ts";
import { sessionKnown, state } from "./state.ts";
import { startSharedPoll } from "./shared-poll.ts";
import { liveConnected, onLive } from "./live.ts";

const PANEL_POLL_MS = 5_000;
const UNREAD_POLL_MS = 30_000;
const LOBBY_POLL_MS = 15_000;
// How often an open panel still asks while the live connection is up (read
// marks, deleted messages and the online line have no signal of their own).
const LIVE_PANEL_POLL_MS = 30_000;
const LIVE_LOBBY_POLL_MS = 60_000;

let launcher: HTMLButtonElement | null = null;
let panel: HTMLDivElement | null = null;
let panelTimer: ReturnType<typeof setInterval> | null = null;
let lobbyTimer: ReturnType<typeof setInterval> | null = null;
let missedWhileHidden = false;

// A timer tick counts only every liveMs while connected, every time otherwise.
const paced = (liveMs: number): (() => boolean) => {
  let last = Date.now();
  return () => {
    if (liveConnected() && Date.now() - last < liveMs) return false;
    last = Date.now();
    return true;
  };
};

// The badge, the list and the open conversation, from the server.
const refreshDms = (): void => {
  const refresh = [refreshUnread().catch(() => { /* keep painted data */ })];
  if (ui.open && ui.activeThread) refresh.push(openThread(ui.activeThread, { silent: true }));
  Promise.all(refresh).catch(() => { /* next tick retries */ });
};

const listenLive = (): void => {
  const dmsChanged = () => {
    if (document.hidden) missedWhileHidden = true;
    else refreshDms();
  };
  onLive("dm", dmsChanged);
  onLive("hello", ({ gap }) => { if (gap) dmsChanged(); });
  onLive("lobby", () => { if (ui.open && ui.lobbyAvailable && !document.hidden) pollLobbySafely(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !missedWhileHidden) return;
    missedWhileHidden = false;
    refreshDms();
  });
};

// Locale-aware stamp (wave 2026-11-21-3); the keyed short forms below stay
// only for runtimes without Intl.RelativeTimeFormat.
export const relativeTime = (iso: string): string => {
  const localized = formatRelative(iso, { locale: currentLocale() });
  if (localized !== null) return localized;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60_000));
  if (minutes < 1) return t("chat.timeNow");
  if (minutes < 60) return t("chat.timeMinutes", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("chat.timeHours", { count: hours });
  const days = Math.round(hours / 24);
  if (days < 7) return t("chat.timeDays", { count: days });
  return t("chat.timeWeeks", { count: Math.round(days / 7) });
};

// The one boot decision: a successful thread read mounts the widget; every
// failure (signed-out 401, the endpoint still landing, a 503) leaves the
// module invisible — no launcher, no timers.
const boot = async () => {
  if (document.querySelector(".chat-widget-launcher")) return;
  // Guests have no DMs: wait for the app's own session read and stop there,
  // rather than probing /api/dm/threads for a 401 on every signed-out page.
  await sessionKnown();
  if (!state.currentUser) return;
  let booted: Awaited<ReturnType<typeof loadThreads>>;
  try {
    booted = await loadThreads();
    applyConversations(booted);
  } catch {
    return;
  }
  await i18nReady();
  launcher = el("button", "chat-widget-launcher");
  launcher.type = "button";
  launcher.setAttribute("aria-label", t("chat.title"));
  launcher.setAttribute("aria-expanded", "false");
  // The launcher rides the site's own icon system (the stroke "chat" icon,
  // currentColor) — not an emoji text node; the glyph span stays the seat.
  const glyph = el("span", "chat-widget-glyph");
  glyph.setAttribute("aria-hidden", "true");
  glyph.append(createIcon(document, "chat"));
  glyph.setAttribute("aria-hidden", "true");
  ui.badge = el("span", "chat-widget-badge");
  ui.badge.hidden = true;
  launcher.append(glyph, ui.badge);
  launcher.addEventListener("click", togglePanel);
  document.body.append(launcher);
  // The Lobby tab's own boot probe rides the old /chat read: a success seeds
  // the stream (newest 50, oldest-first) and the online count; a failure
  // keeps the tab hidden — the degrade law, one more door past the widget's
  // signed-in gate above.
  try {
    const lobbyData = await api("/api/chat");
    ui.lobbyAvailable = true;
    seedLobby(lobbyData);
  } catch {
    // The lobby lane is unshipped (or signed-out): the tab stays hidden.
    ui.lobbyAvailable = false;
  }
  paintBadge();
  // The closed-panel unread poll (request budget, docs/request-budget.md):
  // one request per 30s shared by every open tab of this account, none from
  // hidden tabs, none while this tab's panel is open (its own 5s poll covers
  // the badge then). The boot read above is the first answer.
  startSharedPoll({
    key: "dm-unread:" + String(state.currentUser?.id ?? ""),
    intervalMs: UNREAD_POLL_MS,
    load: loadThreads,
    apply: (result) => {
      // A failed read is transient: the badge keeps its last value.
      if (!result.ok) return;
      applyConversations(result.value);
      paintBadge();
      if (ui.open && !ui.activeThread) paintThreadList();
    },
    primed: { value: booted },
    paused: () => ui.open || liveConnected(),
  });
  listenLive();
};

const togglePanel = () => {
  if (ui.open) closePanel();
  else void openPanel();
};

const openPanel = async () => {
  if (ui.open) return;
  ui.open = true;
  launcher?.setAttribute("aria-expanded", "true");
  panel = el("div", "chat-widget-panel");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t("chat.title"));
  // The two-tab head: the Lobby stream and the DMs rail (the shipped
  // interior). The Lobby tab stays hidden until the stream is available.
  const head = el("div", "chat-widget-head");
  head.append(el("span", "chat-widget-title", t("chat.heading")));
  const tabs = el("div", "chat-widget-tabs");
  const lobbyTab = el("button", "chat-widget-tab", t("chat.tabLobby"));
  lobbyTab.type = "button";
  lobbyTab.dataset.widgetTab = "lobby";
  lobbyTab.setAttribute("aria-pressed", "false");
  lobbyTab.hidden = true;
  lobbyTab.addEventListener("click", () => {
    showTab("lobby");
  });
  const dmsTab = el("button", "chat-widget-tab", t("chat.tabDms"));
  dmsTab.type = "button";
  dmsTab.dataset.widgetTab = "dms";
  dmsTab.setAttribute("aria-pressed", "false");
  dmsTab.addEventListener("click", () => {
    showTab("dms");
  });
  tabs.append(lobbyTab, dmsTab);
  head.append(tabs);
  const close = el("button", "chat-widget-close");
  close.type = "button";
  close.textContent = "×";
  close.setAttribute("aria-label", t("chat.closePanel"));
  close.addEventListener("click", closePanel);
  head.append(close);
  ui.threadListEl = el("div", "chat-widget-threads");
  ui.conversationEl = el("div", "chat-widget-conversation");
  ui.conversationEl.hidden = true;
  // The New-chat affordance mounts once per open, OUTSIDE the rows container
  // paintThreadList replaces (see buildNewChatForm).
  ui.listSideEl = el("div", "chat-widget-list");
  ui.newChatFormEl = buildNewChatForm();
  const newGroupEl = buildNewGroupForm(
    (groupId: unknown) => openThread({ kind: "group", id: groupId }).then(() => refreshUnread()),
    showNewChatError,
  );
  ui.effectsOn = effectsEnabled();
  const effectsEl = buildEffectsToggle((on: boolean) => {
    ui.effectsOn = on;
    paintConversation();
  });
  ui.listSideEl.append(ui.newChatFormEl, newGroupEl, effectsEl, buildListFilter(), ui.threadListEl);
  ui.lobbyEl = buildLobby();
  panel.append(head, ui.listSideEl, ui.conversationEl, ui.lobbyEl);
  document.body.append(panel);
  // Keyboard reach (wave 7 a11y): focus lands in the panel on open, Escape
  // closes it (unless an inner picker already handled the key), and
  // closePanel hands focus back to the launcher.
  panel.setAttribute("tabindex", "-1");
  panel.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    closePanel();
  });
  panel.focus();
  // Session identity (mine rows, the staff delete arm) rides one probe per
  // open; a failure just drops the perks, never the stream.
  ui.widgetUser = await api("/api/session")
    .then((data) => {
      const user = fieldOf(data, "user");
      return isWidgetUser(user) ? user : null;
    })
    .catch(() => null);
  syncLobbyLimit();
  // The seeded Lobby history paints here, once identity is known (mine rows,
  // the staff delete arm); the poll below only appends past lobbyLastId.
  paintLobbyLog();
  paintThreadList();
  const panelDue = paced(LIVE_PANEL_POLL_MS);
  panelTimer = setInterval(() => {
    if (!document.hidden && panelDue()) refreshDms();
  }, PANEL_POLL_MS);
  if (ui.lobbyAvailable) {
    lobbyTab.hidden = false;
    const lobbyDue = paced(LIVE_LOBBY_POLL_MS);
    lobbyTimer = setInterval(() => {
      if (!document.hidden && lobbyDue()) pollLobbySafely();
    }, LOBBY_POLL_MS);
  }
  showTab(ui.lobbyAvailable ? "lobby" : "dms");
  const data = await loadThreads().catch(() => null);
  if (data) {
    applyConversations(data);
    paintBadge();
    if (!ui.activeThread) paintThreadList();
  }
};

const closePanel = () => {
  ui.open = false;
  launcher?.setAttribute("aria-expanded", "false");
  if (panelTimer !== null) clearInterval(panelTimer);
  panelTimer = null;
  if (lobbyTimer !== null) clearInterval(lobbyTimer);
  lobbyTimer = null;
  const focusWasInside = panel?.contains(document.activeElement) ?? false;
  panel?.remove();
  if (focusWasInside && launcher) launcher.focus();
  panel = null;
  ui.threadListEl = null;
  ui.conversationEl = null;
  ui.newChatFormEl = null;
  ui.listSideEl = null;
  ui.lobbyEl = null;
  ui.lobbyOnlineEl = null;
  ui.lobbyMessagesEl = null;
  ui.composerEl = null;
  ui.sendButton = null;
  ui.activeThread = null;
  ui.conversation = null;
  ui.gifLibrary = null;
  ui.dmGifPicker = null;
  ui.lastPainted = { key: null, maxId: 0 };
  ui.listFilter = "";
  ui.listUnreadOnly = false;
  ui.filterStatusEl = null;
};

// The tab switcher: the Lobby stream and the DMs pair are mutually exclusive
// surfaces inside the panel; the DM rail's own inner state (list vs the open
// conversation) survives the round trip.
const showTab = (nextTab: string): void => {
  if (nextTab !== "lobby" && nextTab !== "dms") return;
  if (nextTab === "lobby" && !ui.lobbyAvailable) return;
  if (!panel) return;
  const showLobby = nextTab === "lobby";
  const lobbyTab = panel.querySelector('[data-widget-tab="lobby"]');
  const dmsTab = panel.querySelector('[data-widget-tab="dms"]');
  if (lobbyTab) lobbyTab.setAttribute("aria-pressed", String(showLobby));
  if (dmsTab) dmsTab.setAttribute("aria-pressed", String(!showLobby));
  if (ui.lobbyEl) ui.lobbyEl.hidden = !showLobby;
  if (ui.listSideEl) ui.listSideEl.hidden = showLobby || Boolean(ui.activeThread);
  if (ui.conversationEl) ui.conversationEl.hidden = showLobby || !ui.activeThread;
  if (showLobby) pollLobbySafely();
};

// The export the profile surface rides: boots the widget if its single probe
// succeeded (idempotent — a signed-out visitor stays inert and the door is
// a no-op), opens the panel if it is closed, lands the conversation on the
// returned thread id, and gives the list its row before doing so.
export const openChatThread = async (threadId: unknown): Promise<void> => {
  if (!launcher) await boot();
  if (!launcher) return;
  if (!ui.open) await openPanel();
  // The profile door lands on the DMs tab (a conversation is a DM surface).
  showTab("dms");
  try {
    applyConversations(await loadThreads());
    paintBadge();
  } catch { /* openThread still reads the ui.conversation itself */ }
  const known = ui.threads.find((row) => fieldOf(row, "id") === threadId);
  await openThread(known || { id: threadId, kind: "dm" });
};

await boot();

export { boot as initChatWidget };
