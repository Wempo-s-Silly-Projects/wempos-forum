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

// The dry run of a Discord server: which channels are public, which threads
// they hold, and how many messages and pictures there are. Nothing is written;
// the owner sees the count and says go.
//
// Public means @everyone may see it: that role's base permissions, changed by
// the channel's own @everyone overwrite (a synced channel has its category's).
// A thread is as public as its channel. Private places are never read, only
// listed. https://docs.discord.com/developers/topics/permissions (2026-12-26)
import { NOTHING_YET, SourceError, countMissing, listMissing, listOf, readPages, summarise } from "../source.js";
import { isPicture } from "./convert.js";

export const PAGE_SIZE = 100;
const VIEW_CHANNEL = 1n << 10n;
const ADMINISTRATOR = 1n << 3n;

// Channel types.
const CATEGORY = 4;
const ANNOUNCEMENTS = 5;
const PRIVATE_THREAD = 12;
const TALKING = [2, 13]; // voice, stage
const THREADS = [10, 11];
const THREADS_ONLY = [15, 16]; // forum, media: no messages of their own
const READABLE = [0, ANNOUNCEMENTS, ...THREADS_ONLY];

// Message types.
export const THREAD_STARTER = 21; // the thread's copy of a message counted in its channel
export const WRITTEN_BY_PEOPLE = [0, 19, 20, 23]; // message, reply, two kinds of command

/** `plan` is what the import works from: the places, and the `units` (channels and threads) to page through. */
export const newScanCursor = (guildId) => ({
  phase: "guild",
  plan: { guildId, communityName: "", places: [], units: [], placeMissing: [], roleNames: {}, channelNames: {} },
  everyonePerms: "0", archivedIndex: 0, archivedBefore: null, countIndex: 0, countAfter: "0", stats: {}, authors: [], missing: {},
});

export function everyoneCanSee(guildId, basePermissions, channel) {
  const base = BigInt(basePermissions);
  if (base & ADMINISTRATOR) return true;
  const own = listOf(channel.permission_overwrites).find(({ id }) => id === guildId);
  const permissions = own ? (base & ~BigInt(own.deny)) | BigInt(own.allow) : base;
  return Boolean(permissions & VIEW_CHANNEL);
}

function kindOf(type) {
  if (type === ANNOUNCEMENTS) return "announcements";
  return THREADS_ONLY.includes(type) ? "forum" : "chat";
}

function whyNot(scan, channel) {
  if (!everyoneCanSee(scan.plan.guildId, scan.everyonePerms, channel)) return "private_place";
  if (TALKING.includes(channel.type)) return "voice_or_call";
  return READABLE.includes(channel.type) ? null : "unsupported";
}

function addChannels(scan, channels) {
  const { plan } = scan;
  const categories = new Map(channels.filter(({ type }) => type === CATEGORY).map(({ id, name }) => [id, name]));
  for (const channel of channels) {
    const { id, type, name = id } = channel;
    plan.channelNames[id] = name;
    if (type === CATEGORY) continue;
    const reason = whyNot(scan, channel);
    if (reason) {
      listMissing(scan, { kind: "place", reason, sourceId: id, place: name });
      continue;
    }
    const category = categories.get(channel.parent_id);
    plan.places.push({ sourceId: id, name, kind: kindOf(type), ...(category ? { category } : {}) });
    scan.stats[id] = { ...NOTHING_YET };
    if (!THREADS_ONLY.includes(type)) plan.units.push({ id, placeId: id, name, isThread: false });
  }
}

function addThreads(scan, threads) {
  const { plan } = scan;
  const known = new Set(plan.units.map((unit) => unit.id));
  for (const { id, type, parent_id: parent, name = id, thread_metadata: state } of threads) {
    if (known.has(id)) continue;
    known.add(id);
    plan.channelNames[id] = name;
    if (!plan.places.some((place) => place.sourceId === parent)) continue;
    // Its name could say too much, so only its channel is named.
    if (type === PRIVATE_THREAD) listMissing(scan, { kind: "place", reason: "private_place", sourceId: id, place: plan.channelNames[parent] });
    if (THREADS.includes(type)) plan.units.push({ id, placeId: parent, name, isThread: true, isLocked: state?.locked === true });
  }
}

function countMessages(scan, authors, placeId, messages) {
  const stats = scan.stats[placeId];
  for (const message of messages) {
    if (message.type === THREAD_STARTER) continue;
    stats.posts += 1;
    if (!WRITTEN_BY_PEOPLE.includes(message.type)) {
      countMissing(scan, "system_message");
      continue;
    }
    authors.add(message.author.id);
    const files = listOf(message.attachments);
    const pictures = files.filter(isPicture);
    stats.images += pictures.length;
    stats.imageBytes += pictures.reduce((sum, { size }) => sum + size, 0);
    const lost = {
      file_not_image: files.length - pictures.length,
      embed: listOf(message.embeds).length,
      sticker: listOf(message.sticker_items).length,
      poll: message.poll ? 1 : 0,
      custom_emoji_reaction: listOf(message.reactions).filter(({ emoji }) => emoji.id !== null).length,
    };
    for (const [reason, count] of Object.entries(lost)) if (count) countMissing(scan, reason, count);
  }
}

/** The newest id of a page. Ids are too long for a number. */
export const newestId = (messages, floor) => messages.reduce((newest, { id }) => (BigInt(id) > newest ? BigInt(id) : newest), BigInt(floor)).toString();

/** Runs `ask`, or answers `otherwise` when the channel was deleted meanwhile. */
export async function unlessGone(ask, otherwise) {
  try {
    return await ask();
  } catch (error) {
    if (error instanceof SourceError && error.code === "not_found") return otherwise;
    throw error;
  }
}

// Each step makes one request, and changes the scan only after its answer came.
const STEPS = {
  async guild(client, scan) {
    scan.plan.communityName = (await client.get(`/guilds/${scan.plan.guildId}`)).name;
    scan.phase = "roles";
  },

  async roles(client, scan) {
    const { guildId } = scan.plan;
    const roles = listOf(await client.get(`/guilds/${guildId}/roles`));
    for (const { id, name } of roles) scan.plan.roleNames[id] = name;
    // @everyone is the role with the server's own id.
    scan.everyonePerms = roles.find(({ id }) => id === guildId)?.permissions ?? "0";
    scan.phase = "channels";
  },

  async channels(client, scan) {
    addChannels(scan, listOf(await client.get(`/guilds/${scan.plan.guildId}/channels`)));
    scan.phase = "active_threads";
  },

  async active_threads(client, scan) {
    addThreads(scan, listOf((await client.get(`/guilds/${scan.plan.guildId}/threads/active`)).threads));
    scan.phase = "archived";
  },

  async archived(client, scan) {
    const place = scan.plan.places[scan.archivedIndex];
    if (!place) {
      scan.phase = "count";
      return;
    }
    const before = scan.archivedBefore;
    const body = await unlessGone(() => client.get(`/channels/${place.sourceId}/threads/archived/public`, { limit: PAGE_SIZE, ...(before ? { before } : {}) }), {});
    const threads = listOf(body.threads);
    addThreads(scan, threads);
    const last = threads.at(-1)?.thread_metadata?.archive_timestamp;
    const hasMore = body.has_more && last && last !== before;
    scan.archivedBefore = hasMore ? last : null;
    if (!hasMore) scan.archivedIndex += 1;
  },

  async count(client, scan, authors) {
    const unit = scan.plan.units[scan.countIndex];
    if (!unit) {
      scan.phase = "done";
      return;
    }
    const messages = listOf(await unlessGone(() => client.get(`/channels/${unit.id}/messages`, { limit: PAGE_SIZE, after: scan.countAfter }), []));
    countMessages(scan, authors, unit.placeId, messages);
    const isLast = messages.length < PAGE_SIZE;
    scan.countAfter = isLast ? "0" : newestId(messages, scan.countAfter);
    if (isLast) scan.countIndex += 1;
  },
};

/** Goes on from `before` until done or out of requests. Answers { cursor, summary, error }. */
export async function scanDiscord(client, before) {
  const scan = structuredClone(before);
  const authors = new Set(scan.authors);
  const { error } = await readPages({ done: scan.phase === "done" }, async () => {
    await STEPS[scan.phase](client, scan, authors);
    return { done: scan.phase === "done" };
  });
  if (error && !(error instanceof SourceError)) throw error;
  scan.authors = [...authors];
  return { cursor: scan, summary: summarise("discord", scan), error };
}
