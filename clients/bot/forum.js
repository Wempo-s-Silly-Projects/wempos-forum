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

// Every call an API key can make, with what goes in and what comes back.
// Made by scripts/build-bot-client.js: change api/public-api/operations.js and
// run that, not this file. Scopes: whoami, unread, read, post, reply, react, notifications, saves.
import { ForumCaller } from "./request.js";

export { ForumError, readWebhook } from "./request.js";

/** @typedef {{ id: number, username: string, flair: string | null, profileAccent: string | null, role: "member" | "admin" | "owner" | null, isNew: boolean, cakeday: boolean, earlyV2: boolean, avatarUrl: string | null }} Author */
/** @typedef {{ id: string, status: "approved" | "pending", mime: string, version: string, awaiting: boolean, width: number | null, height: number | null }} Attachment */
/** @typedef {{ id: number, authorUsername: string, avatarUrl: string | null, snippet: string, createdAt: string, subReplyCount: number }} LatestReply */
/** @typedef {{ type: "custom" | "new_user" | "returning_user", text?: string, lastPostedAt?: string | null }} PostNotice */
/** @typedef {{ id: number, body: string, visibility: string, board: "general" | "suggestions" | "game-dev" | "showcase" | "help" | "updates" | "polls" | "vertexia-general" | "vertexia-off-topic" | "vertexia-showcases" | "vertexia-trading", suggestionStatus: "resolved" | "declined" | null, createdAt: string, lastActivityAt: string | null, editedAt: string | null, author: Author, parent: { id: number, body: string } | { id: number, body: string }, viewerReaction: "like" | "dislike" | null, slowModeSeconds: number | null, locked: boolean, unlisted: boolean, featuredLink: string | null, pinnedAt: string | null, viewCount?: number, likeCount?: number, dislikeCount?: number, publicLevel: 0 | 1 | 2, attachments: Array<Attachment>, replyCount: number, latestReplies: Array<LatestReply>, viewerBookmarked?: boolean, subscribed?: boolean }} FeedPost */
/** @typedef {{ id: number, body: string, visibility: string, board: "general" | "suggestions" | "game-dev" | "showcase" | "help" | "updates" | "polls" | "vertexia-general" | "vertexia-off-topic" | "vertexia-showcases" | "vertexia-trading", suggestionStatus: "resolved" | "declined" | null, createdAt: string, lastActivityAt: string | null, editedAt: string | null, author: Author, parent: { id: number, body: string } | { id: number, body: string }, viewerReaction: "like" | "dislike" | null, slowModeSeconds: number | null, locked: boolean, unlisted: boolean, featuredLink: string | null, pinnedAt: string | null, viewCount?: number, likeCount?: number, dislikeCount?: number, publicLevel: 0 | 1 | 2, attachments: Array<Attachment>, subReplyCount?: number, notice?: PostNotice }} Reply */
/** @typedef {{ id: number, body: string, visibility: string, board: "general" | "suggestions" | "game-dev" | "showcase" | "help" | "updates" | "polls" | "vertexia-general" | "vertexia-off-topic" | "vertexia-showcases" | "vertexia-trading", suggestionStatus: "resolved" | "declined" | null, createdAt: string, lastActivityAt: string | null, editedAt: string | null, author: Author, parent: { id: number, body: string } | { id: number, body: string }, viewerReaction: "like" | "dislike" | null, slowModeSeconds: number | null, locked: boolean, unlisted: boolean, featuredLink: string | null, pinnedAt: string | null, viewCount?: number, likeCount?: number, dislikeCount?: number, publicLevel: 0 | 1 | 2, threadId: number }} FoundReply */
/** @typedef {{ id: number, body: string, visibility: string, board: "general" | "suggestions" | "game-dev" | "showcase" | "help" | "updates" | "polls" | "vertexia-general" | "vertexia-off-topic" | "vertexia-showcases" | "vertexia-trading", suggestionStatus: "resolved" | "declined" | null, createdAt: string, lastActivityAt: string | null, editedAt: string | null, author: Author, parent: { id: number, body: string } | { id: number, body: string }, viewerReaction: "like" | "dislike" | null, slowModeSeconds: number | null, locked: boolean, unlisted: boolean, featuredLink: string | null, pinnedAt: string | null, viewCount?: number, likeCount?: number, dislikeCount?: number, attachments: Array<Attachment>, viewerBookmarked: boolean }} SavedPost */
/** @typedef {{ question: string, options: Array<{ id: number, label: string, count: number }>, totalVotes: number, viewerOption: number | null, closed: boolean, closesAt: string | null, canManage: boolean }} Poll */
/** @typedef {{ id: number, body: string, visibility: string, board: "general" | "suggestions" | "game-dev" | "showcase" | "help" | "updates" | "polls" | "vertexia-general" | "vertexia-off-topic" | "vertexia-showcases" | "vertexia-trading", suggestionStatus: "resolved" | "declined" | null, createdAt: string, lastActivityAt: string | null, editedAt: string | null, author: Author, parent: { id: number, body: string } | { id: number, body: string }, viewerReaction: "like" | "dislike" | null, slowModeSeconds: number | null, locked: boolean, unlisted: boolean, featuredLink: string | null, pinnedAt: string | null, viewCount?: number, likeCount?: number, dislikeCount?: number, publicLevel: 0 | 1 | 2, attachments: Array<Attachment>, replies: Array<Reply>, repliesNextBefore: number | null, subscribed: boolean, poll?: Poll, viewerBookmarked?: boolean, viewerMuted?: boolean, notice?: PostNotice }} PostDetail */
/** @typedef {{ id: number, board: "general" | "suggestions" | "game-dev" | "showcase" | "help" | "updates" | "polls" | "vertexia-general" | "vertexia-off-topic" | "vertexia-showcases" | "vertexia-trading", author: string, excerpt: string, createdAt: string, replies: number, likes?: number }} PostRow */
/** @typedef {{ id: number, slug: string, label: string }} Tag */
/** @typedef {{ id: number, username: string, role: "member" | "admin" | "owner", bio: string, socials: Record<string, string>, polytoriaUsername: string | null, profileAccent: string, avatarStatus: string | null, avatarUrl: string | null }} User */
/** @typedef {{ id: number, username: string, unavailable?: boolean, hidden?: boolean, role?: "member" | "admin" | "owner", postsCount?: number, repliesCount?: number, earlyV2?: boolean, isNew?: boolean, joinedAt?: string | null, profileAccent?: string, bannerColor?: string, bannerText?: string, flair?: string, customCss?: string, customCssRaw?: string, bio?: string, pronouns?: string, pinnedThread?: { id: number, body: string, board: string, createdAt: string } | { id: number, body: string, board: string, createdAt: string }, status?: { text: string, emoji: string, expiresAt: string | null } | { text: string, emoji: string, expiresAt: string | null }, profileHeader?: "" | "tint" | "dots" | "stripes" | "grid", socials?: Record<string, string>, polytoriaUsername?: string | null, avatarUrl?: string | null, banned?: boolean, banExpiresAt?: number | null }} Profile */
/** @typedef {{ id: number, apId: string, actor: { id: string, handle: string, name: string }, board: string, parentPostId: number | null, parentRemoteId: number | null, rootPostId: number | null, title: string | null, text: string, createdAt: string, editedAt: string | null, replies?: number }} OutsidePost */
/** @typedef {{ minimal: boolean, reason?: string, id: number, username: string, avatarUrl: string | null, role?: "member" | "admin" | "owner", joinedAt?: string, bio?: string, postCount?: number, self?: boolean }} UserCard */
/** @typedef {{ available: boolean, id: number, username: string, stats?: { posts: number, replies: number, likesReceived?: number, likesGiven?: number }, topPosts?: Array<{ id: number, rootId: number, body: string, board: string, createdAt: string, likes?: number }>, topReplies?: Array<{ id: number, rootId: number, body: string, board: string, createdAt: string, likes?: number }>, topBoards?: Array<{ board: string, count: number }> }} UserSummary */
/** @typedef {{ id: number, body: string, pinnedAt: string | null, createdAt: string, author: { id: number, username: string, role: "member" | "admin" | "owner" | null, isNew: boolean } }} WallNote */
/** @typedef {{ period?: string, weights?: { thread: number, reply: number, reaction: number }, board?: { leaderboard: Array<{ userId: number, username: string, threads: number, replies: number, reactionsReceived?: number, score?: number }> }, allTime?: { leaderboard: Array<{ userId: number, username: string, threads: number, replies: number, reactionsReceived?: number, score?: number }> } }} Leaderboard */
/** @typedef {{ id: number, targetPostId: number | null, replyId: number | null, createdAt: string, read: boolean, postPreview: string, label: string | null }} Notification */

export class Forum extends ForumCaller {
  // ---- your key ----

  /**
   * Whose key this is, and what it may do. Scope: whoami.
   * @returns {Promise<{ id: number, username: string, role: "member" | "admin" | "owner", scopes: Array<string> }>}
   */
  whoAmI() {
    return this.ask("GET", "/api/key/whoami");
  }

  /**
   * How many notifications you haven't read. Scope: unread.
   * @returns {Promise<{ unread: number }>}
   */
  countUnread() {
    return this.ask("GET", "/api/key/unread");
  }

  // ---- reading ----

  /**
   * Posts, newest activity first. The suggestions board goes by score. Scope: read.
   * @param {{ board?: "general" | "suggestions" | "game-dev" | "showcase" | "help" | "updates" | "polls" | "vertexia-general" | "vertexia-off-topic" | "vertexia-showcases" | "vertexia-trading", before?: string, sort?: "new", unanswered?: "1", mine?: "1" }} [query]
   * @returns {Promise<{ posts: Array<FeedPost>, nextBefore: string | number | null }>}
   */
  listPosts(query = {}) {
    return this.ask("GET", "/api/posts", { query });
  }

  /**
   * One post or reply with its newest replies. Scope: read.
   * @param {number} id
   * @returns {Promise<PostDetail>}
   */
  getPost(id) {
    return this.ask("GET", `/api/posts/${encodeURIComponent(id)}`);
  }

  /**
   * Older replies to a post, 100 at a time. Scope: read.
   * @param {number} id
   * @param {{ before?: number }} [query]
   * @returns {Promise<{ replies: Array<Reply>, nextBefore: number | null }>}
   */
  listReplies(id, query = {}) {
    return this.ask("GET", `/api/posts/${encodeURIComponent(id)}/replies`, { query });
  }

  /**
   * Every earlier version of a post. Scope: read.
   * @param {number} id
   * @returns {Promise<{ edits: Array<{ body: string, editedAt: string }> }>}
   */
  listEdits(id) {
    return this.ask("GET", `/api/posts/${encodeURIComponent(id)}/edits`);
  }

  /**
   * Replies and likes that people on other servers (the fediverse) left on a post. Scope: read.
   * @param {number} id
   * @returns {Promise<{ items: Array<OutsidePost>, likes: number }>}
   */
  listOutsideReplies(id) {
    return this.ask("GET", `/api/posts/${encodeURIComponent(id)}/fediverse-replies`);
  }

  /**
   * Posts that people on other servers sent to a board. Scope: read.
   * @param {string} board
   * @returns {Promise<{ items: Array<OutsidePost> }>}
   */
  listOutsidePosts(board) {
    return this.ask("GET", `/api/fediverse/boards/${encodeURIComponent(board)}`);
  }

  /**
   * One of those, with its replies. Scope: read.
   * @param {number} id
   * @returns {Promise<{ post: OutsidePost, replies: Array<OutsidePost> }>}
   */
  getOutsidePost(id) {
    return this.ask("GET", `/api/fediverse/remote-posts/${encodeURIComponent(id)}`);
  }

  /**
   * The tags on a post. Scope: read.
   * @param {number} id
   * @returns {Promise<{ tags: Array<Tag> }>}
   */
  listPostTags(id) {
    return this.ask("GET", `/api/posts/${encodeURIComponent(id)}/tags`);
  }

  /**
   * Posts that go with this one. Scope: read.
   * @param {number} id
   * @returns {Promise<{ posts: Array<{ id: number, board: string, lastActivityAt: string | null, author: string, excerpt: string }> }>}
   */
  listSuggestedPosts(id) {
    return this.ask("GET", `/api/posts/${encodeURIComponent(id)}/suggested`);
  }

  /**
   * Members and posts with these words, and replies when you ask for them. Scope: read.
   * @param {{ q?: string, by?: string, in?: "replies", since?: "any" | "week" | "month" | "year", sort?: "relevant" | "new" }} [query]
   * @returns {Promise<{ users: Array<User>, posts: Array<FeedPost>, replies?: Array<FoundReply> }>}
   */
  search(query = {}) {
    return this.ask("GET", "/api/search", { query });
  }

  /**
   * Search every word of every post. Scope: read.
   * @param {{ q?: string, sort?: string, cursor?: string }} [query]
   * @returns {Promise<{ terms: Array<string>, posts: Array<{ id: number, threadId: number, parentId: number | null, board: string, createdAt: string, author: string, excerpt: string }>, nextCursor: string | null }>}
   */
  searchWords(query = {}) {
    return this.ask("GET", "/api/search/full", { query });
  }

  /**
   * Posts by a filter, like "board:help solved:no after:2026-01-01". Scope: read.
   * @param {{ q?: string, page?: number }} [query]
   * @returns {Promise<{ rows: Array<PostRow>, hasMore: boolean, ignored: Array<string>, page: number }>}
   */
  filterPosts(query = {}) {
    return this.ask("GET", "/api/list-filter", { query });
  }

  /**
   * The most liked posts. Scope: read.
   * @param {{ period?: string, page?: number }} [query]
   * @returns {Promise<{ rows: Array<PostRow>, hasMore: boolean, period: string, page: number }>}
   */
  listTopPosts(query = {}) {
    return this.ask("GET", "/api/top-lists", { query });
  }

  /**
   * Every tag. Scope: read.
   * @returns {Promise<{ tags: Array<Tag> }>}
   */
  listTags() {
    return this.ask("GET", "/api/tags");
  }

  /**
   * Posts with a tag. Scope: read.
   * @param {string} slug
   * @param {{ before?: number }} [query]
   * @returns {Promise<{ tag: Tag, threads: Array<{ id: number, excerpt: string, board: string, authorName: string, replyCount: number, createdAt: string, lastActivityAt: string | null }>, nextBefore: number | null }>}
   */
  listPostsWithTag(slug, query = {}) {
    return this.ask("GET", `/api/tags/${encodeURIComponent(slug)}/posts`, { query });
  }

  /**
   * The emoji reactions on up to 50 posts. Scope: read.
   * @param {{ posts: string }} query
   * @returns {Promise<{ reactions: Record<string, Array<{ emoji: string, count?: number, mine: boolean }>> }>}
   */
  listEmojiReactions(query) {
    return this.ask("GET", "/api/post-reactions", { query });
  }

  /**
   * The votes on posts on the help board, and your own. Scope: read.
   * @param {{ posts?: string }} [query]
   * @returns {Promise<{ scores?: Record<string, number>, mine: Record<string, number>, votable: Array<number>, own: Array<number>, canVote: boolean }>}
   */
  listVotes(query = {}) {
    return this.ask("GET", "/api/post-votes", { query });
  }

  /**
   * Which reply answered a post (`post`), or which of these posts are solved (`posts`). Send one of the two. Scope: read.
   * @param {{ post?: number, posts?: string }} [query]
   * @returns {Promise<{ eligible: boolean, canMark: boolean, solved?: boolean, answerId: number | null } | { solved: Array<number> }>}
   */
  getSolved(query = {}) {
    return this.ask("GET", "/api/solved", { query });
  }

  /**
   * Which of these posts anyone may edit. Scope: read.
   * @param {{ posts: string }} query
   * @returns {Promise<{ wiki: Array<number>, canEdit: Array<number>, canToggle: Array<number> }>}
   */
  listWikiPosts(query) {
    return this.ask("GET", "/api/wiki-posts", { query });
  }

  /**
   * Whether a post is a policy, and how many members accepted it. Scope: read.
   * @param {{ post: number }} query
   * @returns {Promise<{ policy: { version: number, acceptedCount: number, accepted: boolean } | { version: number, acceptedCount: number, accepted: boolean }, canManage: boolean, canAccept: boolean }>}
   */
  getPolicy(query) {
    return this.ask("GET", "/api/policy", { query });
  }

  /**
   * When a post opens or closes by itself. Scope: read.
   * @param {{ post: number }} query
   * @returns {Promise<{ timers: Array<{ kind: string, at: string }> }>}
   */
  listTimers(query) {
    return this.ask("GET", "/api/post-timers", { query });
  }

  /**
   * The page address of a post, if it has one. Scope: read.
   * @param {{ post: number }} query
   * @returns {Promise<{ slug: string | null, canPublish: boolean }>}
   */
  getPublishedAddress(query) {
    return this.ask("GET", "/api/published-pages", { query });
  }

  /**
   * A post that was made into a page. Scope: read.
   * @param {string} slug
   * @returns {Promise<{ page: { slug: string, postId: number, title: string, body: string, author: { username: string | null }, createdAt: string, publishedAt: string } }>}
   */
  getPublishedPage(slug) {
    return this.ask("GET", `/api/published-pages/${encodeURIComponent(slug)}`);
  }

  /**
   * The newest pictures on the showcase board. Scope: read.
   * @returns {Promise<{ items: Array<{ id: number, body: string, authorName: string, createdAt: string, image: { id: string, version: string, mime: string } }> }>}
   */
  listShowcase() {
    return this.ask("GET", "/api/traditions/showcase");
  }

  /**
   * A picture on a post, or a Polytoria world (application/x-poly-world). Scope: read.
   * @param {string} file
   * @param {{ v?: string }} [query]
   * @returns {Promise<ArrayBuffer>}
   */
  getAttachment(file, query = {}) {
    return this.ask("GET", `/api/attachments/${encodeURIComponent(file)}`, { query });
  }

  // ---- members ----

  /**
   * A member's profile, by name. Scope: read.
   * @param {string} name
   * @returns {Promise<Profile>}
   */
  getProfile(name) {
    return this.ask("GET", `/api/users/${encodeURIComponent(name)}`);
  }

  /**
   * A member's newest posts. Scope: read.
   * @param {number} id
   * @returns {Promise<{ threads: Array<{ id: number, body: string, board: string, createdAt: string }> }>}
   */
  listPostsOfMember(id) {
    return this.ask("GET", `/api/users/${encodeURIComponent(id)}/threads`);
  }

  /**
   * The notes on a member's wall. Scope: read.
   * @param {number} id
   * @returns {Promise<{ wall: Array<WallNote> }>}
   */
  listWall(id) {
    return this.ask("GET", `/api/users/${encodeURIComponent(id)}/wall`);
  }

  /**
   * A member's own approved styles. Scope: read.
   * @param {number} id
   * @returns {Promise<ArrayBuffer>}
   */
  getProfileStyle(id) {
    return this.ask("GET", `/api/users/${encodeURIComponent(id)}/profile.css`);
  }

  /**
   * A short version of a profile. Scope: read.
   * @param {string} name
   * @returns {Promise<UserCard>}
   */
  getUserCard(name) {
    return this.ask("GET", `/api/user-card/${encodeURIComponent(name)}`);
  }

  /**
   * A member's best posts and numbers. Scope: read.
   * @param {string} name
   * @returns {Promise<UserSummary>}
   */
  getUserSummary(name) {
    return this.ask("GET", `/api/user-summary/${encodeURIComponent(name)}`);
  }

  /**
   * Every member, 50 at a time. Scope: read.
   * @param {{ order?: "likes_received" | "likes_given" | "posts" | "replies" | "joined", period?: "all" | "year" | "month" | "week", page?: number, name?: string }} [query]
   * @returns {Promise<{ order: string, period: string, page: number, name: string, more: boolean, members: Array<{ id: number, username: string, posts: number, replies: number, likesReceived?: number, likesGiven?: number, joinedAt: string }> }>}
   */
  listMembers(query = {}) {
    return this.ask("GET", "/api/user-directory", { query });
  }

  /**
   * The extra questions on a profile. Scope: read.
   * @returns {Promise<{ fields: Array<{ id: number, label: string, kind: string, showOnProfile: boolean }> }>}
   */
  listProfileFields() {
    return this.ask("GET", "/api/user-fields");
  }

  /**
   * A member's public answers to them. Scope: read.
   * @param {string} name
   * @returns {Promise<{ available: boolean, fields: Array<{ id: number, label: string, kind: string, value: string }> }>}
   */
  getProfileAnswers(name) {
    return this.ask("GET", `/api/user-fields/u/${encodeURIComponent(name)}`);
  }

  /**
   * The members who do the most. Scope: read.
   * @param {{ period?: "month" | "year" | "all" }} [query]
   * @returns {Promise<Leaderboard>}
   */
  getLeaderboard(query = {}) {
    return this.ask("GET", "/api/leaderboard", { query });
  }

  /**
   * Who is here right now. Scope: read.
   * @returns {Promise<{ now: number, online: Array<{ id: number, username: string, role: string }> }>}
   */
  listOnline() {
    return this.ask("GET", "/api/presence");
  }

  /**
   * A member's picture. Scope: read.
   * @param {number} id
   * @param {{ v?: string }} [query]
   * @returns {Promise<ArrayBuffer>}
   */
  getAvatar(id, query = {}) {
    return this.ask("GET", `/api/avatars/${encodeURIComponent(id)}`, { query });
  }

  // ---- the forum ----

  /**
   * What this forum is, who runs it and how big it is. Scope: read.
   * @returns {Promise<{ name: string, description: string, staff: Array<{ id: number, username: string, role: string }>, stats: { topics: number, topicsWeek: number, replies: number, repliesWeek: number, members: number } }>}
   */
  getAbout() {
    return this.ask("GET", "/api/about");
  }

  /**
   * The rules. Scope: read.
   * @returns {Promise<{ rules: string, updatedAt: string | null }>}
   */
  getRules() {
    return this.ask("GET", "/api/rules");
  }

  /**
   * The post staff put at the top of every page. Scope: read.
   * @returns {Promise<{ banner: { postId: number, author: string, excerpt: string } | { postId: number, author: string, excerpt: string } }>}
   */
  getBanner() {
    return this.ask("GET", "/api/banner");
  }

  /**
   * The forum's own emoji. Scope: read.
   * @returns {Promise<{ emoji: Array<{ name: string, url: string }> }>}
   */
  listEmoji() {
    return this.ask("GET", "/api/emoji");
  }

  /**
   * One of them, as a picture. Scope: read.
   * @param {string} file
   * @param {{ v?: string }} [query]
   * @returns {Promise<ArrayBuffer>}
   */
  getEmoji(file, query = {}) {
    return this.ask("GET", `/api/emoji/i/${encodeURIComponent(file)}`, { query });
  }

  /**
   * The forum's GIFs. Scope: read.
   * @returns {Promise<{ gifs: Array<{ id: string, url: string, useCount: number }> }>}
   */
  listGifs() {
    return this.ask("GET", "/api/gifs");
  }

  /**
   * One of them, as a picture. Scope: read.
   * @param {string} file
   * @param {{ v?: string }} [query]
   * @returns {Promise<ArrayBuffer>}
   */
  getGif(file, query = {}) {
    return this.ask("GET", `/api/gifs/${encodeURIComponent(file)}`, { query });
  }

  // ---- posting ----

  /**
   * Make a post. Send an Idempotency-Key header and a second try never posts twice. Scope: post.
   * @param {{ body: string, board?: "general" | "suggestions" | "game-dev" | "showcase" | "help" | "updates" | "polls" | "vertexia-general" | "vertexia-off-topic" | "vertexia-showcases" | "vertexia-trading" }} body
   * @returns {Promise<{ id: number } | { id: number, held: true }>}
   */
  createPost(body) {
    return this.ask("POST", "/api/posts", { body, neverTwice: true });
  }

  /**
   * Change your own post or reply. Scope: post for a post, reply for a reply.
   * @param {number} id
   * @param {{ body: string }} body
   * @returns {Promise<{ id: number, editedAt: string | null }>}
   */
  editPost(id, body) {
    return this.ask("PATCH", `/api/posts/${encodeURIComponent(id)}`, { body });
  }

  /**
   * Delete your own post, with its replies, or your own reply. Scope: post for a post, reply for a reply.
   * @param {number} id
   * @returns {Promise<{ deleted: true }>}
   */
  deletePost(id) {
    return this.ask("DELETE", `/api/posts/${encodeURIComponent(id)}`);
  }

  /**
   * Set the tags on your own post. Scope: post.
   * @param {number} id
   * @param {{ tagIds: Array<number> }} body
   * @returns {Promise<{ tags: Array<Tag> }>}
   */
  tagPost(id, body) {
    return this.ask("PUT", `/api/posts/${encodeURIComponent(id)}/tags`, { body });
  }

  /**
   * Put a poll on your own post. Scope: post.
   * @param {number} id
   * @param {{ question: string, options: Array<string>, closesIn?: number | null }} body
   * @returns {Promise<{ ok: true }>}
   */
  createPoll(id, body) {
    return this.ask("POST", `/api/posts/${encodeURIComponent(id)}/poll`, { body });
  }

  /**
   * Close your own poll, or move its closing time. Scope: post.
   * @param {number} id
   * @param {{ closed?: boolean, closesIn?: number | null }} [body]
   * @returns {Promise<{ ok: true, closed?: boolean, closesAt?: string | null }>}
   */
  changePoll(id, body = {}) {
    return this.ask("PATCH", `/api/posts/${encodeURIComponent(id)}/poll`, { body });
  }

  /**
   * Reply to a post or a reply. Takes an Idempotency-Key too. Scope: reply.
   * @param {number} id
   * @param {{ body: string }} body
   * @returns {Promise<{ id: number } | { id: number, held: true }>}
   */
  createReply(id, body) {
    return this.ask("POST", `/api/posts/${encodeURIComponent(id)}/replies`, { body, neverTwice: true });
  }

  // ---- reacting ----

  /**
   * Like or dislike a post. Scope: react.
   * @param {number} id
   * @param {{ value: "like" | "dislike" }} body
   * @returns {Promise<{ ok: true }>}
   */
  likePost(id, body) {
    return this.ask("PUT", `/api/posts/${encodeURIComponent(id)}/reaction`, { body });
  }

  /**
   * Take that back. Scope: react.
   * @param {number} id
   * @returns {Promise<{ ok: true }>}
   */
  unlikePost(id) {
    return this.ask("DELETE", `/api/posts/${encodeURIComponent(id)}/reaction`);
  }

  /**
   * React to a post with an emoji. Scope: react.
   * @param {{ post: number }} query
   * @param {{ emoji: string }} body
   * @returns {Promise<{ ok: true, emoji: string }>}
   */
  addEmojiReaction(query, body) {
    return this.ask("PUT", "/api/post-reactions", { query, body });
  }

  /**
   * Take your emoji off a post. Scope: react.
   * @param {{ post: number }} query
   * @returns {Promise<{ ok: true }>}
   */
  removeEmojiReaction(query) {
    return this.ask("DELETE", "/api/post-reactions", { query });
  }

  /**
   * Vote a post on the help board up or down. Scope: react.
   * @param {{ post: number }} query
   * @param {{ direction: "up" | "down" }} body
   * @returns {Promise<{ ok: true, score?: number, mine: number | null }>}
   */
  voteOnPost(query, body) {
    return this.ask("PUT", "/api/post-votes", { query, body });
  }

  /**
   * Take that vote back. Scope: react.
   * @param {{ post: number }} query
   * @returns {Promise<{ ok: true, score?: number, mine: number | null }>}
   */
  removeVote(query) {
    return this.ask("DELETE", "/api/post-votes", { query });
  }

  /**
   * Vote in a poll. Scope: react.
   * @param {number} id
   * @param {{ optionId: number }} body
   * @returns {Promise<{ ok: true }>}
   */
  votePoll(id, body) {
    return this.ask("PUT", `/api/posts/${encodeURIComponent(id)}/poll`, { body });
  }

  /**
   * Take that vote back. Scope: react.
   * @param {number} id
   * @returns {Promise<{ ok: true }>}
   */
  unvotePoll(id) {
    return this.ask("DELETE", `/api/posts/${encodeURIComponent(id)}/poll`);
  }

  // ---- notifications ----

  /**
   * Your newest 50 notifications. Scope: notifications.
   * @returns {Promise<{ notifications: Array<Notification> }>}
   */
  listNotifications() {
    return this.ask("GET", "/api/me/notifications");
  }

  /**
   * Mark one as read. Scope: notifications.
   * @param {number} id
   * @returns {Promise<{ ok: true }>}
   */
  readNotification(id) {
    return this.ask("POST", `/api/me/notifications/${encodeURIComponent(id)}/read`);
  }

  /**
   * Mark all of them as read. Scope: notifications.
   * @returns {Promise<{ ok: true }>}
   */
  readAllNotifications() {
    return this.ask("POST", "/api/me/notifications/read-all");
  }

  /**
   * Mark the ones about one post as read. Scope: notifications.
   * @param {number} id
   * @returns {Promise<{ ok: true }>}
   */
  readPostNotifications(id) {
    return this.ask("POST", `/api/me/notifications/read-thread/${encodeURIComponent(id)}`);
  }

  // ---- saved posts ----

  /**
   * The posts you saved. Scope: saves.
   * @param {{ before?: string }} [query]
   * @returns {Promise<{ bookmarks: Array<SavedPost>, nextBefore: string | null }>}
   */
  listBookmarks(query = {}) {
    return this.ask("GET", "/api/me/bookmarks", { query });
  }

  /**
   * Save a post. Scope: saves.
   * @param {number} id
   * @returns {Promise<{ ok: true, bookmarked: boolean }>}
   */
  savePost(id) {
    return this.ask("PUT", `/api/posts/${encodeURIComponent(id)}/bookmark`);
  }

  /**
   * Take it off your saved posts. Scope: saves.
   * @param {number} id
   * @returns {Promise<{ ok: true, bookmarked: boolean }>}
   */
  unsavePost(id) {
    return this.ask("DELETE", `/api/posts/${encodeURIComponent(id)}/bookmark`);
  }

  /**
   * Hear about new replies on a post. Scope: saves.
   * @param {number} id
   * @returns {Promise<{ ok: true, subscribed: boolean }>}
   */
  followPost(id) {
    return this.ask("POST", `/api/posts/${encodeURIComponent(id)}/subscribe`);
  }

  /**
   * Stop hearing about them. Scope: saves.
   * @param {number} id
   * @returns {Promise<{ ok: true, subscribed: boolean }>}
   */
  unfollowPost(id) {
    return this.ask("DELETE", `/api/posts/${encodeURIComponent(id)}/subscribe`);
  }

  /**
   * No notifications about a post at all. Scope: saves.
   * @param {number} id
   * @returns {Promise<{ ok: true, muted: boolean }>}
   */
  mutePost(id) {
    return this.ask("PUT", `/api/posts/${encodeURIComponent(id)}/mute`);
  }

  /**
   * Back to normal. Scope: saves.
   * @param {number} id
   * @returns {Promise<{ ok: true, muted: boolean }>}
   */
  unmutePost(id) {
    return this.ask("DELETE", `/api/posts/${encodeURIComponent(id)}/mute`);
  }
}
