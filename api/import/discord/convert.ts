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

// Discord message -> ImportPost + MissingItem[] + ImportMember. Pure: no
// network, no clock, no database. The invariant the tests pin: every
// message given in comes out as exactly one ImportPost, or as one
// MissingItem of kind 'post', or (only for type 21, the "thread starter"
// echo of a message already counted in the parent channel) as `skipped`.
import type { ImportImage, ImportMember, ImportPost, MissingItem } from '../bundle.ts';
import { convertMarkup, type MarkupNames } from './markup.ts';
import { type DiscordAttachment, type DiscordMessage, MESSAGE, snowflakeMs } from './types.ts';

export const DEFAULT_GAP_HOURS = 6;
const MS_PER_SECOND = 1000;
const MS_PER_HOUR = 3_600_000;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const CONTENT_TYPES = new Set<number>([
  MESSAGE.DEFAULT, MESSAGE.REPLY, MESSAGE.CHAT_INPUT_COMMAND, MESSAGE.CONTEXT_MENU_COMMAND,
]);

export type OptOutPolicy = 'skip' | 'anonymise';

export interface ConvertContext {
  guildId: string;
  /** ImportPlace.sourceId the posts go in (the channel; for a thread, its parent). */
  placeId: string;
  /** Place name for the report. */
  placeName: string;
  /** Discord user id -> forum handle, for <@id> mentions. */
  userNames: ReadonlyMap<string, string>;
  roleNames: ReadonlyMap<string, string>;
  channelNames: ReadonlyMap<string, string>;
  optOut: ReadonlySet<string>;
  optOutPolicy: OptOutPolicy;
}

export interface ConvertResult {
  /** topicId is left null here; grouping fills it in. */
  post?: ImportPost;
  member?: ImportMember;
  missing: MissingItem[];
  skipped?: 'thread_starter';
}

function seconds(iso: string | null | undefined): number | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? undefined : Math.floor(ms / MS_PER_SECOND);
}

/** Lower-case MIME without parameters. */
function mime(att: DiscordAttachment): string {
  return (att.content_type ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

export function isCopyableImage(att: DiscordAttachment): boolean {
  return IMAGE_TYPES.has(mime(att));
}

function memberOf(msg: DiscordMessage, anonymise: boolean): ImportMember {
  const a = msg.author;
  return {
    sourceId: a.id,
    displayName: a.global_name || a.username,
    sourceUsername: a.username,
    ...(a.bot ? { isBot: true } : {}),
    ...(anonymise ? { anonymise: true } : {}),
  };
}

function postMissing(msg: DiscordMessage, ctx: ConvertContext, reason: MissingItem['reason']): MissingItem {
  return { kind: 'post', reason, sourceId: msg.id, place: ctx.placeName };
}

/** Text the poll leaves behind: its question and answers. */
function pollText(msg: DiscordMessage): string {
  const question = msg.poll?.question?.text?.trim() ?? '';
  const answers = (msg.poll?.answers ?? [])
    .map((a) => a.poll_media?.text?.trim() ?? '')
    .filter((t) => t !== '')
    .map((t) => `- ${t}`);
  return [question === '' ? '' : `Poll: ${question}`, ...answers].filter((l) => l !== '').join('\n');
}

function names(msg: DiscordMessage, ctx: ConvertContext): MarkupNames {
  const mentionUsernames = new Map((msg.mentions ?? []).map((u) => [u.id, u.username] as const));
  return { guildId: ctx.guildId, users: ctx.userNames, mentionUsernames, roles: ctx.roleNames, channels: ctx.channelNames };
}

interface Parts {
  images: ImportImage[];
  missing: MissingItem[];
}

/** Attachments, embeds, stickers, custom-emoji reactions, poll. */
function sideParts(msg: DiscordMessage, ctx: ConvertContext): Parts {
  const snap = msg.message_snapshots?.[0]?.message;
  const atts = [...(msg.attachments ?? []), ...(snap?.attachments ?? [])];
  const embeds = [...(msg.embeds ?? []), ...(snap?.embeds ?? [])];
  const stickers = [...(msg.sticker_items ?? []), ...(snap?.sticker_items ?? [])];
  const at = { sourceId: msg.id, place: ctx.placeName };
  const images: ImportImage[] = [];
  const missing: MissingItem[] = [];
  for (const att of atts) {
    if (isCopyableImage(att)) {
      images.push({ sourceId: att.id, url: att.url, filename: att.filename, size: att.size, contentType: mime(att) });
    } else {
      missing.push({ kind: 'file', reason: 'file_not_image', ...at, detail: att.filename });
    }
  }
  for (let i = 0; i < embeds.length; i += 1) missing.push({ kind: 'embed', reason: 'embed', ...at });
  for (const s of stickers) missing.push({ kind: 'sticker', reason: 'sticker', ...at, detail: s.name });
  for (const r of msg.reactions ?? []) {
    if (r.emoji.id !== null) {
      missing.push({ kind: 'reaction', reason: 'custom_emoji_reaction', ...at, detail: `:${r.emoji.name ?? 'emoji'}: x${r.count}` });
    }
  }
  if (msg.poll) missing.push({ kind: 'other', reason: 'poll', ...at });
  return { images, missing };
}

function unicodeReactions(msg: DiscordMessage): { emoji: string; count: number }[] {
  return (msg.reactions ?? [])
    .filter((r) => r.emoji.id === null && r.emoji.name)
    .map((r) => ({ emoji: r.emoji.name ?? '', count: r.count }));
}

/** Convert one message. topicId is null; see convertPage for topics. */
export function convertMessage(msg: DiscordMessage, ctx: ConvertContext): ConvertResult {
  if (msg.type === MESSAGE.THREAD_STARTER) return { missing: [], skipped: 'thread_starter' };
  if (!CONTENT_TYPES.has(msg.type)) return { missing: [postMissing(msg, ctx, 'system_message')] };
  const optedOut = ctx.optOut.has(msg.author.id);
  if (optedOut && ctx.optOutPolicy === 'skip') return { missing: [postMissing(msg, ctx, 'opted_out')] };

  const raw = (msg.content ?? '') !== '' ? (msg.content ?? '') : (msg.message_snapshots?.[0]?.message?.content ?? '');
  const poll = pollText(msg);
  const body = [convertMarkup(raw, names(msg, ctx)), poll].filter((p) => p.trim() !== '').join('\n\n');
  const { images, missing } = sideParts(msg, ctx);
  if (body.trim() === '' && images.length === 0) {
    return { missing: [postMissing(msg, ctx, 'empty_message'), ...missing] };
  }

  const ref = msg.message_reference;
  const replyToId = msg.type === MESSAGE.REPLY && ref?.message_id && (ref.channel_id ?? msg.channel_id) === msg.channel_id
    ? ref.message_id : undefined;
  const editedAt = seconds(msg.edited_timestamp);
  const reactions = unicodeReactions(msg);
  const post: ImportPost = {
    sourceId: msg.id,
    placeId: ctx.placeId,
    authorId: msg.author.id,
    createdAt: seconds(msg.timestamp) ?? Math.floor(snowflakeMs(msg.id) / MS_PER_SECOND),
    body,
    topicId: null,
    images,
    ...(editedAt !== undefined ? { editedAt } : {}),
    ...(replyToId !== undefined ? { replyToId } : {}),
    ...(msg.pinned ? { pinned: true } : {}),
    ...(reactions.length > 0 ? { reactions } : {}),
  };
  return { post, member: memberOf(msg, optedOut), missing };
}

/** The topic still open at the end of a page, kept in the cursor. */
export interface OpenTopic {
  topicId: string;
  /** Unix ms of the last post put in it. */
  lastAt: number;
}

export interface GroupOptions {
  /** thread mode: the whole thread is one topic. Chat mode: split on gaps. */
  mode: 'thread' | 'chat';
  gapHours?: number;
}

export interface PageResult {
  posts: ImportPost[];
  members: ImportMember[];
  missing: MissingItem[];
  skipped: number;
  open: OpenTopic | null;
}

/** Sort a page oldest -> newest (Discord sends newest first). */
export function sortOldestFirst(messages: readonly DiscordMessage[]): DiscordMessage[] {
  return [...messages].sort((a, b) => {
    const x = BigInt(a.id);
    const y = BigInt(b.id);
    return x < y ? -1 : x > y ? 1 : 0;
  });
}

/** Convert a page and put each post in a topic, carrying `open` across pages. */
export function convertPage(
  messages: readonly DiscordMessage[],
  ctx: ConvertContext,
  open: OpenTopic | null,
  options: GroupOptions,
): PageResult {
  const gapMs = (options.gapHours ?? DEFAULT_GAP_HOURS) * MS_PER_HOUR;
  const posts: ImportPost[] = [];
  const members = new Map<string, ImportMember>();
  const missing: MissingItem[] = [];
  let skipped = 0;
  let current = open;
  for (const msg of sortOldestFirst(messages)) {
    const r = convertMessage(msg, ctx);
    missing.push(...r.missing);
    if (r.skipped) skipped += 1;
    if (r.member) members.set(r.member.sourceId, r.member);
    if (!r.post) continue;
    const at = snowflakeMs(msg.id);
    if (current === null || (options.mode === 'chat' && at - current.lastAt >= gapMs)) {
      posts.push(r.post);
      current = { topicId: r.post.sourceId, lastAt: at };
    } else {
      posts.push({ ...r.post, topicId: current.topicId });
      current = { topicId: current.topicId, lastAt: at };
    }
  }
  return { posts, members: [...members.values()], missing, skipped, open: current };
}
