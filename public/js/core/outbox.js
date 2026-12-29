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

// Replies written without a line. Each waits in this browser with the
// Idempotency-Key it got first, and goes out when the line is back.
//
// Every try carries the same key, so the server answers a second one with the
// reply it already has: nothing is posted twice. Only one tab sends at a time,
// and a reply leaves the outbox after the server said yes. No answer, or
// trouble on the server's side, keeps it for later; a clear no is shown to the
// member, who can throw it away. Pictures need a line, so only text waits.
import { currentOwner, outboxStore, readingOwner } from "./offline-store.js";

const LOCK = "wempos-forum-outbox";
const SYNC_TAG = "forum-outbox"; // public/sw.js listens for it
const MAX_REASON = 300;
const GONE = 410;
const TRY_AGAIN = [408, 429];
const SERVER_ERROR = 500;
// How Chromium, Firefox and WebKit say that no answer came.
const NO_ANSWER = /failed to fetch|networkerror|network error|load failed|network connection/i;

/** True when no answer came at all. A bug of ours must still show as one. */
export const isNetworkFailure = (error, isOffline = globalThis.navigator?.onLine === false) =>
  error instanceof TypeError && error.status === undefined && (isOffline || NO_ANSWER.test(error.message));

const isLater = ({ status }) => typeof status !== "number" || status >= SERVER_ERROR || TRY_AGAIN.includes(status);

/** A service worker with Background Sync wakes an open tab when the line is back. */
async function askForSync() {
  const { sync } = await globalThis.navigator?.serviceWorker?.ready ?? {};
  await sync?.register(SYNC_TAG);
}

/** Keeps a reply for later. Throws when this browser can't. */
export async function queueReply({ threadId, targetId, body, key }, now = Date.now()) {
  const owner = currentOwner();
  if (!owner) throw new Error("nobody is signed in");
  const item = { key, owner, threadId, targetId, body, createdAt: now, state: "waiting" };
  await outboxStore().set(key, item);
  askForSync().catch(() => {});
  return item;
}

const itemsOf = async (owner) => (await outboxStore().all()).filter((item) => item.owner === owner).sort((a, b) => a.createdAt - b.createdAt);

/** What still waits in one thread, oldest first. */
export async function waitingReplies(threadId) {
  const owner = await readingOwner();
  const items = owner ? await itemsOf(owner).catch(() => []) : [];
  return items.filter((item) => item.threadId === threadId);
}

export const discardReply = (key) => outboxStore().remove(key);

// Without Web Locks two tabs can send the same reply; the key sorts that out.
const alone = (work) => (globalThis.navigator?.locks ? navigator.locks.request(LOCK, work) : work());

/** "sent", "refused", or "later" when there's no point in going on now. */
async function sendOne(item, send) {
  try {
    await send(item);
  } catch (error) {
    // Gone: it went out before and was deleted since.
    if (error.status !== GONE) {
      if (isLater(error)) return "later";
      await outboxStore().set(item.key, { ...item, state: "failed", error: String(error.message).slice(0, MAX_REASON) });
      return "refused";
    }
  }
  await outboxStore().remove(item.key);
  return "sent";
}

/** Sends what waits, oldest first, until the line is gone again. Answers the ones that went out. */
export async function sendWaiting(send) {
  const owner = currentOwner();
  if (!owner) return [];
  const sent = [];
  await alone(async () => {
    // Read in here: another tab may just have sent some.
    for (const item of (await itemsOf(owner)).filter(({ state }) => state === "waiting")) {
      if (currentOwner() !== owner) return;
      const result = await sendOne(item, send);
      if (result === "later") return;
      if (result === "sent") sent.push(item);
    }
  });
  return sent;
}
