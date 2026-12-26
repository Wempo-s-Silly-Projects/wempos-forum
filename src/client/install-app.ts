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

// "install the forum" in Settings: the same site in its own window with its
// own icon, which is also the only way an iPhone may get notifications.
// Chrome-family browsers hand over an install prompt (kept by boot-loader.ts,
// because it can arrive before the app does); the others only have a menu
// item, so they get told where it is.
import { t } from "./i18n.ts";
import { isIos, isStandalone } from "./push-settings.ts";

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome?: string }>;
}
type InstallWindow = Window & { forumInstallPrompt?: InstallPrompt | null };

export function createInstallPanel(
  doc: Document, { win = window, nav = navigator }: { win?: InstallWindow; nav?: Navigator } = {},
): HTMLElement {
  const panel = doc.createElement("section");
  panel.className = "panel install-panel";
  const heading = doc.createElement("h2");
  heading.textContent = t("install.title");
  const help = doc.createElement("p");
  help.className = "muted push-note";
  help.textContent = t("install.help");
  const status = doc.createElement("p");
  status.className = "muted push-status";
  status.setAttribute("role", "status");
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "button";
  button.textContent = t("install.button");
  panel.append(heading, help, button, status);

  const show = (key: string | null, canAsk: boolean): void => {
    button.hidden = !canAsk;
    status.textContent = key ? t(key) : "";
  };
  const update = (): void => {
    if (isStandalone(win, nav)) show("install.done", false);
    else if (win.forumInstallPrompt) show(null, true);
    else show(isIos(nav) ? "push.iosHint" : "install.menu", false);
  };
  button.addEventListener("click", () => void (async () => {
    const ask = win.forumInstallPrompt;
    if (!ask) return;
    // A prompt works once; the browser sends a new event if they say no.
    win.forumInstallPrompt = null;
    try {
      await ask.prompt();
      const choice = await ask.userChoice;
      if (choice.outcome === "accepted") show("install.done", false);
      else update();
    } catch {
      update();
    }
  })());
  win.addEventListener("beforeinstallprompt", update); // i18n-ignore: event name
  win.addEventListener("appinstalled", () => show("install.done", false)); // i18n-ignore: event name
  update();
  return panel;
}
