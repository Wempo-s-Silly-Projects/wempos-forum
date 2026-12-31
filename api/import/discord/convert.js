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

// A Discord message -> a post, its author, and what of it can't come. Every
// message is either one post or one missing item of kind "post". The only
// exception is a thread's copy of the message it started from, which was
// counted in the channel already.
import { listOf } from "../source.js";
import { convertMarkup } from "./markup.js";
import { THREAD_STARTER, WRITTEN_BY_PEOPLE } from "./scan.js";

const REPLY = 19;
const PICTURES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MS_PER_HOUR = 3_600_000;
const DISCORD_EPOCH_MS = 1_420_070_400_000n;

const typeOf = (file) => (file.content_type ?? "").split(";")[0].trim().toLowerCase();
export const isPicture = (file) => PICTURES.includes(typeOf(file));

/** When a message was sent is part of its id. */
const sentAt = (id) => Number((BigInt(id) >> 22n) + DISCORD_EPOCH_MS);
const secondsOf = (time) => (time && !Number.isNaN(Date.parse(time)) ? Math.floor(Date.parse(time) / 1000) : undefined);

/** A forwarded message keeps its words and files in here. */
const forwarded = (message) => message.message_snapshots?.[0]?.message ?? {};

function pollText({ poll }) {
  const answers = listOf(poll?.answers).map((answer) => answer.poll_media?.text?.trim()).filter(Boolean);
  const question = poll?.question?.text?.trim();
  return [...(question ? [`Poll: ${question}`] : []), ...answers.map((answer) => `- ${answer}`)].join("\n");
}

function bodyOf(message, context) {
  const names = { ...context, mentioned: new Map(listOf(message.mentions).map(({ id, username }) => [id, username])) };
  const text = convertMarkup(message.content || (forwarded(message).content ?? ""), names);
  return [text, pollText(message)].filter((part) => part.trim()).join("\n\n");
}

/** What comes with the words: pictures, and the things that stay behind. */
function extrasOf(message, place) {
  const both = (field) => [...listOf(message[field]), ...listOf(forwarded(message)[field])];
  const lost = (kind, reason, detail) => ({ kind, reason, sourceId: message.id, place, ...(detail === undefined ? {} : { detail }) });
  const files = both("attachments");
  const reactions = listOf(message.reactions);
  return {
    images: files.filter(isPicture).map((file) => ({
      sourceId: file.id, url: file.url, filename: file.filename, size: file.size, contentType: typeOf(file),
    })),
    reactions: reactions.filter(({ emoji }) => emoji.id === null && emoji.name).map(({ emoji, count }) => ({ emoji: emoji.name, count })),
    missing: [
      ...files.filter((file) => !isPicture(file)).map((file) => lost("file", "file_not_image", file.filename)),
      ...both("embeds").map(() => lost("embed", "embed")),
      ...both("sticker_items").map((sticker) => lost("sticker", "sticker", sticker.name)),
      ...reactions.filter(({ emoji }) => emoji.id !== null)
        .map(({ emoji, count }) => lost("reaction", "custom_emoji_reaction", `:${emoji.name ?? "emoji"}: x${count}`)),
      ...(message.poll ? [lost("other", "poll")] : []),
    ],
  };
}

function repliesTo({ type, channel_id: channel, message_reference: target }) {
  return type === REPLY && target?.message_id && (target.channel_id ?? channel) === channel ? target.message_id : undefined;
}

/**
 * One message: { post, member, missing }. `context` is { guildId, placeId,
 * placeName, users (id -> name here), roles, channels, optedOut (ids),
 * optOutPolicy: "skip" | "anonymise" }. The post's topic is filled in below.
 */
export function convertMessage(message, context) {
  const { id, type, author } = message;
  const notComing = (reason, others = []) => ({ missing: [{ kind: "post", reason, sourceId: id, place: context.placeName }, ...others] });
  if (type === THREAD_STARTER) return { missing: [] };
  if (!WRITTEN_BY_PEOPLE.includes(type)) return notComing("system_message");
  const isOptedOut = context.optedOut.has(author.id);
  if (isOptedOut && context.optOutPolicy === "skip") return notComing("opted_out");

  const body = bodyOf(message, context);
  const { images, reactions, missing } = extrasOf(message, context.placeName);
  if (!body.trim() && !images.length) return notComing("empty_message", missing);
  return {
    missing,
    member: {
      sourceId: author.id, displayName: author.global_name || author.username, sourceUsername: author.username,
      ...(author.bot ? { isBot: true } : {}), ...(isOptedOut ? { anonymise: true } : {}),
    },
    post: {
      sourceId: id, placeId: context.placeId, authorId: author.id, body, topicId: null, images,
      createdAt: secondsOf(message.timestamp) ?? Math.floor(sentAt(id) / 1000), editedAt: secondsOf(message.edited_timestamp),
      replyToId: repliesTo(message), pinned: message.pinned ? true : undefined, reactions: reactions.length ? reactions : undefined,
    },
  };
}

const byAge = (one, other) => (BigInt(one.id) < BigInt(other.id) ? -1 : 1);

/**
 * A page of messages, oldest first, sorted into topics. A thread is one topic.
 * A channel gets a new one after `gapHours` of silence. `open`, the topic still
 * going on, is { topicId, lastAt } and goes along to the next page.
 */
export function convertPage(messages, context, { open, isThread, isLocked, gapHours }) {
  const batch = { places: [], posts: [], members: [], missing: [] };
  const members = new Map();
  let topic = open;
  for (const message of messages.toSorted(byAge)) {
    const { post, member, missing } = convertMessage(message, context);
    batch.missing.push(...missing);
    if (!post) continue;
    members.set(member.sourceId, member);
    const lastAt = sentAt(message.id);
    const isNew = !topic || (!isThread && lastAt - topic.lastAt >= gapHours * MS_PER_HOUR);
    batch.posts.push(isNew ? { ...post, ...(isLocked ? { locked: true } : {}) } : { ...post, topicId: topic.topicId });
    topic = { topicId: isNew ? post.sourceId : topic.topicId, lastAt };
  }
  return { batch: { ...batch, members: [...members.values()] }, open: topic };
}
