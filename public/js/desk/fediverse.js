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

// The fediverse desk page: outside posts that wait for a look, who follows the
// boards from other servers, who is blocked, and the owner's way to stop for good.
import { api } from "../core/api.js";
import { el, heading } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { state } from "../core/state.js";
import { button, count, dateTime, errorText, labelled, list, listEditor, muted, picker, quietInput, statusLine, whileBusy } from "./parts.js";

const PATH = "/api/admin/fediverse";
const OWNER = "owner";
const FAILED = "outside.desk.failed";
const STATES = Object.freeze(["pending", "visible", "hidden"]);
// What an admin can do with a post in each state.
const NEXT = Object.freeze({ pending: ["approve", "hide"], visible: ["hide"], hidden: ["restore"] });
const text = (name, vars) => t(`outside.desk.${name}`, vars);

const PICTURES = Object.freeze({ approve: "check", hide: "eye-off", restore: "undo-2" });
const TITLES = Object.freeze({ posts: "message-circle", blocks: "ban", followers: "users", stopTitle: "octagon-alert" });

const names = (part) => ({ panel: `outside-desk-${part}`, form: "outside-desk-form", status: "muted", list: "outside-desk-list" });
const section = (title, ...parts) => el("section", { class: "outside-desk-section" }, heading({ icon: TITLES[title], text: text(title) }, 2), ...parts);

const original = (href) => el("a", { href, target: "_blank", rel: "noopener noreferrer nofollow ugc", icon: "open", text: t("outside.original") });

function postRow(post, change) {
  const decide = (action) => button(text(action), PICTURES[action], change(() => api(`${PATH}/remote-posts/${post.id}/${action}`, { method: "POST" })), "button button-secondary");
  return el("li", { class: "outside-desk-post" },
    el("p", { class: "outside-by" }, el("strong", { text: `@${post.actor.handle}` }), ` \u00b7 ${dateTime(post.createdAt)}`),
    post.title && el("p", { class: "outside-title", text: post.title }),
    el("p", { class: "outside-text", text: post.text }),
    el("div", { class: "form-actions" }, list(NEXT[post.status]).map(decide),
      post.rootPostId && el("a", { icon: "arrow-right", href: `/posts/${post.rootPostId}`, text: text("openPost") }), original(post.apId)));
}

function postsPart(first) {
  const wanted = picker(STATES.map((id) => [id, text(id)]), { class: "outside-desk-state" });
  const editor = listEditor({
    name: names("posts"),
    fields: [labelled("outside-desk-field", text("show"), wanted)],
    load: () => api(`${PATH}/remote-posts?status=${wanted.value}`),
    rows: ({ items }, { change }) => list(items).map((post) => postRow(post, change)),
    none: text("nothing"), failed: FAILED, first,
  });
  wanted.addEventListener("change", () => editor.reload().catch((error) => { editor.status.textContent = errorText(error, FAILED); }));
  return section("posts", editor.node);
}

function blocksPart(first) {
  const kind = picker([["domain", text("server")], ["actor", text("account")]], { class: "outside-desk-kind" });
  const value = quietInput("outside-desk-value", "outside.desk.blockHint", { type: "text", maxlength: 500, required: true });
  return section("blocks", listEditor({
    asForm: true, name: names("blocks"), intro: [muted(text("blockNote"))],
    fields: [labelled("outside-desk-field", text("what"), kind), value],
    addLabel: text("block"), addIcon: "ban",
    add: async () => {
      await api(`${PATH}/blocks`, { method: "POST", body: { kind: kind.value, value: value.value } });
      value.value = "";
    },
    load: () => api(`${PATH}/blocks`),
    rows: ({ items }, { change }) => list(items).map((block) => el("li", { class: "outside-desk-row" }, el("span", { text: block.value }),
      button(text("unblock"), "undo-2", change(() => api(`${PATH}/blocks/${block.id}`, { method: "DELETE" })), "button button-quiet"))),
    none: text("noBlocks"), failed: FAILED, first,
  }).node);
}

function followersPart(first) {
  return section("followers", listEditor({
    name: names("followers"),
    load: () => api(`${PATH}/followers`),
    rows: ({ items }, { change }) => list(items).map((follower) => el("li", { class: "outside-desk-row" },
      el("span", { text: `${follower.actor} \u00b7 ${follower.board}` }),
      button(text("remove"), "trash", change(() => api(`${PATH}/followers/${follower.id}`, { method: "DELETE" })), "button button-quiet"))),
    none: text("noFollowers"), failed: FAILED, first,
  }).node);
}

// It can't be undone, so it takes two clicks.
function stopPart(recalling) {
  const said = statusLine("muted");
  const done = () => { said.textContent = text("stopping"); };
  let asked = false;
  const stop = button(text("stop"), "octagon-alert", () => {
    if (!asked) {
      asked = true;
      stop.textContent = text("stopSure");
      return;
    }
    whileBusy(stop, () => api(`${PATH}/recall`, { method: "POST" })).then(() => {
      stop.remove();
      done();
    }, (error) => { said.textContent = errorText(error, FAILED); });
  }, "button button-danger outside-desk-stop");
  if (recalling) done();
  return section("stopTitle", muted(text("stopNote")), recalling ? null : stop, said);
}

function fediversePage([status, posts, blocks, followers]) {
  const facts = text("facts", { followers: count(status.followers), out: count(status.out), queued: count(status.queued) });
  return el("div", { class: "outside-desk" },
    muted(status.live ? facts : text("closed")),
    postsPart(posts), blocksPart(blocks), followersPart(followers),
    state.user?.role === OWNER && status.live ? stopPart(status.recalling) : null);
}

export const fediverse = {
  load: (ask) => Promise.all(["status", "remote-posts?status=pending", "blocks", "followers"].map((part) => ask(`${PATH}/${part}`))),
  build: fediversePage,
};
