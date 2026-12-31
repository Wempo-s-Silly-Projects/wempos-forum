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

// The shapes the public API answers with, written as JSON Schema. Everything
// a shape names is always there, except a name with a "?" at the end.
import { PROFILE_HEADER_STYLES } from "../../public/js/shared/profile-header.js";
import { BOARDS } from "../core/boards.js";

export const BOARD_NAMES = Object.freeze(Object.keys(BOARDS));

export const text = Object.freeze({ type: "string" });
export const whole = Object.freeze({ type: "integer" });
export const yesNo = Object.freeze({ type: "boolean" });
export const date = Object.freeze({ type: "string", format: "date-time" });
export const words = (...list) => ({ type: "string", enum: list });
export const always = (value) => ({ const: value });
export const list = (items) => ({ type: "array", items });
/** Any names (post ids, board names), all with the same kind of value. */
export const map = (values) => ({ type: "object", additionalProperties: values });
/** The same, or null. */
export const maybe = (schema) => {
  if (!schema.type || Array.isArray(schema.type)) return { anyOf: [schema, { type: "null" }] };
  return { ...schema, type: [schema.type, "null"], ...(schema.enum ? { enum: [...schema.enum, null] } : {}) };
};
export const note = (description, schema) => ({ ...schema, description });

/** shape({ id: whole, "poll?": Poll }): poll may be missing. */
export function shape(fields) {
  const names = Object.keys(fields);
  const required = names.filter((name) => !name.endsWith("?"));
  return {
    type: "object",
    ...(required.length ? { required } : {}),
    properties: Object.fromEntries(names.map((name) => [name.replace(/\?$/, ""), fields[name]])),
  };
}

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const board = words(...BOARD_NAMES);
const role = words("member", "admin", "owner");
const staffRole = note("'owner' or 'admin' for staff. A member is null here, or 'member'", maybe(role));
const avatarUrl = maybe(text);
/** Every picture that isn't checked for flashing, or flashes too much, comes as its first frame. */
export const flash = note(
  "null for a normal picture. 'held': flashes too fast, so it's a still. 'unchecked': a still until it's checked. " +
    "'small': a small part flashes; it's a still, and moves with &small=1", maybe(words("held", "unchecked", "small")),
);

const POST = {
  id: whole,
  body: text,
  visibility: note("'public' for everything you can read, except your own waiting or hidden posts", text),
  board,
  suggestionStatus: maybe(words("resolved", "declined")),
  createdAt: date,
  lastActivityAt: maybe(date),
  editedAt: maybe(date),
  author: ref("Author"),
  parent: maybe(shape({ id: whole, body: text })),
  viewerReaction: maybe(words("like", "dislike")),
  slowModeSeconds: maybe(whole),
  locked: yesNo,
  unlisted: yesNo,
  featuredLink: maybe(text),
  pinnedAt: maybe(date),
};
// Visitors from some countries get no feedback counts at all (api/core/feedback-counts.js).
const COUNTS = { "viewCount?": whole, "likeCount?": whole, "dislikeCount?": whole };
const LEVEL = { publicLevel: note("0 for a post, 1 for a reply, 2 for a reply to a reply", { type: "integer", enum: [0, 1, 2] }) };
const PICTURES = { attachments: list(ref("Attachment")) };
const FEED = { ...POST, ...COUNTS, ...LEVEL, ...PICTURES, replyCount: whole, latestReplies: list(ref("LatestReply")), "viewerBookmarked?": yesNo, "subscribed?": yesNo };
const REPLY = { ...POST, ...COUNTS, ...LEVEL, ...PICTURES, "subReplyCount?": whole, "notice?": ref("PostNotice") };

const USER = {
  id: whole,
  username: text,
  role,
  bio: text,
  socials: note("site name to handle", map(text)),
  polytoriaUsername: maybe(text),
  profileAccent: note("'' or #rrggbb", text),
  avatarStatus: maybe(text),
  avatarUrl,
};
const TOP_ITEM = shape({ id: whole, rootId: whole, body: text, board: text, createdAt: date, "likes?": whole });
const LEADERS = shape({
  leaderboard: list(shape({ userId: whole, username: text, threads: whole, replies: whole, "reactionsReceived?": whole, "score?": whole })),
});

/** What an error can bring along. */
const ERROR_FIELDS = {
  "code?": text,
  "missing?": note("what the member still has to fill in", list(text)),
  "fields?": note("the answers that didn't fit", list(text)),
  "totpRequired?": note("a two-step code is needed", yesNo),
  "approval?": words("pending", "rejected"),
  "banned?": yesNo,
  "reason?": maybe(text),
  "caseId?": maybe(text),
  "expiresAt?": note("when the ban ends, in seconds since 1970, or null for never", maybe(whole)),
  "scene?": note("which maintenance picture the page shows", text),
  "algorithm?": note("the bot check's puzzle, with challenge, maxnumber, salt and signature", text),
  "challenge?": text,
  "maxnumber?": whole,
  "salt?": text,
  "signature?": text,
};

export const SCHEMAS = Object.freeze({
  Error: note("Every error. `error` is a sentence for people, `code` (when there is one) is for programs.", shape({ error: text, ...ERROR_FIELDS })),
  Problem: note("The same error as RFC 9457 problem details, for a caller that sends Accept: application/problem+json", shape({
    type: text, title: text, status: whole, retryable: yesNo, "detail?": text, "error?": text, "retry_after?": whole, ...ERROR_FIELDS,
  })),
  Author: shape({
    id: whole, username: text, flair: maybe(text), profileAccent: maybe(text), role: staffRole,
    isNew: note("joined less than a week ago", yesNo), cakeday: note("joined on this day, a year or more ago", yesNo), earlyV2: yesNo, avatarUrl,
  }),
  Attachment: note("A picture. Its address is /api/attachments/{id}?v={version}", shape({
    id: text, status: words("approved", "pending"), mime: text, version: text, awaiting: note("still waiting for a moderator; only its uploader sees it", yesNo),
    width: maybe(whole), height: maybe(whole),
    flash, flashArea: note("how many pixels flash in a \"small\" one", maybe(whole)),
  })),
  LatestReply: shape({ id: whole, authorUsername: text, avatarUrl, snippet: text, createdAt: date, subReplyCount: whole }),
  PostNotice: shape({ type: words("custom", "new_user", "returning_user"), "text?": text, "lastPostedAt?": maybe(date) }),
  FeedPost: shape(FEED),
  Reply: shape(REPLY),
  FoundReply: shape({ ...POST, ...COUNTS, ...LEVEL, threadId: whole }),
  SavedPost: shape({ ...POST, ...COUNTS, ...PICTURES, viewerBookmarked: yesNo }),
  Poll: shape({
    question: text, options: list(shape({ id: whole, label: text, count: whole })), totalVotes: whole,
    viewerOption: note("the option you voted for", maybe(whole)), closed: yesNo, closesAt: maybe(date), canManage: yesNo,
  }),
  PostDetail: shape({
    ...POST, ...COUNTS, ...LEVEL, ...PICTURES, replies: list(ref("Reply")), repliesNextBefore: maybe(whole), subscribed: yesNo,
    "poll?": ref("Poll"), "viewerBookmarked?": yesNo, "viewerMuted?": yesNo, "notice?": ref("PostNotice"),
  }),
  PostRow: shape({ id: whole, board, author: text, excerpt: text, createdAt: date, replies: whole, "likes?": whole }),
  Tag: shape({ id: whole, slug: text, label: text }),
  User: shape(USER),
  SignedIn: shape({ user: ref("User"), csrfToken: note("send it back as X-CSRF-Token on every write", text) }),
  Profile: shape({
    id: whole, username: text,
    "unavailable?": note("there's a block between you two; nothing else is filled in", yesNo),
    "hidden?": note("this member hides their profile", yesNo),
    "role?": role, "postsCount?": whole, "repliesCount?": whole, "earlyV2?": yesNo, "isNew?": yesNo, "joinedAt?": maybe(date),
    "profileAccent?": text, "bannerColor?": text, "bannerText?": text, "flair?": text, "customCss?": text, "customCssRaw?": text,
    "bio?": text, "pronouns?": text,
    "pinnedThread?": maybe(shape({ id: whole, body: text, board: text, createdAt: date })),
    "status?": maybe(shape({ text, emoji: text, expiresAt: maybe(date) })),
    "profileHeader?": note("the header decoration; '' is plain", words(...PROFILE_HEADER_STYLES)),
    "socials?": map(text), "polytoriaUsername?": maybe(text), "avatarUrl?": avatarUrl, "avatarFlash?": flash, "banned?": yesNo, "banExpiresAt?": maybe(whole),
  }),
  OutsidePost: shape({
    id: note("counts on its own: not a post id of this forum", whole), apId: note("its address on the server it came from", text),
    actor: shape({ id: text, handle: text, name: text }), board: text,
    parentPostId: maybe(whole), parentRemoteId: maybe(whole), rootPostId: maybe(whole),
    title: maybe(text), text, createdAt: date, editedAt: maybe(date), "replies?": whole,
  }),
  UserCard: shape({
    minimal: note("true when the profile is closed to you; `reason` says why", yesNo), "reason?": text, id: whole, username: text, avatarUrl,
    "role?": role, "joinedAt?": date, "bio?": text, "postCount?": whole, "self?": yesNo,
  }),
  UserSummary: shape({
    available: yesNo, id: whole, username: text,
    "stats?": shape({ posts: whole, replies: whole, "likesReceived?": whole, "likesGiven?": whole }),
    "topPosts?": list(TOP_ITEM), "topReplies?": list(TOP_ITEM), "topBoards?": list(shape({ board: text, count: whole })),
  }),
  WallNote: shape({
    id: whole, body: text, pinnedAt: maybe(date), createdAt: date, author: shape({ id: whole, username: text, role: staffRole, isNew: yesNo }),
  }),
  Leaderboard: shape({
    "period?": text, "weights?": shape({ thread: whole, reply: whole, reaction: whole }), "board?": LEADERS, "allTime?": LEADERS,
  }),
  Notification: shape({
    id: whole,
    targetPostId: note("the post to open, or null when there's nowhere to go", maybe(whole)),
    replyId: note("the post or reply it's about", maybe(whole)),
    createdAt: date, read: yesNo, postPreview: text, label: note("set for everything that isn't a plain reply", maybe(text)),
  }),
  LegalPage: shape({ body: text, updated: text }),
});

export const Schema = Object.freeze(Object.fromEntries(Object.keys(SCHEMAS).map((name) => [name, ref(name)])));
