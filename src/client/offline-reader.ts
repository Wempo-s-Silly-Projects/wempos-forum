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

// The offline reader (perf wave 2026-12): public/offline.html runs this when
// the service worker answers a navigation with no signal. It reads only this
// device's own saved copies (offline-store.ts, the account that saved them)
// and never the network; on /posts/<id> it draws that thread if it's saved,
// anywhere else (or if it isn't) the list of saved threads. When the signal
// comes back the page reloads into the real forum, which re-checks every
// saved copy with the server.
import { i18nReady } from "./i18n.ts";
import { listSavedThreads, readSavedThread } from "./offline-store.ts";
import { discardReply, pendingReplies } from "./offline-outbox.ts";
import { plainCard, renderSavedList, renderSavedThread } from "./offline-view.ts";

export const threadIdFromPath = (path: string): number | null => {
  const match = /^\/posts\/([0-9]{1,15})(?:\/|$)/.exec(path);
  return match ? Number(match[1]) : null;
};

async function paint(main: HTMLElement): Promise<void> {
  const id = threadIdFromPath(location.pathname);
  const saved = id === null ? null : await readSavedThread(id);
  if (saved) {
    const redraw = () => { void paint(main); };
    renderSavedThread(main, saved, plainCard, await pendingReplies(saved.id), (item) => {
      void discardReply(item.key).then(redraw);
    });
    return;
  }
  renderSavedList(main, await listSavedThreads(), { missingId: id });
}

async function start(): Promise<void> {
  await i18nReady();
  const main = document.querySelector<HTMLElement>("#main");
  if (!main) return;
  globalThis.addEventListener("online", () => location.reload());
  await paint(main);
}

if (typeof document !== "undefined" && document.querySelector("#main.offline-page")) void start();
