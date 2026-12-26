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

// Offline glue for the app (perf wave 2026-12): keeps offline-store.ts in
// step with the session, re-checks saved threads and sends the reply outbox
// whenever we're online, and draws a saved copy when a thread can't load.
import { api } from "./api.js";
import { mainContent, setMessage } from "./dom.js";
import { currentLocale, t } from "./i18n.js";
import { state } from "./state.js";
                                           
import {
  listSavedThreads, readSavedThread, revalidateSaved, saveThread, syncOfflineOwner,
} from "./offline-store.js";
import { discardReply, flushOutbox, isNetworkFailure, pendingReplies } from "./offline-outbox.js";
                                                     
import { renderSavedList, renderSavedThread } from "./offline-view.js";
                                                  
import { createPostCard } from "./render.js";
                                              

// The real post card: the app has render.ts loaded already.
const appCard           = (post, doc) => createPostCard(post                         , doc, state.currentUser ?? null);

let ownerReady                   = Promise.resolve();
let lastUserId          = undefined;

const online = ()          => globalThis.navigator?.onLine !== false;

export const sendQueuedReply = (item            )                   =>
  api("/api/posts/" + String(item.targetId) + "/replies", {
    method: "POST", body: { body: item.body }, idempotencyKey: item.key, retry: false,
  });

let catchingUp                       = null;

/** Re-check saved threads, then send waiting replies. One run at a time. */
export function catchUpOffline()                {
  if (!online() || !state.currentUser) return Promise.resolve();
  catchingUp ??= (async () => {
    await ownerReady;
    await revalidateSaved((path, options) => api(path, options)).catch(() => {});
    const result = await flushOutbox(sendQueuedReply).catch(() => null);
    if (result && result.sent > 0) {
      const route = state.activeRoute;
      if (route?.name === "post") await state.renderRoute?.(route);
      setMessage(t("offline.repliesSent"));
    }
  })().finally(() => { catchingUp = null; });
  return catchingUp;
}

/** After every session read: the stores follow the signed-in member. */
export function syncOfflineSession(user                                     )       {
  const id = user?.id ?? null;
  if (id === lastUserId) return;
  lastUserId = id;
  ownerReady = syncOfflineOwner(id).catch(() => null);
  void ownerReady.then(() => catchUpOffline());
}

/** The thread page keeps what it just drew (members only). */
export function keepForOffline(post         )       {
  void ownerReady.then(() => saveThread(post));
}

/**
 * A route that failed with no signal: a thread draws its saved copy, the
 * home page the saved list. Returns false for anything else.
 */
export async function renderOfflineFallback(route          , error         )                   {
  if (!isNetworkFailure(error)) return false;
  if (route.name !== "post" && route.name !== "home") return false;
  const main = mainContent();
  if (route.name === "post") {
    const saved = await readSavedThread(route.id);
    if (saved) {
      const draw = async ()                => {
        renderSavedThread(main, saved, appCard, await pendingReplies(saved.id), (item) => {
          void discardReply(item.key).then(draw);
        });
      };
      await draw();
      return true;
    }
  }
  renderSavedList(main, await listSavedThreads(), { missingId: route.name === "post" ? route.id : null });
  return true;
}

/** Ask the worker to keep this page's language in the build cache too. */
function cacheLocaleInWorker()       {
  const container = globalThis.navigator?.serviceWorker                                      ;
  if (typeof container?.ready?.then !== "function") return;
  container.ready.then((registration) => {
    registration.active?.postMessage({ type: "cache-locale", code: currentLocale() });
  }).catch(() => {});
}

export function startOfflineSync()       {
  globalThis.addEventListener?.("online", () => { void catchUpOffline(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void catchUpOffline();
  });
  globalThis.navigator?.serviceWorker?.addEventListener?.("message", (event              ) => {
    if ((event.data                             )?.type === "outbox-flush") void catchUpOffline();
  });
  cacheLocaleInWorker();
}
