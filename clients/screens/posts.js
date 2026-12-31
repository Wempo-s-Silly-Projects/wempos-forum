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

// The front page, the boards and a post on its own page, for every app at once.
// `room` says what fits: "phone" is one thing at a time with a bar at the
// bottom, "two" is the boards and one thing beside them, and "three" is the
// boards, the list and the open post:
// web-to-native writes them in Rust for the desktop and in Kotlin and Swift for
// phones. They look like public/styles.css and say what public/js/read says.
//
// state: what App::view in clients/core/src/app.rs makes. Every text in it is
// in the reader's language already, and `words` has the rest by their key.
import { act, el } from "web-to-native";

// Letters of the font "Wempos Forum Icons" (clients/fonts/icons.json).
const ICONS = {
  home: "\ue100", list: "\ue101", bell: "\ue102", logout: "\ue103", dots: "\ue137", sun: "\ue106", moon: "\ue107",
  magnifier: "\ue108", mark: "\ue150", lightbulb: "\ue109", trophy: "\ue10a", scroll: "\ue10b", tag: "\ue10c",
  thumbUp: "\ue110", thumbDown: "\ue111", eye: "\ue112", chat: "\ue113", open: "\ue114", link: "\ue115", pin: "\ue138", image: "\ue11d",
  lock: "\ue130", languages: "\ue140", poll: "\ue117", person: "\ue105", back: "\ue151", forward: "\ue152", cross: "\ue153",
};
const TAG_LOOKS = ["", "tag-red", "tag-yellow"];
const STRIPS = ["strip-green", "strip-orange", "strip-blue"];
// Drawn by the app itself: clients/screens/art/crown.svg.
const CROWN = "art:crown";
const HOME = "/";
const SIGN_IN = "/signin";
const PLACES = [
  { icon: ICONS.trophy, word: "nav.leaderboard", href: "/leaderboard" },
  { icon: ICONS.scroll, word: "nav.rules", href: "/rules" },
  { icon: ICONS.tag, word: "nav.tags", href: "/tags" },
];
// Every board has a scrap of paper of its own color.
const SCRAPS = ["scrap-green", "scrap-orange", "scrap-blue", "scrap-yellow", "scrap-red"];
const FOOTER = [
  { word: "shell.sourceCode", href: "https://github.com/Wempo-s-Silly-Projects/wempos-forum" },
  { word: "shell.terms", href: "/terms" },
  { word: "shell.privacy", href: "/privacy" },
  { word: "shell.copyright", href: "/copyright" },
  { word: "shell.takeItDown", href: "/take-it-down" },
];

const icon = (letter) => el("span", { class: "icon", text: letter });
const countIcon = (letter) => el("span", { class: "icon in-button", text: letter });

// ---- What somebody wrote

function piece(post, part) {
  if (part.href) return el("span", { class: part.type === "link" ? "text-link" : "text-mention", text: part.text, on: { click: () => act.openLink(part.href) } });
  if (part.type === "spoiler" && !part.open) return el("span", { class: "spoiler", text: part.text, on: { click: () => act.showSpoiler(post.id, part.spoiler) } });
  return el("span", { class: `text-${part.type}`, text: part.text });
}

const line = (post, parts, look) => el("p", { class: `words ${look}` }, parts.map((part) => piece(post, part)));

function block(post, { kind, level, text, lines }) {
  if (kind === "code") return el("div", { class: "code-block" }, el("p", { class: "words code" }, text));
  if (kind === "heading") return el("h3", { class: `words heading-${level > 2 ? 3 : level}` }, lines[0].map((part) => piece(post, part)));
  if (kind === "list") {
    return el("div", { class: "list" }, lines.map((parts) => el("div", { class: "list-item" }, el("span", { text: "•" }), line(post, parts, "grow"))));
  }
  if (kind === "quote") {
    return el("div", { class: "quote" }, el("div", { class: "quote-strip" }), el("div", { class: "quote-text" }, lines.map((parts) => line(post, parts, ""))));
  }
  return line(post, lines[0], "body");
}

function written(post, words) {
  const blocks = post.blocks.map((one) => block(post, one));
  if (!post.long) return el("div", { class: "written" }, blocks);
  return el("div", { class: "written" },
    el("div", { class: post.unfolded ? "written" : "written folded" }, blocks),
    el("button", { class: "button quiet small-button", text: words[post.unfolded ? "longPost.showLess" : "longPost.showMore"], on: { click: () => act.toggleFold(post.id) } }));
}

// ---- Who wrote it

function avatar({ picture, drawing, about }, look) {
  if (picture) return el("img", { class: `avatar ${look}`, src: picture, alt: about });
  return el("div", { class: `avatar avatar-drawn ${look}`, "aria-label": about },
    drawing.rows.map((row) => el("div", { class: "avatar-row" }, row.map((filled) => el("div", { class: "avatar-square", style: filled ? { background: drawing.color } : null })))));
}

function byline(post, words) {
  const { author, rank } = post;
  const place = rank && el("span", { class: "rank", text: `#${rank}` });
  if (!author) return el("div", { class: "author" }, place, el("span", { class: "name", text: words["render.removedAccount"] }));
  return el("div", { class: "author" }, place,
    el("div", {}, avatar(author, ""), author.crowned && el("img", { class: "crown", src: CROWN, alt: "" })),
    el("button", { class: "name name-link", text: author.name, on: { click: () => act.openLink(author.href) } }),
    author.chips.map(({ kind, text, title }) => el("span", { class: `chip chip-${kind}`, title, text: kind === "flair" ? text : text.toUpperCase() })));
}

function marks(post, words) {
  return el("div", { class: "marks" },
    el("span", { class: "time", title: post.full, text: post.ago }),
    post.edited && el("button", { class: "time time-link", text: `${words["render.edited"]} ${words["render.history"]}`, on: { click: () => act.toggleHistory(post.id) } }),
    post.pinned && el("span", { class: "icon pinned", text: ICONS.pin, "aria-label": words["render.pinned"], title: words["render.pinned"] }),
    post.featured && (post.featured.href
      ? el("button", { class: "chip featured", text: post.featured.host, on: { click: () => act.openLink(post.featured.href) } })
      : el("span", { class: "chip featured", title: words["render.newMemberTitle"], text: post.featured.host })),
    post.locked && el("span", { class: "icon muted", text: ICONS.lock, "aria-label": words["threadLock.note"], title: words["threadLock.note"] }),
    post.decided && el("span", { class: `chip decided-${post.decided}`, text: words[post.decided === "resolved" ? "render.resolved" : "render.declined"] }));
}

// ---- Under the text

function pictures(post, words) {
  const all = post.pictures;
  return el("div", { class: "pictures" }, all.map(({ src, awaiting }, index) => [
    el("button", {
      class: "picture-button", on: { click: () => act.openPicture(src) },
      "aria-label": all.length > 1 ? words["render.viewFullImageOf"].split("{index}").join(index + 1).split("{total}").join(all.length) : words["render.viewFullImage"],
    }, el("img", { class: "picture", src, alt: "" })),
    awaiting && el("p", { class: "waiting" }, icon(ICONS.image), words["render.imageAwaitingReview"]),
  ]));
}

const reply = (post, { name, picture, text, ago, full }) => el("button", { class: "reply", on: { click: () => act.openLink(post.href) } },
  picture && el("img", { class: "avatar avatar-small", src: picture, alt: "" }),
  el("span", { class: "reply-name", text: name }),
  el("span", { class: "reply-text", text }),
  el("span", { class: "reply-time", title: full, text: ago }));

const replies = (post, words) => el("div", { class: "replies" },
  el("span", { class: "replies-title", text: words["render.repliesCaption"].toUpperCase() }), post.latestReplies.map((one) => reply(post, one)));

const poll = ({ question, options, total, note }) => el("div", { class: "poll" },
  el("p", { class: "poll-question", text: question }),
  options.map(({ label, count, share }) => el("div", { class: "poll-row" },
    el("span", { class: "poll-label", text: label }),
    el("div", { class: "poll-bar" }, el("div", { class: "poll-fill", style: { width: share } })),
    el("span", { class: "muted", text: count }),
    el("span", { class: "poll-share", text: share }))),
  el("p", { class: "muted small", text: total }),
  note && el("p", { class: "muted small", text: note }));

function history(post, words) {
  return el("div", { class: "history" },
    el("p", { class: "bold", text: words["render.earlierVersions"] }),
    post.history.length === 0 && el("p", { class: "muted", text: words["render.noEarlierVersions"] }),
    post.history.map(({ ago, full, text }) => el("div", { class: "history-version" }, el("span", { class: "time", title: full, text: ago }), el("p", { class: "words" }, text))));
}

// ---- The buttons

const openButton = (post, words) => el("button", { class: "button quiet icon-button", "aria-label": words["render.openPost"], title: words["render.openPost"], on: { click: () => act.openLink(post.href) } }, icon(ICONS.open));

// The forum leaves a count out where it may not be shown: the button stays, the number goes.
function reaction(letter, label, count, heat) {
  const name = count === null ? label : `${label} (${count})`;
  return el("button", { class: "button quiet", disabled: true, "aria-label": name, title: name },
    countIcon(letter), count !== null && el("span", { class: heat ? `heat-${heat}` : "", text: count }));
}

/** toggle: "show 3 replies" on a reply that has some. */
function buttons(post, toggle, { words, room, copied, thread }) {
  const starts = thread && thread.post && thread.post.id === post.id;
  // On a phone the whole card opens the post, and the way to the page you're on is only in the way.
  const opens = !starts && (room !== "phone" || thread);
  return el("div", { class: "buttons" },
    reaction(ICONS.thumbUp, words["render.like"], post.likes, post.likeHeat),
    reaction(ICONS.thumbDown, words["render.dislike"], post.dislikes, null),
    post.views !== null && el("div", { class: "button quiet", "aria-label": `${words["render.views"]} (${post.views})`, title: words["render.views"] },
      countIcon(ICONS.eye), el("span", { class: post.viewHeat ? `heat-${post.viewHeat}` : "", text: post.views })),
    post.replies > 0 && el("button", { class: "button quiet", "aria-label": `${words["render.replies"]} (${post.replies})`, title: words["render.replies"], on: { click: () => act.openLink(post.href) } }, countIcon(ICONS.chat), post.replies),
    starts && el("button", { class: "button secondary", text: words["share.button"], on: { click: () => act.copyLink(post.id) } }),
    opens && openButton(post, words),
    toggle && el("button", { class: "button quiet", text: toggle, on: { click: () => act.toggleReplies(post.id) } }),
    el("button", { class: "button quiet icon-button", "aria-label": words["threadActions.more"], title: words["threadActions.more"], on: { click: () => act.openMenu(post.id) } }, icon(ICONS.dots)),
    copied === post.id && el("span", { class: "muted small", text: words["render.linkCopied"] }));
}

/** about: { index, toggle, fresh }: its place in the list, "show 3 replies", and whether you haven't read it yet. */
function card(post, { index, toggle, fresh }, state) {
  const { words, wide, thread } = state;
  const here = thread && thread.at === post.id;
  const look = `card ${wide ? "" : "card-narrow"} ${post.hidden ? "card-hidden" : ""} ${fresh ? "strip-new" : STRIPS[index % 3]} ${here ? "card-here" : ""}`;
  const inside = [
    el("div", { class: wide ? "top-line" : "top-line top-line-narrow" }, byline(post, words), marks(post, words),
      fresh && el("span", { class: "new-chip", text: words["catchUp.newChip"] })),
    post.notice && el("p", { class: "notice", text: post.notice }),
    written(post, words),
    post.inReplyTo && el("button", { class: "in-reply-to", on: { click: () => act.openLink(post.inReplyTo.href) } }, el("span", { class: "three-lines", text: post.inReplyTo.text })),
    post.pictures.length > 0 && pictures(post, words),
    post.latestReplies.length > 0 && replies(post, words),
    post.poll && poll(post.poll),
    buttons(post, toggle, state),
    post.history && history(post, words),
  ];
  if (wide || thread) return el("article", { id: `post-${post.id}`, class: look, on: { contextmenu: () => act.openMenu(post.id) } }, inside);
  return el("article", { id: `post-${post.id}`, class: `${look} card-tap`, on: { click: () => act.openLink(post.href), contextmenu: () => act.openMenu(post.id) } }, inside);
}

const slipCount = (letter, label, count) => el("span", { class: "slip-count", "aria-label": `${label} (${count})` }, el("span", { class: "icon slip-icon", text: letter }), el("span", { text: count }));

/** A post in the list beside the open one: who, when, and the start of it. */
function slip(post, index, { words, thread, copied }) {
  const { author } = post;
  const open = thread && thread.id === post.id;
  return el("article", { id: `slip-${post.id}`, class: `slip ${post.hidden ? "card-hidden" : ""} ${open ? "slip-open" : STRIPS[index % 3]}`, on: { click: () => act.pick(post.id), contextmenu: () => act.openMenu(post.id) } },
    el("div", { class: "slip-top" },
      author && el("div", {}, avatar(author, "avatar-slip"), author.crowned && el("img", { class: "crown crown-slip", src: CROWN, alt: "" })),
      el("span", { class: "slip-name", text: author ? author.name : words["render.removedAccount"] }),
      el("span", { class: "slip-time", title: post.full, text: post.ago })),
    el("p", { class: "slip-text", text: post.gist }),
    el("div", { class: "slip-marks" },
      post.rank && el("span", { class: "rank", text: `#${post.rank}` }),
      post.pinned && el("span", { class: "icon slip-icon pinned", text: ICONS.pin, "aria-label": words["render.pinned"] }),
      post.locked && el("span", { class: "icon slip-icon", text: ICONS.lock, "aria-label": words["threadLock.note"] }),
      post.pictures.length > 0 && el("span", { class: "icon slip-icon", text: ICONS.image }),
      post.poll && el("span", { class: "icon slip-icon", text: ICONS.poll }),
      post.decided && el("span", { class: `chip decided-${post.decided}`, text: words[post.decided === "resolved" ? "render.resolved" : "render.declined"] }),
      post.likes !== null && slipCount(ICONS.thumbUp, words["render.like"], post.likes),
      slipCount(ICONS.chat, words["render.replies"], post.replies),
      copied === post.id && el("span", { class: "muted small", text: words["render.linkCopied"] })));
}

const inList = (post, index, state) => (state.room === "three" ? slip(post, index, state) : card(post, { index, toggle: null, fresh: false }, state));

// ---- Around the posts

const tape = () => el("div", { class: "tape" }, el("div", { class: "tape-end" }), el("div", { class: "tape-end" }));

const introduction = ({ words, wide, lively }) => el("section", { class: wide ? "intro" : "intro intro-narrow" },
  tape(),
  el("h1", { class: wide ? "intro-title" : "intro-title intro-title-narrow", "data-enter": lively && "type", text: words["feed.introTitle"] }),
  el("p", { class: "intro-text", text: words["intro.welcome"] }),
  wide && el("div", { class: "tags" },
    ["intro.interestOnline", "intro.interestThemes", "intro.interestFlairs", "intro.interestBanners", "intro.interestMore"]
      .map((word, index) => el("span", { class: `tag ${TAG_LOOKS[index] ?? ""}`, text: words[word] }))),
  !wide && el("button", { class: "button primary panel-button", text: words["common.signIn"], on: { click: () => act.openLink(SIGN_IN) } }),
  el("span", { class: wide ? "doodle doodle-wide" : "doodle doodle-narrow", text: ":3" }));

const door = ({ words }) => el("section", { class: "panel" },
  el("h2", { class: "panel-title", text: words["auth.doorTitle"] }),
  el("p", { class: "muted", text: words["auth.signInBody"] }),
  el("button", { class: "button primary panel-button", text: words["common.signIn"], on: { click: () => act.openLink(SIGN_IN) } }));

const view = (label, picked, id, wide) => el("button", { class: `view ${picked ? "picked" : ""} ${wide ? "" : "view-narrow"}`, text: label, on: { click: () => act.openView(id) } });
const views = ({ words, newest, wide }) => el("nav", { class: "views", "aria-label": words["feed.viewLabel"] },
  view(words["feed.viewActive"], !newest, "latest", wide), view(words["feed.viewNewest"], newest, "new", wide));

function posts_(state) {
  const { words, status, message, posts, board, hasMore, loadingMore, ended } = state;
  if (status === "loading") return el("p", { class: "empty", text: words["common.loading"] });
  if (status === "failed") {
    return el("div", { class: "empty" }, el("p", { class: "center", text: message }),
      el("button", { class: "button secondary", text: words["common.retry"], on: { click: () => act.reload("list") } }));
  }
  if (!posts.length) return el("p", { class: "empty", text: state.empty });
  const older = words[board === "suggestions" ? "feed.loadOlderSuggestions" : "feed.loadOlderPosts"];
  return [
    posts.map((post, index) => inList(post, index, state)),
    hasMore && el("button", { class: "button secondary older", text: loadingMore ? words["common.loading"] : older, disabled: loadingMore, on: { click: () => act.loadMore() } }),
    ended && el("div", { class: "end" }, el("p", { text: words["feed.endOfFeed"] }),
      el("button", { class: "button quiet", text: words["feed.backToTop"], on: { click: () => act.toTop() } })),
  ];
}

// ---- A post on its own page

const glance = ({ words, thread }) => el("div", { class: "glance", "aria-label": words["glance.label"] },
  el("span", { text: thread.people }), thread.top && el("button", { class: "button quiet small-button", text: thread.top.label, on: { click: () => act.jumpTo(thread.top.id) } }));

/** Ways to get around in a long conversation. */
function ways({ words, thread }) {
  const { enough, byAuthor, listed, jumping, entries } = thread;
  return [
    (enough || byAuthor || listed) && el("nav", { class: "jumps", "aria-label": words["outline.label"] },
      el("button", { class: jumping ? "button quiet small-button button-open" : "button quiet small-button", text: words["outline.toggle"], on: { click: () => act.toggleJumps() } }),
      jumping && el("div", { class: "views" },
        enough && el("button", { class: "button quiet small-button", text: words["post.latestReply"], on: { click: () => act.jumpToLatest() } }),
        byAuthor && el("button", { class: "button quiet small-button", text: words["post.nextAuthorReply"], on: { click: () => act.jumpToAuthor() } }),
        enough && el("button", { class: "button quiet small-button", text: words["post.firstPost"], on: { click: () => act.jumpTo(thread.post.id) } })),
      entries.length > 0 && el("div", { class: "entries" }, entries.map(({ id, name, ago }) => el("button", { class: thread.at === id ? "entry entry-here" : "entry", on: { click: () => act.jumpTo(id) } },
        el("span", { class: "reply-name", text: name }), el("span", { class: "time", text: ago }))))),
  ];
}

const filterBox = ({ words, thread }) => el("div", { class: "filter", "aria-label": words["replyFilter.label"] },
  el("div", { class: "search" },
    el("input", { class: "box grow", name: "filter", type: "search", "aria-label": words["replyFilter.label"], placeholder: words["replyFilter.placeholder"], value: thread.filter.text, on: { input: () => act.typed("filter") } }),
    thread.filter.matches && el("button", { class: "button quiet", text: words["replyFilter.clear"], on: { click: () => act.clearFilter() } })),
  thread.filter.matches && el("p", { class: "muted small", text: thread.filter.matches }));

const answer = (one, index, state) => [
  one.firstNew && el("div", { id: "new", class: "news" }, el("div", { class: "news-line" }), el("span", { text: state.words["catchUp.divider"] }), el("div", { class: "news-line" })),
  card(one.card, { index, toggle: one.toggle, fresh: one.new }, state),
  one.under && el("div", { class: "under" }, el("div", { class: "under-line" }), el("div", { class: "under-replies" },
    one.waiting && el("p", { class: "muted", text: state.words["common.loading"] }),
    !one.waiting && one.under.length === 0 && el("p", { class: "muted", text: state.words["render.noReplies"] }),
    one.under.map((reply, place) => card(reply, { index: place, toggle: null, fresh: false }, state)))),
];

function conversation(state) {
  const { words, thread, wide } = state;
  const { slow, locked, any, filter, replies: all, news, hasOlder, loadingOlder } = thread;
  if (!any) return [locked && el("p", { class: "bold", text: words["threadLock.note"] }), el("h2", { class: "heading", text: words["post.repliesTitle"] }), el("p", { class: "empty", text: words["post.noReplies"] })];
  return [
    glance(state),
    slow && el("p", { class: "muted small", text: slow }),
    locked && el("p", { class: "bold", text: words["threadLock.note"] }),
    el("h2", { class: "heading", text: words["post.repliesTitle"] }),
    wide && el("p", { class: "muted small", text: words["post.keysHint"] }),
    ways(state),
    filter && filterBox(state),
    news && el("div", { class: "views" }, el("button", { class: "button secondary", text: news, on: { click: () => act.jumpToNew() } })),
    all.map((one, index) => answer(one, index, state)),
    hasOlder && el("button", { class: "button secondary older", text: words[loadingOlder ? "common.loading" : "post.loadOlderReplies"], disabled: loadingOlder, on: { click: () => act.loadOlder() } }),
  ];
}

const suggested = ({ words, thread }) => el("section", { class: "suggested" },
  el("h2", { class: "panel-title", text: words["suggestedTopics.title"] }),
  thread.suggested.map(({ href, text, by }) => el("button", { class: "suggested-post", on: { click: () => act.openLink(href) } }, el("span", { class: "text-link", text }), by && el("span", { class: "muted small", text: by }))));

/** On a phone the bar at the top says this. */
function pageTop({ words, room, deep, rightToLeft }) {
  if (room === "phone") return null;
  return el("div", { class: "page-top" },
    (deep || room === "two") && el("button", { class: "button quiet icon-button", "aria-label": words["common.back"], title: words["common.back"], on: { click: () => act.back() } }, icon(rightToLeft ? ICONS.forward : ICONS.back)),
    el("h2", { class: "page-heading grow", text: words["post.conversationTitle"] }),
    room === "three" && el("button", { class: "button quiet icon-button", "aria-label": words["common.close"], title: words["common.close"], on: { click: () => act.closePosts() } }, icon(ICONS.cross)));
}

function page(state) {
  const { words, thread } = state;
  if (thread.status === "loading") return el("p", { class: "empty", text: words["common.loading"] });
  if (thread.status === "gone") {
    return el("div", { class: "column" }, el("span", { class: state.wide ? "code-404" : "code-404 code-404-narrow", "aria-hidden": "true", text: "404" }), el("h2", { class: "page-heading", text: words["app.notFoundHeading"] }),
      el("p", { class: "muted", text: words["app.notFoundBody"] }), el("button", { class: "home-link", text: words["app.notFoundHome"], on: { click: () => act.openLink(HOME) } }));
  }
  if (thread.status === "failed") {
    return el("div", { class: "empty" }, el("p", { class: "center", text: thread.message }), el("button", { class: "button secondary", text: words["common.retry"], on: { click: () => act.reload("post") } }));
  }
  return [
    pageTop(state),
    card(thread.post, { index: 0, toggle: null, fresh: false }, state),
    thread.tags.length > 0 && el("div", { class: "views", "aria-label": words["tags.chipsLabel"] }, thread.tags.map(({ label, href }) => el("button", { class: "post-tag", text: label, on: { click: () => act.openLink(href) } }))),
    conversation(state),
    thread.suggested.length > 0 && suggested(state),
  ];
}

// ---- Looking for something

const marked = (part) => el("span", { class: part.hit ? "hit" : "", text: part.text });
const nothing = (text) => el("p", { class: "empty", text });
const choices = ({ label, all }) => el("nav", { class: "views", "aria-label": label },
  all.map(({ text, href, picked }) => el("button", { class: picked ? "view picked" : "view", text, on: { click: () => act.openLink(href) } })));
const findBox = ({ words, wanted, wide }) => el("div", { class: "search" },
  el("input", { class: "box grow", name: "search", type: "search", "aria-label": words["shell.searchLabel"], placeholder: words["shell.searchPlaceholder"], maxlength: 100, value: wanted, on: { input: () => act.typed("search"), enter: () => act.search() } }),
  !wide && el("button", { class: "button secondary icon-button box-button", "aria-label": words["shell.search"], title: words["shell.search"], on: { click: () => act.search() } }, icon(ICONS.magnifier)));

const foundReply = ({ where, parts, href }, words) => el("article", { class: "panel" },
  el("p", { class: "muted small", text: where }), el("p", { class: "words" }, parts.map(marked)),
  el("button", { class: "button quiet", text: words["feed.openThread"], on: { click: () => act.openLink(href) } }));
const foundPerson = ({ parts, href, bio }) => el("div", { class: "found" },
  el("button", { class: "found-title", on: { click: () => act.openLink(href) } }, el("p", { class: "words" }, parts.map(marked))), bio && el("p", { class: "muted", text: bio }));
const foundPost = ({ parts, href, line: about }) => el("div", { class: "found" },
  el("button", { class: "found-title", on: { click: () => act.openLink(href) } }, el("p", { class: "words" }, parts.map(marked))), el("p", { class: "muted small", text: about }));

const everyWord = ({ words, search }) => [
  !search.asked && el("p", { class: "muted", text: words["search.fullHint"] }),
  search.asked && search.found.length === 0 && nothing(words["search.fullEmpty"]),
  search.found.length > 0 && el("section", { class: "panel" }, search.found.map(foundPost)),
  search.hasMore && el("button", { class: "button secondary older", text: words[search.loadingMore ? "common.loading" : "longPost.showMore"], disabled: search.loadingMore, on: { click: () => act.loadMore() } }),
];
const quickly = (state) => {
  const { words, search, foundPosts } = state;
  return [
    search.replies && el("h2", { class: "heading", text: words["feed.repliesTitle"] }),
    search.replies && (search.replies.length ? search.replies.map((one) => foundReply(one, words)) : nothing(words["feed.noReplyMatches"])),
    el("section", { class: "panel" }, el("h2", { class: "panel-title", text: words["feed.peopleTitle"] }),
      search.people.length ? search.people.map(foundPerson) : el("p", { class: "muted", text: words["feed.noUserMatches"] })),
    el("h2", { class: "heading", text: words["feed.postsTitle"] }),
    foundPosts.length ? foundPosts.map((post, index) => inList(post, index, state)) : nothing(words["render.noPosts"]),
  ];
};

function results(state) {
  const { words, search } = state;
  return [
    state.wide && el("div", { class: "page-top" }, el("h2", { class: "heading grow", text: words[search.full ? "modules.label.search" : "feed.searchResults"] }),
      el("button", { class: "button quiet icon-button", "aria-label": words["common.close"], title: words["common.close"], on: { click: () => act.closeSearch() } }, icon(ICONS.cross))),
    search.asked && el("p", { class: "muted", text: search.title }),
    search.asked && search.choices.map(choices),
    search.asked && search.full && el("button", { class: "found-title", on: { click: () => act.openLink(search.classic) } }, el("span", { class: "text-link", text: words["search.fullClassic"] })),
    search.status === "loading" && nothing(words["common.loading"]),
    search.status === "failed" && el("div", { class: "empty" }, el("p", { class: "center", text: search.message }), el("button", { class: "button secondary", text: words["common.retry"], on: { click: () => act.reload("list") } })),
    search.status === "ready" && (search.full ? everyWord(state) : search.asked && quickly(state)),
  ];
}

// ---- Below and beside

function online({ words, online: here }) {
  return el("section", { class: "online" },
    el("div", { class: "online-title" }, el("h2", { class: "bold", text: words["online.heading"] }), el("span", { class: "online-count", text: here.count })),
    el("p", { class: "online-note", text: words["online.note"] }),
    here.groups.map(({ heading, names }) => el("div", { class: "online-group" }, el("p", { class: "muted small", text: heading }),
      el("div", { class: "online-names" }, names.map((name) => el("button", { class: "online-name", text: name, on: { click: () => act.openLink(`/users/${name}`) } }))))),
    here.more && el("p", { class: "muted small", text: here.more }));
}

const footer = ({ words }) => el("div", { class: "footer" },
  el("p", { class: "center", text: words["shell.footer"] }),
  el("div", { class: "footer-links" }, FOOTER.map(({ word, href }) => el("button", { class: "footer-link", text: words[word], on: { click: () => act.openLink(href) } }))));

const boardOf = ({ boards, board }) => boards.find(({ id }) => id === board);
const trouble = (state) => state.trouble && el("p", { class: "trouble", text: state.trouble });

/** One thing at a time: a post, a search, or a list with its cards. */
function content(state) {
  const { words, board, wide } = state;
  if (state.thread) return el("div", { class: "column" }, trouble(state), page(state), footer(state));
  if (state.search) return el("div", { class: "column" }, trouble(state), !wide && findBox(state), results(state), footer(state));
  const here = boardOf(state);
  return el("div", { class: "column" },
    trouble(state),
    here ? el("p", { class: "muted", text: here.blurb }) : el("div", { class: "opening" }, introduction(state), wide && door(state)),
    el("div", { class: "list-top" }, el("h2", { class: "heading grow", text: here ? here.label : words["feed.recentActivity"] }), board !== "suggestions" && views(state)),
    posts_(state),
    footer(state));
}

// ---- The desktop: the boards, and next to the open post the list it's from

const sideItem = (letter, label, picked, href) => el("button", { class: picked ? "side-item side-picked" : "side-item", on: { click: () => act.openLink(href) } }, el("span", { class: "icon side-icon", text: letter }), el("span", { class: "grow", text: label }));
const sideBoard = ({ id, label, blurb }, index, picked) => el("button", { class: picked ? "side-item side-picked" : "side-item", title: blurb, on: { click: () => act.openBoard(id) } },
  el("div", { class: "side-scrap" }, el("div", { class: `scrap ${SCRAPS[index % SCRAPS.length]}` })), el("span", { class: "grow", text: label }));

const brand = ({ words }) => el("button", { class: "brand", "aria-label": words["shell.brandHome"], on: { click: () => act.openLink(HOME) } },
  el("div", { class: "brand-mark" }, el("span", { class: "brand-letter", text: ICONS.mark })), el("span", { class: "grow", text: words["shell.brand"] }));

function theme({ words, dark }) {
  const name = words[dark ? "theme.switchToLight" : "theme.switchToDark"];
  return el("button", { class: "button secondary icon-button", "aria-label": name, title: name, on: { click: () => act.switchTheme() } }, icon(dark ? ICONS.moon : ICONS.sun));
}

function sidebar(state) {
  const { words, boards, board, search, thread, room } = state;
  const inFront = !search && (room === "three" || !thread);
  return el("div", { class: "side" },
    el("div", { class: "side-top" }, brand(state), findBox(state)),
    el("nav", { class: "side-list", "aria-label": words["nav.browse"] },
      sideItem(ICONS.home, words["feed.recentActivity"], inFront && board === null, HOME),
      sideItem(ICONS.list, words["shell.myPosts"], false, "/mine"),
      sideItem(ICONS.bell, words["shell.alertsShort"], false, "/notifications"),
      el("p", { class: "side-title", text: words["nav.boards"] }),
      boards.map((one, index) => sideBoard(one, index, inFront && board === one.id)),
      el("p", { class: "side-title", text: words["nav.browse"] }),
      PLACES.map(({ icon: letter, word, href }) => sideItem(letter, words[word], false, href)),
      state.online && el("div", { class: "side-online" }, online(state))),
    el("div", { class: "side-foot" },
      el("button", { class: "button primary grow", text: words["common.signIn"], on: { click: () => act.openLink(SIGN_IN) } }),
      theme(state),
      el("button", { class: "button quiet icon-button", "aria-label": words["language.label"], title: words["language.label"], on: { click: () => act.toggleMenu("language") } }, icon(ICONS.languages))));
}

function pile(state) {
  const { words, board, search } = state;
  const here = boardOf(state);
  if (search) return el("div", { class: "pile" }, el("div", { class: "pile-list", "data-place": state.listPlace }, results(state)));
  return el("div", { class: "pile" },
    el("div", { class: "pile-top" },
      el("div", { class: "list-top" }, el("h2", { class: "pile-title grow", text: here ? here.label : words["feed.recentActivity"] }), board !== "suggestions" && views(state)),
      here && el("p", { class: "muted small", text: here.blurb })),
    el("div", { class: "pile-list", "data-place": state.listPlace }, posts_(state)));
}

function desk(state) {
  const { thread, room } = state;
  if (room === "two") return el("div", { class: "desk" }, sidebar(state), el("main", { class: "page", "data-place": thread ? state.pagePlace : state.listPlace }, content(state)));
  return el("div", { class: "desk" }, sidebar(state), pile(state),
    el("main", { class: "page", "data-place": thread ? state.pagePlace : "welcome" }, el("div", { class: "column" }, trouble(state),
      thread ? page(state) : el("div", { class: "opening" }, introduction(state), door(state)), footer(state))));
}

// ---- The phone: a bar at both ends, and sheets from below

function phoneTop(state) {
  const { words, thread, search, rightToLeft } = state;
  if (!thread && !search) {
    return el("header", { class: "phone-top" }, brand(state),
      el("div", { class: "grow" }),
      el("button", { class: "top-button", "aria-label": words["shell.search"], on: { click: () => act.startSearch() } }, el("span", { class: "icon top-icon", text: ICONS.magnifier })));
  }
  return el("header", { class: "phone-top" },
    el("button", { class: "top-button", "aria-label": words["common.back"], on: { click: () => act.back() } }, el("span", { class: "icon top-icon", text: rightToLeft ? ICONS.forward : ICONS.back })),
    el("h2", { class: "phone-title grow", text: words[thread ? "post.conversationTitle" : "shell.search"] }),
    thread && thread.post && el("button", { class: "top-button", "aria-label": words["threadActions.more"], on: { click: () => act.openMenu(thread.post.id) } }, el("span", { class: "icon top-icon", text: ICONS.dots })));
}

const chip = (label, picked, id) => el("button", { class: picked ? "tab picked" : "tab", text: label, on: { click: () => act.openBoard(id) } });
const strip = ({ words, boards, board }) => el("nav", { class: "strip", "data-place": "boards", "aria-label": words["nav.boards"] },
  chip(words["feed.recentActivity"], board === null, null), boards.map(({ id, label }) => chip(label, id === board, id)));

const barItem = (letter, label, picked, href) => el("button", { class: picked ? "bar-item bar-picked" : "bar-item", on: { click: () => act.openLink(href) } },
  el("div", { class: picked ? "bar-mark bar-mark-picked" : "bar-mark" }), el("span", { class: "icon bar-icon", text: letter }), label);
const bar = ({ words, board, thread, search, menu }) => el("nav", { class: "bar", "aria-label": words["shell.mobileNav"] },
  barItem(ICONS.home, words["shell.home"], board === null && !thread && !search, HOME),
  el("button", { class: search ? "bar-item bar-picked" : "bar-item", on: { click: () => act.startSearch() } }, el("div", { class: search ? "bar-mark bar-mark-picked" : "bar-mark" }), el("span", { class: "icon bar-icon", text: ICONS.magnifier }), words["shell.search"]),
  barItem(ICONS.bell, words["shell.alertsShort"], false, "/notifications"),
  barItem(ICONS.person, words["shell.signIn"], false, SIGN_IN),
  el("button", { class: "bar-item", on: { click: () => act.toggleMenu("more") } }, el("div", { class: menu === "more" ? "bar-mark bar-mark-picked" : "bar-mark" }), el("span", { class: "icon bar-icon", text: ICONS.dots }), words["nav.more"]));

const phone = (state) => [
  phoneTop(state),
  !state.thread && !state.search && strip(state),
  el("main", { class: "page page-narrow", "data-place": state.thread ? state.pagePlace : state.listPlace }, content(state)),
  bar(state),
];

// ---- The menus: beside the mouse on a desktop, a sheet on a phone

const menuLink = (letter, label, href) => el("button", { class: "menu-item", on: { click: () => act.openLink(href) } }, icon(letter), label);
const heldItems = ({ words, held, room }) => [
  !held.open && (room === "three" && !held.reply
    ? el("button", { class: "menu-item", on: { click: () => act.pick(held.id) } }, icon(ICONS.open), words["render.openPost"])
    : menuLink(ICONS.open, words["render.openPost"], held.href)),
  el("button", { class: "menu-item", on: { click: () => act.copyLink(held.id) } }, icon(ICONS.link), words[held.reply ? "render.copyReplyLink" : "render.copyLink"]),
  held.profile && menuLink(ICONS.person, `${words["userCard.viewProfile"]} (${held.name})`, held.profile),
];
const languages = ({ languages: all, language }) => all.map(({ code, name }) => el("button", { class: code === language ? "menu-item picked" : "menu-item", text: name, on: { click: () => act.setLanguage(code) } }));
const more = (state) => {
  const { words, dark } = state;
  return [
    menuLink(ICONS.list, words["shell.myPosts"], "/mine"),
    PLACES.map(({ icon: letter, word, href }) => menuLink(letter, words[word], href)),
    el("button", { class: "menu-item", on: { click: () => act.switchTheme() } }, icon(dark ? ICONS.moon : ICONS.sun), words[dark ? "theme.switchToLight" : "theme.switchToDark"]),
    el("button", { class: "menu-item", on: { click: () => act.toggleMenu("language") } }, icon(ICONS.languages), words["language.label"]),
    state.online && online(state),
  ];
};

const sheet = (title, items) => [
  el("div", { class: "dim", on: { click: () => act.close() } }),
  el("section", { class: "sheet", "aria-label": title, "data-enter": "rise" }, tape(), el("p", { class: "sheet-title", text: title }), el("div", { class: "sheet-list" }, items)),
];

function menus(state) {
  const { words, menu, held, wide } = state;
  if (!wide) {
    if (held) return sheet(held.name ?? words["threadActions.more"], heldItems(state));
    if (menu === "more") return sheet(words["nav.more"], more(state));
    return menu === "language" && sheet(words["language.label"], languages(state));
  }
  if (held) return [el("div", { class: "veil", on: { click: () => act.close(), contextmenu: () => act.close() } }), el("div", { class: "menu", "data-at": "mouse" }, heldItems(state))];
  return menu === "language" && [el("div", { class: "veil", on: { click: () => act.close(), contextmenu: () => act.close() } }), el("div", { class: "menu menu-side", "aria-label": words["language.label"] }, languages(state))];
}

// ---- On top of everything

const warning = ({ words, leaving }) => el("div", { class: "cover" }, el("section", { class: "panel warning", "aria-label": words["safety.linkWarningTitle"] },
  el("h2", { class: "panel-title", text: words["safety.linkWarningTitle"] }),
  el("p", { text: words["safety.linkWarningBody"] }),
  el("p", { class: "code bold", text: leaving }),
  el("div", { class: "buttons" },
    el("button", { class: "button primary", text: words["safety.linkWarningBack"], on: { click: () => act.goBack() } }),
    el("button", { class: "button danger", text: words["safety.linkWarningContinue"], on: { click: () => act.goOn() } }))));

const lightbox = ({ words, picture }) => el("div", { class: "cover" },
  el("img", { class: "cover-picture", src: picture, alt: words["shell.lightbox"], "data-fit": "whole" }),
  el("button", { class: "button secondary", text: words["common.close"], on: { click: () => act.goBack() } }));

const SHORTCUTS = ["ux.keysHome", "ux.keysSearch", "ux.keysHelp", "shortcuts.posts", "shortcuts.close"];
// What a desktop has on top of the website's.
const MORE_KEYS = [
  { keys: ["Ctrl / ⌘", "1 – 8"], word: "nav.boards" },
  { keys: ["↑", "↓"], word: "feed.postsTitle" },
  { keys: ["Ctrl / ⌘", "F"], word: "shell.search" },
  { keys: ["F5"], word: "app.reload" },
  { keys: ["Alt", "←"], word: "common.back" },
  { keys: ["Ctrl / ⌘", "W"], word: "common.close" },
];
const shortcuts = ({ words, keysOn }) => el("div", { class: "cover" }, el("section", { class: "panel warning", "aria-label": words["shortcuts.title"] },
  el("h2", { class: "panel-title", text: words["shortcuts.title"] }),
  SHORTCUTS.map((key) => el("p", { text: words[key] })),
  MORE_KEYS.map(({ keys, word }) => el("div", { class: "views" }, keys.map((key) => el("span", { class: "key", text: key })), el("span", { text: words[word] }))),
  el("button", { class: "check", on: { click: () => act.switchKeys() } }, el("div", { class: keysOn ? "check-box check-on" : "check-box" }, keysOn && el("span", { text: "✓" })), words["ux.keysToggle"]),
  el("button", { class: "button secondary", text: words["common.close"], on: { click: () => act.goBack() } })));

export function posts(state) {
  return el("div", { class: "screen", dir: state.rightToLeft ? "rtl" : "ltr" },
    state.announcement && el("p", { class: "announcement", text: state.announcement }),
    state.wide ? desk(state) : phone(state),
    menus(state),
    state.leaving && warning(state),
    state.help && shortcuts(state),
    state.picture && lightbox(state));
}
