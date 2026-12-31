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

// What a member can still read without a line: the posts they opened, and what
// they wrote that waits to be sent (core/outbox.js).
//
// - Only for members. A guest saves nothing.
// - Every copy says whose it is, by a hash of the member's id. When somebody
//   else signs in, on signing out, or when the session ran out, the posts go
//   before anything else happens.
// - What waits to be sent is locked with a key only that member gets from the
//   forum (GET /api/me/line-key). The key goes with the posts, so what's left
//   can't be read by anybody until the same member signs in again.
// - Never a hidden post. Only public rows are kept, and with a line the server
//   is asked which of them this member may still see (POST
//   /api/posts/still-visible). Blocking somebody drops their posts right away.
// - The 50 newest, for two weeks at most.
// Without a database nothing is kept, and nobody notices.
import { openStore } from "./database.js";

export const MOST_THREADS = 50;
export const MOST_REPLIES = 200; // api/offline-visibility.js has the same
export const KEPT_MS = 14 * 24 * 60 * 60 * 1000;
const CLOCK_SLACK_MS = 60_000;
const OWNER = "meta:owner";
const KEY = "meta:key";
const HASH_CHARS = 32;

let stores = {
  threads: openStore("wempos-forum-offline-threads", "threads"),
  outbox: openStore("wempos-forum-waiting", "waiting"),
  pictures: openStore("wempos-forum-waiting-pictures", "pictures"),
  // Up to version 5.3 replies waited here, for anybody to read.
  before: openStore("wempos-forum-offline-outbox", "outbox"),
};
let owner = null;
let unlocked = null; // { owner, key }

/** For tests: other stores with the same functions as openStore(). */
export function useStores(others) {
  stores = others;
  owner = null;
  unlocked = null;
}

export const outboxStore = () => stores.outbox;
export const pictureStore = () => stores.pictures;
export const oldOutboxStore = () => stores.before;
/** Whose things this tab keeps, or null for a guest. */
export const currentOwner = () => owner;

/** What stands for a member here: a hash, never the id itself. */
export async function ownerName(userId) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`wempos-forum-offline:${userId}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, HASH_CHARS);
}

/** Does this member have something in the line? Done ones don't count. */
export const hasWaiting = async () => (await stores.outbox.all().catch(() => [])).some((record) => record.box && record.owner === owner);

/** Signing out: no post stays behind, and nobody can open what waits. */
export async function forgetOffline() {
  owner = null;
  unlocked = null;
  await Promise.allSettled([stores.threads.clear(), stores.before?.clear()]);
}

const storedOwner = () => stores.threads.get(OWNER).catch(() => undefined);

/** Follows who's signed in (null: nobody). Somebody else's things go first. */
export async function setOwner(userId) {
  owner = null;
  const before = await storedOwner();
  if (userId === null) {
    if (before !== undefined) await forgetOffline();
    return;
  }
  const name = await ownerName(userId);
  if (before !== name) {
    await forgetOffline();
    try {
      await stores.threads.set(OWNER, name);
    } catch {
      return; // no database, so nothing to keep things in
    }
  }
  owner = name;
}

/** The offline page writes things down for whoever was here last: without a line nobody else can have signed in. */
export async function resumeOwner() {
  owner = await storedOwner() ?? null;
}

/** Whose copies may be shown: this tab's member, or on the offline page whoever saved them. */
export const readingOwner = async () => owner ?? await storedOwner() ?? null;

const bytesOf = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/**
 * The key for what waits (a CryptoKey), or null when there is none yet.
 * ask() gets { key, userId } from the forum; it's asked once per sign-in.
 */
export async function lineKey(ask = null) {
  const name = await readingOwner();
  if (!name) return null;
  if (unlocked?.owner === name) return unlocked.key;
  let text = await stores.threads.get(KEY);
  if (text === undefined) {
    const answer = await ask?.();
    // Somebody else may have signed in in another tab.
    if (!answer || await ownerName(answer.userId) !== name || owner !== name) return null;
    text = answer.key;
    await stores.threads.set(KEY, text);
  }
  const key = await crypto.subtle.importKey("raw", bytesOf(text), "AES-GCM", false, ["encrypt", "decrypt"]);
  unlocked = { owner: name, key };
  return key;
}

// ---- One thread

const isPublic = ({ visibility }) => visibility === undefined || visibility === "public";
const keyOf = (thread) => `t:${thread.owner}:${thread.id}`;

/** The post and its public replies, or null when the post itself isn't public. */
export function cleanCopy(post) {
  if (!Number.isSafeInteger(post?.id) || post.id < 1 || !isPublic(post)) return null;
  return { ...post, replies: (post.replies ?? []).filter(isPublic).slice(0, MOST_REPLIES) };
}

/** The newest ones that aren't too old; `dropped` is the rest. */
export function sortOut(threads, now) {
  const kept = threads.filter(({ savedAt }) => now - savedAt <= KEPT_MS && savedAt <= now + CLOCK_SLACK_MS)
    .sort((a, b) => b.savedAt - a.savedAt).slice(0, MOST_THREADS);
  return { kept, dropped: threads.filter((thread) => !kept.includes(thread)) };
}

const withReplies = (thread, mayStay) => ({ ...thread, post: { ...thread.post, replies: thread.post.replies.filter(mayStay) } });

// ---- All of them

const threadsOf = async (name) => (await stores.threads.all()).filter((thread) => thread?.owner === name && thread.post);

/** Puts each thread through `change`, which answers the new one, or null when it has to go. */
async function changeThreads(threads, change) {
  await Promise.all(threads.map((thread) => {
    const next = change(thread);
    if (!next) return stores.threads.remove(keyOf(thread));
    return next.post.replies.length === thread.post.replies.length ? null : stores.threads.set(keyOf(next), next);
  }));
}

const dropAll = (threads) => changeThreads(threads, () => null);

/** Keeps the post this member just opened, or drops the old copy when it isn't public any more. */
export async function saveThread(post, now = Date.now()) {
  if (!owner) return;
  const thread = { owner, id: post.id, savedAt: now, post: cleanCopy(post) };
  try {
    if (!thread.post) {
      await stores.threads.remove(keyOf(thread));
      return;
    }
    await stores.threads.set(keyOf(thread), thread);
    await dropAll(sortOut(await threadsOf(thread.owner), now).dropped);
  } catch {
    // Full or blocked. A copy is a bonus.
  }
}

/** The saved threads, newest first. */
export async function savedThreads(now = Date.now()) {
  const name = await readingOwner();
  if (!name) return [];
  return sortOut(await threadsOf(name).catch(() => []), now).kept;
}

export const savedThread = async (id, now) => (await savedThreads(now)).find((thread) => thread.id === id) ?? null;

/** Blocking somebody: their posts leave every copy. */
export async function forgetAuthor(userId) {
  if (!owner) return;
  const isTheirs = ({ author }) => author?.id === userId;
  const threads = await threadsOf(owner).catch(() => []);
  await changeThreads(threads, (thread) => (isTheirs(thread.post) ? null : withReplies(thread, (reply) => !isTheirs(reply))));
}

/**
 * Drops what this member may not see any more. `ask(threads)` answers the
 * server's list. When asking fails nothing changes, it's asked again later; an
 * answer that makes no sense drops everything.
 */
export async function recheckThreads(ask, now = Date.now()) {
  const name = owner;
  if (!name) return;
  const { kept, dropped } = sortOut(await threadsOf(name).catch(() => []), now);
  await dropAll(dropped);
  if (!kept.length) return;
  const answer = await ask(kept.map(({ id, post }) => ({ id, replies: post.replies.map((reply) => reply.id) })));
  if (owner !== name) return;
  const list = Array.isArray(answer?.threads) ? answer.threads : [];
  const allowed = new Map(list.filter(({ visible }) => visible === true).map(({ id, replies }) => [id, new Set(replies)]));
  await changeThreads(kept, (thread) => {
    const replies = allowed.get(thread.id);
    return replies ? withReplies(thread, ({ id }) => replies.has(id)) : null;
  });
}
