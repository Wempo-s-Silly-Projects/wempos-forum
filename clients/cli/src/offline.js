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

// What a member can still read without a line, and the replies that wait for
// one. The website's rules (public/js/core/offline-store.js and outbox.js):
//
// - Only for members, and only their own: somebody else signing in, or signing
//   out, takes everything away.
// - Never a hidden post. Only public ones are kept, and the forum is asked now
//   and then which of them this member may still see.
// - The 50 newest, for two weeks at most.
import { OFFLINE, readNamed, without, writeNamed } from "./keep.js";

const MOST_POSTS = 50;
const MOST_REPLIES = 200; // api/offline-visibility.js has the same
const KEPT_MS = 14 * 86_400_000;
const CLOCK_SLACK_MS = 60_000;
export const RECHECK_MS = 3_600_000;

const isPublic = ({ visibility }) => visibility === undefined || visibility === "public";
const NOTHING = Object.freeze({ posts: [], waiting: [], checkedAt: 0 });

/** { posts: [{ savedAt, post }], waiting: [{ key, path, json, at, trouble }], checkedAt } of this member here. */
export const readOffline = (site, me, now) => (me ? mineOf(readNamed(OFFLINE)[site], me, now) : NOTHING);
function mineOf(mine, me, now = Date.now()) {
  if (!mine || mine.me !== me) return NOTHING;
  const isFine = ({ savedAt, post }) => post && now - savedAt <= KEPT_MS && savedAt <= now + CLOCK_SLACK_MS;
  return { ...NOTHING, ...mine, posts: (mine.posts ?? []).filter(isFine) };
}

export function changeOffline(site, me, change) {
  if (!me) return;
  writeNamed(OFFLINE, (all) => ({ ...all, [site]: { ...change(mineOf(all[site], me)), me } }));
}

export function forgetOffline(site) {
  if (Object.hasOwn(readNamed(OFFLINE), site)) writeNamed(OFFLINE, (all) => without(all, site));
}

/** `posts` with the one just opened on top, or without it when it isn't public any more. */
export function withPost(posts, post, now = Date.now()) {
  const others = posts.filter((one) => one.post.id !== post.id);
  if (!Number.isSafeInteger(post.id) || !isPublic(post)) return others;
  const copy = { ...post, replies: (post.replies ?? []).filter(isPublic).slice(0, MOST_REPLIES) };
  return [{ savedAt: now, post: copy }, ...others].slice(0, MOST_POSTS);
}

/** `posts` without anything a member wrote: for when you block them. */
export const withoutAuthor = (posts, id) => posts.filter(({ post }) => post.author?.id !== id)
  .map((one) => ({ ...one, post: { ...one.post, replies: one.post.replies.filter(({ author }) => author?.id !== id) } }));

/** What to ask POST /api/posts/still-visible, and what stays after its answer. One that makes no sense drops everything. */
export const askVisible = (posts) => ({ threads: posts.map(({ post }) => ({ id: post.id, replies: post.replies.map(({ id }) => id) })) });
export function stillVisible(posts, answer) {
  const list = Array.isArray(answer?.threads) ? answer.threads : [];
  const allowed = new Map(list.filter((one) => one?.visible === true && Array.isArray(one.replies)).map(({ id, replies }) => [id, new Set(replies)]));
  return posts.filter(({ post }) => allowed.has(post.id))
    .map((one) => ({ ...one, post: { ...one.post, replies: one.post.replies.filter(({ id }) => allowed.get(one.post.id).has(id)) } }));
}
