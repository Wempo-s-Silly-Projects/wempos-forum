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
// Wempiler writes them in Rust for the desktop and in Kotlin and Swift for
// phones. They look like public/styles.css and say what public/js/read says.
//
// state: what App::view in clients/core/src/app.rs makes. Every text in it is
// in the reader's language already, and `words` has the rest by their key.
import { act, el } from "wempiler";

// Letters of the font "Wempos Forum Icons" (clients/fonts/icons.json).
const ICONS = {
  home: "\ue100", list: "\ue101", bell: "\ue102", logout: "\ue103", dots: "\ue137", sun: "\ue106", moon: "\ue107",
  magnifier: "\ue108", mark: "\ue150", lightbulb: "\ue109", trophy: "\ue10a", scroll: "\ue10b", tag: "\ue10c",
  thumbUp: "\ue110", thumbDown: "\ue111", eye: "\ue112", chat: "\ue113", open: "\ue114", link: "\ue115", pin: "\ue138", image: "\ue11d",
  lock: "\ue130", languages: "\ue140", poll: "\ue117", person: "\ue105", back: "\ue151", forward: "\ue152", cross: "\ue153",
  flag: "\ue11a", reply: "\ue133", quote: "\ue132", shield: "\ue120",
  share: "\ue160", signIn: "\ue161", refresh: "\ue162", up: "\ue163", down: "\ue164", history: "\ue165", arrowUp: "\ue166",
  arrowDown: "\ue167", compass: "\ue168", personRound: "\ue169", award: "\ue16a", check: "\ue16b", activity: "\ue16c", clock: "\ue16d",
  calendar: "\ue16e", sort: "\ue16f", chats: "\ue170", people: "\ue171", newspaper: "\ue172", hourglass: "\ue173", warning: "\ue174",
  inbox: "\ue176", loader: "\ue177", puzzle: "\ue178", palette: "\ue179", question: "\ue17a", megaphone: "\ue17b",
  hash: "\ue17c", code: "\ue17d", page: "\ue17e", scale: "\ue17f", globe: "\ue180", sparkles: "\ue181", keyboard: "\ue182", funnel: "\ue183",
  pen: "\ue11b", key: "\ue19d", newPerson: "\ue1a9", undo: "\ue1a5", trash: "\ue11c", bookmark: "\ue118", bookmarks: "\ue119", quietBell: "\ue134",
  mute: "\ue1aa", readAll: "\ue19f", ban: "\ue1b6", unpin: "\ue136", followed: "\ue1a6", chart: "\ue195",
  bold: "\ue1ab", italic: "\ue1ac", strike: "\ue1ad", textQuote: "\ue1ae", title: "\ue1af", codeBlock: "\ue1b0", eyeOff: "\ue190",
  paperclip: "\ue1b1", images: "\ue1b2", upload: "\ue1b3", quoting: "\ue135",
  copy: "\ue11e", smile: "\ue1b4", marker: "\ue1b5", clipboard: "\ue197", capitals: "\ue1a4", unlock: "\ue131",
  folder: "\ue19a", plus: "\ue1a1", rising: "\ue1c0", answer: "\ue196", box: "\ue1c1", boxDone: "\ue1c2", tree: "\ue19e", rss: "\ue1c3",
  sliders: "\ue11f", gavel: "\ue19c", unfollow: "\ue1a8", terminal: "\ue182", smartphone: "\ue1c4", database: "\ue1c5", save: "\ue1c6", fingerprint: "\ue1c7", send: "\ue1c8", download: "\ue1c9",
  play: "\ue1ca", film: "\ue1cb", music: "\ue1cc",
};
const TAG_ICONS = [ICONS.globe, ICONS.palette, ICONS.tag, ICONS.image, ICONS.sparkles];
const TAG_LOOKS = ["", "tag-red", "tag-yellow"];
const STRIPS = ["strip-green", "strip-orange", "strip-blue"];
// Drawn by the app itself: clients/screens/art/crown.svg.
const CROWN = "art:crown";
const HOME = "/";
const SIGN_IN = "/signin";
const BELL = "/notifications";
const SAVED = "/bookmarks";
const PLACES = [
  { icon: ICONS.rising, word: "app.pageTop", href: "/top", needs: "top", kind: "top" },
  { icon: ICONS.trophy, word: "nav.leaderboard", href: "/leaderboard", needs: "leaderboard", kind: "leaders" },
  { icon: ICONS.people, word: "app.pageUsers", href: "/users", needs: "members", kind: "members" },
  { icon: ICONS.scroll, word: "nav.rules", href: "/rules", needs: "rules", kind: "rules" },
  { icon: ICONS.tag, word: "nav.tags", href: "/tags", needs: "tags", kind: "tags" },
  { icon: ICONS.funnel, word: "app.pageFilter", href: "/filter", needs: "filter", kind: "filter" },
];
// Every board has an icon on a scrap of paper of its own color.
const BOARD_ICONS = { general: ICONS.chat, "game-dev": ICONS.puzzle, showcase: ICONS.palette, help: ICONS.question, suggestions: ICONS.lightbulb, updates: ICONS.megaphone, polls: ICONS.poll };
const boardIcon = (id) => BOARD_ICONS[id] ?? ICONS.hash;
const SCRAPS = ["scrap-green", "scrap-orange", "scrap-blue", "scrap-yellow", "scrap-red"];
const FOOTER_ICONS = { source: ICONS.code, terms: ICONS.page, privacy: ICONS.shield, faq: ICONS.question, copyright: ICONS.scale, takeDown: ICONS.flag };
const FOOTER_WORDS = { source: "shell.sourceCode", terms: "shell.terms", privacy: "shell.privacy", faq: "shell.faq", copyright: "shell.copyright", takeDown: "shell.takeItDown" };

const icon = (letter) => el("span", { class: "icon", text: letter });
/** The pages this forum has: an older one may lack some. */
const places = ({ can }) => PLACES.filter(({ needs }) => can[needs]);
const LIST_ICONS = { tags: ICONS.tag, tag: ICONS.tag, leaders: ICONS.trophy, top: ICONS.rising, filter: ICONS.funnel, members: ICONS.people, rules: ICONS.scroll, about: ICONS.question, legal: ICONS.scale, published: ICONS.newspaper };
const countIcon = (letter) => el("span", { class: "icon in-button", text: letter });
/** A title over a part of the page. */
const heading = (letter, text, look) => el("div", { class: "heading-row" }, el("span", { class: "icon heading-icon", text: letter }), el("h2", { class: look, text }));
const inRow = (title) => el("div", { class: "grow" }, title);
/** Something to know about this page: a tip, a rule, or what went wrong. */
const note = (letter, text, look) => el("div", { class: `note ${look}` }, icon(letter), el("p", { class: "grow", text }));
/** What a list says when it has nothing to show. */
const nothing = (letter, text) => el("div", { class: "empty" }, el("span", { class: "icon empty-icon", text: letter }), el("p", { class: "center", text }));

// ---- What somebody wrote

function piece(post, part) {
  if (part.href) return el("span", { class: part.type === "link" ? "text-link" : "text-mention", text: part.text, on: { click: () => act.openLink(part.href) } });
  if (part.type === "spoiler" && !part.open) return el("span", { class: "spoiler", text: part.text, on: { click: () => act.showSpoiler(post.id, part.spoiler) } });
  if (part.type === "note") return el("span", { class: "text-note", text: ` ${part.text} `, title: part.title, on: { click: () => act.pressIn(post.id, part.name) } });
  if (part.type === "check") {
    const mark = part.done ? ICONS.boxDone : ICONS.box;
    if (!post.ticks || part.fixed) return el("span", { class: "tick-fixed", text: mark, title: part.title });
    return el("span", { class: "tick", text: mark, title: part.title, on: { click: () => act.tickBox(post.id, part.box, !part.done) } });
  }
  return el("span", { class: `text-${part.type}`, text: part.text, title: part.title });
}

const drawnMath = ({ text, picture, width, height }) => el("img", { style: { width, height }, src: picture, alt: text, "data-fit": "whole" });

/** Words that stay together, with math between them. */
const word = (post, parts, look) => el("div", { class: "math-word" },
  parts.map((part) => (part.picture ? drawnMath(part) : el("p", { class: `words ${look}` }, piece(post, part)))));

/** A line with math in it: the words wrap around the pictures, one by one. */
const mathRow = (post, { own, words }, look) => el("div", { class: own ? "math-own" : "math-row" }, words.map((parts) => word(post, parts, look)));

function line(post, parts, look, rows) {
  if (rows) return el("div", { class: "math-lines" }, rows.map((row) => mathRow(post, row, look)));
  return el("p", { class: `words ${look}` }, parts.map((part) => piece(post, part)));
}

/** What's behind a link on a line of its own: the forum looks, once you ask for it. */
function behind(preview, words) {
  const { href, status, found } = preview;
  if (status === "failed") return el("p", { class: "muted small", text: words["safety.previewUnavailable"] });
  if (status !== "ready") {
    return el("div", { class: "buttons" }, el("button", { class: "button quiet small-button", disabled: status === "asked", on: { click: () => act.showPreview(href) } },
      countIcon(status === "asked" ? ICONS.loader : ICONS.eye), words[status === "asked" ? "common.loading" : "safety.previewShow"]));
  }
  return el("button", { class: "behind", "aria-label": words["safety.previewLabel"], on: { click: () => act.openLink(href) } },
    el("div", { class: "box-title" }, countIcon(ICONS.link), found.site), found.title && el("span", { class: "found-title", text: found.title }), found.about && el("p", { class: "small", text: found.about }));
}

/** What a link on its own line plays. It opens in the browser, or in the app the device has for it. */
function player({ plays, href, text }, words) {
  return el("div", { class: "player" },
    el("div", { class: "box-title" }, countIcon(plays === "audio" ? ICONS.music : plays === "model" ? ICONS.puzzle : ICONS.film), el("p", { class: "words grow", text })),
    el("div", { class: "buttons" }, el("button", { class: "button quiet small-button", on: { click: () => act.openLink(href) } },
      countIcon(plays === "youtube" ? ICONS.open : ICONS.play), words[plays === "youtube" ? "embed.youtubeOpen" : plays === "model" ? "embed.modelLoad" : "embed.player.play"])));
}

// ---- Code: public/js/text/code.js

const coloured = ({ look, text }) => el("span", { class: `code-${look || "plain"}`, text });

const codeLine = ({ number, parts }) => el("div", { class: "code-line" },
  number && el("span", { class: number === "$" || number === " " ? "line-prompt" : "line-number", text: number }),
  el("p", { class: "words code grow" }, parts.length ? parts.map((part) => coloured(part)) : " "));

function treeRow(post, { key, look, text, space, name, open }) {
  const said = [key && el("span", { class: "code-keyword", text: `${key}: ` }), el("span", { class: `code-${look}`, text })];
  return el("div", { class: "code-line" },
    el("div", { style: { width: space } }),
    name ? el("button", { class: "tree-row", on: { click: () => act.pressIn(post.id, name) } }, countIcon(open ? ICONS.up : ICONS.down), el("p", { class: "code" }, said))
      : el("p", { class: "words code tree-leaf grow" }, said));
}

function codeBlock(post, { info, text, lines, tree, copied }, words) {
  const showsTree = tree && tree.open;
  return el("div", { class: "code-block" },
    el("div", { class: "code-top" },
      el("span", { class: "code-name grow", text: info }),
      tree && el("button", { class: `button quiet small-button ${showsTree ? "chosen" : ""}`, "aria-pressed": showsTree ? "true" : "false", on: { click: () => act.pressIn(post.id, tree.name) } }, countIcon(ICONS.tree), words["render.jsonTree"]),
      el("button", { class: "button quiet small-button", on: { click: () => act.copyCode(text) } }, countIcon(copied ? ICONS.check : ICONS.copy), words[copied ? "render.codeCopied" : "render.copyCode"])),
    showsTree ? tree.rows.map((row) => treeRow(post, row))
      : lines ? lines.map((one) => codeLine(one)) : el("p", { class: "words code" }, text));
}

function details(post, { name, text, open, blocks }, words) {
  return el("div", { class: "details" },
    el("button", { class: "details-head", "aria-expanded": open ? "true" : "false", on: { click: () => act.pressIn(post.id, name) } }, countIcon(open ? ICONS.up : ICONS.down), el("span", { class: "grow", text })),
    open && el("div", { class: "details-inside" }, blocks.map((one) => block(post, one, words))));
}

function block(post, one, words) {
  const { kind, level, lines } = one;
  const rows = one.rows || [];
  if (kind === "code") return codeBlock(post, one, words);
  if (kind === "details") return details(post, one, words);
  if (kind === "player") return player(one, words);
  if (kind === "heading") {
    const look = `heading-${level > 2 ? 3 : level}`;
    if (rows.length) return line(post, lines[0], look, rows[0]);
    return el("h3", { class: `words ${look}` }, lines[0].map((part) => piece(post, part)));
  }
  if (kind === "list") {
    return el("div", { class: "list" }, lines.map((parts, index) => el("div", { class: "list-item" }, el("span", { text: "•" }), line(post, parts, "grow", rows[index]))));
  }
  if (kind === "notes") {
    return el("div", { class: "notes", "aria-label": one.label }, lines.map((parts, index) => el("div", { class: "list-item" }, el("span", { class: "small", text: `${index + 1}.` }), line(post, parts, "small grow", null))));
  }
  if (kind === "quote") {
    return el("div", { class: "quote" }, el("div", { class: "quote-strip" }), el("div", { class: "quote-text" }, lines.map((parts, index) => line(post, parts, "", rows[index]))));
  }
  return line(post, lines[0], "body", rows[0]);
}

/** The line under a text that's in another language. */
const translation = (post, { said, on, original }, words) => el("div", { class: "translation" },
  countIcon(ICONS.languages), el("p", { class: "small", text: said }),
  on && el("button", { class: "button quiet small-button", "aria-pressed": original, on: { click: () => act.switchOriginal(post.id) } }, countIcon(original ? ICONS.languages : ICONS.eye), words[original ? "render.showTranslation" : "render.showOriginal"]),
  el("button", { class: "button quiet small-button", on: { click: () => act.turnTranslation(!on) } }, countIcon(on ? ICONS.cross : ICONS.languages), words[on ? "autoTranslate.turnOff" : "autoTranslate.turnOn"]));

function written(post, words) {
  const blocks = post.blocks.map((one) => [block(post, one, words), one.preview && behind(one.preview, words)]);
  const line = post.translation && translation(post, post.translation, words);
  if (!post.long) return el("div", { class: "written" }, blocks, line);
  return el("div", { class: "written" },
    el("div", { class: post.unfolded ? "written" : "written folded" }, blocks),
    el("button", { class: "button quiet small-button", on: { click: () => act.toggleFold(post.id) } }, countIcon(post.unfolded ? ICONS.up : ICONS.down), words[post.unfolded ? "longPost.showLess" : "longPost.showMore"]), line);
}

// ---- Who wrote it

function avatar({ picture, drawing, about }, look) {
  if (picture) return el("img", { class: `avatar ${look}`, src: picture, alt: about });
  return el("div", { class: `avatar avatar-drawn ${look === "avatar-big" ? "avatar-big avatar-drawn-big" : look}`, "aria-label": about },
    drawing.rows.map((row) => el("div", { class: "avatar-row" }, row.map((filled) => el("div", { class: look === "avatar-big" ? "avatar-square avatar-square-big" : "avatar-square", style: filled ? { background: drawing.color } : null })))));
}

const chipsOf = (all) => all.map(({ kind, text, title }) => el("span", { class: `chip chip-${kind}`, title, text: kind === "flair" || kind === "badge" ? text : text.toUpperCase() }));

function byline(post, words) {
  const { author, rank } = post;
  const place = rank && el("span", { class: "rank", text: `#${rank}` });
  if (!author) return el("div", { class: "author" }, place, el("span", { class: "name", text: words["render.removedAccount"] }));
  return el("div", { class: "author" }, place,
    el("div", {}, avatar(author, ""), author.crowned && el("img", { class: "crown", src: CROWN, alt: "" })),
    el("button", { class: "name name-link", text: author.name, on: { click: () => act.openMember(author.name) } }),
    chipsOf(author.chips));
}

function marks(post, words, fresh) {
  return el("div", { class: "marks" },
    el("span", { class: "time", title: post.full, text: post.ago }),
    post.edited && el("button", { class: "time time-link", text: `${words["render.edited"]} ${words["render.history"]}`, on: { click: () => act.toggleHistory(post.id) } }),
    post.pinned && el("span", { class: "icon pinned", text: ICONS.pin, "aria-label": words["render.pinned"], title: words["render.pinned"] }),
    post.featured && (post.featured.href
      ? el("button", { class: "chip featured", text: post.featured.host, on: { click: () => act.openLink(post.featured.href) } })
      : el("span", { class: "chip featured", title: words["render.newMemberTitle"], text: post.featured.host })),
    post.locked && el("span", { class: "icon muted", text: ICONS.lock, "aria-label": words["threadLock.note"], title: words["threadLock.note"] }),
    post.decided && el("span", { class: `chip decided-${post.decided}`, text: words[post.decided === "resolved" ? "render.resolved" : "render.declined"] }),
    post.solved && el("span", { class: "chip decided-resolved", text: words["solved.badge"] }),
    post.more && post.more.answer && el("span", { class: "chip answer-chip", text: words["solved.answer"] }),
    post.more && post.more.wiki && el("span", { class: "chip", text: words["wiki.badge"] }),
    fresh && el("span", { class: "new-chip", text: words["catchUp.newChip"] }));
}

// ---- Under the text

function pictures(post, words) {
  const all = post.pictures;
  return el("div", { class: "pictures" }, all.map(({ src, awaiting }, index) => [
    el("button", {
      class: "picture-button", on: { click: () => act.openPicture(src) },
      "aria-label": all.length > 1 ? words["render.viewFullImageOf"].split("{index}").join(index + 1).split("{total}").join(all.length) : words["render.viewFullImage"],
    }, el("img", { class: "picture", src, alt: "", "data-gif": words["chat.gifAlt"] })),
    awaiting && note(ICONS.image, words["render.imageAwaitingReview"], ""),
  ]));
}

const reply = (post, { name, picture, text, ago, full }) => el("button", { class: "reply", on: { click: () => act.openLink(post.href) } },
  picture && el("img", { class: "avatar avatar-small", src: picture, alt: "" }),
  el("span", { class: "reply-name", text: name }),
  el("span", { class: "reply-text", text }),
  el("span", { class: "reply-time", title: full, text: ago }));

const replies = (post, words) => el("div", { class: "replies" },
  el("div", { class: "box-title" }, countIcon(ICONS.chats), words["render.repliesCaption"]), post.latestReplies.map((one) => reply(post, one)));

/** A member taps an answer to vote for it; for everybody else it only says how it's going. */
function pollRow(post, { id, label, count, share, mine, vote }, { words, me }) {
  const inside = [
    me && el("div", { class: mine ? "poll-mark poll-mine" : "poll-mark" }, mine && el("span", { class: "icon slip-icon", text: ICONS.check })),
    el("span", { class: "poll-label", text: label }),
    el("div", { class: "poll-bar" }, el("div", { class: "poll-fill", style: { width: share } })),
    mine && el("span", { class: "chip", text: words["polls.yourVote"] }),
    el("span", { class: "muted", text: count }),
    el("span", { class: "poll-share", text: share }),
  ];
  if (!me || !post.poll.open) return el("div", { class: "poll-row" }, inside);
  return el("button", { class: "poll-row poll-choice", "aria-label": vote, "aria-pressed": mine, on: { click: () => act.vote(post.id, id) } }, inside);
}

function poll(post, state) {
  const { words, can } = state;
  const { question, options, total, note: when, voted, open, runs } = post.poll;
  return el("div", { class: "poll" },
    el("div", { class: "poll-question" }, icon(ICONS.poll), el("p", { class: "grow", text: question })),
    options.map((option) => pollRow(post, option, state)),
    el("div", { class: "poll-foot" }, el("span", { class: "said" }, countIcon(ICONS.people), total), when && el("span", { class: "said" }, countIcon(ICONS.clock), when)),
    voted && el("p", { class: "muted small", text: words["polls.changeHint"] }),
    voted && can.unvote && el("div", { class: "buttons" }, el("button", { class: "button quiet small-button", on: { click: () => act.vote(post.id, null) } }, countIcon(ICONS.undo), words["polls.unvote"])),
    runs && el("div", { class: "buttons" },
      el("button", { class: "button quiet small-button", on: { click: () => act.runPoll(post.id, open) } }, countIcon(open ? ICONS.lock : ICONS.unlock), words[open ? "polls.close" : "polls.reopen"]),
      open && el("button", { class: "button quiet small-button", on: { click: () => act.openPollTime(post.id) } }, countIcon(ICONS.clock), words["polls.deadlineLabel"])));
}

function history(post, words) {
  return el("div", { class: "history" },
    el("div", { class: "box-title" }, countIcon(ICONS.history), words["render.earlierVersions"]),
    post.history.length === 0 && el("p", { class: "muted", text: words["render.noEarlierVersions"] }),
    post.history.map(({ ago, full, text }) => el("div", { class: "history-version" }, el("span", { class: "time", title: full, text: ago }), el("p", { class: "words" }, text))));
}

// ---- The buttons

const openButton = (post, words) => el("button", { class: "button quiet", title: words["render.openPost"], on: { click: () => act.openLink(post.href) } }, countIcon(ICONS.open), words["feed.openThread"]);

// The forum leaves a count out where it may not be shown: the button stays, the number goes.
function reaction(post, value, label, count, heat, face) {
  const name = count === null ? label : `${label} (${count})`;
  const chosen = post.opinion === value;
  return el("button", { class: chosen ? "button quiet count-button chosen" : "button quiet count-button", "aria-pressed": chosen, "aria-label": name, title: name, on: { click: () => act.react(post.id, value) } },
    face ? el("span", { class: "emoji-face", text: face }) : countIcon(value === "like" ? ICONS.thumbUp : ICONS.thumbDown), count !== null && el("span", { class: heat ? `heat-${heat}` : "", text: count }));
}

/** Which of two answers is the better one: an arrow up, the score, an arrow down. */
const voteButton = (post, up, chosen, { words }) => el("button", { class: chosen ? "button quiet icon-button chosen" : "button quiet icon-button", disabled: post.more.votes.busy, "aria-pressed": chosen, "aria-label": words[up ? "postVotes.up" : "postVotes.down"], title: words[up ? "postVotes.up" : "postVotes.down"], on: { click: () => act.voteOn(post.id, up) } }, icon(up ? ICONS.arrowUp : ICONS.arrowDown));
const votes = (post, state) => el("div", { class: "votes" },
  post.more.votes.can && voteButton(post, true, post.more.votes.up, state),
  post.more.votes.score !== null && el("span", { class: "vote-score", "aria-label": post.more.votes.label, title: post.more.votes.label, text: post.more.votes.score }),
  post.more.votes.can && voteButton(post, false, post.more.votes.down, state));

/** A member has one emoji on a post, besides the like. */
const emoji = (post, { emoji: face, count, mine, frozen, label }, me) => (frozen || !me
  ? el("span", { class: frozen ? "emoji-reaction emoji-old" : "emoji-reaction", "aria-label": label, title: label, text: count === null ? face : `${face} ${count}` })
  : el("button", { class: mine ? "emoji-reaction emoji-choice emoji-mine" : "emoji-reaction emoji-choice", "aria-pressed": mine, "aria-label": label, title: label, on: { click: () => act.reactWith(post.id, face) }, text: count === null ? face : `${face} ${count}` }));

/** What the post asks everybody to agree to. */
const policy = (post, { version, count, accepted, accepts, manages, names, busy }, words) => el("div", { class: "poll" },
  el("div", { class: "poll-question" }, icon(ICONS.scroll), el("p", { class: "grow", text: words["policy.title"] })),
  el("p", { class: "muted small", text: `${version} · ${count}` }),
  accepted ? el("p", { class: "agreed", text: words["policy.accepted"] })
    : accepts ? el("div", { class: "buttons" }, el("button", { class: "button primary", disabled: busy, on: { click: () => act.changePolicy("accept", post.id) } }, countIcon(ICONS.check), words["policy.accept"]))
      : el("p", { class: "muted", text: words["policy.signIn"] }),
  manages && el("div", { class: "buttons" },
    el("button", { class: "button quiet small-button", disabled: busy, on: { click: () => act.changePolicy("bump", post.id) } }, countIcon(ICONS.megaphone), words["policy.bump"]),
    el("button", { class: "button quiet small-button", disabled: busy, on: { click: () => act.changePolicy("stop", post.id) } }, countIcon(ICONS.cross), words["policy.stop"])),
  names && el("p", { class: "small", text: `${words["policy.members"]}: ${names.length ? names.join(", ") : words["policy.noMembers"]}` }));

/** What the owner switched on for the page of a post. */
const besides = (post, { words, me }) => [
  post.more.reactions.length > 0 && el("div", { class: "emoji-reactions", "aria-label": words["emojiReactions.label"] }, post.more.reactions.map((one) => emoji(post, one, me))),
  post.more.reminder && el("div", { class: "said" }, countIcon(ICONS.clock), el("p", { class: "grow", text: post.more.reminder })),
  post.more.slug && el("div", { class: "buttons" }, el("button", { class: "button quiet small-button", on: { click: () => act.openLink(post.more.slug) } }, countIcon(ICONS.page), words["publishedPage.link"])),
  post.more.policy && policy(post, post.more.policy, words),
];

/** toggle: "show 3 replies" on a reply that has some, and `opened` when they are shown. answers: you can reply to it. */
function buttons(post, { toggle, opened, answers }, state) {
  const { words, room, copied, thread } = state;
  const starts = thread && thread.post && thread.post.id === post.id;
  // On a phone the whole card opens the post, and the way to the page you're on is only in the way.
  const opens = !starts && (room !== "phone" || thread);
  return el("div", { class: "buttons" },
    post.more && post.more.votes && votes(post, state),
    reaction(post, "like", words["render.like"], post.likes, post.likeHeat, post.more ? post.more.face : null),
    reaction(post, "dislike", words["render.dislike"], post.dislikes, null, null),
    post.views !== null && el("div", { class: "button quiet count-button", "aria-label": `${words["render.views"]} (${post.views})`, title: words["render.views"] },
      countIcon(ICONS.eye), el("span", { class: post.viewHeat ? `heat-${post.viewHeat}` : "", text: post.views })),
    post.replies > 0 && el("button", { class: "button quiet count-button", "aria-label": `${words["render.replies"]} (${post.replies})`, title: words["render.replies"], on: { click: () => act.openLink(post.href) } }, countIcon(ICONS.chat), post.replies),
    starts && thread.share && el("button", { class: "button secondary", on: { click: () => act.share(post.id) } }, countIcon(ICONS.share), words["share.button"]),
    opens && openButton(post, words),
    answers && el("button", { class: "button quiet", on: { click: () => act.answer(post.id) } }, countIcon(ICONS.reply), words["common.reply"]),
    toggle && el("button", { class: "button quiet", on: { click: () => act.toggleReplies(post.id) } }, countIcon(opened ? ICONS.up : ICONS.down), toggle),
    post.more && post.more.see !== null && el("button", { class: "button secondary", on: { click: () => act.jumpTo(post.more.see) } }, countIcon(ICONS.answer), words["solved.jump"]),
    post.more && post.more.marks && el("button", { class: post.more.answer ? "button secondary" : "button quiet", disabled: post.more.marking, on: { click: () => act.markAnswer(post.id) } }, countIcon(post.more.answer ? ICONS.undo : ICONS.answer), words[post.more.answer ? "solved.unmark" : "solved.mark"]),
    el("button", { class: "button quiet icon-button", "aria-label": words["threadActions.more"], title: words["threadActions.more"], on: { click: () => act.openMenu(post.id) } }, icon(ICONS.dots)),
    copied === post.id && el("span", { class: "said" }, countIcon(ICONS.check), words["render.linkCopied"]));
}

/** about: { index, toggle, opened, answers, fresh }: its place in the list, the buttons for its replies, and whether you haven't read it yet. */
function card(post, about, state) {
  const { index, fresh } = about;
  const { words, wide, thread } = state;
  const here = thread && thread.at === post.id;
  const look = `card ${wide ? "" : "card-narrow"} ${post.hidden ? "card-hidden" : ""} ${fresh ? "strip-new" : STRIPS[index % 3]} ${here ? "card-here" : post.more && post.more.answer ? "card-answer" : ""}`;
  const inside = [
    el("div", { class: wide ? "top-line" : "top-line top-line-narrow" }, byline(post, words), marks(post, words, fresh)),
    post.notice && note(ICONS.hourglass, post.notice, "note-red"),
    written(post, words),
    post.inReplyTo && el("button", { class: "in-reply-to", on: { click: () => act.openLink(post.inReplyTo.href) } }, icon(ICONS.reply), el("span", { class: "two-lines grow", text: post.inReplyTo.text })),
    post.pictures.length > 0 && pictures(post, words),
    post.latestReplies.length > 0 && replies(post, words),
    post.poll && poll(post, state),
    buttons(post, about, state),
    post.more && besides(post, state),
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
      post.solved && el("span", { class: "chip decided-resolved", text: words["solved.badge"] }),
      post.likes !== null && slipCount(ICONS.thumbUp, words["render.like"], post.likes),
      post.replies !== null && slipCount(ICONS.chat, words["render.replies"], post.replies),
      copied === post.id && el("span", { class: "said" }, countIcon(ICONS.check), words["render.linkCopied"])));
}

const inList = (post, index, state) => (state.room === "three" ? slip(post, index, state) : card(post, { index, toggle: null, opened: false, answers: false, fresh: false }, state));

// ---- Around the posts

const tape = () => el("div", { class: "tape" }, el("div", { class: "tape-end" }), el("div", { class: "tape-end" }));

const introduction = ({ words, wide, lively, me }) => el("section", { class: wide ? "intro" : "intro intro-narrow" },
  tape(),
  el("h1", { class: wide ? "intro-title" : "intro-title intro-title-narrow", "data-enter": lively && "type", text: words["feed.introTitle"] }),
  el("p", { class: "intro-text", text: words["intro.welcome"] }),
  wide && el("div", { class: "tags" },
    ["intro.interestOnline", "intro.interestThemes", "intro.interestFlairs", "intro.interestBanners", "intro.interestMore"]
      .map((word, index) => el("span", { class: `tag ${TAG_LOOKS[index] ?? ""}` }, countIcon(TAG_ICONS[index]), words[word]))),
  !wide && !me && el("button", { class: "button primary panel-button", on: { click: () => act.openLink(SIGN_IN) } }, countIcon(ICONS.signIn), words["common.signIn"]),
  el("span", { class: wide ? "doodle doodle-wide" : "doodle doodle-narrow", text: ":3" }));

/** One small card a day in your first week, and the tips. */
const greeting = ({ words, greeting: card, touch }) => card && el("section", { class: "panel panel-wide", "aria-label": card.title },
  heading(ICONS.sparkles, card.title, "panel-title"),
  card.texts.map((text) => el("p", { text })),
  el("div", { class: "filter" }, card.links.map(({ icon: name, href, outside, text }) => (outside
    ? el("button", { class: "menu-item", on: { click: () => act.openOutside(outside) } }, icon(ICONS[name]), el("span", { class: "grow start", text }), icon(ICONS.open))
    : el("button", { class: "menu-item", on: { click: () => act.openLink(href) } }, icon(ICONS[name]), el("span", { class: "grow start", text }))))),
  card.tips.map(({ text, keyboard }) => !(keyboard && touch) && el("div", { class: "search" }, icon(keyboard ? ICONS.keyboard : ICONS.lightbulb), el("p", { class: "grow", text }))),
  card.after && el("p", { class: "muted", text: card.after }),
  card.hint && el("p", { class: "muted small", text: card.hint }),
  el("div", { class: "buttons" },
    card.tour && el("button", { class: "button secondary", on: { click: () => act.startTour() } }, countIcon(ICONS.compass), words["newcomer.tourStart"]),
    el("button", { class: "button quiet", on: { click: () => act.hideCard(card.id) } }, countIcon(ICONS.cross), card.hide)));

/** The owner's hello to guests and new members. */
const hello = ({ words, hello: text }) => text && el("section", { class: "note hello", "aria-label": words["welcome.label"] },
  icon(ICONS.sparkles), el("p", { class: "grow", text }),
  el("button", { class: "button quiet small-button", on: { click: () => act.hideHello() } }, countIcon(ICONS.cross), words["banner.dismiss"]));

const door = ({ words, me }) => !me && el("section", { class: "panel" },
  heading(ICONS.chat, words["auth.doorTitle"], "panel-title"),
  el("p", { class: "muted", text: words["auth.signInBody"] }),
  el("button", { class: "button primary panel-button", on: { click: () => act.openLink(SIGN_IN) } }, countIcon(ICONS.signIn), words["common.signIn"]));

const view = (letter, label, picked, id, wide) => el("button", { class: `view ${picked ? "picked" : ""} ${wide ? "" : "view-narrow"}`, on: { click: () => act.openView(id) } }, countIcon(letter), label);
const views = ({ words, chips, wide, can }) => can.sort && el("nav", { class: "views", "aria-label": words["feed.viewLabel"] },
  chips.map((chip) => view(ICONS[chip.icon], chip.label, chip.picked, chip.id, wide)));

/** Without a line: the posts this member opened before. */
const savedCopies = ({ words, copies }) => copies && el("section", { class: "panel panel-wide" },
  heading(ICONS.newspaper, words["offline.savedListTitle"], "panel-title"),
  el("p", { class: "muted small", text: copies.length ? words["offline.savedListIntro"] : words["offline.savedListEmpty"] }),
  copies.map(({ href, text, ago }) => el("button", { class: "found", on: { click: () => act.openLink(href) } }, icon(ICONS.chat), el("div", { class: "found-text grow" }, el("span", { class: "found-title", text }), el("span", { class: "muted small", text: ago })))));

function posts_(state) {
  const { words, status, message, posts, board, hasMore, loadingMore, ended } = state;
  if (status === "loading") return nothing(ICONS.loader, words["common.loading"]);
  if (status === "failed") {
    return [el("div", { class: "empty" }, el("span", { class: "icon empty-icon", text: ICONS.warning }), el("p", { class: "center", text: message }),
      el("button", { class: "button secondary", on: { click: () => act.reload("list") } }, countIcon(ICONS.refresh), words["common.retry"])), savedCopies(state)];
  }
  // A search in the saved posts only looks through the ones that are here.
  if (!posts.length && !(hasMore && state.savedList)) return nothing(ICONS.inbox, state.empty);
  const older = words[state.saved ? "feed.loadOlderSaved" : board === "suggestions" ? "feed.loadOlderSuggestions" : "feed.loadOlderPosts"];
  return [
    !posts.length && nothing(ICONS.magnifier, state.empty),
    posts.map((post, index) => inList(post, index, state)),
    hasMore && el("button", { class: "button secondary older", disabled: loadingMore, on: { click: () => act.loadMore() } }, countIcon(ICONS.history), loadingMore ? words["common.loading"] : older),
    ended && el("div", { class: "end" }, el("p", { text: words["feed.endOfFeed"] }),
      el("button", { class: "button quiet", on: { click: () => act.toTop() } }, countIcon(ICONS.arrowUp), words["feed.backToTop"])),
  ];
}

// ---- A post on its own page

const glance = ({ words, thread }) => el("div", { class: "glance", "aria-label": words["glance.label"] },
  el("span", { class: "said" }, countIcon(ICONS.people), thread.people), thread.top && el("button", { class: "button quiet small-button", on: { click: () => act.jumpTo(thread.top.id) } }, countIcon(ICONS.award), thread.top.label));

/** Ways to get around in a long conversation. */
function ways({ words, thread }) {
  const { enough, byAuthor, listed, jumping, entries } = thread;
  return [
    (enough || byAuthor || listed) && el("nav", { class: "jumps", "aria-label": words["outline.label"] },
      el("button", { class: jumping ? "button quiet small-button button-open" : "button quiet small-button", on: { click: () => act.toggleJumps() } }, countIcon(ICONS.compass), words["outline.toggle"]),
      jumping && el("div", { class: "views" },
        enough && el("button", { class: "button quiet small-button", on: { click: () => act.jumpToLatest() } }, countIcon(ICONS.arrowDown), words["post.latestReply"]),
        byAuthor && el("button", { class: "button quiet small-button", on: { click: () => act.jumpToAuthor() } }, countIcon(ICONS.personRound), words["post.nextAuthorReply"]),
        enough && el("button", { class: "button quiet small-button", on: { click: () => act.jumpTo(thread.post.id) } }, countIcon(ICONS.arrowUp), words["post.firstPost"])),
      entries.length > 0 && el("div", { class: "entries" }, entries.map(({ id, name, ago }) => el("button", { class: thread.at === id ? "entry entry-here" : "entry", on: { click: () => act.jumpTo(id) } }, countIcon(ICONS.chat),
        el("span", { class: "reply-name", text: name }), el("span", { class: "time", text: ago }))))),
  ];
}

const filterBox = ({ words, thread }) => el("div", { class: "filter", "aria-label": words["replyFilter.label"] },
  el("div", { class: "search" },
    el("input", { class: "box grow", name: "filter", type: "search", "aria-label": words["replyFilter.label"], placeholder: words["replyFilter.placeholder"], value: thread.filter.text, on: { input: () => act.typed("filter") } }),
    thread.filter.matches && el("button", { class: "button quiet", on: { click: () => act.clearFilter() } }, countIcon(ICONS.cross), words["replyFilter.clear"])),
  thread.filter.matches && el("p", { class: "muted small", text: thread.filter.matches }));

const answer = (one, index, state) => [
  one.firstNew && el("div", { id: "new", class: "news" }, el("div", { class: "news-line" }), el("span", { text: state.words["catchUp.divider"] }), el("div", { class: "news-line" })),
  card(one.card, { index, toggle: one.toggle, opened: one.under !== null, answers: one.answers, fresh: one.new }, state),
  one.under && el("div", { class: "under" }, el("div", { class: "under-line" }), el("div", { class: "under-replies" },
    one.waiting && el("p", { class: "muted", text: state.words["common.loading"] }),
    !one.waiting && one.under.length === 0 && el("p", { class: "muted", text: state.words["render.noReplies"] }),
    one.under.map((reply, place) => card(reply, { index: place, toggle: null, opened: false, answers: false, fresh: false }, state)))),
];

function conversation(state) {
  const { words, thread, wide } = state;
  const { slow, locked, any, filter, replies: all, news, hasOlder, loadingOlder } = thread;
  if (!any) return [locked && note(ICONS.lock, words["threadLock.note"], ""), heading(ICONS.chats, words["post.repliesTitle"], "heading"), nothing(ICONS.chats, words["post.noReplies"])];
  return [
    glance(state),
    slow && note(ICONS.hourglass, slow, ""),
    locked && note(ICONS.lock, words["threadLock.note"], ""),
    heading(ICONS.chats, words["post.repliesTitle"], "heading"),
    wide && !state.touch && note(ICONS.lightbulb, words["post.keysHint"], ""),
    ways(state),
    filter && filterBox(state),
    news && el("div", { class: "views" }, el("button", { class: "button secondary", on: { click: () => act.jumpToNew() } }, countIcon(ICONS.arrowDown), news)),
    thread.byVotes !== null && el("div", { class: "views" }, el("button", { class: "button quiet small-button", "aria-pressed": thread.byVotes, on: { click: () => act.sortByVotes() } }, countIcon(ICONS.sort), words[thread.byVotes ? "postVotes.sortOldest" : "postVotes.sortByVotes"])),
    all.map((one, index) => answer(one, index, state)),
    hasOlder && el("button", { class: "button secondary older", disabled: loadingOlder, on: { click: () => act.loadOlder() } }, countIcon(ICONS.history), words[loadingOlder ? "common.loading" : "post.loadOlderReplies"]),
  ];
}

/** In the website's order (public/js/write/format.js), with what you can type yourself instead. */
const FORMATS = [
  { kind: "bold", icon: ICONS.bold, word: "format.bold", typed: "**…**" },
  { kind: "italic", icon: ICONS.italic, word: "format.italic", typed: "*…*" },
  { kind: "strike", icon: ICONS.strike, word: "format.strike", typed: "~~…~~" },
  { kind: "code", icon: ICONS.code, word: "format.code", typed: "`…`" },
  { kind: "spoiler", icon: ICONS.eyeOff, word: "format.spoiler", typed: "||…||" },
  { kind: "link", icon: ICONS.link, word: "format.link", typed: "[…](https://…)" },
  { kind: "quote", icon: ICONS.textQuote, word: "format.quote", typed: "> …" },
  { kind: "list", icon: ICONS.list, word: "format.list", typed: "- …" },
  { kind: "heading", icon: ICONS.title, word: "format.heading", typed: "# …" },
  { kind: "codeBlock", icon: ICONS.codeBlock, word: "format.codeBlock", typed: "```" },
];
const formatHelp = (words) => el("div", { class: "format-help" },
  FORMATS.map((one) => el("div", { class: "format-line" }, el("span", { class: "format-typed", text: one.typed }), el("span", { class: "small grow", text: words[one.word] }))),
  el("p", { class: "muted small", text: words["format.note"] }));
const toolbar = ({ name, emoji, saved }, { words, touch, formatHelp: helping }) => [
  // One row to push along on a phone, so the text and the names under it stay in sight.
  el("div", { class: touch ? "tools-touch" : "tools", "data-place": touch ? `tools-${name}` : null, role: "toolbar", "aria-label": words["composer.toolbarLabel"] },
    FORMATS.map((one) => el("button", { class: touch ? "button quiet tool tool-touch" : "button quiet tool", "aria-label": words[one.word], title: words[one.word], on: { click: () => act.format(name, one.kind) } }, icon(one.icon))),
    emoji && el("button", { class: touch ? "button quiet tool tool-touch" : "button quiet tool", "aria-label": words["emojiPicker.open"], title: words["emojiPicker.open"], on: { click: () => act.openEmoji(name) } }, icon(ICONS.smile)),
    saved && el("button", { class: touch ? "button quiet tool tool-touch" : "button quiet tool", "aria-label": words["modules.label.cannedReplies"], title: words["cannedReplies.tooltip"], on: { click: () => act.openSaved(name) } }, icon(ICONS.clipboard)),
    el("button", { class: touch ? "button quiet tool-words tool-words-touch" : "button quiet tool-words", "aria-expanded": helping, on: { click: () => act.formatHelp() } }, countIcon(ICONS.question), words["format.summary"])),
  helping && formatHelp(words),
];

/** The members whose name fits what's being typed after an "@". */
const nameList = (name, names, { words, touch }) => el("div", { class: "names", role: "listbox", "aria-label": words["mentions.listLabel"] },
  names.map((one) => el("button", { class: one.here && !touch ? "menu-item picked" : "menu-item", role: "option", "aria-selected": one.here, on: { click: () => act.mention(name, one.name) } }, icon(ICONS.person), one.name)));

const DEADLINES = [
  { seconds: 0, word: "polls.deadlineNone" },
  { seconds: 3600, word: "polls.deadlineHour" },
  { seconds: 86400, word: "polls.deadlineDay" },
  { seconds: 604800, word: "polls.deadlineWeek" },
  { seconds: 2592000, word: "polls.deadlineMonth" },
];
const EMOJI_GROUPS = {
  recent: "emojiPicker.group.recent", results: "emojiPicker.group.results", smileys: "emojiPicker.group.smileys", people: "emojiPicker.group.people", animals: "emojiPicker.group.animals",
  food: "emojiPicker.group.food", travel: "emojiPicker.group.travel", activities: "emojiPicker.group.activities", objects: "emojiPicker.group.objects", symbols: "emojiPicker.group.symbols", flags: "emojiPicker.group.flags",
};
const POLL_OPTIONS = ["shell.pollOption1", "shell.pollOption2", "shell.pollOption3", "shell.pollOption4"];
/** How a poll is going to look. */
const pollPreview = ({ question, options }) => el("div", { class: "poll" },
  el("div", { class: "poll-question" }, icon(ICONS.poll), el("p", { class: "grow", text: question })),
  options.map((option) => el("div", { class: "poll-row" }, el("div", { class: "poll-mark" }), el("span", { text: option }))));

/** A picture or GIF that goes along, and the button that takes it off again. */
const thumb = (src, label, remove) => el("div", { class: "thumb" },
  el("button", { class: "thumb-button", "aria-label": label, on: { click: () => act.openPicture(src) } }, el("img", { class: "thumb-picture", src, alt: label })), remove);
const thumbs = (name, attached, words) => el("div", { class: "thumbs" },
  attached.pictures.map((one, index) => thumb(one.src, one.name, el("button", { class: "button quiet small-button", title: words["gifs.removeImage"], "aria-label": words["gifs.removeImage"], on: { click: () => act.dropPicture(name, index) } }, countIcon(ICONS.trash), words["common.remove"]))),
  attached.gifs.map((one) => thumb(one.src, words["gifs.selectedImage"], el("button", { class: "button quiet small-button", title: words["gifs.removeImage"], "aria-label": words["gifs.removeImage"], on: { click: () => act.dropGif(name, one.id) } }, countIcon(ICONS.trash), words["common.remove"]))));

/** What goes along with the text, and the buttons to add more of it. */
const extras = (name, attached, words) => [
  (attached.pictures.length > 0 || attached.gifs.length > 0) && thumbs(name, attached, words),
  attached.poll && el("div", { class: "filter" }, pollPreview(attached.poll), el("div", { class: "buttons" },
    el("span", { class: "muted small", text: words["composer.pollAttached"] }),
    el("button", { class: "button quiet small-button", on: { click: () => act.dropPoll() } }, countIcon(ICONS.trash), words["common.remove"]))),
  attached.preparing && el("div", { class: "said" }, countIcon(ICONS.loader), words["common.loading"]),
  attached.trouble && note(ICONS.warning, attached.trouble, "note-red"),
  attached.said && note(ICONS.check, attached.said, ""),
  el("div", { class: "buttons" },
    el("button", { class: "button quiet small-button", disabled: !attached.free, on: { click: () => act.pickPictures(name) } }, countIcon(ICONS.paperclip), words["composer.attachImagesLabel"]),
    attached.gallery && el("button", { class: "button quiet small-button", disabled: !attached.free, on: { click: () => act.openGallery(name) } }, countIcon(ICONS.images), words["composer.gallery"]),
    attached.polls && !attached.poll && el("button", { class: "button quiet small-button", on: { click: () => act.openPoll() } }, countIcon(ICONS.poll), words["composer.pollLabel"])),
  el("p", { class: "muted small", text: attached.note }),
];

/** Something to say about the text, with a button next to it. */
const aside = (letter, text, look, button) => el("div", { class: `note ${look}` }, icon(letter), el("div", { class: "aside grow" }, el("p", { text }), button));
const capsNote = (name, caps, words) => (caps === "loud"
  ? aside(ICONS.capitals, words["capsGuard.notice"], "", el("button", { class: "button quiet small-button", on: { click: () => act.lowerCaps(name) } }, countIcon(ICONS.capitals), words["capsGuard.fix"]))
  : aside(ICONS.check, words["capsGuard.lowered"], "", el("button", { class: "button quiet small-button", on: { click: () => act.undoCaps() } }, countIcon(ICONS.undo), words["capsGuard.undo"])));
const hintNote = ({ post, text, urgent }, words) => aside(urgent ? ICONS.warning : ICONS.lightbulb, text, urgent ? "note-red" : "",
  el("button", { class: "button quiet small-button", on: { click: () => act.dismissHint(post) } }, countIcon(ICONS.check), words["composerMessages.dismiss"]));

/** The text, how long it is, and what went wrong with it. `label` says what belongs in it. */
const writeBox = ({ name, text, count, full, trouble: why, report, plain, attached, names, caps, hint, template, emoji, saved, restored }, label, state) => [
  hint && hintNote(hint, state.words),
  !report && !plain && toolbar({ name, emoji, saved }, state),
  el("textarea", { class: "box write-box", name, "aria-label": label, placeholder: label, "data-paste": report || plain ? "" : "page", value: text, on: { input: () => act.typed(name), enter: () => act.send(name) } }),
  names.length > 0 && nameList(name, names, state),
  restored && el("div", { class: "answering" }, countIcon(ICONS.history), el("span", { class: "muted small grow", text: restored }), el("button", { class: "button quiet small-button", on: { click: () => act.tossDraft(name) } }, countIcon(ICONS.trash), state.words["drafts.discard"])),
  el("p", { class: full ? "small too-long" : "muted small", text: count }),
  caps && capsNote(name, caps, state.words),
  template && el("div", { class: "buttons" }, el("button", { class: "button quiet small-button", on: { click: () => act.startOver() } }, countIcon(ICONS.undo), state.words["boardTemplates.reset"])),
  attached && extras(name, attached, state.words),
  state.wide && !state.touch && el("p", { class: "muted small", text: state.words["composer.sendShortcut"] }),
  why && note(ICONS.warning, why, "note-red"),
];
const sendButton = ({ name, empty, full, busy }, letter, label, words) => el("button", { class: "button primary", disabled: empty || full || busy, on: { click: () => act.send(name) } }, countIcon(busy ? ICONS.loader : letter), busy ? words["common.loading"] : label);

/** Changing your own post, or telling the admins about somebody's. */
const writingAbout = (state) => {
  const { words, about, wide } = state;
  return el("div", { class: wide ? "forums forums-wide" : "forums" },
    about.report && el("p", { class: "muted", text: words["shell.reportIntro"] }),
    writeBox(about, words[about.report ? "shell.reportReason" : "render.editPostLabel"], state),
    el("div", { class: "buttons" }, sendButton(about, about.report ? ICONS.flag : ICONS.check, words[about.report ? "shell.reportSend" : "common.save"], words),
      el("button", { class: "button quiet", on: { click: () => act.goBack() } }, countIcon(ICONS.cross), words["common.cancel"])),
    about.report && el("button", { class: "menu-item", on: { click: () => act.openOutside(about.removal) } }, icon(ICONS.shield), el("p", { class: "small grow", text: words["shell.reportTakeItDown"] })),
    about.report && about.illegal && el("button", { class: "menu-item", on: { click: () => act.openOutside(about.illegal) } }, icon(ICONS.scale), el("p", { class: "small grow", text: words["dsaReports.reason"] })));
};

const ASKING = { undo: ICONS.undo, block: ICONS.ban, delete: ICONS.trash };
/** Before something that can't be undone. */
const question = ({ words, asking }) => el("div", { class: "cover" }, el("section", { class: "panel warning", "aria-label": asking.title },
  heading(ICONS.warning, asking.title, "panel-title"),
  asking.body && el("p", { text: asking.body }),
  el("div", { class: "buttons" },
    el("button", { class: "button danger", on: { click: () => act.yes() } }, countIcon(ASKING[asking.kind]), asking.yes),
    el("button", { class: "button quiet", on: { click: () => act.goBack() } }, countIcon(ICONS.cross), words["common.cancel"]))));

/** The forum has questions for this member before the first post, and the website asks them. */
const questions = ({ words }) => el("div", { class: "forums" }, el("p", { class: "bold", text: words["facts.title"] }), el("p", { class: "muted", text: words["facts.lede"] }),
  el("div", { class: "buttons" }, el("button", { class: "button primary", on: { click: () => act.openOutside(HOME) } }, countIcon(ICONS.open), words["account.answerThere"])));

/** At the end of a conversation. `to`: whose reply you're answering, when it's not the post itself. */
function replyBox(state) {
  const { words, thread, asked } = state;
  const { write } = thread;
  return el("section", { id: "write", class: "panel panel-wide" },
    heading(ICONS.reply, words["common.reply"], "panel-title"),
    asked && questions(state),
    !asked && write.to && el("div", { class: "answering" }, countIcon(ICONS.reply), el("span", { class: "reply-name grow", text: write.to }),
      el("button", { class: "button quiet small-button", on: { click: () => act.answer(thread.id) } }, countIcon(ICONS.cross), words["common.cancel"])),
    !asked && writeBox(write, words[write.to ? "post.miniReplyPlaceholder" : "post.replyPlaceholder"], state),
    write.said && note(ICONS.hourglass, write.said, ""),
    !asked && el("div", { class: "buttons" }, sendButton(write, ICONS.reply, words["common.reply"], words)));
}

const suggested = ({ words, thread }) => el("section", { class: "panel" },
  heading(ICONS.newspaper, words["suggestedTopics.title"], "panel-title"),
  thread.suggested.map(({ href, text, by }) => el("button", { class: "found", on: { click: () => act.openLink(href) } }, icon(ICONS.chat), el("div", { class: "found-text grow" }, el("span", { class: "found-title", text }), by && el("span", { class: "muted small", text: by })))));

/** Replies written without a line. They go out by themselves. */
const waitingReplies = ({ words, thread }) => thread.waiting.map((one) => el("section", { class: "panel panel-wide", "aria-label": words["offline.yourReply"] },
  el("div", { class: "marks" }, el("span", { class: "bold", text: words["offline.yourReply"] }),
    !one.failed && el("span", { class: "chip waiting-chip" }, countIcon(one.going ? ICONS.loader : ICONS.hourglass), one.note)),
  one.failed && el("div", { class: "said" }, countIcon(ICONS.warning), el("span", { class: "grow", text: one.note })),
  el("p", { class: "words", text: one.text }),
  el("div", { class: "buttons" }, el("button", { class: "button quiet small-button", disabled: one.going, on: { click: () => act.dropWaiting(one.key) } }, countIcon(ICONS.trash), words["offline.discard"]))));

/** On a phone the bar at the top says this. */
function pageTop({ words, room, deep, rightToLeft }, letter, title) {
  if (room === "phone") return null;
  return el("div", { class: "page-top" },
    (deep || room === "two") && el("button", { class: "button quiet icon-button", "aria-label": words["common.back"], title: words["common.back"], on: { click: () => act.back() } }, icon(rightToLeft ? ICONS.forward : ICONS.back)),
    inRow(heading(letter, title, "page-heading")),
    room === "three" && el("button", { class: "button quiet icon-button", "aria-label": words["common.close"], title: words["common.close"], on: { click: () => act.closePosts() } }, icon(ICONS.cross)));
}

function page(state) {
  const { words, thread } = state;
  if (thread.status === "loading") return nothing(ICONS.loader, words["common.loading"]);
  if (thread.status === "gone") {
    return el("div", { class: "column" }, el("span", { class: state.wide ? "code-404" : "code-404 code-404-narrow", "aria-hidden": "true", text: "404" }), el("h2", { class: "page-heading", text: words["app.notFoundHeading"] }),
      el("p", { class: "muted", text: words["app.notFoundBody"] }), el("div", { class: "buttons" }, el("button", { class: "button primary", on: { click: () => act.openLink(HOME) } }, countIcon(ICONS.home), words["app.notFoundHome"])));
  }
  if (thread.status === "failed") {
    return [el("div", { class: "empty" }, el("span", { class: "icon empty-icon", text: ICONS.warning }), el("p", { class: "center", text: state.copies ? words["offline.notSaved"] : thread.message }), el("button", { class: "button secondary", on: { click: () => act.reload("post") } }, countIcon(ICONS.refresh), words["common.retry"])),
      state.room !== "three" && savedCopies(state)];
  }
  return [
    pageTop(state, ICONS.chat, words["post.conversationTitle"]),
    thread.copy && aside(ICONS.history, thread.copy, "", el("button", { class: "button quiet small-button", on: { click: () => act.reload("post") } }, countIcon(ICONS.refresh), words["common.retry"])),
    card(thread.post, { index: 0, toggle: null, opened: false, answers: false, fresh: false }, state),
    thread.tags.length > 0 && el("div", { class: "views", "aria-label": words["tags.chipsLabel"] }, thread.tags.map(({ label, href }) => el("button", { class: "post-tag", on: { click: () => act.openLink(href) } }, countIcon(ICONS.tag), label))),
    conversation(state),
    waitingReplies(state),
    thread.write && replyBox(state),
    thread.suggested.length > 0 && suggested(state),
  ];
}

// ---- A member's page

const postRow = (post, words, pin) => el("div", { class: "member-row" },
  el("button", { class: "found grow", on: { click: () => act.openLink(post.href) } }, icon(ICONS.chat),
    el("div", { class: "found-text grow" }, el("span", { class: "found-title two-lines", text: post.text }),
      el("div", { class: "marks" }, post.likes !== null && el("span", { class: "said" }, countIcon(ICONS.thumbUp), post.likes), post.day && el("span", { class: "time", text: post.day })))),
  pin && el("button", { class: "button quiet small-button", on: { click: () => act.pinPost(post.id) } }, countIcon(ICONS.pin), words["profile.pinThread"]));

/** What a guest, a visitor and the member themselves can do here. */
const memberButtons = ({ words, profile }) => [
  profile.follow && el("button", { class: profile.follow.on ? "button quiet chosen" : "button primary", disabled: profile.follow.busy, "aria-pressed": profile.follow.on, on: { click: () => act.followMember(!profile.follow.on) } },
    countIcon(profile.follow.busy ? ICONS.loader : profile.follow.on ? ICONS.followed : ICONS.newPerson), words[profile.follow.on ? "follow.following" : "follow.follow"]),
  profile.blocks && el("button", { class: "button quiet", on: { click: () => act.blockMember() } }, countIcon(ICONS.ban), words["common.block"]),
  profile.reports && el("button", { class: "button quiet", on: { click: () => act.reportMember() } }, countIcon(ICONS.flag), words["profile.reportProfile"]),
  profile.own && el("button", { class: "button quiet", on: { click: () => act.openOutside("/?settings") } }, countIcon(ICONS.pen), words["profileEditor.title"]),
];

/** The name, and what stands around it. */
function memberTop(state) {
  const { words, profile, wide } = state;
  const { member, banner, mood, next, accent } = profile;
  return el("section", { class: wide ? "member" : "member member-narrow", style: accent ? { borderColor: accent } : null },
    tape(),
    banner && el("div", { class: "member-banner", style: banner.color ? { background: banner.color } : null }, banner.text && el("p", { class: "member-banner-text", text: banner.text })),
    el("div", { class: wide ? "member-head" : "member-head member-head-narrow" },
      el("div", {}, avatar(member, "avatar-big"), member.crowned && el("img", { class: "crown crown-big", src: CROWN, alt: "" })),
      el("div", { class: "member-lines grow" },
        el("div", { class: "marks" }, el("h1", { class: wide ? "member-name" : "member-name member-name-narrow", text: profile.name }), profile.pronouns && el("span", { class: "muted", text: profile.pronouns })),
        el("div", { class: "views" }, chipsOf(profile.chips)),
        mood && el("p", { class: "words", text: mood.emoji && mood.text ? `${mood.emoji} ${mood.text}` : mood.emoji || mood.text }))),
    profile.awaiting && note(ICONS.hourglass, words["profile.avatarAwaitingReview"], ""),
    el("p", { class: profile.bio ? "words body" : "muted", text: profile.bio || words["profile.noBio"] }),
    el("div", { class: "poll-foot" },
      profile.counts && el("span", { class: "said" }, countIcon(ICONS.chats), profile.counts),
      profile.joined && el("span", { class: "said" }, countIcon(ICONS.calendar), profile.joined)),
    next && el("div", { class: "filter" }, el("span", { class: "said" }, state.fun.gold ? el("span", { class: "icon in-button gold", text: ICONS.award }) : countIcon(ICONS.award), next.text),
      next.share && el("div", { class: "next-bar" }, el("div", { class: "poll-fill", style: { width: next.share } }))),
    el("div", { class: "buttons" }, memberButtons(state)));
}

const social = ({ name, handle, href }) => (href
  ? el("button", { class: "social", on: { click: () => act.openLink(href) } }, countIcon(ICONS.link), el("span", { class: "muted", text: name }), el("span", { class: "text-link", text: handle }))
  : el("div", { class: "social" }, countIcon(ICONS.person), el("span", { class: "muted", text: name }), el("span", { text: handle })));

const memberLinks = ({ title, open, all }) => el("section", { class: "panel panel-wide" },
  el("button", { class: "fold", "aria-expanded": open, on: { click: () => act.toggleLinks(!open) } }, icon(ICONS.globe), el("span", { class: "grow bold", text: title }), icon(open ? ICONS.up : ICONS.down)),
  open && el("div", { class: "socials" }, all.map(social)));

const memberSummary = ({ words, profile: { summary } }) => el("section", { class: "panel panel-wide" },
  heading(ICONS.chart, words["userSummary.title"], "panel-title"),
  el("div", { class: "views" }, summary.stats.map(({ label, count }) => el("div", { class: "stat" }, el("span", { class: "stat-count", text: count }), el("span", { class: "muted small", text: label })))),
  summary.lists.map(({ title, rows }) => el("div", { class: "filter" }, el("h3", { class: "bold", text: title }),
    rows.length > 0 ? rows.map((row) => postRow(row, words, false)) : el("p", { class: "muted", text: words["userSummary.empty"] }))),
  el("div", { class: "filter" }, el("h3", { class: "bold", text: words["userSummary.topBoards"] }),
    summary.boards.length === 0 && el("p", { class: "muted", text: words["userSummary.empty"] }),
    el("div", { class: "views" }, summary.boards.map(({ id, label, count }) => el("button", { class: "post-tag", on: { click: () => act.openBoard(id) } }, countIcon(boardIcon(id)), `${label} (${count})`)))));

/** Your own year, which only you see. */
const memberYear = ({ words, profile: { year } }) => el("section", { class: "panel panel-wide" },
  heading(ICONS.calendar, year.title, "panel-title"),
  year.years.length > 0 && el("nav", { class: "views", "aria-label": words["rewind.yearsLabel"] }, year.years.map(({ year: one, picked }) => el("button", { class: picked ? "view picked" : "view", "aria-pressed": picked, on: { click: () => act.pickYear(one) } }, countIcon(picked ? ICONS.check : ICONS.calendar), `${one}`))),
  year.empty ? nothing(ICONS.calendar, year.empty) : [
    el("div", { class: "views" }, year.stats.map(({ label, count }) => el("div", { class: "stat" }, el("span", { class: "stat-count", text: count }), el("span", { class: "muted small", text: label })))),
    year.lines.map((text) => el("p", { text })),
    year.best && el("div", { class: "filter" }, el("h3", { class: "bold", text: words["rewind.topPost"] }), postRow(year.best, words, false)),
  ]);

const memberPosts = ({ words, profile }) => el("section", { class: "panel panel-wide" },
  heading(ICONS.newspaper, words["profile.threadsTitle"], "panel-title"),
  profile.postsStatus === "loading" && el("p", { class: "muted", text: words["common.loading"] }),
  profile.postsStatus === "failed" && note(ICONS.warning, words["profile.threadsLoadFailed"], "note-red"),
  profile.postsStatus === "ready" && profile.posts.length === 0 && el("p", { class: "muted", text: words["profile.threadsEmpty"] }),
  profile.posts.map((post) => postRow(post, words, post.pins)));

const wallNote = (one, words) => el("div", { class: one.pinned ? "wall-note wall-pinned" : "wall-note" },
  el("div", { class: "marks" },
    one.author && el("button", { class: "name name-link", text: one.author.name, on: { click: () => act.openMember(one.author.name) } }),
    chipsOf(one.chips),
    one.pinned && el("span", { class: "said" }, el("span", { class: "icon slip-icon pinned", text: ICONS.pin }), words["wall.pinned"]),
    el("span", { class: "time", title: one.full, text: one.ago })),
  written(one, words),
  (one.replies || one.pins) && el("div", { class: "buttons" },
    one.replies && one.author && el("button", { class: "button quiet small-button", on: { click: () => act.wallReply(one.author.name) } }, countIcon(ICONS.reply), words["wall.reply"]),
    one.pins && el("button", { class: "button quiet small-button", on: { click: () => act.wallPin(one.note, !one.pinned) } }, countIcon(one.pinned ? ICONS.unpin : ICONS.pin), words[one.pinned ? "wall.unpin" : "wall.pin"])));

function memberWall(state) {
  const { words, profile, asked } = state;
  const { status, notes, empty, write } = profile.wall;
  return el("section", { class: "panel panel-wide" },
    heading(ICONS.chat, words["wall.title"], "panel-title"),
    el("p", { class: "muted", text: words["wall.intro"] }),
    write && asked && questions(state),
    write && !asked && writeBox(write, words["wall.postLabel"], state),
    write && !asked && el("div", { class: "buttons" }, sendButton(write, ICONS.chat, words["wall.postButton"], words)),
    status === "loading" && el("p", { class: "muted", text: words["common.loading"] }),
    status === "failed" && note(ICONS.warning, words["wall.loadFailed"], "note-red"),
    status === "ready" && notes.length === 0 && el("p", { class: "muted", text: empty }),
    notes.map((one) => wallNote(one, words)));
}

function memberPage(state) {
  const { words, profile } = state;
  const { status, closed, pinned, banned, links, summary, fields } = profile;
  const title = pageTop(state, ICONS.person, words["common.profile"]);
  if (status === "loading") return [title, nothing(ICONS.loader, words["common.loading"])];
  if (status === "failed") {
    return [title, el("div", { class: "empty" }, el("span", { class: "icon empty-icon", text: ICONS.warning }), el("p", { class: "center", text: profile.message }),
      el("button", { class: "button secondary", on: { click: () => act.reload("post") } }, countIcon(ICONS.refresh), words["common.retry"]))];
  }
  if (closed) return [title, el("div", { class: "empty" }, el("span", { class: "icon empty-icon", text: ICONS.lock }), el("h2", { class: "heading", text: closed.title }), el("p", { class: "center", text: closed.text }))];
  return [
    title,
    memberTop(state),
    pinned && el("section", { class: "panel panel-wide" }, heading(ICONS.pin, words["profile.pinnedTitle"], "panel-title"), postRow(pinned, words, false),
      profile.pins && el("div", { class: "buttons" }, el("button", { class: "button quiet small-button", on: { click: () => act.pinPost(null) } }, countIcon(ICONS.unpin), words["profile.unpinThread"]))),
    banned && note(ICONS.ban, banned, "note-red"),
    links && memberLinks(links),
    summary && memberSummary(state),
    profile.year && memberYear(state),
    fields.length > 0 && el("section", { class: "panel panel-wide" }, heading(ICONS.person, words["userFields.profileTitle"], "panel-title"),
      fields.map(({ label, value }) => el("div", { class: "found-text" }, el("span", { class: "muted small", text: label }), el("p", { class: "words", text: value })))),
    memberPosts(state),
    profile.wall && memberWall(state),
  ];
}

/** The small card behind a name. */
const memberCard = ({ words, card: { status, member, chips, note: why, bio, joined, posts: count, href }, wide }) => el("div", { class: wide ? "forums card-window" : "forums" },
  status === "loading" && nothing(ICONS.loader, words["common.loading"]),
  status !== "loading" && el("div", { class: "marks" }, member && el("div", {}, avatar(member, ""), member.crowned && el("img", { class: "crown", src: CROWN, alt: "" })), chipsOf(chips)),
  why && note(ICONS.lock, why, ""),
  bio && el("p", { class: "words", text: bio }),
  (joined || count) && el("div", { class: "poll-foot" }, joined && el("span", { class: "said" }, countIcon(ICONS.calendar), joined), count && el("span", { class: "said" }, countIcon(ICONS.chat), count)),
  el("div", { class: "buttons" },
    status === "ready" && !why && el("button", { class: "button secondary", on: { click: () => act.openLink(href) } }, countIcon(ICONS.person), words["userCard.viewProfile"]), closeButton(words["common.close"])));

// ---- Looking for something

const marked = (part) => el("span", { class: part.hit ? "hit" : "", text: part.text });
const choices = ({ kind, label, all }) => el("nav", { class: "views", "aria-label": label }, icon(kind === "since" ? ICONS.calendar : ICONS.sort),
  all.map(({ text, href, picked }) => el("button", { class: picked ? "view picked" : "view", on: { click: () => act.openLink(href) } }, picked && countIcon(ICONS.check), text)));
const findBox = ({ words, wanted, wide, recent }) => el("div", { class: "search" },
  el("input", { class: "box grow", name: "search", type: "search", "aria-label": words["shell.searchLabel"], placeholder: words["shell.searchPlaceholder"], maxlength: 100, value: wanted, on: { input: () => act.typed("search"), enter: () => act.search() } }),
  wide && recent && !recent.open && el("button", { class: "button quiet icon-button box-button", "aria-label": words["search.recentTitle"], title: words["search.recentTitle"], on: { click: () => act.toggleMenu("recent") } }, icon(ICONS.history)),
  !wide && el("button", { class: "button secondary icon-button box-button", "aria-label": words["shell.search"], title: words["shell.search"], on: { click: () => act.search() } }, icon(ICONS.magnifier)));

/** What a member looked for lately, under the empty box. */
const lately = ({ words, recent }) => recent && recent.open && el("section", { class: "names", "aria-label": words["search.recentTitle"] },
  el("div", { class: "box-title" }, countIcon(ICONS.history), words["search.recentTitle"]),
  recent.all.map((text) => el("button", { class: "menu-item", on: { click: () => act.searchAgain(text) } }, icon(ICONS.magnifier), el("span", { class: "grow recent-text", text }))),
  el("button", { class: "menu-item", on: { click: () => act.forgetSearches() } }, icon(ICONS.trash), words["search.recentClear"]));

const found = (letter, title, about) => el("div", { class: "found" }, icon(letter), el("div", { class: "found-text grow" }, title, about));
const foundReply = ({ where, parts, href }, words) => el("article", { class: "panel" },
  el("div", { class: "box-title" }, countIcon(ICONS.reply), where), el("p", { class: "words" }, parts.map(marked)),
  el("button", { class: "button quiet", on: { click: () => act.openLink(href) } }, countIcon(ICONS.open), words["feed.openThread"]));
const foundPerson = ({ parts, href, bio }) => found(ICONS.person,
  el("button", { class: "found-title", on: { click: () => act.openLink(href) } }, el("p", { class: "words" }, parts.map(marked))), bio && el("p", { class: "muted", text: bio }));
const foundPost = ({ parts, href, line: about }) => found(ICONS.newspaper,
  el("button", { class: "found-title", on: { click: () => act.openLink(href) } }, el("p", { class: "words" }, parts.map(marked))), el("p", { class: "muted small", text: about }));

const everyWord = ({ words, search }) => [
  !search.asked && note(ICONS.lightbulb, words["search.fullHint"], ""),
  search.asked && search.found.length === 0 && nothing(ICONS.magnifier, words["search.fullEmpty"]),
  search.found.length > 0 && el("section", { class: "panel" }, search.found.map(foundPost)),
  search.hasMore && el("button", { class: "button secondary older", disabled: search.loadingMore, on: { click: () => act.loadMore() } }, countIcon(ICONS.down), words[search.loadingMore ? "common.loading" : "longPost.showMore"]),
];
const quickly = (state) => {
  const { words, search, foundPosts } = state;
  return [
    search.replies && heading(ICONS.chats, words["feed.repliesTitle"], "heading"),
    search.replies && (search.replies.length ? search.replies.map((one) => foundReply(one, words)) : nothing(ICONS.chats, words["feed.noReplyMatches"])),
    el("section", { class: "panel" }, heading(ICONS.people, words["feed.peopleTitle"], "panel-title"),
      search.people.length ? search.people.map(foundPerson) : el("p", { class: "muted", text: words["feed.noUserMatches"] })),
    heading(ICONS.newspaper, words["feed.postsTitle"], "heading"),
    foundPosts.length ? foundPosts.map((post, index) => inList(post, index, state)) : nothing(ICONS.newspaper, words["render.noPosts"]),
  ];
};

function results(state) {
  const { words, search } = state;
  return [
    state.wide && el("div", { class: "page-top" }, inRow(heading(ICONS.magnifier, words[search.full ? "modules.label.search" : "feed.searchResults"], "heading")),
      el("button", { class: "button quiet icon-button", "aria-label": words["common.close"], title: words["common.close"], on: { click: () => act.closeSearch() } }, icon(ICONS.cross))),
    search.asked && el("p", { class: "muted", text: search.title }),
    search.asked && search.choices.map(choices),
    search.asked && search.full && el("div", { class: "buttons" }, el("button", { class: "button quiet small-button", on: { click: () => act.openLink(search.classic) } }, countIcon(ICONS.magnifier), words["search.fullClassic"])),
    search.status === "loading" && nothing(ICONS.loader, words["common.loading"]),
    search.status === "failed" && el("div", { class: "empty" }, el("span", { class: "icon empty-icon", text: ICONS.warning }), el("p", { class: "center", text: search.message }), el("button", { class: "button secondary", on: { click: () => act.reload("list") } }, countIcon(ICONS.refresh), words["common.retry"])),
    search.status === "ready" && (search.full ? everyWord(state) : search.asked && quickly(state)),
  ];
}

// ---- Tags, the leaderboard, top posts, a filter, the members

const listedPost = ({ id, text, board, boardLabel, boardIndex, by, replies: answers, likes, day }, index, words) => el("article", { id: `slip-${id}`, class: `slip ${STRIPS[index % 3]}`, on: { click: () => act.pick(id) } },
  el("div", { class: "slip-top" }, scrap(board, boardIndex),
    el("span", { class: "slip-name", text: by ?? words["render.removedAccount"] }), day && el("span", { class: "slip-time", text: day })),
  el("p", { class: "slip-text", text }),
  el("div", { class: "slip-marks" }, el("span", { text: boardLabel }),
    likes !== null && slipCount(ICONS.thumbUp, words["render.like"], likes),
    answers !== null && slipCount(ICONS.chat, words["render.replies"], answers)));

const STAT_ICONS = { threads: ICONS.newspaper, posts: ICONS.newspaper, replies: ICONS.chats, reactionsReceived: ICONS.smile, likesReceived: ICONS.thumbUp, likesGiven: ICONS.thumbUp };
const PLACE_LOOKS = ["place place-first", "place place-second", "place place-third"];
/** Somebody on the leaderboard, or in the list of members. */
const listedPerson = ({ name, href, rank, stats, score, joined }) => el("button", { class: "slip person-row", on: { click: () => act.openLink(href) } },
  rank ? el("span", { class: PLACE_LOOKS[rank - 1] ?? "place", text: `#${rank}` }) : icon(ICONS.person),
  el("div", { class: "found-text grow" }, el("span", { class: "person-name", text: name }),
    el("div", { class: "slip-marks" }, stats.map((stat) => el("span", { class: "slip-count" }, el("span", { class: "icon slip-icon", text: STAT_ICONS[stat.name] }), el("span", { text: `${stat.count} ${stat.label}` })))),
    joined && el("span", { class: "time", text: joined })),
  score && el("div", { class: "score" }, el("span", { class: "stat-count", text: score.count }), el("span", { class: "time", text: score.label })));

const listBox = ({ label, button, text, most }) => el("div", { class: "search" },
  el("input", { class: "box grow", name: "in-list", type: "search", "aria-label": label, placeholder: label, maxlength: most, value: text, on: { input: () => act.typed("in-list"), enter: () => act.findInList() } }),
  el("button", { class: "button secondary icon-button box-button", "aria-label": button, title: button, on: { click: () => act.findInList() } }, icon(ICONS.magnifier)));

const listRows = ({ words, listed }) => [
  listed.empty && nothing(LIST_ICONS[listed.kind], listed.empty),
  listed.tags.length > 0 && el("div", { class: "views" }, listed.tags.map(({ label, href }) => el("button", { class: "post-tag post-tag-big", on: { click: () => act.openLink(href) } }, countIcon(ICONS.tag), label))),
  listed.posts.map((one, index) => listedPost(one, index, words)),
  listed.people.map((one) => listedPerson(one)),
  listed.hasMore && el("button", { class: "button secondary older", disabled: listed.loadingMore, on: { click: () => act.loadMore() } }, countIcon(ICONS.down), words[listed.loadingMore ? "common.loading" : "longPost.showMore"]),
];

/** The rules, the legal pages, about, and a published post: public/js/read/text-views.js. */
const readingPage = (text, words) => el("article", { class: "card reading" },
  text.note && note(ICONS.warning, text.note, ""),
  text.updated && el("p", { class: "muted small", text: text.updated }),
  text.blocks.map((one) => block(text, one, words)),
  text.post && el("div", { class: "buttons" }, el("button", { class: "button quiet", on: { click: () => act.openLink(text.post) } }, countIcon(ICONS.chat), words["publishedPage.discussion"])));

/** The rules, the terms and the other pages there's only something to read on. */
function readerPage(state) {
  const { words, reader } = state;
  return [
    pageTop(state, LIST_ICONS[reader.kind], reader.title),
    reader.status === "loading" && nothing(ICONS.loader, words["common.loading"]),
    reader.status === "failed" && el("div", { class: "empty" }, el("span", { class: "icon empty-icon", text: ICONS.warning }), el("p", { class: "center", text: reader.message }), el("button", { class: "button secondary", on: { click: () => act.reload("post") } }, countIcon(ICONS.refresh), words["common.retry"])),
    reader.empty ? nothing(LIST_ICONS[reader.kind], reader.empty) : reader.text && readingPage(reader.text, words),
  ];
}

function listing(state) {
  const { words, listed } = state;
  return [
    state.wide && el("div", { class: "page-top" }, inRow(heading(LIST_ICONS[listed.kind], listed.title, "heading")),
      el("button", { class: "button quiet icon-button", "aria-label": words["common.close"], title: words["common.close"], on: { click: () => act.closeList() } }, icon(ICONS.cross))),
    listed.find && listBox(listed.find),
    listed.syntax && el("div", { class: "found-text" }, el("span", { class: "muted small", text: words["filter.help"] }), el("p", { class: "code", dir: "ltr", text: listed.syntax })),
    listed.choices.map(choices),
    listed.points && el("p", { class: "muted small", text: listed.points }),
    listed.ignored && note(ICONS.warning, listed.ignored, ""),
    listed.status === "loading" && nothing(ICONS.loader, words["common.loading"]),
    listed.status === "failed" && el("div", { class: "empty" }, el("span", { class: "icon empty-icon", text: ICONS.warning }), el("p", { class: "center", text: listed.message }), el("button", { class: "button secondary", on: { click: () => act.reload("list") } }, countIcon(ICONS.refresh), words["common.retry"])),
    listed.status === "ready" && listRows(state),
    listed.members && el("div", { class: "buttons" }, el("button", { class: "button quiet", on: { click: () => act.openLink("/users") } }, countIcon(ICONS.people), words["userDirectory.allMembers"])),
  ];
}

/** Above the saved posts: the folders, and a search through what's here. */
const savedTools = ({ words, savedList }) => savedList && [
  el("p", { class: "muted small", text: words["feed.savedPrivate"] }),
  savedList.makes && el("nav", { class: "views", "aria-label": words["folders.filterLabel"] },
    el("button", { class: savedList.folder === null ? "view picked" : "view", on: { click: () => act.openLink(SAVED) } }, countIcon(ICONS.bookmarks), words["folders.allSaved"]),
    savedList.folders.map(({ name, href, picked }) => el("button", { class: picked ? "view picked" : "view", on: { click: () => act.openLink(href) } }, countIcon(ICONS.folder), name)),
    el("button", { class: "view", on: { click: () => act.newFolder() } }, countIcon(ICONS.plus), words["folders.new"])),
  savedList.name && el("div", { class: "buttons" },
    el("button", { class: "button quiet small-button", on: { click: () => act.renameFolder(savedList.folder) } }, countIcon(ICONS.pen), words["folders.rename"]),
    el("button", { class: "button quiet small-button", on: { click: () => act.deleteFolder(savedList.folder) } }, countIcon(ICONS.trash), words["folders.delete"])),
  savedList.find !== null && el("input", { class: "box", name: "in-saved", type: "search", "aria-label": words["feed.savedSearchLabel"], placeholder: words["feed.savedSearchLabel"], maxlength: 100, value: savedList.find, on: { input: () => act.typed("in-saved") } }),
];

const folderWindow = ({ words, naming, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("div", { class: "filter" }, el("span", { class: "bold", text: words["folders.namePrompt"] }),
    el("input", { class: "box", name: "folder", type: "text", "aria-label": words["folders.namePrompt"], maxlength: 40, value: naming.text, on: { input: () => act.typed("folder"), enter: () => act.saveFolder() } })),
  naming.trouble && note(ICONS.warning, naming.trouble, "note-red"),
  el("div", { class: "buttons" },
    el("button", { class: "button primary", disabled: naming.busy || !naming.fits, on: { click: () => act.saveFolder() } }, countIcon(naming.busy ? ICONS.loader : ICONS.check), words[naming.busy ? "common.loading" : "common.save"]),
    closeButton(words["common.cancel"])));

const shelfWindow = ({ words, shelf, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("div", { class: "filter" }, shelf.map(({ id, name }) => el("button", { class: "menu-item", on: { click: () => act.shelve(id) } }, icon(ICONS.folder), name))),
  el("div", { class: "buttons" }, closeButton(words["common.cancel"])));

// ---- What happened since you were here

const notice = ({ id, day, text, kind, unread, ago, full }, words) => [
  day && el("h3", { class: "day", text: day }),
  el("button", { class: unread ? "notice notice-new" : "notice", "aria-label": unread ? `${words["bell.unreadTag"]}, ${text}` : text, on: { click: () => act.openNotice(id) } },
    icon(kind === "reply" ? ICONS.reply : ICONS.megaphone),
    el("div", { class: "found-text grow" }, el("p", { class: unread ? "words bold" : "words", text }), ago && el("span", { class: "time", title: full, text: ago }))),
];

function notices(state) {
  const { words, bell } = state;
  if (bell.status === "loading") return nothing(ICONS.loader, words["common.loading"]);
  if (bell.status === "failed") {
    return el("div", { class: "empty" }, el("span", { class: "icon empty-icon", text: ICONS.warning }), el("p", { class: "center", text: bell.message }),
      el("button", { class: "button secondary", on: { click: () => act.reload("list") } }, countIcon(ICONS.refresh), words["common.retry"]));
  }
  if (!bell.any) return nothing(ICONS.bell, words["bell.empty"]);
  return [
    el("div", { class: "views" },
      el("button", { class: "check", "aria-pressed": bell.unreadOnly, on: { click: () => act.switchUnread() } }, el("div", { class: bell.unreadOnly ? "check-box check-on" : "check-box" }, bell.unreadOnly && icon(ICONS.check)), words["bell.unreadOnly"]),
      state.unread && el("button", { class: "button quiet small-button", on: { click: () => act.readAll() } }, countIcon(ICONS.readAll), words["bell.markAllRead"])),
    bell.rows.length === 0 && nothing(ICONS.check, words["bell.noUnread"]),
    bell.rows.map((row) => notice(row, words)),
  ];
}
const bellTitle = ({ words }, look) => heading(ICONS.bell, words["bell.label"], look);

// ---- The settings: every panel is the same few pieces (clients/core/src/app/panels.rs)

const settingButton = ({ id, label, icon: name, look }, busy) => el("button", { class: look === "primary" ? "button primary" : look === "danger" ? "button danger" : "button quiet", disabled: busy, on: { click: () => act.pressSetting(id) } },
  countIcon(ICONS[name]), label);

/** One line to fill in. The box itself says its label to a screen reader. */
const settingLine = ({ kind, name, label, help, most, value, sends, placeholder }) => el("div", { class: "filter" },
  el("span", { class: "bold", text: label }),
  el("div", { class: "search" },
    kind === "color" && value && el("div", { class: "swatch", style: { background: value } }),
    el("input", { class: "box grow", name, type: kind === "password" ? "password" : "text", "aria-label": label, placeholder: placeholder ?? "", maxlength: most, value, on: { input: () => act.typed(name), enter: () => act.pressSetting(sends) } })),
  help && el("p", { class: "muted small", text: help }));

const settingText = ({ kind, name, label, help, value, placeholder, bare }) => el("div", { class: "filter" },
  !bare && el("span", { class: "bold", text: label }),
  el("textarea", { class: kind === "code" ? "box write-box code" : "box write-box", name, "aria-label": label, placeholder: placeholder ?? "", value, on: { input: () => act.typed(name) } }),
  help && el("p", { class: "muted small", text: help }));

const settingSwitch = ({ id, label, on, help, off }, busy) => el("div", { class: "filter" },
  el("button", { class: "check", "aria-pressed": on, disabled: busy || off, on: { click: () => act.flipSetting(id, !on) } },
    el("div", { class: on ? "check-box check-on" : "check-box" }, on && icon(ICONS.check)), el("span", { class: "grow start", text: label })),
  help && el("p", { class: "muted small", text: help }));

/** Some to pick one from, or with `adds` to open a line for each. */
const settingChoice = ({ id, label, options, help, adds }, busy) => el("div", { class: "filter" },
  label && el("span", { class: "bold", text: label }),
  el("div", { class: "views", "aria-label": label ?? "" }, options.map(({ value, label: name, picked, color, icon: letter }) => el("button", { class: picked ? "view picked" : "view", "aria-pressed": picked, disabled: busy, on: { click: () => act.chooseSetting(id, value) } },
    color ? el("div", { class: "swatch swatch-small", style: { background: color } }) : countIcon(letter ? ICONS[letter] : picked ? ICONS.check : adds ? ICONS.plus : ICONS.box), name))),
  help && el("p", { class: "muted small", text: help }));

const settingRow = ({ icon: name, picture, title, about, help, href, buttons: all }, busy) => el("div", { class: "setting-row" },
  picture ? el("img", { class: "setting-picture", src: picture, alt: "" }) : icon(ICONS[name]),
  el("div", { class: "found-text grow" },
    href ? el("button", { class: "found-title", text: title, on: { click: () => act.openLink(href) } }) : el("span", { class: "bold", text: title }),
    about && el("p", { class: "muted small", text: about }),
    help && el("p", { class: "muted small", text: help })),
  el("div", { class: "buttons" }, all.map((one) => settingButton(one, busy))));

function settingItem(item, busy, { words, me }) {
  const { kind, text, label } = item;
  if (kind === "text") return el("p", { class: item.look ?? "", text });
  if (kind === "title") return el("h3", { class: "bold", text });
  if (kind === "loading") return el("p", { class: "muted", text: words["common.loading"] });
  if (kind === "failed") return aside(ICONS.warning, text, "note-red", el("button", { class: "button quiet small-button", on: { click: () => act.reload("post") } }, countIcon(ICONS.refresh), words["common.retry"]));
  if (kind === "warning") return aside(ICONS.warning, text, "", el("div", { class: "search" }, el("div", { class: "swatch", style: { background: item.color } }), settingButton(item.button, busy)));
  if (kind === "step") return el("div", { class: "search" }, el("span", { class: item.done ? "icon agreed" : "icon muted", text: item.done ? ICONS.check : ICONS.box }), el("p", { class: item.done ? "grow" : "grow muted", text }));
  if (kind === "quote") return el("div", { class: "quote" }, el("div", { class: "quote-strip" }), el("div", { class: "quote-text" }, el("p", { class: "words", text })));
  if (kind === "switch") return settingSwitch(item, busy);
  if (kind === "choice") return settingChoice(item, busy);
  if (kind === "text-box" || kind === "code") return settingText(item);
  if (kind === "buttons") return el("div", { class: "buttons" }, item.buttons.map((one) => settingButton(one, busy)));
  if (kind === "row") return settingRow(item, busy);
  if (kind === "face") return me && el("div", { class: "search" }, avatar(me, "avatar-big"), el("p", { class: "muted small grow", text }));
  if (kind === "code-to-scan") return el("img", { class: "to-scan", src: item.address, alt: label });
  if (kind === "outside") return el("div", { class: "buttons" }, el("button", { class: "button quiet", title: words["account.answerThere"], on: { click: () => act.openOutside(item.href) } }, countIcon(ICONS.open), label));
  if (kind === "copy") {
    return el("div", { class: "filter" }, el("span", { class: "bold", text: label }),
      el("div", { class: "code-block" }, el("p", { class: "words code", dir: "ltr", text })),
      !item.bare && el("div", { class: "buttons" }, el("button", { class: "button quiet small-button", on: { click: () => act.copySetting(text) } }, countIcon(ICONS.copy), words["render.copyCode"])));
  }
  return settingLine(item);
}

const settingPanel = ({ icon: name, title, note: about, items, busy, said, good }, state) => el("section", { class: state.wide ? "panel panel-wide" : "panel panel-wide panel-narrow", "aria-label": title },
  heading(ICONS[name], title, "panel-title"),
  about && el("p", { class: "muted", text: about }),
  items.map((item) => settingItem(item, busy, state)),
  busy && el("p", { class: "said" }, countIcon(ICONS.loader), state.words["common.loading"]),
  said && note(good ? ICONS.check : ICONS.warning, said, good ? "" : "note-red"));

/** What the moderators have to say to you, above every page until you've read it. */
const modNotices = (state) => state.notices.map((panel) => settingPanel(panel, state));

const settingsPage = (state) => [
  pageTop(state, ICONS[state.group.icon], state.group.title),
  state.group.panels.map((panel) => settingPanel(panel, state)),
];

/** The groups, or what the box above them found. */
const settingGroups = (state) => {
  const { words, settings: { find, groups, found: hits } } = state;
  return [
    state.wide && el("div", { class: "page-top" }, inRow(heading(ICONS.sliders, words["common.settings"], state.room === "three" ? "pile-title" : "heading")),
      el("button", { class: "button quiet icon-button", "aria-label": words["common.close"], title: words["common.close"], on: { click: () => act.back() } }, icon(ICONS.cross))),
    el("div", { class: "search" }, icon(ICONS.magnifier), el("input", { class: "box grow", name: "find-setting", type: "search", "aria-label": words["settings.filterLabel"], placeholder: words["settings.filterLabel"], maxlength: 60, value: find, on: { input: () => act.typed("find-setting") } })),
    hits && hits.length === 0 && nothing(ICONS.magnifier, words["settings.filterEmpty"]),
    hits ? hits.map(({ group, icon: name, title, about }) => el("button", { class: "slip person-row", on: { click: () => act.openGroup(group) } }, icon(ICONS[name]), el("div", { class: "found-text grow" }, el("span", { class: "bold start", text: title }), el("span", { class: "muted small", text: about }))))
      : groups.map(({ key, icon: name, title, picked }) => el("button", { class: picked ? "slip person-row slip-open" : "slip person-row", on: { click: () => act.openGroup(key) } }, icon(ICONS[name]), el("span", { class: "grow bold start", text: title }), icon(state.rightToLeft ? ICONS.back : ICONS.forward))),
  ];
};

// ---- Below and beside

function online({ words, online: here }) {
  return el("section", { class: "online" },
    el("div", { class: "online-title" }, icon(ICONS.people), el("h2", { class: "bold grow", text: words["online.heading"] }), el("span", { class: "online-count", text: here.count })),
    el("p", { class: "online-note", text: words["online.note"] }),
    here.groups.map(({ heading, names }) => el("div", { class: "online-group" }, el("p", { class: "muted small", text: heading }),
      el("div", { class: "online-names" }, names.map((name) => el("button", { class: "online-name", text: name, on: { click: () => act.openMember(name) } }))))),
    here.more && el("p", { class: "muted small", text: here.more }));
}

const footer = ({ words, can, links }) => el("div", { class: "footer" },
  el("p", { class: "center", text: words["shell.footer"] }),
  el("div", { class: "footer-links" }, links.map(({ name, href }) => el("button", { class: "footer-link", on: { click: () => act.openLink(href) } }, countIcon(FOOTER_ICONS[name]), el("span", { class: "footer-word", text: words[FOOTER_WORDS[name]] }))),
    can.feed && el("button", { class: "footer-link", title: words["render.copyLink"], on: { click: () => act.copyFeed() } }, countIcon(ICONS.rss), el("span", { class: "footer-word", text: "RSS" }))));

const boardOf = ({ boards, board }) => boards.find(({ id }) => id === board);
const newPost = ({ words, me, board }, look) => me && el("button", { class: `button primary ${look}`, on: { click: () => act.startPost() } },
  countIcon(board === "suggestions" ? ICONS.lightbulb : ICONS.pen), words[board === "suggestions" ? "composer.shareSuggestion" : "composer.startConversation"]);
/** What's above every page: what to read first, and what just happened, good or bad. */
const happened = (state) => [modNotices(state), state.said && note(ICONS.check, state.said, ""), state.trouble && note(ICONS.warning, state.trouble, "note-red")];
/** The list's name, and its icon. */
function listName(state) {
  const here = boardOf(state);
  if (here) return { letter: boardIcon(here.id), label: here.label };
  if (state.saved) return { letter: ICONS.bookmarks, label: state.words["nav.savedPosts"] };
  return state.mine ? { letter: ICONS.list, label: state.words["feed.myPosts"] } : { letter: ICONS.activity, label: state.words["feed.recentActivity"] };
}

// ---- What stands on top of a board

const LEVEL_ICONS = { normal: ICONS.bell, first: ICONS.newspaper, watch: ICONS.chats, mute: ICONS.quietBell };
/** What you hear about from this board, and the levels to pick from. */
function watching({ onBoard, words, wide }) {
  const watch = onBoard && onBoard.watching;
  if (!watch) return null;
  return el("div", { class: "watching" },
    watch.level && el("button", { class: "button quiet small-button", "aria-expanded": watch.open ? "true" : "false", disabled: watch.busy, on: { click: () => act.openWatching() } },
      countIcon(watch.busy ? ICONS.loader : LEVEL_ICONS[watch.level]), el("span", { text: `${words["boardWatch.label"]} ${watch.name}` }), countIcon(watch.open ? ICONS.up : ICONS.down)),
    watch.open && el("div", { class: "views" }, watch.choices.map(({ id, label, picked }) => el("button", { class: `view ${picked ? "picked" : ""} ${wide ? "" : "view-narrow"}`, "aria-pressed": picked ? "true" : "false", disabled: watch.busy, on: { click: () => act.watchBoard(id) } }, countIcon(LEVEL_ICONS[id]), label))),
    watch.said && el("p", { class: "muted small", role: "status", text: watch.said }));
}

const tile = ({ href, src, title, about, author }) => el("button", { class: "tile", on: { click: () => act.openLink(href) } },
  el("img", { class: "tile-picture", src, alt: about }),
  title && el("span", { class: "tile-title", text: title }), author && el("span", { class: "tile-author", text: author }));

/** The newest pictures on show & tell. */
function showcase({ onBoard, words }) {
  const gallery = onBoard && onBoard.gallery;
  if (!gallery) return null;
  const { status, items } = gallery;
  return el("section", { class: "panel panel-wide" },
    heading(ICONS.images, words["traditions.galleryTitle"], "panel-title"),
    items.length ? el("div", { class: "tiles" }, items.map((item) => tile(item)))
      : el("p", { class: "muted", text: words[status === "loading" ? "common.loading" : status === "failed" ? "traditions.galleryLoadFailed" : "traditions.galleryEmpty"] }));
}

/** Two things to post about on a board with few posts. */
const quietIdeas = ({ onBoard, words }) => onBoard && onBoard.ideas && el("section", { class: "panel panel-wide" },
  heading(ICONS.lightbulb, words["quietBoard.title"], "bold"),
  onBoard.ideas.map((idea) => el("div", { class: "list-item" }, el("span", { text: "•" }), el("p", { class: "grow", text: idea }))));

/** One thing at a time: a post, a search, or a list with its cards. */
function content(state) {
  const { board, wide } = state;
  if (state.thread || state.profile) return el("div", { class: "column" }, happened(state), state.profile ? memberPage(state) : page(state), footer(state));
  if (state.reader) return el("div", { class: "column" }, happened(state), readerPage(state), footer(state));
  if (state.group) return el("div", { class: "column" }, happened(state), settingsPage(state), footer(state));
  if (state.settings) return el("div", { class: "column" }, happened(state), settingGroups(state), footer(state));
  if (state.search) return el("div", { class: "column" }, happened(state), !wide && [findBox(state), lately(state)], results(state), footer(state));
  if (state.listed) return el("div", { class: "column" }, happened(state), listing(state), footer(state));
  if (state.bell) return el("div", { class: "column" }, happened(state), wide && bellTitle(state, "heading"), notices(state), footer(state));
  const here = boardOf(state);
  const { letter, label } = listName(state);
  const own = state.mine || state.saved;
  return el("div", { class: "column" },
    happened(state),
    here && note(boardIcon(here.id), here.blurb, ""),
    watching(state),
    !here && !own && el("div", { class: "opening" }, hello(state), introduction(state), wide && door(state), greeting(state)),
    !wide && newPost(state, ""),
    el("div", { class: "list-top" }, inRow(heading(letter, label, wide ? "heading" : "pile-title")), !own && board !== "suggestions" && views(state)),
    showcase(state),
    savedTools(state),
    posts_(state),
    quietIdeas(state),
    footer(state));
}

// ---- The desktop: the boards, and next to the open post the list it's from

const sideItem = (letter, label, picked, href) => el("button", { class: picked ? "side-item side-picked" : "side-item", on: { click: () => act.openLink(href) } }, el("span", { class: "icon side-icon", text: letter }), el("span", { class: "grow", text: label }));
const sideBell = ({ words, unread }, picked) => el("button", { class: picked ? "side-item side-picked" : "side-item", "aria-label": unread ? unread.label : words["bell.label"], on: { click: () => act.openLink(BELL) } },
  el("span", { class: "icon side-icon", text: ICONS.bell }), el("span", { class: "grow", text: words["shell.alertsShort"] }), unread && el("span", { class: "badge", text: unread.count }));
const scrap = (id, index) => el("div", { class: `scrap ${SCRAPS[index % SCRAPS.length]}` }, el("span", { class: "icon scrap-icon", text: boardIcon(id) }));
const sideBoard = ({ id, label, blurb }, index, picked) => el("button", { class: picked ? "side-item side-picked" : "side-item", title: blurb, on: { click: () => act.openBoard(id) } },
  scrap(id, index), el("span", { class: "grow", text: label }));

/** Which forum this is; a click shows the other ones. */
const brand = ({ words }) => el("button", { class: "brand", "aria-label": `${words["shell.brand"]}, ${words["forums.title"]}`, title: words["forums.title"], on: { click: () => act.showForums() } },
  el("div", { class: "brand-mark" }, el("span", { class: "brand-letter", text: ICONS.mark })), el("span", { class: "grow", text: words["shell.brand"] }), el("span", { class: "icon muted", text: ICONS.down }));

function theme({ words, dark }) {
  const name = words[dark ? "theme.switchToLight" : "theme.switchToDark"];
  return el("button", { class: "button secondary icon-button", "aria-label": name, title: name, on: { click: () => act.switchTheme() } }, icon(dark ? ICONS.moon : ICONS.sun));
}

function sidebar(state) {
  const { words, boards, board, search, room, can, mine, saved, me, menu, bell, listed, reader, group } = state;
  const list = !reader && (room === "three" || !(state.thread || state.profile || group));
  const inFront = !search && !bell && !listed && !state.settings && list;
  return el("div", { class: "side" },
    el("div", { class: "side-top" }, brand(state), findBox(state), lately(state), newPost(state, "")),
    el("nav", { class: "side-list", "aria-label": words["nav.browse"] },
      sideItem(ICONS.home, words["feed.recentActivity"], inFront && board === null && !mine && !saved, HOME),
      can.mine && sideItem(ICONS.list, words["shell.myPosts"], inFront && mine, "/mine"),
      me && can.saved && sideItem(ICONS.bookmarks, words["nav.savedPosts"], inFront && saved, SAVED),
      can.alerts && sideBell(state, bell && list),
      boards.length > 0 && el("p", { class: "side-title", text: words["nav.boards"] }),
      boards.map((one, index) => sideBoard(one, index, inFront && board === one.id)),
      places(state).length > 0 && el("p", { class: "side-title", text: words["nav.browse"] }),
      places(state).map(({ icon: letter, word, href, kind }) => sideItem(letter, words[word], reader ? reader.kind === kind : Boolean(listed && list && listed.kind === kind), href)),
      state.menuLinks.map(({ label, href }) => sideItem(ICONS.link, label, false, href)),
      el("button", { class: state.settings || group ? "side-item side-picked" : "side-item", on: { click: () => act.openSettings("") } }, el("span", { class: "icon side-icon", text: ICONS.sliders }), el("span", { class: "grow", text: words["common.settings"] })),
      state.online && el("div", { class: "side-online" }, online(state))),
    el("div", { class: "side-foot" },
      me ? el("button", { class: menu === "me" ? "side-item side-picked grow" : "side-item grow", on: { click: () => act.toggleMenu("me") } }, avatar(me, "avatar-slip"), el("span", { class: "slip-name", text: me.name }), icon(ICONS.up))
        : el("button", { class: "button primary grow", on: { click: () => act.openLink(SIGN_IN) } }, countIcon(ICONS.signIn), words["common.signIn"]),
      !me && theme(state),
      !me && el("button", { class: "button quiet icon-button", "aria-label": words["language.label"], title: words["language.label"], on: { click: () => act.toggleMenu("language") } }, icon(ICONS.languages))));
}

function pile(state) {
  const { board, search } = state;
  const here = boardOf(state);
  const { letter, label } = listName(state);
  if (search) return el("div", { class: "pile" }, el("div", { class: "pile-list", "data-place": state.listPlace }, results(state)));
  if (state.listed) return el("div", { class: "pile" }, el("div", { class: "pile-list", "data-place": state.listPlace }, listing(state)));
  if (state.settings) return el("div", { class: "pile" }, el("div", { class: "pile-list", "data-place": state.listPlace }, settingGroups(state)));
  if (state.bell) return el("div", { class: "pile" }, el("div", { class: "pile-top" }, bellTitle(state, "pile-title")), el("div", { class: "pile-list", "data-place": state.listPlace }, notices(state)));
  return el("div", { class: "pile" },
    el("div", { class: "pile-top" },
      el("div", { class: "list-top" }, inRow(heading(letter, label, "pile-title")), !state.mine && !state.saved && board !== "suggestions" && views(state)),
      here && el("p", { class: "muted small", text: here.blurb }),
      watching(state)),
    el("div", { class: "pile-list", "data-place": state.listPlace }, savedTools(state), posts_(state), quietIdeas(state)));
}

function desk(state) {
  const { room, profile, reader } = state;
  const thread = state.thread || profile || reader || state.group;
  if (room === "two") return el("div", { class: "desk" }, sidebar(state), el("main", { class: "page", "data-place": thread ? state.pagePlace : state.listPlace }, content(state)));
  return el("div", { class: "desk" }, sidebar(state), pile(state),
    el("main", { class: "page", "data-place": thread ? state.pagePlace : "welcome" }, el("div", { class: "column" }, happened(state),
      reader ? readerPage(state) : state.group ? settingsPage(state) : profile ? memberPage(state) : thread ? page(state) : el("div", { class: "opening" }, showcase(state), hello(state), introduction(state), door(state), greeting(state)), footer(state))));
}

// ---- The phone: a bar at both ends, and sheets from below

function phoneTop(state) {
  const { words, thread, search, rightToLeft, bell, profile, listed, reader, group } = state;
  if (!thread && !profile && !reader && !search && !bell && !listed && !group && !state.settings) {
    return el("header", { class: "phone-top" }, brand(state),
      el("div", { class: "grow" }),
      el("button", { class: "top-button", "aria-label": words["shell.search"], on: { click: () => act.startSearch() } }, el("span", { class: "icon top-icon", text: ICONS.magnifier })));
  }
  return el("header", { class: "phone-top" },
    el("button", { class: "top-button", "aria-label": words["common.back"], on: { click: () => act.back() } }, el("span", { class: "icon top-icon", text: rightToLeft ? ICONS.forward : ICONS.back })),
    el("h2", { class: "phone-title grow", text: reader ? reader.title : group ? group.title : state.settings ? words["common.settings"] : listed && !thread && !profile ? listed.title : words[profile ? "common.profile" : thread ? "post.conversationTitle" : bell ? "bell.label" : "shell.search"] }),
    thread && thread.post && el("button", { class: "top-button", "aria-label": words["threadActions.more"], on: { click: () => act.openMenu(thread.post.id) } }, el("span", { class: "icon top-icon", text: ICONS.dots })));
}

const chip = (letter, label, picked, id) => el("button", { class: picked ? "tab picked" : "tab", on: { click: () => act.openBoard(id) } }, countIcon(letter), label);
const strip = ({ words, boards, board, mine, saved }) => el("nav", { class: "strip", "data-place": "boards", "aria-label": words["nav.boards"] },
  chip(ICONS.activity, words["feed.recentActivity"], board === null && !mine && !saved, null), boards.map(({ id, label }) => chip(boardIcon(id), label, id === board, id)));

const barItem = (letter, label, picked, href) => el("button", { class: picked ? "bar-item bar-picked" : "bar-item", on: { click: () => act.openLink(href) } },
  el("div", { class: picked ? "bar-mark bar-mark-picked" : "bar-mark" }), el("span", { class: "icon bar-icon", text: letter }), label);
const barMenu = (letter, label, open, name) => el("button", { class: "bar-item", on: { click: () => act.toggleMenu(name) } }, el("div", { class: open ? "bar-mark bar-mark-picked" : "bar-mark" }), el("span", { class: "icon bar-icon", text: letter }), label);
const barBell = ({ words, unread }, picked) => el("button", { class: picked ? "bar-item bar-picked" : "bar-item", "aria-label": unread ? unread.label : words["bell.label"], on: { click: () => act.openLink(BELL) } },
  el("div", { class: picked ? "bar-mark bar-mark-picked" : "bar-mark" }),
  el("div", { class: "bar-bell" }, el("span", { class: "icon bar-icon", text: ICONS.bell }), unread && el("span", { class: "badge", text: unread.count })), words["shell.alertsShort"]);
const bar = (state) => {
  const { words, board, search, menu, can, me, mine, saved, bell } = state;
  const list = !(state.thread || state.profile || state.reader || state.group || state.settings);
  return el("nav", { class: "bar", "aria-label": words["shell.mobileNav"] },
  barItem(ICONS.home, words["shell.home"], board === null && !mine && !saved && list && !search && !bell && !state.listed, HOME),
  el("button", { class: search ? "bar-item bar-picked" : "bar-item", on: { click: () => act.startSearch() } }, el("div", { class: search ? "bar-mark bar-mark-picked" : "bar-mark" }), el("span", { class: "icon bar-icon", text: ICONS.magnifier }), words["shell.search"]),
  can.alerts && barBell(state, bell && list),
  me ? barMenu(ICONS.person, el("span", { class: "bar-name", text: me.name }), menu === "me", "me") : barItem(ICONS.person, words["shell.signIn"], false, SIGN_IN),
  barMenu(ICONS.dots, words["nav.more"], menu === "more", "more"));
};

const phone = (state) => [
  phoneTop(state),
  !state.thread && !state.profile && !state.reader && !state.search && !state.bell && !state.listed && !state.settings && !state.group && state.boards.length > 0 && strip(state),
  el("main", { class: "page page-narrow", "data-place": state.thread || state.profile || state.reader || state.group ? state.pagePlace : state.listPlace }, content(state)),
  bar(state),
];

// ---- The menus: beside the mouse on a desktop, a sheet on a phone

const menuLink = (letter, label, href) => el("button", { class: "menu-item", on: { click: () => act.openLink(href) } }, icon(letter), label);
const heldMark = (held, letter, label, name, on) => el("button", { class: "menu-item", on: { click: () => act.mark(held.id, name, !on) } }, icon(letter), label);
const heldForm = (held, letter, label, kind) => el("button", { class: "menu-item", on: { click: () => act.openMore(kind, held.id) } }, icon(letter), label);
const heldItems = ({ words, held, room }) => [
  !held.open && (room === "three" && !held.reply
    ? el("button", { class: "menu-item", on: { click: () => act.pick(held.id) } }, icon(ICONS.open), words["render.openPost"])
    : menuLink(ICONS.open, words["render.openPost"], held.href)),
  el("button", { class: "menu-item", on: { click: () => act.copyLink(held.id) } }, icon(ICONS.link), words[held.reply ? "render.copyReplyLink" : "render.copyLink"]),
  held.share && el("button", { class: "menu-item", on: { click: () => act.share(held.id) } }, icon(ICONS.share), words["share.button"]),
  held.card && el("button", { class: "menu-item", on: { click: () => act.openQuoteCard(held.id) } }, icon(ICONS.images), words["quotecard.action"]),
  held.quotes && el("button", { class: "menu-item", on: { click: () => act.quote(held.id) } }, icon(ICONS.quoting), words["render.quote"]),
  held.words && el("button", { class: "menu-item", on: { click: () => act.openPart(held.id) } }, icon(ICONS.marker), words["part.title"]),
  held.saved !== null && heldMark(held, held.saved ? ICONS.bookmarks : ICONS.bookmark, words[held.saved ? "render.unsavePost" : "render.savePost"], "save", held.saved),
  held.shelf === "in" && el("button", { class: "menu-item", on: { click: () => act.openShelf(held.id) } }, icon(ICONS.folder), words["folders.addTo"]),
  held.shelf === "out" && el("button", { class: "menu-item", on: { click: () => act.unshelve(held.id) } }, icon(ICONS.folder), words["folders.removeFrom"]),
  held.follows !== null && heldMark(held, held.follows ? ICONS.quietBell : ICONS.bell, words[held.follows ? "render.unsubscribe" : "render.subscribe"], "follow", held.follows),
  held.muted !== null && heldMark(held, ICONS.mute, words[held.muted ? "render.unmuteThread" : "render.muteThread"], "mute", held.muted),
  held.more.reminds && heldForm(held, ICONS.clock, words["bookmarkReminder.label"], "remind"),
  held.more.unpins && el("button", { class: "menu-item", on: { click: () => act.unpinForMe(held.id) } }, icon(ICONS.unpin), words["pinOptions.clear"]),
  held.more.wikiEdits && !held.edits && el("button", { class: "menu-item", on: { click: () => act.edit(held.id) } }, icon(ICONS.pen), words["wiki.edit"]),
  held.more.wiki !== null && el("button", { class: "menu-item", on: { click: () => act.makeWiki(held.id, !held.more.wiki) } }, icon(ICONS.people), words[held.more.wiki ? "wiki.unmake" : "wiki.make"]),
  held.more.tags && heldForm(held, ICONS.tag, words["tags.chipsLabel"], "tags"),
  held.more.link !== null && heldForm(held, ICONS.globe, words[held.more.link ? "featuredLink.change" : "featuredLink.add"], "link"),
  held.more.makesPolicy && el("button", { class: "menu-item", on: { click: () => act.changePolicy("start", held.id) } }, icon(ICONS.scroll), words["policy.make"]),
  held.more.publishes && heldForm(held, ICONS.page, words["publishedPage.publish"], "slug"),
  held.edits && el("button", { class: "menu-item", on: { click: () => act.edit(held.id) } }, icon(ICONS.pen), words["render.editPost"]),
  held.deletes && el("button", { class: "menu-item", on: { click: () => act.delete(held.id) } }, icon(ICONS.trash), words[held.reply ? "render.deleteReply" : "render.deleteThread"]),
  held.reports && el("button", { class: "menu-item", on: { click: () => act.report(held.id) } }, icon(ICONS.flag), words["render.reportPost"]),
  held.profile && menuLink(ICONS.person, `${words["userCard.viewProfile"]} (${held.name})`, held.profile),
];
const languages = ({ languages: all, language }) => all.map(({ code, name }) => el("button", { class: code === language ? "menu-item picked" : "menu-item", on: { click: () => act.setLanguage(code) } }, el("span", { class: "icon side-icon", text: code === language ? ICONS.check : "" }), name));
const settings = ({ words, dark }) => [
  el("button", { class: "menu-item", on: { click: () => act.openSettings("") } }, icon(ICONS.sliders), words["common.settings"]),
  el("button", { class: "menu-item", on: { click: () => act.switchTheme() } }, icon(dark ? ICONS.moon : ICONS.sun), words[dark ? "theme.switchToLight" : "theme.switchToDark"]),
  el("button", { class: "menu-item", on: { click: () => act.toggleMenu("language") } }, icon(ICONS.languages), words["language.label"]),
];
const more = (state) => {
  const { words, can } = state;
  return [
    el("button", { class: "menu-item", on: { click: () => act.showForums() } }, icon(ICONS.globe), words["forums.title"]),
    can.mine && menuLink(ICONS.list, words["shell.myPosts"], "/mine"),
    state.me && can.saved && menuLink(ICONS.bookmarks, words["nav.savedPosts"], SAVED),
    places(state).map(({ icon: letter, word, href }) => menuLink(letter, words[word], href)),
    state.menuLinks.map(({ label, href }) => menuLink(ICONS.link, label, href)),
    settings(state),
    state.online && online(state),
  ];
};

/** What's yours. On a phone the settings are in the other menu. */
const own = ({ words, me, can, wide, dark }) => [
  menuLink(ICONS.person, words["userCard.viewProfile"], me.href),
  can.mine && menuLink(ICONS.list, words["shell.myPosts"], "/mine"),
  can.saved && menuLink(ICONS.bookmarks, words["nav.savedPosts"], SAVED),
  wide && settings({ words, dark }),
  el("button", { class: "menu-item", on: { click: () => act.signOut() } }, icon(ICONS.logout), words["common.signOut"]),
];

const sheet = (letter, title, items) => [
  el("div", { class: "dim", on: { click: () => act.close() } }),
  el("section", { class: "sheet", "aria-label": title, "data-enter": "rise" }, tape(), heading(letter, title, "sheet-title"), el("div", { class: "sheet-list" }, items)),
];

const sideMenu = (title, items) => [
  el("div", { class: "veil", on: { click: () => act.close(), contextmenu: () => act.close() } }),
  el("div", { class: "menu menu-side", "aria-label": title }, items),
];

function menus(state) {
  const { words, menu, held, wide, me } = state;
  if (!wide) {
    if (held) return sheet(ICONS.dots, held.name ?? words["threadActions.more"], heldItems(state));
    if (menu === "me" && me) return sheet(ICONS.person, me.name, own(state));
    if (menu === "more") return sheet(ICONS.dots, words["nav.more"], more(state));
    return menu === "language" && sheet(ICONS.languages, words["language.label"], languages(state));
  }
  if (held) return [el("div", { class: "veil", on: { click: () => act.close(), contextmenu: () => act.close() } }), el("div", { class: "menu", "data-at": "mouse" }, heldItems(state))];
  if (menu === "me" && me) return sideMenu(me.name, own(state));
  return menu === "language" && sideMenu(words["language.label"], languages(state));
}

// ---- On top of everything

const warning = ({ words, leaving }) => el("div", { class: "cover" }, el("section", { class: "panel warning", "aria-label": words["safety.linkWarningTitle"] },
  heading(ICONS.warning, words["safety.linkWarningTitle"], "panel-title"),
  el("p", { text: words["safety.linkWarningBody"] }),
  el("div", { class: "code-block" }, el("p", { class: "code bold", text: leaving })),
  el("div", { class: "buttons" },
    el("button", { class: "button primary", on: { click: () => act.goBack() } }, countIcon(ICONS.back), words["safety.linkWarningBack"]),
    el("button", { class: "button danger", on: { click: () => act.goOn() } }, countIcon(ICONS.warning), words["safety.linkWarningContinue"]))));

const lightbox = ({ words, picture }) => el("div", { class: "cover" },
  el("img", { class: "cover-picture", src: picture, alt: words["shell.lightbox"], "data-fit": "whole", "data-gif": words["chat.gifAlt"] }),
  el("button", { class: "button secondary", on: { click: () => act.goBack() } }, countIcon(ICONS.cross), words["common.close"]));

// What a desktop has on top of the website's.
const MORE_KEYS = [
  { keys: ["Ctrl / ⌘", "1 – 8"], word: "nav.boards" },
  { keys: ["↑", "↓"], word: "feed.postsTitle" },
  { keys: ["Ctrl / ⌘", "N"], word: "composer.startConversation" },
  { keys: ["Ctrl / ⌘", "F"], word: "shell.search" },
  { keys: ["F5"], word: "app.reload" },
  { keys: ["Alt", "←"], word: "common.back" },
  { keys: ["Ctrl / ⌘", "W"], word: "common.close" },
];
const shortcuts = ({ words, help, keysOn }) => el("div", { class: "cover" }, el("section", { class: "panel warning", "aria-label": words["shortcuts.title"] },
  heading(ICONS.keyboard, words["shortcuts.title"], "panel-title"),
  help.map(({ key, text }) => el("div", { class: "views" }, key && el("span", { class: "key", text: key }), el("span", { text }))),
  MORE_KEYS.map(({ keys, word }) => el("div", { class: "views" }, keys.map((key) => el("span", { class: "key", text: key })), el("span", { text: words[word] }))),
  el("button", { class: "check", on: { click: () => act.switchKeys() } }, el("div", { class: keysOn ? "check-box check-on" : "check-box" }, keysOn && icon(ICONS.check)), words["ux.keysToggle"]),
  el("button", { class: "button secondary", on: { click: () => act.goBack() } }, countIcon(ICONS.cross), words["common.close"])));

const forum = ({ origin, name, about, open, removable }, words) => el("div", { class: "forum-row" },
  el("button", { class: open ? "menu-item picked grow" : "menu-item grow", on: { click: () => act.openForum(origin) } }, icon(open ? ICONS.check : ICONS.globe),
    el("div", { class: "found-text" }, el("span", { class: "bold", text: name }), about && el("span", { class: "forum-about", text: about }))),
  removable && el("button", { class: "button quiet small-button", on: { click: () => act.removeForum(origin) } }, countIcon(ICONS.cross), words["forums.remove"]));

/** Every forum the reader uses, and a box to add one. */
const forumList = ({ words, forums, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  forums.all.map((one) => forum(one, words)),
  el("p", { class: "muted small", text: words["forums.about"] }),
  el("div", { class: "search" }, el("input", { class: "box grow", name: "address", type: "text", "aria-label": words["forums.address"], placeholder: words["forums.address"], maxlength: 200, value: forums.address, on: { input: () => act.typed("address"), enter: () => act.addForum() } })),
  forums.trouble && note(ICONS.warning, forums.trouble, "note-red"),
  el("div", { class: "buttons" },
    el("button", { class: "button primary", disabled: forums.checking, on: { click: () => act.addForum() } }, countIcon(forums.checking ? ICONS.loader : ICONS.globe), words[forums.checking ? "common.loading" : "forums.add"]),
    el("button", { class: "button quiet", on: { click: () => act.goBack() } }, countIcon(ICONS.cross), words["common.close"])));

/** In the middle of a window, and a sheet from below on a phone. */
const onTop = (letter, title, inside, { wide }) => (wide
  ? el("div", { class: "cover" }, el("section", { class: "panel warning", "aria-label": title }, heading(letter, title, "panel-title"), inside))
  : sheet(letter, title, inside));
const closeButton = (label) => el("button", { class: "button quiet", on: { click: () => act.goBack() } }, countIcon(ICONS.cross), label);

/** One line to fill in, with its name above it. */
const field = (name, label, type, value) => el("div", { class: "filter" }, el("span", { class: "bold", text: label }),
  el("input", { class: "box", name, type, "aria-label": label, maxlength: 200, value, on: { input: () => act.typed(name), enter: () => act.signIn() } }));

const signingIn = ({ words, door: { code, typed, busy, trouble, way, waiting } }) => (way === "" ? [
  el("p", { class: "muted", text: words["common.loading"] }),
  el("div", { class: "buttons" }, closeButton(words["common.close"])),
] : way === "browser" ? [
  el("p", { class: "muted", text: words["door.browserNote"] }),
  trouble && note(ICONS.warning, trouble, "note-red"),
  el("div", { class: "buttons" },
    el("button", { class: "button primary", disabled: busy, on: { click: () => act.signIn() } }, countIcon(busy || waiting ? ICONS.loader : ICONS.signIn), words[busy ? "common.loading" : "door.inBrowser"]),
    waiting && el("button", { class: "button quiet", on: { click: () => act.copySignIn() } }, countIcon(ICONS.link), words["render.copyLink"]),
    closeButton(words["common.close"])),
] : [
  el("p", { class: "muted", text: words[code ? "errors.codeRequired" : "auth.signInBody"] }),
  !code && field("username", words["auth.username"], "text", typed.username),
  !code && field("password", words["auth.password"], "password", typed.password),
  code && field("code", words["twofa.codeOrBackup"], "text", typed.code),
  trouble && note(ICONS.warning, trouble, "note-red"),
  el("div", { class: "buttons" },
    el("button", { class: "button primary", disabled: busy, on: { click: () => act.signIn() } }, countIcon(busy ? ICONS.loader : ICONS.signIn), words[busy ? "common.loading" : "common.signIn"]),
    closeButton(words["common.close"])),
  !code && el("div", { class: "buttons" },
    el("button", { class: "button quiet small-button", on: { click: () => act.openOutside(SIGN_IN) } }, countIcon(ICONS.newPerson), words["auth.signUpTitle"]),
    el("button", { class: "button quiet small-button", on: { click: () => act.openOutside(SIGN_IN) } }, countIcon(ICONS.key), words["auth.forgotLink"])),
]);

/** Instead of the sign-in: why this account is banned, until when, and the appeal. */
const bannedWindow = ({ words, door: { ban, typed, busy, trouble }, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("p", { text: ban.reason }),
  ban.case && el("p", { class: "muted small", text: ban.case }),
  note(ICONS.hourglass, ban.until, ""),
  ban.sent ? note(ICONS.check, words["appeals.received"], "") : ban.can && el("div", { class: "forums" },
    field("username", words["banned.username"], "text", typed.username),
    field("password", words["banned.password"], "password", typed.password),
    ban.wantsCode && field("code", words["twofa.codeOrBackup"], "text", typed.code),
    el("div", { class: "filter" }, el("span", { class: "bold", text: words["banned.appealBody"] }),
      el("textarea", { class: "box write-box", name: "appeal", "aria-label": words["banned.appealBody"], maxlength: 1000, value: ban.text, on: { input: () => act.typed("appeal") } }),
      el("p", { class: "muted small", text: ban.count }))),
  trouble && note(ICONS.warning, trouble, "note-red"),
  el("div", { class: "buttons" },
    ban.can && !ban.sent && el("button", { class: "button primary", disabled: busy || !ban.ready, on: { click: () => act.sendAppeal() } }, countIcon(busy ? ICONS.loader : ICONS.send), words[busy ? "common.loading" : "banned.appealButton"]),
    closeButton(words["common.close"])));

const writingPost = (state) => {
  const { words, writing, wide, asked } = state;
  if (asked) return el("div", { class: wide ? "forums forums-wide" : "forums" }, questions(state), el("div", { class: "buttons" }, closeButton(words["common.close"])));
  return el("div", { class: wide ? "forums writer" : "forums" },
    writing.boards.length > 0 && el("div", { class: "filter" }, el("span", { class: "bold", text: words["composer.category"] }),
      el("nav", { class: "views", "aria-label": words["composer.category"] }, writing.boards.map(({ id, label, picked }) =>
        el("button", { class: picked ? "view picked" : "view", "aria-pressed": picked, on: { click: () => act.pickBoard(id) } }, countIcon(boardIcon(id)), label)))),
    writeBox(writing, words["feed.composerLabel"], state),
    el("div", { class: "buttons" }, sendButton(writing, ICONS.pen, words["feed.postMessage"], words), closeButton(words["common.close"])));
};

/** Wider than the other windows: there's a lot to write with. */
const writer = (letter, title, state) => (state.wide
  ? el("div", { class: "cover" }, el("section", { class: "panel writer-panel", "aria-label": title }, heading(letter, title, "panel-title"), writingPost(state)))
  : onTop(letter, title, writingPost(state), state));

/** The website's window for a poll: the poll goes along with the post. */
const pollLine = (name, label, value, most) => el("input", { class: "box", name, type: "text", "aria-label": label, placeholder: label, maxlength: most, value, on: { input: () => act.typed(name), enter: () => act.addPoll() } });
const pollWindow = ({ words, pollForm: form, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("p", { class: "muted", text: words["shell.pollIntro"] }),
  el("div", { class: "filter" }, el("span", { class: "bold", text: words["shell.pollQuestion"] }), pollLine("poll-question", words["shell.pollPlaceholder"], form.question, 200)),
  el("div", { class: "filter" },
    form.options.map((one, index) => pollLine(one.name, words[POLL_OPTIONS[index]], one.text, 80)),
    el("p", { class: "muted small", text: words["shell.pollOptionsNote"] })),
  form.twice && note(ICONS.warning, words["composer.pollDuplicate"], "note-red"),
  form.deadline && el("div", { class: "filter" }, el("span", { class: "bold", text: words["polls.deadlineLabel"] }),
    el("nav", { class: "views", "aria-label": words["polls.deadlineLabel"] }, DEADLINES.map(({ seconds, word }) =>
      el("button", { class: form.closes === seconds ? "view picked" : "view", "aria-pressed": form.closes === seconds, on: { click: () => act.pollCloses(seconds) } }, countIcon(seconds === 0 ? ICONS.cross : ICONS.clock), words[word])))),
  el("div", { class: "filter" }, el("span", { class: "bold", text: words["composer.pollPreview"] }),
    form.preview.question === "" && form.preview.options.length === 0 ? el("p", { class: "muted", text: words["composer.pollPreviewEmpty"] }) : pollPreview(form.preview)),
  form.trouble && !form.twice && note(ICONS.warning, words[form.trouble], "note-red"),
  el("div", { class: "buttons" },
    el("button", { class: "button primary", on: { click: () => act.addPoll() } }, countIcon(ICONS.poll), words["shell.pollAdd"]), closeButton(words["common.cancel"])));

/** The pictures and GIFs everybody can use. */
const gif = ({ id, src, picked }, words) => el("button", { class: picked ? "gif gif-picked" : "gif", "aria-pressed": picked, "aria-label": words["composer.libraryImage"], title: words["composer.useImage"], on: { click: () => act.pickGif(id) } },
  el("img", { class: "gif-picture", src, alt: "" }), picked && el("div", { class: "check-box check-on gif-check" }, icon(ICONS.check)));
const gifs = (all, words) => el("div", { class: "thumbs" }, all.map((one) => gif(one, words)));
const galleryPictures = ({ words, gallery }) => [
  gallery.recent.length > 0 && el("div", { class: "filter" }, el("div", { class: "box-title" }, countIcon(ICONS.history), words["shell.galleryRecent"]), gifs(gallery.recent, words)),
  el("nav", { class: "views", "aria-label": words["shell.gallerySort"] },
    el("button", { class: gallery.popular ? "view" : "view picked", "aria-pressed": !gallery.popular, on: { click: () => act.sortGallery("newest") } }, countIcon(ICONS.clock), words["shell.gallerySortNewest"]),
    el("button", { class: gallery.popular ? "view picked" : "view", "aria-pressed": gallery.popular, on: { click: () => act.sortGallery("popular") } }, countIcon(ICONS.people), words["shell.gallerySortPopular"])),
  gifs(gallery.rest, words),
  gallery.more && el("button", { class: "button quiet", on: { click: () => act.moreGifs() } }, countIcon(ICONS.down), words["longPost.showMore"]),
];
const galleryWindow = (state) => {
  const { words, gallery, wide } = state;
  const empty = gallery.recent.length === 0 && gallery.rest.length === 0;
  return el("div", { class: wide ? "forums forums-wide" : "forums" },
    el("p", { class: "muted", text: words["shell.galleryNote"] }),
    el("div", { class: "buttons" },
      el("button", { class: "button secondary", disabled: gallery.sending, on: { click: () => act.addToGallery() } }, countIcon(gallery.sending ? ICONS.loader : ICONS.upload), words["shell.galleryUpload"]),
      el("span", { class: "muted small", text: words["shell.galleryFormats"] })),
    gallery.said && note(ICONS.check, gallery.said, ""),
    gallery.status === "loading" && nothing(ICONS.loader, words["common.loading"]),
    gallery.status === "failed" && note(ICONS.warning, gallery.message, "note-red"),
    gallery.status === "ready" && (empty ? nothing(ICONS.images, words["traditions.galleryEmpty"]) : galleryPictures(state)),
    gallery.trouble && note(ICONS.warning, gallery.trouble, "note-red"),
    el("div", { class: "buttons" },
      el("button", { class: "button primary", disabled: !gallery.any, on: { click: () => act.insertGifs() } }, countIcon(ICONS.check), words["shell.galleryInsert"]), closeButton(words["common.close"])));
};

/** All emoji, one group at a time. */
const emojiWindow = ({ words, picker, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("input", { class: "box", name: "emoji", type: "search", "aria-label": words["emojiPicker.search"], placeholder: words["emojiPicker.search"], maxlength: 100, value: picker.wanted,
    on: { input: () => act.typed("emoji"), enter: () => act.pickEmoji(picker.emoji.length > 0 ? picker.emoji[0].id : "") } }),
  el("nav", { class: "emoji-row", "aria-label": words["emojiPicker.title"] }, picker.groups.map(({ id, sign, picked }) =>
    el("button", { class: picked ? "emoji picked" : "emoji", "aria-pressed": picked, "aria-label": words[EMOJI_GROUPS[id]], title: words[EMOJI_GROUPS[id]], on: { click: () => act.emojiGroup(id) } }, sign ?? icon(ICONS.history)))),
  el("div", { class: "box-title" }, words[EMOJI_GROUPS[picker.group]]),
  picker.searching && el("p", { class: "muted small", text: picker.found }),
  el("div", { class: "emoji-row" }, picker.emoji.map(({ id, text, name }) => el("button", { class: "emoji", "aria-label": name, title: name, on: { click: () => act.pickEmoji(id) } }, text))),
  picker.more && el("button", { class: "button quiet", on: { click: () => act.moreEmoji() } }, countIcon(ICONS.down), words["longPost.showMore"]),
  el("div", { class: "filter" }, el("span", { class: "bold", text: words["emojiPicker.tone"] }),
    el("nav", { class: "emoji-row", "aria-label": words["emojiPicker.tone"] }, picker.tones.map(({ id, text, picked }) =>
      el("button", { class: picked ? "emoji picked" : "emoji", "aria-pressed": picked, "aria-label": id === 0 ? words["emojiPicker.toneDefault"] : `${words["emojiPicker.tone"]} ${id}`, on: { click: () => act.skinTone(id) } }, text)))),
  el("div", { class: "buttons" }, closeButton(words["common.close"])));

/** The answers the team saved. */
const savedWindow = ({ words, savedReplies: saved, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("input", { class: "box", name: "saved", type: "search", "aria-label": words["cannedReplies.search"], placeholder: words["cannedReplies.search"], maxlength: 100, value: saved.wanted, on: { input: () => act.typed("saved") } }),
  saved.status === "loading" && nothing(ICONS.loader, words["common.loading"]),
  saved.status === "failed" && note(ICONS.warning, saved.message, "note-red"),
  saved.status === "ready" && (saved.replies.length > 0
    ? saved.replies.map(({ id, title, text }) => el("button", { class: "found", on: { click: () => act.pickSaved(id) } }, icon(ICONS.clipboard), el("div", { class: "found-text grow" }, el("span", { class: "found-title", text: title }), el("span", { class: "muted small", text }))))
    : nothing(ICONS.clipboard, saved.nothing)),
  el("div", { class: "buttons" }, closeButton(words["common.close"])));

/** When your poll closes by itself, counted from now. */
const pollTimes = ({ words, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("div", { class: "filter" }, DEADLINES.map(({ seconds, word }) => el("button", { class: "menu-item", on: { click: () => act.pollTime(seconds) } }, icon(seconds === 0 ? ICONS.cross : ICONS.clock), words[word]))),
  el("div", { class: "buttons" }, closeButton(words["common.cancel"])));

/** Only these few words of your own post. */
const changePart = ({ words, part, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("p", { class: "muted", text: words["fastEdit.prompt"] }),
  el("textarea", { class: "box write-box", name: "part-new", "aria-label": words["fastEdit.prompt"], value: part.instead, on: { input: () => act.typed("part-new"), enter: () => act.savePart() } }),
  el("div", { class: "buttons" },
    el("button", { class: "button primary", on: { click: () => act.savePart() } }, countIcon(ICONS.check), words["common.save"]),
    closeButton(words["common.cancel"])));

/** A post's words on their own, to copy or quote only some of them. */
const partWindow = ({ words, part, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("p", { class: "muted", text: words["part.note"] }),
  el("textarea", { class: "box write-box", name: "part", readonly: true, "aria-label": words["part.title"], value: part.text, on: { select: () => act.pickedPart() } }),
  el("div", { class: "buttons" },
    part.quotes && el("button", { class: "button primary", disabled: !part.any, on: { click: () => act.quotePart() } }, countIcon(ICONS.quoting), words["render.quote"]),
    el("button", { class: "button secondary", on: { click: () => act.copyPart() } }, countIcon(part.copied ? ICONS.check : ICONS.copy), words[part.copied ? "takeItDown.packetCopied" : "takeItDown.packetCopy"]),
    part.edits && el("button", { class: "button secondary", disabled: !part.any, on: { click: () => act.editPart() } }, countIcon(ICONS.pen), words["common.edit"]),
    closeButton(words["common.close"])));

/** Where to share a post. A phone has a window of its own for that. */
const shareWindow = ({ words, sharing, copied, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  el("div", { class: "filter" },
    el("button", { class: "menu-item", on: { click: () => act.copyLink(sharing.id) } }, icon(copied === sharing.id ? ICONS.check : ICONS.link), words[copied === sharing.id ? "render.linkCopied" : "render.copyLink"]),
    sharing.services.map((one) => el("button", { class: "menu-item", on: { click: () => act.shareOn(one.name) } }, icon(ICONS.open), one.label))),
  el("div", { class: "filter" }, el("span", { class: "bold", text: words["share.mastodonInstance"] }),
    el("div", { class: "search" },
      el("input", { class: "box grow", name: "mastodon", type: "text", "aria-label": words["share.mastodonInstance"], placeholder: "mastodon.social", maxlength: 253, value: sharing.mastodon, on: { input: () => act.typed("mastodon"), enter: () => act.saveMastodon() } }),
      el("button", { class: "button quiet", on: { click: () => act.saveMastodon() } }, countIcon(ICONS.check), words["share.mastodonSave"])),
    sharing.wrong && note(ICONS.warning, words["share.mastodonInvalid"], "note-red")),
  el("div", { class: "buttons" }, closeButton(words["common.close"])));

/** A post as a picture. A phone has no place to copy one to. */
const quoteWindow = ({ words, quoteCard: card, wide }) => el("div", { class: wide ? "forums forums-wide" : "forums" },
  card.picture && el("img", { class: wide ? "quote-picture" : "quote-picture quote-picture-small", src: card.picture, alt: card.text, "data-fit": "whole" }),
  card.said && el("p", { class: "muted", role: "status", text: card.said }),
  card.trouble && note(ICONS.warning, card.trouble, "note-red"),
  el("div", { class: "buttons" },
    el("button", { class: "button quiet", "aria-pressed": card.light, on: { click: () => act.turnQuoteCard() } }, countIcon(card.light ? ICONS.check : ICONS.sun), words["quotecard.lightTheme"]),
    el("button", { class: "button primary", disabled: !card.ready, on: { click: () => act.saveQuoteCard() } }, countIcon(ICONS.download), words["quotecard.download"]),
    card.copies && el("button", { class: "button secondary", disabled: !card.ready, on: { click: () => act.copyQuoteCard() } }, countIcon(ICONS.copy), words["quotecard.copy"]),
    closeButton(words["common.close"])));

const TOUR_ICONS = { account: ICONS.person, search: ICONS.magnifier, theme: ICONS.sun };
/** One stop of the tour. */
const tourWindow = ({ words, tour, wide }) => el("div", { class: wide ? "forums card-window" : "forums" },
  el("div", { class: "search" }, el("span", { class: "icon empty-icon", text: TOUR_ICONS[tour.place] }), el("p", { class: "grow", text: tour.text })),
  el("div", { class: "buttons" },
    el("button", { class: "button primary", on: { click: () => act.tourOn() } }, countIcon(tour.last ? ICONS.check : ICONS.forward), words[tour.last ? "common.done" : "common.next"]),
    !tour.first && el("button", { class: "button quiet", on: { click: () => act.tourBack() } }, countIcon(ICONS.back), words["common.back"]),
    !tour.last && closeButton(words["common.close"])));

const REMINDERS = [{ when: "later", word: "bookmarkReminder.later" }, { when: "tomorrow", word: "bookmarkReminder.tomorrow" }, { when: "nextWeek", word: "bookmarkReminder.nextWeek" }];
/** When to say something about a saved post. */
const reminderChoices = ({ words, form }) => [
  REMINDERS.map(({ when, word }) => el("button", { class: "menu-item", disabled: form.busy, on: { click: () => act.remind(when) } }, icon(ICONS.clock), words[word])),
  form.there && el("button", { class: "menu-item", disabled: form.busy, on: { click: () => act.remind("clear") } }, icon(ICONS.cross), words["bookmarkReminder.clear"]),
];
const tagChoices = ({ words, form }) => [
  form.waiting && el("p", { class: "muted", text: words["common.loading"] }),
  !form.waiting && !form.trouble && form.choices.length === 0 && nothing(ICONS.tag, words["tags.none"]),
  form.choices.map(({ id, label, picked }) => el("button", { class: "check", "aria-pressed": picked, disabled: form.full && !picked, on: { click: () => act.pickTag(id) } }, el("div", { class: picked ? "check-box check-on" : "check-box" }, picked && icon(ICONS.check)), label)),
];
/** One line for a link, or for the end of the post's own address. */
const moreLine = ({ words, form }) => [
  el("p", { class: "muted", text: words[form.kind === "link" ? "featuredLink.prompt" : "publishedPage.badSlug"] }),
  el("input", { class: "box", name: "more", type: "text", "aria-label": words[form.kind === "link" ? "featuredLink.add" : "publishedPage.slugLabel"], maxlength: form.most, value: form.text, on: { input: () => act.typed("more"), enter: () => act.saveMore() } }),
];
const formTitle = ({ words, form }) => (form.kind === "remind" ? words["bookmarkReminder.label"] : form.kind === "tags" ? form.tagsLabel : form.kind === "link" ? words[form.there ? "featuredLink.change" : "featuredLink.add"] : words["publishedPage.slugLabel"]);
const FORM_ICONS = { remind: ICONS.clock, tags: ICONS.tag, link: ICONS.globe, slug: ICONS.page };
/** The small windows for what the owner switched on. */
const moreWindow = (state) => {
  const { words, form, wide } = state;
  return el("div", { class: wide ? "forums forums-wide" : "forums" },
    el("div", { class: "filter" }, form.kind === "remind" ? reminderChoices(state) : form.kind === "tags" ? tagChoices(state) : moreLine(state)),
    form.trouble && note(ICONS.warning, form.trouble, "note-red"),
    el("div", { class: "buttons" },
      form.kind !== "remind" && el("button", { class: "button primary", disabled: form.busy || form.waiting, on: { click: () => act.saveMore() } }, countIcon(form.busy ? ICONS.loader : ICONS.check), words[form.busy ? "common.loading" : form.kind === "slug" ? (form.there ? "publishedPage.update" : "publishedPage.publish") : "common.save"]),
      form.kind === "slug" && form.there && el("button", { class: "button quiet", disabled: form.busy, on: { click: () => act.takeOff() } }, countIcon(ICONS.trash), words["publishedPage.unpublish"]),
      closeButton(words["common.cancel"])));
};

/** For whoever knows the secret keys. */
const toyWindow = ({ words }) => el("div", { class: "forums" },
  el("div", { class: "toy", "data-enter": "balls", "data-colors": "#e8a33d #5b8def #e25d7a #4fb39a #9a6fd8" }),
  el("div", { class: "buttons" }, closeButton(words["common.close"])));

/** The post the team put on top of every page. */
const topBanner = ({ words, banner }) => el("section", { class: "top-banner", "aria-label": words["banner.label"] },
  icon(ICONS.megaphone), el("p", { class: "two-lines grow", text: banner.text }),
  el("button", { class: "button quiet small-button", on: { click: () => act.openLink(banner.href) } }, countIcon(ICONS.open), words["banner.readIt"]),
  el("button", { class: "button quiet small-button", on: { click: () => act.hideBanner() } }, countIcon(ICONS.cross), words["banner.dismiss"]));

export function posts(state) {
  return el("div", { class: "screen", dir: state.rightToLeft ? "rtl" : "ltr" },
    state.beta && el("p", { class: "beta-strip", text: state.words["app.betaBanner"] }),
    state.announcement && el("p", { class: "announcement", text: state.announcement }),
    state.banner && topBanner(state),
    state.wide ? desk(state) : phone(state),
    menus(state),
    state.leaving && warning(state),
    state.forums && onTop(ICONS.globe, state.words["forums.title"], forumList(state), state),
    state.writing && writer(state.writing.idea ? ICONS.lightbulb : ICONS.pen, state.words[state.writing.idea ? "composer.shareSuggestion" : "composer.startConversation"], state),
    state.about && onTop(state.about.report ? ICONS.flag : ICONS.pen, state.words[state.about.member ? "reports.titleProfile" : state.about.report ? "reports.titlePost" : "render.editPost"], writingAbout(state), state),
    state.card && onTop(ICONS.person, `@${state.card.member.name}`, memberCard(state), state),
    state.pollForm && onTop(ICONS.poll, state.words["shell.pollTitle"], pollWindow(state), state),
    state.gallery && onTop(ICONS.images, state.words["shell.galleryTitle"], galleryWindow(state), state),
    state.sharing && onTop(ICONS.share, state.words["share.menuLabel"], shareWindow(state), state),
    state.quoteCard && onTop(ICONS.images, state.words["quotecard.title"], quoteWindow(state), state),
    state.picker && onTop(ICONS.smile, state.words["emojiPicker.title"], emojiWindow(state), state),
    state.savedReplies && onTop(ICONS.clipboard, state.words["modules.label.cannedReplies"], savedWindow(state), state),
    state.pollTime && onTop(ICONS.clock, state.words["polls.deadlineLabel"], pollTimes(state), state),
    state.part && (state.part.instead === null ? onTop(ICONS.marker, state.words["part.title"], partWindow(state), state) : onTop(ICONS.pen, state.words["render.editPost"], changePart(state), state)),
    state.naming && onTop(ICONS.folder, state.words[state.naming.new ? "folders.new" : "folders.rename"], folderWindow(state), state),
    state.shelf && onTop(ICONS.folder, state.words["folders.addTo"], shelfWindow(state), state),
    state.form && onTop(FORM_ICONS[state.form.kind], formTitle(state), moreWindow(state), state),
    state.tour && onTop(ICONS.compass, state.words["newcomer.tourStart"], tourWindow(state), state),
    state.asking && question(state),
    state.door && state.door.ban && onTop(ICONS.gavel, state.words["banned.heading"], bannedWindow(state), state),
    state.door && !state.door.ban && onTop(ICONS.signIn, state.words[state.door.code ? "auth.totpTitle" : "common.signIn"], el("div", { class: state.wide ? "forums forums-wide" : "forums" }, signingIn(state)), state),
    state.help && shortcuts(state),
    state.picture && lightbox(state),
    state.fun.toy && onTop(ICONS.sparkles, state.words["fun.toyTitle"], toyWindow(state), state),
    state.fun.party && el("div", { class: "confetti", "data-enter": "confetti", "data-colors": "#26ccff #a25afd #ff5e7e #88ff5a #fcff42 #ffa62d #ff36ff" }));
}
