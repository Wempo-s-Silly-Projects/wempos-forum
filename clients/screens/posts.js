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

// The front page, the boards and a post on its own page, for every app at once:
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
  lock: "\ue130", languages: "\ue140",
};
const TAG_LOOKS = ["", "tag-red", "tag-yellow"];
const STRIPS = ["strip-green", "strip-orange", "strip-blue"];
// Drawn by the app itself: clients/screens/art/crown.svg.
const CROWN = "art:crown";
const HOME = "/";
const SIGN_IN = "/signin";
const PLACES = [
  { icon: ICONS.lightbulb, word: "nav.suggestions", href: "/suggestions" },
  { icon: ICONS.trophy, word: "nav.leaderboard", href: "/leaderboard" },
  { icon: ICONS.scroll, word: "nav.rules", href: "/rules" },
  { icon: ICONS.tag, word: "nav.tags", href: "/tags" },
];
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
function buttons(post, toggle, { words, menu, copied, thread }) {
  const more = `post-${post.id}`;
  const open = menu === more;
  const starts = thread && thread.post && thread.post.id === post.id;
  return [
    el("div", { class: "buttons" },
      reaction(ICONS.thumbUp, words["render.like"], post.likes, post.likeHeat),
      reaction(ICONS.thumbDown, words["render.dislike"], post.dislikes, null),
      post.views !== null && el("div", { class: "button quiet", "aria-label": `${words["render.views"]} (${post.views})`, title: words["render.views"] },
        countIcon(ICONS.eye), el("span", { class: post.viewHeat ? `heat-${post.viewHeat}` : "", text: post.views })),
      post.replies > 0 && el("button", { class: "button quiet", "aria-label": `${words["render.replies"]} (${post.replies})`, title: words["render.replies"], on: { click: () => act.openLink(post.href) } }, countIcon(ICONS.chat), post.replies),
      // The way to the page you're on is only in the way.
      starts ? el("button", { class: "button secondary", text: words["share.button"], on: { click: () => act.copyLink(post.id) } }) : openButton(post, words),
      toggle && el("button", { class: "button quiet", text: toggle, on: { click: () => act.toggleReplies(post.id) } }),
      el("button", { class: `button quiet ${starts ? "" : "icon-button"} ${open ? "button-open" : ""}`, "aria-label": words["threadActions.more"], title: words["threadActions.more"], on: { click: () => act.toggleMenu(more) } }, starts ? words["threadActions.more"] : icon(ICONS.dots)),
      copied === post.id && el("span", { class: "muted small", text: words["render.linkCopied"] })),
    open && el("div", { class: "menu" },
      el("button", { class: "menu-item", on: { click: () => act.copyLink(post.id) } }, icon(ICONS.link), words[thread && post.inReplyTo ? "render.copyReplyLink" : "render.copyLink"])),
  ];
}

/** about: { index, toggle, fresh }: its place in the list, "show 3 replies", and whether you haven't read it yet. */
function card(post, { index, toggle, fresh }, state) {
  const { words, wide, thread } = state;
  const here = thread && thread.at === post.id;
  return el("article", { id: `post-${post.id}`, class: `card ${wide ? "" : "card-narrow"} ${post.hidden ? "card-hidden" : ""} ${fresh ? "strip-new" : STRIPS[index % 3]} ${here ? "card-here" : ""}` },
    el("div", { class: wide ? "top-line" : "top-line top-line-narrow" }, byline(post, words), marks(post, words),
      fresh && el("span", { class: "new-chip", text: words["catchUp.newChip"] })),
    post.notice && el("p", { class: "notice", text: post.notice }),
    written(post, words),
    post.inReplyTo && el("button", { class: "in-reply-to", on: { click: () => act.openLink(post.inReplyTo.href) } }, el("span", { class: "three-lines", text: post.inReplyTo.text })),
    post.pictures.length > 0 && pictures(post, words),
    post.latestReplies.length > 0 && replies(post, words),
    post.poll && poll(post.poll),
    buttons(post, toggle, state),
    post.history && history(post, words));
}

// ---- Around the posts

const introduction = ({ words, wide, lively }) => el("section", { class: wide ? "intro" : "intro intro-narrow" },
  el("div", { class: "tape" }, el("div", { class: "tape-end" }), el("div", { class: "tape-end" })),
  el("h1", { class: wide ? "intro-title" : "intro-title intro-title-narrow", "data-enter": lively && "type", text: words["feed.introTitle"] }),
  el("p", { class: "intro-text", text: words["intro.welcome"] }),
  el("div", { class: "tags" },
    ["intro.interestOnline", "intro.interestThemes", "intro.interestFlairs", "intro.interestBanners", "intro.interestMore"]
      .map((word, index) => el("span", { class: `tag ${TAG_LOOKS[index] ?? ""}`, text: words[word] }))),
  el("span", { class: "doodle", text: ":3" }));

const door = ({ words, wide }) => el("section", { class: wide ? "panel" : "panel panel-narrow" },
  el("h2", { class: "panel-title", text: words["auth.doorTitle"] }),
  el("p", { class: "muted", text: words["auth.signInBody"] }),
  el("button", { class: "button primary panel-button", text: words["common.signIn"], on: { click: () => act.openLink(SIGN_IN) } }));

const tab = (label, title, picked, id) => el("button", { class: picked ? "tab picked" : "tab", title, text: label, on: { click: () => act.openBoard(id) } });
const tabs = ({ words, boards, board }) => el("nav", { class: "tabs" },
  tab(words["feed.recentActivity"], null, false, null), boards.map(({ id, label, blurb }) => tab(label, blurb, id === board, id)));

const view = (label, picked, id, wide) => el("button", { class: `view ${picked ? "picked" : ""} ${wide ? "" : "view-narrow"}`, text: label, on: { click: () => act.openView(id) } });
const views = ({ words, newest, wide }) => el("nav", { class: "views", "aria-label": words["feed.viewLabel"] },
  view(words["feed.viewActive"], !newest, "latest", wide), view(words["feed.viewNewest"], newest, "new", wide));

function posts_(state) {
  const { words, status, message, posts, board, hasMore, loadingMore, ended } = state;
  if (status === "loading") return el("p", { class: "empty", text: words["common.loading"] });
  if (status === "failed") {
    return el("div", { class: "empty" }, el("p", { class: "center", text: message }),
      el("button", { class: "button secondary", text: words["common.retry"], on: { click: () => act.reload() } }));
  }
  if (!posts.length) return el("p", { class: "empty", text: state.empty });
  const older = words[board === "suggestions" ? "feed.loadOlderSuggestions" : "feed.loadOlderPosts"];
  return [
    posts.map((post, index) => card(post, { index, toggle: null, fresh: false }, state)),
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

function page(state) {
  const { words, thread } = state;
  if (thread.status === "loading") return el("p", { class: "empty", text: words["common.loading"] });
  if (thread.status === "gone") {
    return el("div", { class: "column" }, el("span", { class: state.wide ? "code-404" : "code-404 code-404-narrow", "aria-hidden": "true", text: "404" }), el("h2", { class: "page-heading", text: words["app.notFoundHeading"] }),
      el("p", { class: "muted", text: words["app.notFoundBody"] }), el("button", { class: "home-link", text: words["app.notFoundHome"], on: { click: () => act.openLink(HOME) } }));
  }
  if (thread.status === "failed") {
    return el("div", { class: "empty" }, el("p", { class: "center", text: thread.message }), el("button", { class: "button secondary", text: words["common.retry"], on: { click: () => act.reload() } }));
  }
  return [
    el("h2", { class: "page-heading", text: words["post.conversationTitle"] }),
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
const findBox = ({ words, wanted }) => el("div", { class: "search grow" },
  el("input", { class: "box grow", name: "search", type: "search", "aria-label": words["shell.searchLabel"], placeholder: words["shell.searchPlaceholder"], maxlength: 100, value: wanted, on: { input: () => act.typed("search"), enter: () => act.search() } }),
  el("button", { class: "button secondary icon-button header-icon", "aria-label": words["shell.search"], title: words["shell.search"], on: { click: () => act.search() } }, icon(ICONS.magnifier)));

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
    foundPosts.length ? foundPosts.map((post, index) => card(post, { index, toggle: null, fresh: false }, state)) : nothing(words["render.noPosts"]),
  ];
};

function results(state) {
  const { words, search } = state;
  return [
    el("h2", { class: "heading", text: words[search.full ? "modules.label.search" : "feed.searchResults"] }),
    search.asked && el("p", { class: "muted", text: search.title }),
    search.asked && search.choices.map(choices),
    search.asked && search.full && el("button", { class: "found-title", on: { click: () => act.openLink(search.classic) } }, el("span", { class: "text-link", text: words["search.fullClassic"] })),
    search.status === "loading" && nothing(words["common.loading"]),
    search.status === "failed" && el("div", { class: "empty" }, el("p", { class: "center", text: search.message }), el("button", { class: "button secondary", text: words["common.retry"], on: { click: () => act.reload() } })),
    search.status === "ready" && (search.full ? everyWord(state) : quickly(state)),
  ];
}

// ---- Below and beside

function online({ words, online: here, wide }) {
  return el("section", { class: wide ? "online online-corner" : "online" },
    el("div", { class: "online-title" }, el("h2", { class: "bold", text: words["online.heading"] }), el("span", { class: "online-count", text: here.count })),
    el("p", { class: "online-note", text: words["online.note"] }),
    here.groups.map(({ heading, names }) => el("div", { class: "online-group" }, el("p", { class: "muted small", text: heading }),
      el("div", { class: "online-names" }, names.map((name) => el("button", { class: "online-name", text: name, on: { click: () => act.openLink(`/users/${name}`) } }))))),
    here.more && el("p", { class: "muted small", text: here.more }));
}

const footer = ({ words }) => el("div", { class: "footer" },
  el("p", { class: "center", text: words["shell.footer"] }),
  el("div", { class: "footer-links" }, FOOTER.map(({ word, href }) => el("button", { class: "footer-link", text: words[word], on: { click: () => act.openLink(href) } }))));

function content(state) {
  const { words, board } = state;
  if (state.thread) return el("div", { class: "column" }, state.trouble && el("p", { class: "trouble", text: state.trouble }), page(state), footer(state));
  if (state.search) return el("div", { class: "column" }, state.trouble && el("p", { class: "trouble", text: state.trouble }), results(state), footer(state));
  const here = state.boards.find(({ id }) => id === board);
  return el("div", { class: "column" },
    state.trouble && el("p", { class: "trouble", text: state.trouble }),
    here ? [
      tabs(state), el("h2", { class: "heading", text: here.label }), el("p", { class: "muted", text: here.blurb }), board !== "suggestions" && views(state),
    ] : el("div", { class: "opening" }, introduction(state), door(state),
      el("div", { class: "list-top" }, el("h2", { class: "heading", text: words["feed.recentActivity"] }), views(state))),
    posts_(state),
    !state.wide && state.online && online(state),
    footer(state));
}

// ---- The menus

const entry = (letter, label, href) => el("button", { class: "menu-item", on: { click: () => act.openLink(href) } }, letter && icon(letter), label);
const places = ({ words, boards }) => [
  el("div", { class: "menu-row" }, PLACES.map(({ icon: letter, word, href }) => entry(letter, words[word], href))),
  el("p", { class: "menu-title", text: words["nav.boards"] }),
  el("div", { class: "menu-row" }, boards.map(({ id, label }) => entry(null, label, `/c/${id}`))),
];
const languages = ({ words, languages: all, language }) => [
  el("p", { class: "menu-title", text: words["language.label"] }),
  el("div", { class: "menu-row" }, all.map(({ code, name }) => el("button", { class: code === language ? "menu-item picked" : "menu-item", text: name, on: { click: () => act.setLanguage(code) } }))),
];

function panel(state) {
  const { menu } = state;
  if (menu !== "browse" && menu !== "language" && menu !== "more") return null;
  return el("div", { class: "menu-panel" }, menu !== "language" && places(state), menu !== "browse" && languages(state));
}

const brand = ({ words }) => el("button", { class: "brand", "aria-label": words["shell.brandHome"], on: { click: () => act.openLink(HOME) } },
  el("div", { class: "brand-mark" }, el("span", { class: "brand-letter", text: ICONS.mark })), el("span", { text: words["shell.brand"] }));

function theme({ words, dark }) {
  const name = words[dark ? "theme.switchToLight" : "theme.switchToDark"];
  return el("button", { class: "button secondary icon-button header-icon", "aria-label": name, title: name, on: { click: () => act.switchTheme() } }, icon(dark ? ICONS.moon : ICONS.sun));
}

function header(state) {
  const { words, wide } = state;
  return el("header", { class: "header" },
    el("div", { class: wide ? "header-row" : "header-row header-row-narrow" },
      (state.thread || state.search) && el("button", { class: "button quiet", text: words["common.back"], on: { click: () => act.back() } }),
      brand(state), wide ? findBox(state) : el("div", { class: "grow" }), theme(state),
      wide && [
        el("button", { class: "button secondary", text: words["nav.browse"], on: { click: () => act.toggleMenu("browse") } }),
        el("button", { class: "button secondary", text: words["common.signIn"], on: { click: () => act.openLink(SIGN_IN) } }),
        el("button", { class: "button quiet", title: words["language.label"], on: { click: () => act.toggleMenu("language") } },
          icon(ICONS.languages), state.languages.find(({ code }) => code === state.language).name),
      ]),
    !wide && el("div", { class: "header-search" }, findBox(state)));
}

const barItem = (letter, label, picked, href) => el("button", { class: picked ? "bar-item bar-picked" : "bar-item", on: { click: () => act.openLink(href) } },
  el("div", { class: picked ? "bar-mark bar-mark-picked" : "bar-mark" }), el("span", { class: "icon bar-icon", text: letter }), label);
const bar = ({ words, board, thread, search }) => el("nav", { class: "bar", "aria-label": words["shell.mobileNav"] },
  barItem(ICONS.home, words["shell.home"], board === null && !thread && !search, HOME),
  barItem(ICONS.list, words["shell.myPosts"], false, "/mine"),
  barItem(ICONS.bell, words["shell.alertsShort"], false, "/notifications"),
  barItem(ICONS.logout, words["shell.signIn"], false, SIGN_IN),
  el("button", { class: "bar-item", on: { click: () => act.toggleMenu("more") } }, el("div", { class: "bar-mark" }), el("span", { class: "icon bar-icon", text: ICONS.dots }), words["nav.more"]));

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
const shortcuts = ({ words, keysOn }) => el("div", { class: "cover" }, el("section", { class: "panel warning", "aria-label": words["shortcuts.title"] },
  el("h2", { class: "panel-title", text: words["shortcuts.title"] }),
  SHORTCUTS.map((key) => el("p", { text: words[key] })),
  el("button", { class: "check", on: { click: () => act.switchKeys() } }, el("div", { class: keysOn ? "check-box check-on" : "check-box" }, keysOn && el("span", { text: "✓" })), words["ux.keysToggle"]),
  el("button", { class: "button secondary", text: words["common.close"], on: { click: () => act.goBack() } })));

export function posts(state) {
  return el("div", { class: "screen", dir: state.rightToLeft ? "rtl" : "ltr" },
    header(state),
    state.announcement && el("p", { class: "announcement", text: state.announcement }),
    state.wide && panel(state),
    el("main", { class: state.wide ? "page" : "page page-narrow" }, content(state)),
    state.wide && state.online && online(state),
    !state.wide && panel(state),
    !state.wide && bar(state),
    state.leaving && warning(state),
    state.help && shortcuts(state),
    state.picture && lightbox(state));
}
