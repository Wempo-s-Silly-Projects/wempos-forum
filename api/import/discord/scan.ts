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

// Resumable scan of a Discord server: which places are public, which
// threads they hold, and how many messages and image bytes each has.
// Nothing is written; the owner sees the summary and says yes or no.
//
// Each call does as much as this tick's request budget allows, then hands
// back a JSON cursor. Feed it to the next call. When `done` is true,
// `plan` is what importStep needs.
//
// Public means: the @everyone role (id == guild id) can VIEW_CHANNEL after
// its base permissions and the channel's own @everyone overwrite (Discord
// copies the category's overwrites onto a synced channel, so the channel's
// own list is enough). Threads inherit their parent's visibility. Private
// places are never read: they become a 'private_place' MissingItem.
// https://docs.discord.com/developers/topics/permissions (read 2026-12-26)
import type { ImportPlace, MissingItem, MissingReason, ScanSummary } from '../bundle.ts';
import { BudgetSpent, type DiscordClient, DiscordError } from './client.ts';
import { isCopyableImage } from './convert.ts';
import { CHANNEL, type DiscordChannel, type DiscordGuild, type DiscordMessage, type DiscordRole, MESSAGE } from './types.ts';

export const PAGE_SIZE = 100;
const VIEW_CHANNEL = 1n << 10n;
const ADMINISTRATOR = 1n << 3n;
const READABLE_TYPES = new Set<number>([CHANNEL.TEXT, CHANNEL.ANNOUNCEMENT, CHANNEL.FORUM, CHANNEL.MEDIA]);
const THREAD_TYPES = new Set<number>([CHANNEL.ANNOUNCEMENT_THREAD, CHANNEL.PUBLIC_THREAD]);
const CALL_TYPES = new Set<number>([CHANNEL.VOICE, CHANNEL.STAGE]);
const COUNTED_TYPES = new Set<number>([
  MESSAGE.DEFAULT, MESSAGE.REPLY, MESSAGE.CHAT_INPUT_COMMAND, MESSAGE.CONTEXT_MENU_COMMAND,
]);

/** One run of messages to page through: a channel, or a thread. */
export interface ImportUnit {
  /** Discord id to page messages from. */
  id: string;
  /** ImportPlace.sourceId its posts go in. */
  placeId: string;
  name: string;
  isThread: boolean;
}

export interface ImportPlan {
  guildId: string;
  communityName: string;
  places: ImportPlace[];
  units: ImportUnit[];
  /** Places that won't come (private, voice...), emitted once by the importer. */
  placeMissing: MissingItem[];
  roleNames: Record<string, string>;
  channelNames: Record<string, string>;
}

type Phase = 'guild' | 'roles' | 'channels' | 'active_threads' | 'archived' | 'count' | 'done';

interface PlaceStats { posts: number; imageBytes: number; images: number }

export interface ScanCursor {
  phase: Phase;
  plan: ImportPlan;
  everyonePerms: string;
  archivedIndex: number;
  archivedBefore: string | null;
  countIndex: number;
  countAfter: string;
  stats: Record<string, PlaceStats>;
  authors: string[];
  missing: Partial<Record<MissingReason, number>>;
}

export interface ScanResult {
  cursor: ScanCursor;
  done: boolean;
  summary: ScanSummary;
  /** Set when Discord refused (bad token, missing permission, rate limit). */
  error?: DiscordError;
}

export function newScanCursor(guildId: string): ScanCursor {
  return {
    phase: 'guild',
    plan: { guildId, communityName: '', places: [], units: [], placeMissing: [], roleNames: {}, channelNames: {} },
    everyonePerms: '0',
    archivedIndex: 0,
    archivedBefore: null,
    countIndex: 0,
    countAfter: '0',
    stats: {},
    authors: [],
    missing: {},
  };
}

/** Can @everyone see this channel? */
export function everyoneCanView(guildId: string, everyonePerms: string, chan: DiscordChannel): boolean {
  let perms = BigInt(everyonePerms);
  if ((perms & ADMINISTRATOR) !== 0n) return true;
  const ow = (chan.permission_overwrites ?? []).find((o) => o.id === guildId);
  if (ow) perms = (perms & ~BigInt(ow.deny)) | BigInt(ow.allow);
  return (perms & VIEW_CHANNEL) !== 0n;
}

function placeKind(type: number): ImportPlace['kind'] {
  if (type === CHANNEL.ANNOUNCEMENT) return 'announcements';
  if (type === CHANNEL.FORUM || type === CHANNEL.MEDIA) return 'forum';
  return 'chat';
}

function bump(missing: ScanCursor['missing'], reason: MissingReason, by = 1): void {
  missing[reason] = (missing[reason] ?? 0) + by;
}

function addPlaceMissing(c: ScanCursor, item: MissingItem): void {
  c.plan.placeMissing.push(item);
  bump(c.missing, item.reason);
}

function readChannels(c: ScanCursor, all: DiscordChannel[]): void {
  const g = c.plan.guildId;
  const categories = new Map(all.filter((ch) => ch.type === CHANNEL.CATEGORY).map((ch) => [ch.id, ch.name ?? ''] as const));
  for (const ch of all) {
    const name = ch.name ?? ch.id;
    c.plan.channelNames[ch.id] = name;
    if (ch.type === CHANNEL.CATEGORY) continue;
    if (!everyoneCanView(g, c.everyonePerms, ch)) {
      addPlaceMissing(c, { kind: 'place', reason: 'private_place', sourceId: ch.id, place: name });
      continue;
    }
    if (CALL_TYPES.has(ch.type)) {
      addPlaceMissing(c, { kind: 'place', reason: 'voice_or_call', sourceId: ch.id, place: name });
      continue;
    }
    if (!READABLE_TYPES.has(ch.type)) {
      addPlaceMissing(c, { kind: 'place', reason: 'unsupported', sourceId: ch.id, place: name });
      continue;
    }
    const category = ch.parent_id ? categories.get(ch.parent_id) : undefined;
    c.plan.places.push({ sourceId: ch.id, name, kind: placeKind(ch.type), ...(category ? { category } : {}) });
    c.stats[ch.id] = { posts: 0, imageBytes: 0, images: 0 };
    // Forum and media channels hold only threads (posts), no messages.
    if (ch.type !== CHANNEL.FORUM && ch.type !== CHANNEL.MEDIA) {
      c.plan.units.push({ id: ch.id, placeId: ch.id, name, isThread: false });
    }
  }
}

/** Add threads; private ones and ones under private parents never come. */
function readThreads(c: ScanCursor, threads: DiscordChannel[]): void {
  const publicIds = new Set(c.plan.places.map((p) => p.sourceId));
  const known = new Set(c.plan.units.map((u) => u.id));
  for (const t of threads) {
    const parent = t.parent_id ?? '';
    if (known.has(t.id)) continue;
    known.add(t.id);
    const name = t.name ?? t.id;
    c.plan.channelNames[t.id] = name;
    if (t.type === CHANNEL.PRIVATE_THREAD) {
      if (publicIds.has(parent)) {
        addPlaceMissing(c, { kind: 'place', reason: 'private_place', sourceId: t.id, place: c.plan.channelNames[parent] ?? parent });
      }
      continue;
    }
    if (!THREAD_TYPES.has(t.type) || !publicIds.has(parent)) continue;
    c.plan.units.push({ id: t.id, placeId: parent, name, isThread: true });
  }
}

function countPage(c: ScanCursor, authors: Set<string>, placeId: string, messages: DiscordMessage[]): void {
  const stats = c.stats[placeId] ?? { posts: 0, imageBytes: 0, images: 0 };
  for (const m of messages) {
    if (m.type === MESSAGE.THREAD_STARTER) continue;
    stats.posts += 1;
    if (!COUNTED_TYPES.has(m.type)) {
      bump(c.missing, 'system_message');
      continue;
    }
    authors.add(m.author.id);
    for (const a of m.attachments ?? []) {
      if (isCopyableImage(a)) {
        stats.images += 1;
        stats.imageBytes += a.size;
      } else bump(c.missing, 'file_not_image');
    }
    if (m.embeds?.length) bump(c.missing, 'embed', m.embeds.length);
    if (m.sticker_items?.length) bump(c.missing, 'sticker', m.sticker_items.length);
    if (m.poll) bump(c.missing, 'poll');
    const custom = (m.reactions ?? []).filter((r) => r.emoji.id !== null).length;
    if (custom > 0) bump(c.missing, 'custom_emoji_reaction', custom);
  }
  c.stats[placeId] = stats;
}

/** Largest snowflake in a page ('0' for an empty page). */
export function maxId(messages: readonly DiscordMessage[], floor: string): string {
  let best = BigInt(floor);
  for (const m of messages) {
    const id = BigInt(m.id);
    if (id > best) best = id;
  }
  return best.toString();
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** One request's worth of work. Returns false when the scan is done.
 *  Every change to `c` happens after the request succeeded, so a throw
 *  leaves the cursor as it was before this step. */
async function advance(client: DiscordClient, c: ScanCursor, authors: Set<string>): Promise<boolean> {
  const g = c.plan.guildId;
  switch (c.phase) {
    case 'guild': {
      const guild = (await client.get(`/guilds/${g}`)) as DiscordGuild;
      c.plan.communityName = guild.name;
      c.phase = 'roles';
      return true;
    }
    case 'roles': {
      const roles = asArray<DiscordRole>(await client.get(`/guilds/${g}/roles`));
      for (const r of roles) c.plan.roleNames[r.id] = r.name;
      c.everyonePerms = roles.find((r) => r.id === g)?.permissions ?? '0';
      c.phase = 'channels';
      return true;
    }
    case 'channels': {
      readChannels(c, asArray<DiscordChannel>(await client.get(`/guilds/${g}/channels`)));
      c.phase = 'active_threads';
      return true;
    }
    case 'active_threads': {
      const body = (await client.get(`/guilds/${g}/threads/active`)) as { threads?: unknown };
      readThreads(c, asArray<DiscordChannel>(body.threads));
      c.phase = 'archived';
      return true;
    }
    case 'archived':
      return advanceArchived(client, c);
    case 'count':
      return advanceCount(client, c, authors);
    case 'done':
      return false;
  }
}

async function advanceArchived(client: DiscordClient, c: ScanCursor): Promise<boolean> {
  const place = c.plan.places[c.archivedIndex];
  if (!place) {
    c.phase = 'count';
    return true;
  }
  const query: Record<string, string> = { limit: String(PAGE_SIZE) };
  if (c.archivedBefore) query.before = c.archivedBefore;
  let body: { threads?: unknown; has_more?: boolean } = {};
  try {
    body = (await client.get(`/channels/${place.sourceId}/threads/archived/public`, query)) as typeof body;
  } catch (err) {
    if (!(err instanceof DiscordError && err.code === 'not_found')) throw err;
  }
  const threads = asArray<DiscordChannel>(body.threads);
  readThreads(c, threads);
  const last = threads[threads.length - 1]?.thread_metadata?.archive_timestamp;
  if (body.has_more && last && last !== c.archivedBefore) {
    c.archivedBefore = last;
  } else {
    c.archivedIndex += 1;
    c.archivedBefore = null;
  }
  return true;
}

async function advanceCount(client: DiscordClient, c: ScanCursor, authors: Set<string>): Promise<boolean> {
  const unit = c.plan.units[c.countIndex];
  if (!unit) {
    c.phase = 'done';
    return false;
  }
  let page: DiscordMessage[] = [];
  try {
    page = asArray<DiscordMessage>(await client.get(`/channels/${unit.id}/messages`, { limit: String(PAGE_SIZE), after: c.countAfter }));
  } catch (err) {
    if (!(err instanceof DiscordError && err.code === 'not_found')) throw err;
  }
  countPage(c, authors, unit.placeId, page);
  if (page.length < PAGE_SIZE) {
    c.countIndex += 1;
    c.countAfter = '0';
  } else {
    c.countAfter = maxId(page, c.countAfter);
  }
  return true;
}

function emptyMissing(): Record<MissingReason, number> {
  const reasons: MissingReason[] = [
    'file_not_image', 'image_too_big', 'image_fetch_failed', 'over_size_budget', 'sticker',
    'custom_emoji_reaction', 'embed', 'poll', 'voice_or_call', 'system_message', 'empty_message',
    'opted_out', 'private_place', 'reply_target_missing', 'unsupported',
  ];
  return Object.fromEntries(reasons.map((r) => [r, 0])) as Record<MissingReason, number>;
}

export function summarise(c: ScanCursor): ScanSummary {
  const places = c.plan.places.map((p) => ({ sourceId: p.sourceId, name: p.name, ...(c.stats[p.sourceId] ?? { posts: 0, imageBytes: 0, images: 0 }) }));
  return {
    source: 'discord',
    communityName: c.plan.communityName,
    places,
    members: c.authors.length,
    posts: places.reduce((n, p) => n + p.posts, 0),
    images: places.reduce((n, p) => n + p.images, 0),
    imageBytes: places.reduce((n, p) => n + p.imageBytes, 0),
    missing: { ...emptyMissing(), ...c.missing },
  };
}

/** Run the scan until done or out of budget. Never mutates `cursor`. */
export async function scanStep(client: DiscordClient, cursor: ScanCursor): Promise<ScanResult> {
  const c = structuredClone(cursor);
  const authors = new Set(c.authors);
  let error: DiscordError | undefined;
  try {
    while (await advance(client, c, authors)) {
      // next step
    }
  } catch (err) {
    if (err instanceof DiscordError) error = err;
    else if (!(err instanceof BudgetSpent)) throw err;
  }
  c.authors = [...authors];
  const result = { cursor: c, done: c.phase === 'done', summary: summarise(c) };
  return error ? { ...result, error } : result;
}
