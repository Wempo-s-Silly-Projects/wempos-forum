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

// "phone notifications" in the settings: off until the member turns this
// browser on (the browser only asks then), what may buzz, and their devices.
import { api } from "../core/api.js";
import { el, panel } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { PUSH_PATH, isOn, turnOff, turnOn, whyNot } from "./push-device.js";

const KINDS = Object.freeze({ reply: "push.typeReply", mention: "push.typeMention" });

const note = (key) => el("p", { class: "muted push-note", text: t(key) });

function tick(key, checked, change) {
  const box = el("input", { type: "checkbox", checked });
  box.addEventListener("change", () => change(box));
  return { box, label: el("label", { class: "notification-pref" }, box, " ", t(key)) };
}

function kindSwitches(first, say) {
  let saved = first;
  const ticks = Object.entries(KINDS).map(([kind, key]) => [kind, tick(key, saved[kind], async (box) => {
    try {
      saved = (await api(`${PUSH_PATH}/prefs`, { method: "PUT", body: { ...saved, [kind]: box.checked } })).prefs;
      say("notifPrefs.saved");
    } catch {
      say("notifPrefs.saveError");
    }
    for (const [each, { box: other }] of ticks) other.checked = saved[each];
  })]);
  return el("div", { class: "push-prefs" }, ticks.map(([, { label }]) => label));
}

function deviceList(say) {
  const list = el("div", { class: "push-devices" });
  const remove = async (id) => {
    try {
      show((await api(`${PUSH_PATH}/subscriptions/${id}`, { method: "DELETE" })).devices);
      say("notifPrefs.saved");
    } catch {
      say("notifPrefs.saveError");
    }
  };
  function show(devices) {
    list.replaceChildren(...(devices.length ? [
      el("h3", { icon: "smartphone", text: t("push.devicesTitle") }),
      el("ul", {}, devices.map(({ id, label }) => el("li", {}, el("span", { text: label || t("push.deviceUnknown") }), " ",
        el("button", { type: "button", class: "button button-secondary", icon: "trash", text: t("common.remove"), on: { click: () => remove(id) } })))),
    ] : []));
  }
  return { list, show };
}

async function fill(box, { configured, publicKey, prefs, devices }) {
  if (!configured) {
    box.append(note("push.notSetUp"));
    return;
  }
  const status = el("p", { class: "muted push-status", role: "status" });
  const say = (key) => { status.textContent = t(key); };
  const { list, show } = deviceList(say);

  const flip = async (wanted) => {
    if (!wanted) {
      await turnOff();
      say("push.turnedOff");
      return false;
    }
    const isAllowed = await turnOn(publicKey);
    say(isAllowed ? "push.turnedOn" : "push.denied");
    return isAllowed;
  };
  const { box: power, label } = tick("push.toggle", false, async () => {
    const wanted = power.checked;
    power.disabled = true;
    try {
      power.checked = await flip(wanted);
      show((await api(PUSH_PATH)).devices);
    } catch {
      power.checked = await isOn().catch(() => !wanted);
      say("notifPrefs.saveError");
    }
    power.disabled = false;
  });
  const sendTest = async () => {
    try {
      show((await api(`${PUSH_PATH}/test`, { method: "POST" })).devices);
      say("push.testSent");
    } catch {
      say("notifPrefs.saveError");
    }
  };

  const problem = whyNot();
  power.disabled = Boolean(problem);
  power.checked = !problem && await isOn().catch(() => false);
  show(devices);
  box.append(...(problem ? [note(problem)] : []), label, kindSwitches(prefs, say), list,
    el("button", { type: "button", class: "button button-secondary", icon: "send", text: t("push.test"), on: { click: sendTest } }), status);
}

export function pushPanel() {
  const box = panel({ icon: "bell", text: t("push.title") }, "", note("push.help"));
  box.classList.add("push-panel");
  api(PUSH_PATH).then((answer) => fill(box, answer)).catch(() => box.append(note("notifPrefs.loadError")));
  return box;
}
