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

// What the forum may tell you about.
import { api } from "../core/api.js";
import { el, panel } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { state } from "../core/state.js";
import { countsInTab, paintTitle, setCountsInTab } from "../core/tabs.js";
import { cardsOn, turnCards } from "./newcomer.js";

const PREFS = "/api/me/notification-prefs";
export const KINDS = Object.freeze({
  reply: "notifPrefs.kindReply",
  subscription: "notifPrefs.kindSubscription",
  mention: "notifPrefs.kindMention",
  follow_thread: "notifPrefs.kindFollowThread",
  invite_joined: "notifPrefs.kindInviteJoined",
});

const tick = (name, checked, text, change, data = {}) => {
  const box = el("input", { type: "checkbox", checked, data });
  box.addEventListener("change", () => change(box.checked));
  return el("label", { class: name }, box, " ", text);
};

// Only this device knows about this one, so it's there even when the list isn't.
const tabCount = () => tick("tab-unread-pref", countsInTab(), t("feed.tabUnread"), (wanted) => {
  setCountsInTab(wanted);
  paintTitle(state.unread);
});

function kindList({ kinds = [], muted = [] }) {
  let saved = muted;
  const status = el("p", { class: "muted notification-prefs-status", role: "status" });
  const list = el("div", { class: "notification-prefs-list" });
  const boxes = () => [...list.querySelectorAll("input")];
  const save = async () => {
    const wanted = boxes().filter((box) => !box.checked).map((box) => box.dataset.kind);
    try {
      const answer = await api(PREFS, { method: "PUT", body: { muted: wanted } });
      saved = answer?.muted ?? wanted;
      status.textContent = t("notifPrefs.saved");
    } catch {
      status.textContent = t("notifPrefs.saveError");
    }
    for (const box of boxes()) box.checked = !saved.includes(box.dataset.kind);
  };
  // A kind this page has no words for yet isn't shown.
  list.append(...Object.keys(KINDS).filter((kind) => kinds.includes(kind))
    .map((kind) => tick("notification-pref", !saved.includes(kind), t(KINDS[kind]), save, { kind })));
  return [list, status];
}

export function notificationPrefsPanel() {
  const box = panel({ icon: "bell", text: t("notifPrefs.title") }, t("notifPrefs.help"), tabCount());
  box.classList.add("notification-prefs-panel");
  api(PREFS).then((answer) => box.append(...kindList(answer)), () => box.append(el("p", { class: "empty-state", text: t("notifPrefs.loadError") })));
  return box;
}

export function newcomerCardsPanel(user) {
  const box = panel({ icon: "compass", text: t("newcomer.onboardSettingTitle") }, "",
    tick("notification-pref", cardsOn(user.id), t("newcomer.onboardSettingLabel"), (wanted) => turnCards(user.id, wanted)));
  box.classList.add("onboarding-panel");
  return box;
}
