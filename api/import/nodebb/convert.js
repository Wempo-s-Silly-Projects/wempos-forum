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

// A NodeBB post -> a post here, its author, and what of it can't come. Every
// post is either one post or one missing item of kind "post".
import { guestId, HIDDEN_DETAIL, withTitle } from "../../../public/js/import-readers/common.js";
import { convertHtml } from "./html.js";
import { isOn } from "./scan.js";

const MAX_HTML = 150_000; // a NodeBB post has at most 32,767 letters
const LANGUAGE_KEY = /^\[\[[^\]]*\]\]$/; // "[[global:guest]]" is no name

const nameOr = (name, otherwise) => {
  const trimmed = (name ?? "").trim();
  return !trimmed || LANGUAGE_KEY.test(trimmed) ? otherwise : trimmed;
};
const secondsOf = (ms) => (typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0);

function authorOf({ user, uid }) {
  const id = typeof user?.uid === "number" ? user.uid : uid;
  if (typeof id === "number" && id > 0) {
    const username = nameOr(user?.username, `user ${id}`);
    return { sourceId: String(id), displayName: nameOr(user?.displayname, username), sourceUsername: username };
  }
  const name = nameOr(user?.displayname ?? user?.username, "");
  return { sourceId: guestId(name), displayName: name || "Guest", sourceUsername: name || "guest" };
}

function repliesTo({ pid, toPid }) {
  const target = String(toPid ?? "");
  return ["", "0", String(pid)].includes(target) ? undefined : target;
}

/** One post: { post, member, missing }. Without a `topicStart` it is the one that starts the topic. */
export function convertPost(post, { baseUrl, unit, place, title, topicStart }) {
  const sourceId = String(post.pid);
  const notComing = (reason, detail, others = []) => ({
    missing: [{ kind: "post", reason, sourceId, place, ...(detail ? { detail } : {}) }, ...others],
  });
  const content = post.content ?? "";
  if (isOn(post.deleted)) return notComing("unsupported", HIDDEN_DETAIL);
  if (content.length > MAX_HTML) return notComing("unsupported", "post too long to read");
  const { body, images, missing } = convertHtml(content, { baseUrl, postId: sourceId, place });
  if (!body.trim() && !images.length) return notComing("empty_message", "", missing);

  const member = authorOf(post);
  const isStart = topicStart === null;
  const createdAt = secondsOf(post.timestamp);
  const editedAt = secondsOf(post.edited);
  const likes = Math.max(0, Number(post.upvotes) || 0);
  return {
    member, missing,
    post: {
      sourceId, placeId: unit.placeId, authorId: member.sourceId, createdAt, editedAt: editedAt > createdAt ? editedAt : undefined,
      body: isStart ? withTitle(body, title) : body, topicId: topicStart, images, replyToId: repliesTo(post),
      pinned: isStart && unit.pinned ? true : undefined, locked: isStart && unit.locked ? true : undefined,
      sourceTopicId: isStart ? String(unit.tid) : undefined,
      reactions: likes ? [{ emoji: "\u{1F44D}", count: likes }] : undefined,
    },
  };
}
