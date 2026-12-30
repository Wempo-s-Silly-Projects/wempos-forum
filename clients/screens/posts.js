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

// The post list, for every app at once: web-to-native writes it in Rust for
// the desktop and in Kotlin and Swift for phones.
//
// state: { status: "loading" | "ready" | "failed", message, board, openPost,
//          hasMore, loadingMore, posts } with posts as GET /api/posts sends
//          them, plus minutesAgo (the app knows the time, a screen doesn't).
import { act, el } from "web-to-native";

const BOARDS = [
  { id: null, label: "everything" },
  { id: "general", label: "general chatter" },
  { id: "game-dev", label: "game dev stuff" },
  { id: "showcase", label: "show & tell" },
  { id: "help", label: "help & bugs" },
  { id: "suggestions", label: "ideas & suggestions" },
  { id: "updates", label: "forum news" },
  { id: "polls", label: "polls" },
];
const LONG_POST = 220;
const HOUR = 60;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

function shortAge(minutes) {
  if (minutes < 1) return "now";
  if (minutes < HOUR) return `${Math.round(minutes)}m ago`;
  if (minutes < DAY) return `${Math.round(minutes / HOUR)}h ago`;
  if (minutes < WEEK) return `${Math.round(minutes / DAY)}d ago`;
  return `${Math.round(minutes / WEEK)}w ago`;
}

const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;
const boardLabel = (id) => BOARDS.find((board) => board.id === id)?.label ?? id;

// ||a spoiler|| stays covered, in the list and in an opened post.
function readable(body) {
  const parts = body.split("||");
  return parts.map((part, index) => (index % 2 === 1 && index < parts.length - 1 ? "[spoiler]" : part)).join("").trim();
}

function boardChip(board, current) {
  const picked = board.id === current;
  return el("button", { class: `chip ${picked ? "chip-picked" : ""}`, text: board.label, on: { click: () => act.openBoard(board.id) } });
}

function byline(post) {
  const name = post.author?.username ?? "someone who left";
  return el("div", { class: "byline" },
    el("div", { class: "avatar" }, el("span", { class: "avatar-letter", text: name.slice(0, 1).toUpperCase() })),
    el("div", { class: "who" },
      el("span", { class: "name", text: name }),
      post.author?.flair && el("span", { class: "quiet small", text: post.author.flair })),
    el("span", { class: "quiet small", text: `${shortAge(post.minutesAgo)}${post.editedAt ? ", edited" : ""}` }));
}

function postCard(post, openPost) {
  const open = post.id === openPost;
  const text = readable(post.body);
  const long = text.length > LONG_POST || text.split("\n").length > 4;
  return el("article", { class: "card" },
    byline(post),
    el("p", { class: open || !long ? "body" : "body folded", text }),
    el("div", { class: "facts" },
      el("span", { class: "tag", text: boardLabel(post.board) }),
      post.pinnedAt && el("span", { class: "tag pinned", text: "pinned" }),
      post.locked && el("span", { class: "tag", text: "locked" }),
      el("span", { class: "quiet small", text: count(post.replyCount ?? 0, "reply", "replies") }),
      post.likeCount > 0 && el("span", { class: "quiet small", text: count(post.likeCount, "like", "likes") }),
      long && el("button", { class: "link", text: open ? "show less" : "read it all", on: { click: () => act.togglePost(post.id) } })));
}

function list(state) {
  if (state.status === "loading") return el("p", { class: "note quiet", text: "getting the posts..." });
  if (state.status === "failed") {
    return el("div", { class: "note" },
      el("p", { text: `couldn't get the posts: ${state.message}` }),
      el("button", { class: "button", text: "try again", on: { click: () => act.reload() } }));
  }
  if (!state.posts.length) return el("p", { class: "note quiet", text: "no posts here yet. start the conversation!" });
  return [
    state.posts.map((post) => postCard(post, state.openPost)),
    state.hasMore && el("button", {
      class: "button", text: state.loadingMore ? "getting more..." : "show more posts", disabled: state.loadingMore, on: { click: () => act.loadMore() },
    }),
  ];
}

export function posts(state) {
  return el("div", { class: "screen" },
    el("header", { class: "top" },
      el("h1", { class: "title", text: "Wempo's Forum" }),
      el("nav", { class: "chips" }, BOARDS.map((board) => boardChip(board, state.board ?? null)))),
    el("main", { class: "page" },
      el("div", { class: "column" }, list(state))));
}
