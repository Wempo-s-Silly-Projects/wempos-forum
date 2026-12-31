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

// "install the forum": the same site in a window of its own, which is also the
// only way an iPhone gets notifications. Chromium hands over its question
// (js/boot-loader.js keeps it, it can come before the app does); other
// browsers have it in a menu.
import { el, panel } from "../core/dom.js";
import { t } from "../core/i18n.js";

// An iPad says it's a Mac, but no Mac has a touch screen.
export const isApple = ({ userAgent, platform, maxTouchPoints }) => /iPhone|iPad|iPod/.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);
export const isInstalled = () => globalThis.forumInstall?.isDone || navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;

export function installPanel() {
  const status = el("p", { class: "muted push-status", role: "status" });
  const button = el("button", { type: "button", class: "button button-secondary", icon: "download", text: t("install.button"), on: { click: ask } });

  function say(key) {
    button.hidden = Boolean(key);
    status.textContent = key ? t(key) : "";
  }
  function update() {
    if (isInstalled()) say("install.done");
    else if (globalThis.forumInstall?.question) say(null);
    else say(isApple(navigator) ? "push.iosHint" : "install.menu");
  }
  async function ask() {
    const { question } = globalThis.forumInstall;
    // It works once; the browser brings a new one after a no.
    globalThis.forumInstall.question = null;
    await question.prompt();
    const { outcome } = await question.userChoice;
    if (outcome === "accepted") say("install.done");
    else update();
  }

  update();
  const box = panel({ icon: "download", text: t("install.title") }, t("install.help"), button, status);
  box.classList.add("install-panel");
  box.addEventListener("install-change", update);
  return box;
}
