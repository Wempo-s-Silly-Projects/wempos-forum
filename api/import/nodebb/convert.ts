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

// NodeBB post -> ImportPost + MissingItem[] + ImportMember. Pure: no
// network, no clock. The invariant the tests pin: every post given in
// comes out as exactly one ImportPost or one MissingItem of kind 'post'.
import type { ImportMember, ImportPost, MissingItem } from '../bundle.ts';
import { guestId, HIDDEN_DETAIL, withTitle } from '../forums/common.ts';
import { convertHtml } from './html.ts';
import type { TopicUnit } from './scan.ts';
import { isOn, type NbPost, type NbUser, slugText } from './types.ts';

const MS_PER_SECOND = 1000;
const UPVOTE_EMOJI = '\u{1F44D}';
const LANG_KEY = /^\[\[[^\]]*\]\]$/;

export interface PostContext {
  baseUrl: string;
  unit: TopicUnit;
  placeName: string;
  /** Topic title as the topic page gave it (falls back to the scan's). */
  title: string;
  /** Source id of the topic's first post, or null if none came yet. */
  topicStart: string | null;
}

export interface PostResult {
  post?: ImportPost;
  member?: ImportMember;
  missing: MissingItem[];
}

/** "[[global:guest]]" style language keys aren't names. */
function cleanName(name: string | undefined, fallback: string): string {
  const n = (name ?? '').trim();
  return n === '' || LANG_KEY.test(n) ? fallback : n;
}

export function memberOf(user: NbUser | undefined, uid: number | undefined): ImportMember {
  const id = typeof user?.uid === 'number' ? user.uid : uid;
  if (typeof id === 'number' && id > 0) {
    const username = cleanName(user?.username, `user ${id}`);
    return { sourceId: String(id), displayName: cleanName(user?.displayname, username), sourceUsername: username };
  }
  const name = cleanName(user?.displayname ?? user?.username, '');
  return { sourceId: guestId(name), displayName: name === '' ? 'Guest' : name, sourceUsername: name === '' ? 'guest' : name };
}

function seconds(ms: number | undefined): number | undefined {
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? Math.floor(ms / MS_PER_SECOND) : undefined;
}

function replyTo(post: NbPost): string | undefined {
  const to = post.toPid;
  if (to === null || to === undefined || to === '' || to === 0 || to === '0') return undefined;
  const id = String(to);
  return id === String(post.pid) ? undefined : id;
}

function topicPaths(unit: TopicUnit): string[] {
  const text = slugText(unit.slug);
  return text === '' ? [`/topic/${unit.tid}`] : [`/topic/${unit.tid}/${text}`, `/topic/${unit.tid}`];
}

/** NodeBB's own limit is 32,767 letters a post; its HTML is a bit longer. */
export const MAX_POST_HTML = 150_000;

/** Convert one post. If ctx.topicStart is null, this post starts the topic. */
export function convertPost(post: NbPost, ctx: PostContext): PostResult {
  const pid = String(post.pid);
  const place = ctx.placeName;
  if (isOn(post.deleted)) {
    return { missing: [{ kind: 'post', reason: 'unsupported', sourceId: pid, place, detail: HIDDEN_DETAIL }] };
  }
  if ((post.content ?? '').length > MAX_POST_HTML) {
    return { missing: [{ kind: 'post', reason: 'unsupported', sourceId: pid, place, detail: 'post too long to read' }] };
  }
  const html = convertHtml(post.content ?? '', { baseUrl: ctx.baseUrl, postId: pid, place });
  if (html.body.trim() === '' && html.images.length === 0) {
    return { missing: [{ kind: 'post', reason: 'empty_message', sourceId: pid, place }, ...html.missing] };
  }
  const member = memberOf(post.user, post.uid);
  const starts = ctx.topicStart === null;
  const createdAt = seconds(post.timestamp) ?? 0;
  const editedAt = seconds(post.edited);
  const reply = replyTo(post);
  const upvotes = Math.max(0, Number(post.upvotes) || 0);
  const result: ImportPost = {
    sourceId: pid,
    placeId: ctx.unit.placeId,
    authorId: member.sourceId,
    createdAt,
    body: starts ? withTitle(html.body, ctx.title) : html.body,
    topicId: starts ? null : ctx.topicStart,
    images: html.images,
    oldPaths: [...(starts ? topicPaths(ctx.unit) : []), `/post/${pid}`],
    ...(editedAt !== undefined && editedAt > createdAt ? { editedAt } : {}),
    ...(reply !== undefined ? { replyToId: reply } : {}),
    ...(starts && ctx.unit.pinned ? { pinned: true } : {}),
    ...(starts ? { sourceTopicId: String(ctx.unit.tid) } : {}),
    ...(upvotes > 0 ? { reactions: [{ emoji: UPVOTE_EMOJI, count: upvotes }] } : {}),
  };
  return { post: result, member, missing: html.missing };
}
