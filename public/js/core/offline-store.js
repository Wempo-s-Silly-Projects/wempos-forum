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

// What a member can still read without a line: the posts they opened, and the
// replies that wait to be sent (core/outbox.js).
//
// - Only for members. A guest saves nothing.
// - Every copy says whose it is, by a hash of the member's id. When somebody
//   else signs in, on signing out, or when the session ran out, everything
//   goes before anything else happens.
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
const HASH_CHARS = 32;

let stores = {
  threads: openStore("wempos-forum-offline-threads", "threads"),
  outbox: openStore("wempos-forum-offline-outbox", "outbox"),
};
let owner = null;

/** For tests: other stores with the same functions as openStore(). */
export function useStores(others) {
  stores = others;
  owner = null;
}

export const outboxStore = () => stores.outbox;
/** Whose things this tab keeps, or null for a guest. */
export const currentOwner = () => owner;

/** What stands for a member here: a hash, never the id itself. */
export async function ownerName(userId) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`wempos-forum-offline:${userId}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, HASH_CHARS);
}

/** Signing out: nothing stays behind. */
export async function forgetOffline() {
  owner = null;
  await Promise.allSettled([stores.threads.clear(), stores.outbox.clear()]);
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

/** Whose copies may be shown: this tab's member, or on the offline page whoever saved them. */
export const readingOwner = async () => owner ?? await storedOwner() ?? null;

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
