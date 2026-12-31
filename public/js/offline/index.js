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

// Reading and writing without a line: the posts a member opened, and what
// waits to go out. The pieces are in core/offline-store.js and core/outbox.js.
import { on } from "../core/bus.js";
import { state } from "../core/state.js";

const FLUSH = "outbox-flush"; // public/sw.js says it when the line is back

// One import for everybody: two of them may finish in any order, and "keep this
// post" must never come before "this is who's here".
let module = null;
function sync() {
  module ??= import("./sync.js").catch((error) => {
    module = null; // without a line; the next one tries again
    throw error;
  });
  return module;
}

const line = () => import("./waiting.js");

const failed = (error) => console.error("Offline:", error);
const quietly = (work, part = sync) => { part().then(work).catch(failed); };

function onStart() {
  const catchUp = (options) => { if (state.user) quietly((it) => it.catchUp(options), line); };
  on("post-opened", (post) => { if (state.user) quietly((it) => it.keep(post)); });
  on("blocked", (userId) => quietly((it) => it.forgetTheirs(userId)));
  on("place", (name, box, threadId) => { if (name === "waiting-replies") quietly((it) => it.fillWaiting(box, threadId), line); });
  on("waiting", () => quietly((it) => it.drawLine(), line));
  on("cards-drawn", (root) => { if (state.user) quietly((it) => it.markNew(root), line); });
  addEventListener("online", () => catchUp());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) catchUp({ isGlance: true }); });
  navigator.serviceWorker?.addEventListener("message", ({ data }) => { if (data?.type === FLUSH) catchUp(); });
}

export default {
  onStart,
  // A guest too: what somebody left behind when their session ran out goes away.
  onSession: async (user) => (await sync()).follow(user?.id ?? null),
  onSignOut: async () => (await sync()).forget(),
  afterPage: async () => { if (state.user) await (await line()).afterPage(); },
  onPageFailure: async (page) => (await line()).drawInstead(page),
};
