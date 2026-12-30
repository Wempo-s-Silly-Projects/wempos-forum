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

// What staff sets on a whole post: slow mode, its board, a timer that closes
// or opens it, and who's taking care of it.
import { api } from "../core/api.js";
import { boardLabel, boardChoices } from "../core/boards.js";
import { el } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { moduleOptedIn } from "../core/site.js";
import { isStaff } from "../core/state.js";

const status = (name) => el("p", { class: name, role: "status" });
const choice = (value, text) => el("option", { value, text });

// ---- Slow mode

const SLOW_CHOICES = [30, 60, 300, 900];

export function slowTime(seconds, locale = currentLocale()) {
  const inMinutes = seconds >= 60 && seconds % 60 === 0;
  return new Intl.NumberFormat(locale, { style: "unit", unit: inMinutes ? "minute" : "second", unitDisplay: "long" }).format(inMinutes ? seconds / 60 : seconds);
}

export const slowNote = (seconds) => Number(seconds) > 0 && el("p", { class: "slow-mode-note", text: t("slowMode.note", { duration: slowTime(seconds) }) });

const slowForm = (postId, seconds) => el("form", { class: "slow-mode-form", data: { form: "thread-slowmode", postId } },
  el("label", { for: `slow-mode-${postId}`, text: t("slowMode.label") }),
  el("select", { id: `slow-mode-${postId}`, name: "seconds", value: SLOW_CHOICES.includes(seconds) ? seconds : 0 },
    choice(0, t("slowMode.off")), SLOW_CHOICES.map((value) => choice(value, slowTime(value)))),
  el("button", { type: "submit", class: "button button-quiet", text: t("slowMode.save") }));

// ---- To another board

function moveForm(postId, current) {
  const said = status("muted move-board-status");
  // Even staff can't move a post onto a board only staff can post on.
  const boards = boardChoices(null).map(({ value }) => value).filter((slug) => slug !== current);
  const select = el("select", { id: `move-board-${postId}`, class: "move-board-select" }, boards.map((slug) => choice(slug, boardLabel(slug))));
  const move = async ({ currentTarget: button }) => {
    button.disabled = true;
    try {
      await api("/api/admin/move-board", { method: "POST", body: { postId, board: select.value } });
      said.textContent = t("boardHint.moved", { board: boardLabel(select.value) });
    } catch (error) {
      said.textContent = error.message;
      button.disabled = false;
    }
  };
  return el("form", { class: "move-board-form", on: { submit: (event) => event.preventDefault() } },
    el("label", { for: select.id, text: t("moveBoard.summary") }), select,
    el("button", { type: "button", class: "button button-quiet move-board-go", on: { click: move }, text: t("boardHint.move") }), said);
}

/** What goes into "more", under the staff buttons. */
export const staffForms = ({ id, board = "general", slowModeSeconds }) => [slowForm(id, slowModeSeconds), moveForm(id, board)];

// ---- Locked

/** That it's locked, and for staff why. */
export async function lockReason(postId) {
  const { reason } = await api(`/api/admin/threads/${postId}/lock`);
  return reason ? [el("p", { class: "thread-lock-reason", text: t("threadLock.reason", { reason }) })] : [];
}

// ---- Timers (module "topic-timers")

const HOUR_MS = 3_600_000;
const PRESETS = [["postTimers.inHour", HOUR_MS], ["postTimers.inDay", 24 * HOUR_MS], ["postTimers.inWeek", 7 * 24 * HOUR_MS]];
const KINDS = { close: ["postTimers.kindClose", "postTimers.closesOn"], open: ["postTimers.kindOpen", "postTimers.opensOn"] };
const timerPath = (path, postId, kind) => `/api/${path}?${new URLSearchParams({ post: postId, ...(kind ? { kind } : {}) })}`;
const timerText = ({ kind, at }) => t(KINDS[kind][1], { date: new Date(at).toLocaleString(currentLocale(),
  { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) });

const two = (number) => String(number).padStart(2, "0");
/** A time the way a date and time field wants it: here, without a zone. */
export const fieldTime = (date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;

function timerPanel(postId) {
  const list = el("ul", { class: "post-timers-list" });
  const said = status("post-timers-status");
  const kind = el("select", { id: `post-timer-kind-${postId}` }, Object.entries(KINDS).map(([value, [key]]) => choice(value, t(key))));
  const when = el("input", { type: "datetime-local", id: `post-timer-when-${postId}` });
  const none = () => list.replaceChildren(el("li", { class: "muted", text: t("postTimers.none") }));

  /** One change, what to say about it, and the list again. */
  async function change(button, kindNow, options, done, saved) {
    button.disabled = true;
    said.textContent = "";
    try {
      await api(timerPath("admin/post-timers", postId, kindNow), options);
      saved?.();
      said.textContent = t(done);
      await load();
    } catch (error) {
      said.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }
  async function load() {
    const { timers } = await api(timerPath("admin/post-timers", postId));
    if (!timers.length) none();
    else list.replaceChildren(...timers.map((timer) => el("li", {}, el("span", { text: timerText(timer) }),
      el("button", { type: "button", class: "button-link", text: t("postTimers.cancel"), on: { click: ({ currentTarget }) => change(currentTarget, timer.kind, { method: "DELETE" }, "postTimers.cancelled") } }))));
  }
  async function save({ currentTarget }) {
    const picked = when.value;
    if (!picked) {
      said.textContent = t("postTimers.pickTime");
      when.focus();
      return;
    }
    // Emptied before the list loads again, or it takes the next time you pick.
    await change(currentTarget, kind.value, { method: "PUT", body: { at: new Date(picked).toISOString() } }, "postTimers.saved",
      () => { if (when.value === picked) when.value = ""; });
  }
  load().catch(none);
  return el("details", { class: "post-timers" }, el("summary", { text: t("modules.label.postTimers") }), list,
    el("label", { for: kind.id, text: t("postTimers.kind") }), kind, el("label", { for: when.id, text: t("postTimers.when") }), when,
    el("div", { class: "post-timers-presets" }, PRESETS.map(([key, ms]) =>
      el("button", { type: "button", class: "button-link", on: { click: () => { when.value = fieldTime(new Date(Date.now() + ms)); } }, text: t(key) }))),
    el("button", { type: "button", class: "button", on: { click: save }, text: t("postTimers.save") }), said);
}

/** When it closes or opens by itself, and for staff the panel to set that. */
export async function timerParts({ id }, user, signal) {
  if (!moduleOptedIn("topic-timers")) return [];
  const { timers } = await api(timerPath("post-timers", id), { signal }).catch(() => ({ timers: [] }));
  return [...timers.map((timer) => el("p", { class: "post-timer-note", role: "status", text: timerText(timer) })), ...(isStaff(user) ? [timerPanel(id)] : [])];
}

// ---- Who takes care of it (module "discourse-assign")

/** A box under the post's buttons that says who's on it, with the picker to change that. */
export async function showAssigned(card, signal) {
  if (!moduleOptedIn("discourse-assign") || !isStaff()) return;
  const path = `/api/admin/assignments/post/${card.dataset.postId}`;
  const { assignee: now, admins } = await api(path, { signal });
  const box = el("div", { class: "post-assign" });
  card.querySelector(":scope > .post-actions").after(box);
  paint(now);

  function paint(assignee) {
    const said = status("post-assign-status");
    const select = el("select", { class: "post-assign-pick", "aria-label": t("assign.label"), value: assignee?.username },
      admins.map(({ username }) => choice(username, username)));
    const change = async (options) => {
      const buttons = box.querySelectorAll("button");
      for (const button of buttons) button.disabled = true;
      try {
        const reply = await api(path, options);
        paint(reply?.assignee ?? null);
      } catch (error) {
        for (const button of buttons) button.disabled = false;
        said.textContent = error.message;
      }
    };
    box.replaceChildren(...[
      el("p", { class: "post-assign-current", text: assignee ? t("assign.current", { name: assignee.username }) : t("assign.none") }), select,
      el("button", { type: "button", class: "button post-assign-save", text: t("assign.assign"), on: { click: () => { if (select.value) change({ method: "PUT", body: { username: select.value } }); } } }),
      assignee && el("button", { type: "button", class: "button button-quiet post-assign-remove", text: t("assign.unassign"), on: { click: () => change({ method: "DELETE" }) } }),
      said,
    ].filter(Boolean));
  }
}
