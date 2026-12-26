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

// The slices of Discord's REST objects (API v10) the importer reads.
// Source: https://docs.discord.com/developers/resources/message and
// .../resources/channel, .../topics/permissions (read 2026-12-26).
// Every field is optional where Discord may leave it out, so a reader that
// gets an odd object degrades to "missing", never to a crash.

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  bot?: boolean;
}

export interface DiscordOverwrite {
  id: string;
  /** 0 = role, 1 = member. */
  type: number;
  allow: string;
  deny: string;
}

export interface DiscordChannel {
  id: string;
  /** 0 text, 2 voice, 4 category, 5 announcement, 10/11/12 threads,
   *  13 stage, 15 forum, 16 media. */
  type: number;
  name?: string;
  parent_id?: string | null;
  permission_overwrites?: DiscordOverwrite[];
  thread_metadata?: { archive_timestamp?: string; archived?: boolean };
}

export interface DiscordRole {
  id: string;
  name: string;
  permissions: string;
}

export interface DiscordGuild {
  id: string;
  name: string;
}

export interface DiscordAttachment {
  id: string;
  filename: string;
  size: number;
  content_type?: string;
  url: string;
}

export interface DiscordReaction {
  count: number;
  emoji: { id: string | null; name: string | null };
}

export interface DiscordMessageCore {
  content?: string;
  attachments?: DiscordAttachment[];
  embeds?: unknown[];
  sticker_items?: { id: string; name: string }[];
}

export interface DiscordMessage extends DiscordMessageCore {
  id: string;
  channel_id: string;
  type: number;
  author: DiscordUser;
  timestamp: string;
  edited_timestamp?: string | null;
  pinned?: boolean;
  reactions?: DiscordReaction[];
  message_reference?: { message_id?: string; channel_id?: string; guild_id?: string };
  poll?: { question?: { text?: string }; answers?: { poll_media?: { text?: string } }[] };
  /** Forwards: the forwarded message's content lives here. */
  message_snapshots?: { message?: DiscordMessageCore }[];
  mentions?: DiscordUser[];
  mention_roles?: string[];
}

/** Channel type numbers the importer cares about. */
export const CHANNEL = {
  TEXT: 0,
  VOICE: 2,
  CATEGORY: 4,
  ANNOUNCEMENT: 5,
  ANNOUNCEMENT_THREAD: 10,
  PUBLIC_THREAD: 11,
  PRIVATE_THREAD: 12,
  STAGE: 13,
  FORUM: 15,
  MEDIA: 16,
} as const;

/** Message types. Anything not listed in CONTENT_TYPES is a system line. */
export const MESSAGE = {
  DEFAULT: 0,
  REPLY: 19,
  CHAT_INPUT_COMMAND: 20,
  THREAD_STARTER: 21,
  CONTEXT_MENU_COMMAND: 23,
} as const;

/** Snowflake -> unix milliseconds. */
export function snowflakeMs(id: string): number {
  return Number((BigInt(id) >> 22n) + 1420070400000n);
}
