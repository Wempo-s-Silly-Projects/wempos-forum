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

// Who sees what of you: the who's-online list, your profile and your invite link.
import { api } from "../core/api.js";
import { el, heading, panel } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn, setting } from "../core/site.js";
import { actionButton } from "./bits.js";

const COPIED_MS = 2000;
const HIDE = "/api/me/hide-profile";
const FEDIVERSE = "/api/me/fediverse";

const markPresence = (invisible) => {
  for (const button of document.querySelectorAll(".presence-invisible-toggle")) {
    button.setAttribute("aria-pressed", String((button.dataset.invisible === "1") === invisible));
  }
};

export function presencePanel() {
  const choice = (invisible, text) => actionButton("presence-invisible", t(text), "button button-secondary presence-invisible-toggle", { invisible, icon: invisible ? "eye-off" : "eye" });
  // A heartbeat that asks for nothing answers what's stored. If it fails the
  // buttons just stay unmarked.
  api("/api/presence", { method: "POST", body: {} }).then((answer) => markPresence(Boolean(answer?.invisible)), () => {});
  return panel({ icon: "eye", text: t("feed.presenceTitle") }, t("feed.presenceNote"),
    el("div", { class: "presence-toggle" }, choice(0, "feed.presenceVisible"), choice(1, "feed.presenceInvisible")));
}

async function setPresence(button) {
  const answer = await api("/api/presence", { method: "POST", body: { invisible: button.dataset.invisible === "1" } });
  markPresence(Boolean(answer?.invisible));
}

/** Only while the staff let people hide; whoever is hidden can always come back. */
export function hideProfilePanel() {
  if (!setting("allow_users_to_hide_profile")) return null;
  const status = el("p", { class: "muted", role: "status" });
  const box = el("input", { type: "checkbox", disabled: true });
  const show = (answer) => {
    box.checked = answer?.hidden === true;
    box.disabled = answer?.allowed !== true && !box.checked;
  };
  const failed = () => { status.textContent = t("hideProfile.saveError"); };
  box.addEventListener("change", async () => {
    const hidden = box.checked;
    box.disabled = true;
    status.textContent = "";
    try {
      show(await api(HIDE, { method: "PUT", body: { hidden } }));
    } catch {
      box.checked = !hidden;
      box.disabled = false;
      failed();
    }
  });
  api(HIDE).then(show, failed);
  const node = panel({ icon: "eye-off", text: t("hideProfile.title") }, t("hideProfile.note"), el("label", {}, box, el("span", { text: t("hideProfile.toggle") })), status);
  node.classList.add("hide-profile-panel");
  return node;
}

/** Whether your posts may go to other fediverse servers. Out until you say yes. */
export async function fediversePanel() {
  if (!moduleOptedIn("fediverse")) return null;
  const answer = await api(FEDIVERSE).catch(() => null);
  if (!answer?.allowed) return null;
  const status = el("p", { class: "muted", role: "status" });
  const box = el("input", { type: "checkbox", checked: !answer.optOut });
  box.addEventListener("change", async () => {
    const yes = box.checked;
    box.disabled = true;
    status.textContent = "";
    try {
      await api(FEDIVERSE, { method: "PUT", body: { optOut: !yes } });
      status.textContent = t(yes ? "outside.me.in" : "outside.me.out");
    } catch {
      box.checked = !yes;
      status.textContent = t("outside.me.failed");
    }
    box.disabled = false;
  });
  const node = panel({ icon: "globe", text: t("outside.me.title") }, t("outside.me.note"), el("label", {}, box, " ", el("span", { text: t("outside.me.toggle") })), status);
  node.classList.add("fediverse-panel");
  return node;
}

/** Once, on top of the page: yes is already ticked, but nothing goes out before they answer. */
export function showFediverseAsk() {
  if (document.querySelector(".fediverse-ask")) return;
  const title = heading({ icon: "globe", text: t("outside.ask.title") }, 2);
  title.id = "fediverse-ask-title";
  const box = el("input", { type: "checkbox", checked: true });
  const said = el("p", { role: "status" });
  const answer = (choose) => async () => {
    const yes = choose();
    for (const button of buttons) button.disabled = true;
    said.textContent = "";
    try {
      await api(FEDIVERSE, { method: "PUT", body: { optOut: !yes } });
      said.textContent = t(yes ? "outside.me.in" : "outside.ask.out");
      form.remove();
    } catch {
      said.textContent = t("outside.me.failed");
      for (const button of buttons) button.disabled = false;
    }
  };
  const choice = (key, icon, choose) => el("button", { type: "button", class: "button button-secondary", icon, text: t(key), on: { click: answer(choose) } });
  const buttons = [choice("outside.ask.ok", "check", () => box.checked), choice("outside.ask.no", "x", () => false)];
  const form = el("div", {}, el("p", { text: t("outside.ask.note") }), el("label", {}, box, " ", el("span", { text: t("outside.ask.yes") })), el("div", { class: "form-actions" }, buttons));
  document.body.prepend(el("section", { class: "fediverse-ask", "aria-labelledby": title.id }, title, form, said));
}

export function invitePanel(username) {
  const link = `${location.origin}/join?ref=${encodeURIComponent(username)}`;
  const status = el("span", { class: "invite-status", role: "status" });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      status.textContent = t("render.linkCopied");
    } catch {
      status.textContent = t("render.copyLinkFailed");
    }
    setTimeout(() => { status.textContent = ""; }, COPIED_MS);
  };
  const node = panel({ icon: "user-plus", text: t("invite.title") }, t("invite.body"),
    el("label", { class: "invite-label", for: "invite-link", text: t("invite.linkLabel") }),
    el("input", { type: "text", id: "invite-link", class: "invite-link", readOnly: true, value: link }),
    el("button", { type: "button", class: "button button-secondary invite-copy", icon: "copy", on: { click: copy }, text: t("invite.copy") }), status);
  node.classList.add("invite-panel");
  return node;
}

export const ACTIONS = { "presence-invisible": setPresence };
