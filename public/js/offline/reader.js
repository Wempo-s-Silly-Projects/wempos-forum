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

// Runs in public/offline.html, which the service worker answers with when a
// page can't be reached. It shows this browser's own saved copies: the post in
// the address, else the list. With the line back the real page loads, and the
// forum is asked again which copies may stay.
import { i18nReady } from "../core/i18n.js";
import { savedThread, savedThreads } from "../core/offline-store.js";
import { discardReply, waitingReplies } from "../core/outbox.js";
import { pageAt } from "../shared/routes.js";
import { plainCard, savedList, savedPost, waitingCards } from "./view.js";

// Some browsers say "online" for a moment while a page opens without a line.
const SETTLE_MS = 300;

async function paint(main) {
  const { name, id } = pageAt(location.pathname, location.search);
  const saved = name === "post" ? await savedThread(id) : null;
  if (!saved) {
    main.replaceChildren(...savedList(await savedThreads(), { isMissing: name === "post" }));
    return;
  }
  const waiting = waitingCards(await waitingReplies(id), async ({ key }) => {
    await discardReply(key);
    await paint(main);
  });
  main.replaceChildren(...savedPost(saved, plainCard), ...waiting);
}

addEventListener("online", () => setTimeout(() => { if (navigator.onLine) location.reload(); }, SETTLE_MS));
await i18nReady();
await paint(document.querySelector("#main"));
