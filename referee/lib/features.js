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

// Module features as short stories: create something, read it back, change
// it, take it away. Every step is its own recording, made after the steps
// before it, so a feature that only works once something exists is covered.
import { NOW, DAY } from "./world.js";
import { CANNED_REPLY } from "./fullness.js";

const OUTSIDERS = ["guest", "member", "blocked", "admin"];
const step = (method, path, body, viewer) => ({ method, path, ...(body === undefined ? {} : { body: JSON.stringify(body) }), ...(viewer ? { viewer } : {}) });

// Each entry: [who does it, steps, who else tries each step, in which worlds].
function stories() {
  const soon = NOW + DAY;
  const post = (n) => `post=${n}`;
  return [
    // Members' things. Post 16 is a help question by bob, 17 and 18 its replies.
    ["member", [step("PUT", "/api/post-votes?post=16", { direction: "up" }), step("GET", "/api/post-votes?posts=16,17,18"), step("PUT", "/api/post-votes?post=16", { direction: "down" }), step("DELETE", "/api/post-votes?post=16")], ["member-2", "owner"]],
    ["owner", [step("PUT", "/api/post-votes?post=17", { direction: "down" }), step("GET", "/api/post-votes?posts=16,17,18"), step("DELETE", "/api/post-votes?post=17")], ["member-2", "blocked"]],
    ["member-2", [step("PUT", "/api/solved?post=16", { replyId: 18 }), step("GET", "/api/solved?post=16"), step("GET", "/api/solved?posts=1,16"), step("GET", "/api/posts/16"), step("PUT", "/api/solved?post=16", { replyId: 17 }), step("DELETE", "/api/solved?post=16")], OUTSIDERS],
    ["member", [step("PUT", "/api/bookmark-reminders?post=3", { at: soon }), step("GET", "/api/bookmark-reminders?posts=3"), step("GET", "/api/me/bookmarks"), step("DELETE", "/api/bookmark-reminders?post=3")], ["member-2"]],
    ["member-2", [step("PUT", "/api/bookmark-reminders?post=1", { at: NOW + 60 }), step("PUT", "/api/bookmark-reminders?post=1", { at: NOW + 59 }), step("GET", "/api/bookmark-reminders?posts=1")], []],
    ["member", [step("PUT", "/api/drafts/reply:1", { body: "half a thought" }), step("GET", "/api/drafts/reply:1"), step("DELETE", "/api/drafts/reply:1"), step("GET", "/api/drafts/reply:1")], ["owner"]],
    ["member", [step("POST", "/api/policy/accept", { post: 3 }), step("GET", "/api/policy?post=3"), step("POST", "/api/policy/bump", { post: 3 }, "owner"), step("GET", "/api/policy?post=3")], ["member-2"]],
    ["owner", [step("POST", "/api/policy/bump", { post: 3 }), step("GET", "/api/policy?post=3"), step("DELETE", "/api/policy?post=3"), step("GET", "/api/policy?post=3"), step("PUT", "/api/policy", { post: 1 }), step("GET", "/api/policy?post=1")], OUTSIDERS],
    ["owner", [step("PUT", "/api/wiki-posts?post=1"), step("GET", "/api/wiki-posts?posts=1,3"), step("PATCH", "/api/posts/1", { body: "bob improves the wiki" }, "member-2"), step("GET", "/api/posts/1"), step("DELETE", "/api/wiki-posts?post=1")], ["member-2", "member"]],
    ["member", [step("POST", "/api/api-keys", { name: "robot", scopes: ["whoami"] }), step("GET", "/api/api-keys"), step("DELETE", "/api/api-keys/2"), step("GET", "/api/api-keys")], ["member-2", "kid"]],
    ["member", [step("PUT", "/api/me/user-fields", { values: { 1: "crisps" } }), step("GET", "/api/me/user-fields"), step("GET", "/api/users/alice")], ["member-2"]],
    ["member-2", [step("PUT", "/api/post-reactions?post=3", { emoji: "❤️" }), step("GET", "/api/post-reactions?posts=1,3")], []],
    ["owner", [step("POST", `/api/canned-replies/${CANNED_REPLY}/use`), step("GET", "/api/canned-replies")], ["admin", "member"]],

    // Group chats. Group 1 is alice, bob and the owner.
    ["member", [step("POST", "/api/dm/groups/1", { body: "more snacks please" }), step("GET", "/api/dm/groups/1"), step("GET", "/api/dm/threads"), step("GET", "/api/dm/groups/1", undefined, "member-2")], ["member-2", "blocked", "owner"]],
    ["member", [step("PATCH", "/api/dm/groups/1", { name: "crisp club" }), step("GET", "/api/dm/groups/1")], ["member-2", "blocked", "owner"]],
    ["member", [step("POST", "/api/dm/groups/1/members", { username: "moddy" }), step("GET", "/api/dm/groups/1"), step("DELETE", "/api/dm/groups/1/members/2"), step("GET", "/api/dm/groups/1")], ["member-2", "blocked", "owner"]],
    ["member", [step("POST", "/api/dm/groups/1/members", { username: "carol" }), step("POST", "/api/dm/groups/1/members", { username: "banned" }), step("POST", "/api/dm/groups/1/members", { username: "bob" })], []],
    ["member-2", [step("POST", "/api/dm/groups/1/read"), step("GET", "/api/dm/threads"), step("POST", "/api/dm/groups/1/leave"), step("GET", "/api/dm/threads"), step("GET", "/api/dm/groups/1", undefined, "member")], ["member", "owner"]],
    ["member", [step("DELETE", "/api/dm/groups/1/members/4"), step("GET", "/api/dm/groups/1")], ["member-2", "owner"]],
    ["member", [step("PUT", "/api/dm/messages/2/reaction", { value: "like" }), step("GET", "/api/dm/threads/1"), step("DELETE", "/api/dm/messages/2/reaction")], ["member-2", "blocked"]],

    // Staff tools.
    ["owner", [step("PUT", "/api/admin/assignments/post/3", { username: "moddy" }), step("GET", "/api/admin/assignments/post/3"), step("GET", "/api/admin/assignments"), step("DELETE", "/api/admin/assignments/post/3")], OUTSIDERS],
    ["owner", [step("POST", "/api/admin/move-reply", { replyId: 2, rootId: 3, reason: "fits better" }), step("GET", "/api/posts/3"), step("GET", "/api/posts/1")], OUTSIDERS],
    ["owner", [step("PUT", "/api/admin/threads/1/unlist", { reason: "quiet" }), step("GET", "/api/posts", undefined, "guest"), step("GET", "/api/posts/1", undefined, "guest"), step("DELETE", "/api/admin/threads/1/unlist"), step("GET", "/api/posts", undefined, "guest")], OUTSIDERS],
    ["owner", [step("PUT", "/api/admin/post-notices/1", { text: "heads up: old post" }), step("GET", "/api/posts/1", undefined, "member"), step("DELETE", "/api/admin/post-notices/1")], OUTSIDERS],
    ["owner", [step("PUT", `/api/admin/post-timers?${post(1)}&kind=close`, { at: soon }), step("GET", "/api/post-timers?post=1", undefined, "member"), step("GET", "/api/admin/post-timers?post=1"), step("DELETE", `/api/admin/post-timers?${post(1)}&kind=close`)], OUTSIDERS],
    ["owner", [step("PUT", "/api/published-pages?post=1", { slug: "welcome-page" }), step("GET", "/api/published-pages?post=1"), step("GET", "/api/published-pages/welcome-page", undefined, "guest"), step("GET", "/pub/welcome-page", undefined, "guest"), step("DELETE", "/api/published-pages?post=1")], OUTSIDERS],
    ["owner", [step("PUT", "/api/admin/watched-words", { action: "block", word: "zorkword" }), step("GET", "/api/admin/watched-words"), step("POST", "/api/posts", { body: "a zorkword here", board: "general" }, "member"), step("DELETE", "/api/admin/watched-words?action=block&word=zorkword")], OUTSIDERS],
    ["owner", [step("PUT", "/api/admin/watched-words", { action: "replace", word: "teh", replacement: "the" }), step("POST", "/api/posts", { body: "teh end", board: "general" }, "member")], []],
    ["owner", [step("PUT", "/api/admin/watched-words", { action: "require_approval", word: "maybe" }), step("POST", "/api/posts", { body: "maybe so", board: "general" }, "member"), step("GET", "/api/admin/post-approvals")], []],
    ["owner", [step("PUT", "/api/admin/watched-words", { action: "flag", word: "hmm" }), step("POST", "/api/posts", { body: "hmm ok", board: "general" }, "member"), step("GET", "/api/admin/reports")], []],
    ["owner", [step("PUT", "/api/admin/watched-words", { action: "link", word: "blog", replacement: "https://blog.wempos-forum.com/" }), step("POST", "/api/posts", { body: "read the blog", board: "general" }, "member")], []],
    ["owner", [step("POST", "/api/admin/screened-urls", { url: "spam.example", action: "flag" }), step("GET", "/api/admin/screened-urls"), step("POST", "/api/posts", { body: "go to https://spam.example/now", board: "general" }, "member"), step("GET", "/api/admin/reports"), step("DELETE", "/api/admin/screened-urls?url=spam.example")], OUTSIDERS],
    ["owner", [step("PUT", "/api/admin/board-templates?board=help", { template: "what did you try?" }), step("GET", "/api/admin/board-templates"), step("GET", "/api/board-templates?board=help", undefined, "member"), step("DELETE", "/api/admin/board-templates?board=help")], OUTSIDERS],
    ["owner", [step("PUT", "/api/admin/site-texts", { locale: "en", key: "nav.home", value: "the front porch" }), step("GET", "/api/admin/site-texts"), step("GET", "/api/site-texts?locale=en", undefined, "guest"), step("DELETE", "/api/admin/site-texts?locale=en&key=nav.home")], OUTSIDERS],
    ["owner", [step("POST", "/api/admin/user-fields", { label: "pet", kind: "dropdown", options: ["cat", "dog"] }), step("GET", "/api/admin/user-fields"), step("PATCH", "/api/admin/user-fields/2", { label: "best pet" }), step("DELETE", "/api/admin/user-fields/1"), step("GET", "/api/user-fields", undefined, "member")], OUTSIDERS],
    ["owner", [step("POST", "/api/admin/canned-replies", { title: "thanks", body: "thanks for the report!" }), step("PUT", `/api/admin/canned-replies?id=${CANNED_REPLY}`, { title: "hi", body: "hello there" }), step("GET", "/api/admin/canned-replies"), step("DELETE", `/api/admin/canned-replies?id=${CANNED_REPLY}`)], OUTSIDERS],
    ["owner", [step("POST", "/api/admin/permalinks", { from: "/old/topic-1", postId: 1 }), step("GET", "/api/admin/permalinks"), step("GET", "/old/topic-1", undefined, "guest"), step("DELETE", "/api/admin/permalinks?from=/old/topic-1")], OUTSIDERS],
    ["owner", [step("POST", "/api/admin/silence", { username: "bob", hours: 1, reason: "loud" }), step("GET", "/api/admin/silence"), step("POST", "/api/posts", { body: "can i talk?", board: "general" }, "member-2"), step("DELETE", "/api/admin/silence/4"), step("DELETE", "/api/admin/silence/9")], OUTSIDERS],
    ["owner", [step("POST", "/api/admin/kid-requests/2/approve", { code: "KIDCODE2" }), step("GET", "/api/admin/kid-requests"), step("POST", "/api/admin/kid-requests/1/approve", { code: "KIDCODE1" }), step("POST", "/api/admin/kid-requests/1/refuse", { code: "KIDCODE1" })], OUTSIDERS, ["connected"]],
    ["owner", [step("PUT", "/api/posts/16/tags", { tagIds: [1] }), step("GET", "/api/tags/snacks/posts", undefined, "guest")], ["member-2", "member"]],
  ];
}

export function featureRequests() {
  const out = [];
  for (const [actor, steps, others, worlds = ["modules-on", "settings-flipped"]] of stories()) {
    steps.forEach((request, index) => {
      const before = steps.slice(0, index).map((earlier) => ({ viewer: actor, body: null, ...earlier }));
      const viewers = request.viewer ? [request.viewer] : [actor, ...others];
      for (const viewer of new Set(viewers)) {
        for (const world of worlds) out.push({ body: null, ...request, viewer, world, before });
      }
    });
  }
  return out;
}
