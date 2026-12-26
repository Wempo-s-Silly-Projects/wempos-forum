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

// Community import: the neutral "bundle" every source turns into.
//
// A source reader (Discord, phpBB, XenForo, NodeBB, Discourse) never writes
// to the database. It turns what it read into these records, and the one
// writer (api/import/writer.ts) puts them in, inside the daily write budget.
// Anything a reader can't carry over becomes a MissingItem, so the owner's
// report can say: imported + listed as missing = what the source had.

/** Where the history came from. */
export type ImportSource = 'discord' | 'phpbb' | 'xenforo' | 'nodebb' | 'discourse' | 'mybb' | 'flarum';

/** An old member. Becomes a placeholder account nobody can sign in to
 *  until the person claims it. */
export interface ImportMember {
  /** The member's id in the source (Discord user id, phpBB user_id...). */
  sourceId: string;
  /** The name people knew them by (Discord global name / nickname). */
  displayName: string;
  /** The account name in the source (Discord username), used as a fallback
   *  and for claiming. */
  sourceUsername: string;
  /** Unix seconds they joined, when known. */
  joinedAt?: number;
  isBot?: boolean;
  /** The owner chose to hide this person's name (opt-out): their posts stay
   *  but show as "former member". */
  anonymise?: boolean;
  /** The old forum's stored password hash, carried so old members can sign
   *  in with their old password. Verified at sign-in by a later module, then
   *  replaced by the forum's own hash. Never logged or shown. */
  passwordHash?: ImportPasswordHash;
}

/** Which old-forum scheme made a stored password hash. */
export type ImportPasswordScheme =
  | 'phpbb-phpass' | 'bcrypt' | 'mybb-md5' | 'discourse-pbkdf2' | 'xenforo-core12' | 'flarum-bcrypt';

export interface ImportPasswordHash {
  scheme: ImportPasswordScheme;
  hash: string;
  salt?: string;
  iterations?: number;
}

/** A place posts lived in: a Discord channel, a phpBB forum, a category. */
export interface ImportPlace {
  sourceId: string;
  name: string;
  /** Discord announcement channels and "news"-style forums go to the
   *  updates board; everything else to general. */
  kind: 'chat' | 'announcements' | 'forum';
  /** Source parent category name, kept only for the report. */
  category?: string;
}

/** An image copied over. The bytes are fetched by the writer from `url`
 *  at import time (Discord links expire, so never later). */
export interface ImportImage {
  sourceId: string;
  url: string;
  filename: string;
  /** Size the source reported, in bytes. */
  size: number;
  contentType?: string;
}

/** One post (a topic start or a reply). */
export interface ImportPost {
  /** The message/post id in the source. Unique per source. */
  sourceId: string;
  placeId: string;
  authorId: string;
  /** Unix seconds. */
  createdAt: number;
  editedAt?: number;
  /** Forum markup (see docs/markup.md), already converted. */
  body: string;
  /** null = this post starts a topic. Otherwise the topic's first post. */
  topicId: string | null;
  /** The post this one answers, when the source knew it (Discord reply). */
  replyToId?: string;
  pinned?: boolean;
  images: ImportImage[];
  /** Emoji reaction counts as the source showed them, for the note line. */
  reactions?: { emoji: string; count: number }[];
  /** Old addresses of this post, for redirects (old forums only). */
  oldPaths?: string[];
  /** On a topic start: the source's topic id (phpBB topic_id, XenForo
   *  thread_id...), when it differs from the first post's id. Old topic
   *  links are redirected through it (api/import/redirects.ts). */
  sourceTopicId?: string;
  /** On a topic start: other names old links used for the topic: the id of
   *  a moved-topic stub, or "path:archive/topic/900" for an address the old
   *  forum itself sent on to it. */
  sourceTopicAliases?: string[];
}

/** Why something couldn't come. Kept short and stable: the report and the
 *  examiner count by these codes. */
export type MissingReason =
  | 'file_not_image'      // a file that isn't a picture (zip, video, pdf...)
  | 'image_too_big'       // over the per-file limit
  | 'image_fetch_failed'  // the source wouldn't give us the file
  | 'over_size_budget'    // the free database would be too full
  | 'sticker'
  | 'custom_emoji_reaction'
  | 'embed'               // link previews, bot embeds
  | 'poll'
  | 'voice_or_call'
  | 'system_message'      // "X joined", "X pinned a message"
  | 'empty_message'
  | 'opted_out'           // the member asked to be left out
  | 'private_place'       // a channel @everyone couldn't see: never read
  | 'reply_target_missing'
  | 'unsupported';

export interface MissingItem {
  /** What kind of thing is missing. */
  kind: 'post' | 'image' | 'file' | 'reaction' | 'embed' | 'sticker' | 'place' | 'member' | 'other';
  reason: MissingReason;
  /** Source id of the thing, or of the post it belonged to. */
  sourceId: string;
  /** Where it was, for the report (channel name). */
  place?: string;
  /** Short human detail, e.g. a file name. Never message text. */
  detail?: string;
}

/** What a scan found before anything is written. */
export interface ScanSummary {
  source: ImportSource;
  communityName: string;
  places: { sourceId: string; name: string; posts: number; imageBytes: number; images: number }[];
  members: number;
  posts: number;
  images: number;
  imageBytes: number;
  /** Things the scan already knows won't come (private channels...). */
  missing: Record<MissingReason, number>;
}
