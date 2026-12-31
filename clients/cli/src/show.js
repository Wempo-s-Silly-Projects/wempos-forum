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

// Turns an answer of the forum into lines of text. The Rust version does the
// same; tests/answers.json holds examples for both.
import { stripVTControlCharacters } from "node:util";
import { maskSpoilers, plainWords } from "./markdown-core.js";
import { NOT_TEXT, bold as boldLook, cleanText, dim as dimLook, drawText, tint, wrap } from "./text.js";
import { icon } from "./tools.js";
import { makeWords } from "./words.js";

/** JSON with what a terminal could take as an order written as \u..., so it stays the same JSON but does nothing to a terminal. */
export const safeJson = (value) => JSON.stringify(value, null, 2)
  .replace(NOT_TEXT, (letter) => (letter === "\n" ? letter : `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`));

const HIDDEN_KEYS = new Set(["csrfToken", "ok", "avatarUrl", "bannerUrl", "customCssRaw", "profileAccent", "publicKey", "labelKey", "descriptionKey", "envVar"]);
const TIME_KEY = /(?:At|^at|^until|^deadline|^now)$/;
const STEPS = [[31536000, "y"], [2592000, "mo"], [604800, "w"], [86400, "d"], [3600, "h"], [60, "m"]];
const UNITS = { y: "year", mo: "month", w: "week", d: "day", h: "hour", m: "minute" };
const WEEK = 604800;
// The last second a date can be.
const LAST_DATE = 8.64e12;
const MAX_DEEP = 6;
export const POLY_WORLD = "application/x-poly-world";
/** From here on a post is folded in a list. */
const LONG_CHARS = 900;
const LONG_LINES = 14;
const ENGLISH = makeWords();

/** "3h ago" or "in 2d", and the date after a week or with `isExact`. `value` is a date or seconds since 1970. */
export function relativeTime(value, now, words = ENGLISH, isExact = false) {
  const at = typeof value === "number" ? value : Math.floor(Date.parse(value) / 1000);
  if (!Number.isFinite(at) || Math.abs(at) > LAST_DATE) return cleanText(value);
  if (isExact || now - at >= WEEK) return new Intl.DateTimeFormat(words.code, isExact ? { dateStyle: "long", timeStyle: "short" } : { dateStyle: "medium" }).format(at * 1000);
  const away = Math.abs(now - at);
  const step = STEPS.find(([seconds]) => away >= seconds);
  if (!step) return words.isEnglish ? "just now" : words.time(0, "second");
  if (!words.isEnglish) return words.time(Math.floor(away / step[0]) * (at > now ? 1 : -1), UNITS[step[1]]);
  const count = `${Math.floor(away / step[0])}${step[1]}`;
  return at > now ? `in ${count}` : `${count} ago`;
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isEmpty = (value) => value === null || value === undefined || value === "";
const spaced = (key) => cleanText(key).replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
const many = (count, one, more) => `${cleanText(count)} ${count === 1 ? one : more}`;
const nameOf = (value) => value.username ?? value.name ?? value.label ?? (value.id === undefined ? "" : `#${value.id}`);

const same = (text) => text;

/** The start of a long post's lines, for a list. */
function folded(lines, id) {
  let left = LONG_CHARS;
  const kept = [];
  for (const line of lines.slice(0, LONG_LINES)) {
    const size = stripVTControlCharacters(line).length;
    if (size > left) {
      if (left > 0) kept.push(wrap(line, left)[0].trimEnd());
      break;
    }
    kept.push(line);
    left -= size;
  }
  return [...kept, `... there's more: post ${id}`];
}

/** `looks`: with bold, colours and a post's own markup. `me`: the id of who's looking. `site`: makes links to click. `isExact`: whole dates. `hasIcons`: with Nerd Font icons. */
export function makeShow({ now, spoilers = false, looks = false, me, words = ENGLISH, site, isExact = false, hasIcons = false }) {
  const [bold, dim] = looks ? [boldLook, dimLook] : [same, same];
  const image = (name) => icon(name, hasIcons);
  const text = (value) => cleanText(spoilers ? value : maskSpoilers(String(value)));
  const ago = (value) => relativeTime(value, now, words, isExact);
  const say = (key, english) => text(words.say(`render.${key}`, english));
  /** "3 likes", or in another language what the website says: a whole text, or its button's word. */
  const count = (key, number, one, more) => (words.isEnglish ? many(number, one, more) : text(words.many(key, number, many(number, one, more))));
  const label = (key, number, one, more) => (words.isEnglish ? many(number, one, more) : `${say(key, more)}: ${cleanText(number)}`);
  const scalar = (key, value) => {
    if (typeof value === "boolean") return value ? "yes" : "no";
    if (TIME_KEY.test(key) && (typeof value === "string" || value > 1e9)) return ago(value);
    return text(value);
  };
  const indented = (lines) => lines.map((line) => (line ? `  ${line}` : line));

  const poll = (value) => [
    text(value.question ?? ""),
    ...(value.options ?? []).map(({ id, label: name, count: votes }) =>
      `[${text(id)}] ${text(name)} (${count("polls.total", votes, "vote", "votes")})${value.viewerOption === id ? " <- you" : ""}`),
    ...(value.closed ? ["closed"] : value.closesAt ? [`closes ${ago(value.closesAt)}`] : []),
  ];

  const isOutside = (value) => isObject(value) && isObject(value.actor) && typeof value.apId === "string" && typeof value.text === "string";
  // On one line, so nobody can make up more of the forum's lines.
  const onOneLine = (value) => text(value).split(/\s+/).filter(Boolean).join(" ");
  /** A post from another fediverse server. Always plain text, like on the website. */
  const outside = (value) => [
    `${bold(`outside #${text(value.id)} ${onOneLine(value.actor.name)} (@${onOneLine(value.actor.handle)})`)}${dim([
      "", value.board && text(value.board), value.createdAt && ago(value.createdAt), value.status && value.status !== "visible" && text(value.status),
      value.replies && `${many(value.replies, "answer", "answers")}: outside answers ${text(value.id)}`,
    ].filter((part, index) => part || !index).join(" · "))}`,
    ...indented([...(value.title ? [onOneLine(value.title)] : []), ...text(value.text).split("\n")]),
    `  link: ${onOneLine(value.apId)}`,
  ];
  const isPost = (value) => isOutside(value) || (isObject(value) && value.id !== undefined && (typeof value.body === "string" || typeof value.excerpt === "string"));
  const post = (value, deep, starter, isListed = false) => {
    if (isOutside(value)) return outside(value);
    const by = isObject(value.author) ? value.author : { username: value.author };
    const author = `${by.role === "owner" ? "👑 " : ""}${looks ? tint(text(nameOf(by) ?? ""), by.profileAccent) : text(nameOf(by) ?? "")}${by.flair ? ` (${text(by.flair)})` : ""}`;
    const isYou = { like: "you liked it", dislike: "you disliked it" }[value.viewerReaction];
    const replies = value.replyCount ?? value.subReplyCount ?? (typeof value.replies === "number" ? value.replies : undefined);
    const likes = value.likeCount ?? value.likes;
    const body = value.body ?? value.excerpt;
    // A new member's links are only text, like on the website.
    const lines = looks ? drawText(body, { spoilers, site, isPlain: by.isNew === true && !["owner", "admin"].includes(by.role) }) : text(body).split("\n");
    const isLong = body.length > LONG_CHARS || body.split("\n").length > LONG_LINES;
    const facts = [
      value.rank && text(words.say("feed.suggestionRank", "rank {rank} by votes", { rank: value.rank })),
      value.isAnswer && text(words.say("solved.answer", "the answer")),
      by.id !== undefined && by.id === starter && say("threadAuthor", "author"), by.id !== undefined && by.id === me && say("you", "you"),
      by.role !== "member" && by.role && text(by.role), by.isNew && (words.isEnglish ? "new here" : say("newMember", "new here")), by.cakeday && "cake day 🍰", by.earlyV2 && "early v2", isObject(value.parent) && `reply to #${text(value.parent.id)}`,
      value.board && image("board") + text(value.board), value.createdAt && ago(value.createdAt), value.editedAt && (words.isEnglish ? "edited" : say("edited", "edited")),
      likes && image("like") + label("like", likes, "like", "likes"), value.dislikeCount && image("dislike") + label("dislike", value.dislikeCount, "dislike", "dislikes"),
      replies && image("reply") + count("counts.replies", replies, "reply", "replies"), value.viewCount && image("views") + label("views", value.viewCount, "view", "views"), isYou, value.suggestionStatus && say(value.suggestionStatus, value.suggestionStatus),
      ...["pinned", "locked", "unlisted", "hidden", "solved"].filter((key) => value[key] === true || value[`${key}At`]).map((key) => image(key) + (key === "pinned" ? say(key, key) : key)),
      value.slowModeSeconds && `slow mode ${text(value.slowModeSeconds)}s`,
      value.visibility && value.visibility !== "public" && text(value.visibility),
    ].filter(Boolean);
    return [
      `${bold(`#${text(value.id)}${author ? ` ${author}` : ""}`)}${facts.length ? dim(` · ${facts.join(" · ")}`) : ""}`,
      ...(isObject(value.notice) ? [`  notice: ${text(value.notice.text ?? spaced(value.notice.type.replaceAll("_", " ")))}`] : []),
      ...indented(isListed && isLong ? folded(lines, text(value.id)) : lines),
      ...(value.tags?.length && isObject(value.tags[0]) ? [`  tags: ${value.tags.map(({ slug }) => `#${text(slug)}`).join(" ")}`] : []),
      ...(value.translatedFrom ? [dim(`  ${text(words.say("autoTranslate.translatedByAi", "translated by AI from {language}", { language: value.translatedFrom }))} · the original: post ${text(value.id)} --original`)] : []),
      ...(value.featuredLink ? [`  link: ${text(value.featuredLink)}`] : []),
      ...indented((value.attachments ?? []).map((one) => `${image("picture")}[${one.mime === POLY_WORLD ? "Polytoria world" : "picture"} ${text(one.id ?? one.url ?? "")}]${one.awaiting ? ` ${say("imageAwaitingReview", "image awaiting review")}` : ""}`)),
      ...(isObject(value.poll) ? indented(poll(value.poll)) : []),
      ...(value.latestReplies ?? []).slice(0, 3).map((reply) => dim(`  > ${text(reply.authorUsername)}: ${(looks && !spoilers ? cleanText(plainWords(String(reply.snippet))) : text(reply.snippet).replace(/\s+/g, " "))}`)),
      ...(Array.isArray(value.replies) && value.replies.length ? ["", ...list(value.replies, deep + 1, by.id)] : []),
      ...(value.outside?.items?.length || value.outside?.likes ? ["", bold(`from other servers${value.outside.likes ? ` · ${many(value.outside.likes, "like", "likes")}` : ""}`), ...list(value.outside.items, deep + 1)] : []),
      ...(isEmpty(value.repliesNextBefore) ? [] : ["", dim(`there are older replies: replies ${text(value.id)} --before ${text(value.repliesNextBefore)}`)]),
    ];
  };

  /** A small thing on one line: "#3 · name: x · at: 2h ago". */
  const oneLine = (value) => Object.entries(value)
    .filter(([key, one]) => !HIDDEN_KEYS.has(key) && !isEmpty(one) && !(Array.isArray(one) && !one.length))
    .map(([key, one]) => {
      if (key === "id") return `#${text(one)}`;
      if (isObject(one)) return `${spaced(key)}: ${text(nameOf(one) || oneLine(one))}`;
      if (Array.isArray(one)) return `${spaced(key)}: ${one.map((part) => (isObject(part) ? `(${oneLine(part)})` : scalar(key, part))).join(", ")}`;
      return `${spaced(key)}: ${scalar(key, one).replaceAll("\n", " ")}`;
    }).join(" · ");

  const list = (values, deep, starter) => values.flatMap((value, index) => {
    if (isPost(value)) return [...(index ? [""] : []), ...(value.isFirstNew ? [dim(text(words.say("catchUp.divider", "new since you were last here")))] : []), ...post(value, deep, starter, deep === 0)];
    return [isObject(value) ? `- ${oneLine(value)}` : `- ${text(value)}`];
  });

  const object = (value, deep) => Object.entries(value).flatMap(([key, one]) => {
    if (HIDDEN_KEYS.has(key) || isEmpty(one) || key === "nextBefore" || key === "nextCursor") return [];
    if (Array.isArray(one) && one.length && !one.some(isObject)) return [`${spaced(key)}: ${one.map(text).join(", ")}`];
    if (Array.isArray(one)) return one.length ? [bold(`${spaced(key)}:`), ...indented(list(one, deep + 1))] : [`${spaced(key)}: none`];
    if (isObject(one)) {
      if (!Object.keys(one).length) return [`${spaced(key)}: none`];
      if (deep >= MAX_DEEP) return [`${spaced(key)}: ${oneLine(one)}`];
      return [bold(`${spaced(key)}:`), ...indented(isPost(one) ? post(one, deep + 1) : object(one, deep + 1))];
    }
    const shown = scalar(key, one);
    return shown.includes("\n") ? [`${spaced(key)}:`, ...indented(shown.split("\n"))] : [`${spaced(key)}: ${shown}`];
  });

  /** How to see what comes after this. */
  const more = (value) => {
    if (!isObject(value)) return [];
    if (!isEmpty(value.nextBefore)) return ["", dim(`there's more: --before ${text(value.nextBefore)}`)];
    if (!isEmpty(value.nextCursor)) return ["", dim(`there's more: --cursor ${text(value.nextCursor)}`)];
    if ((value.hasMore === true || value.more === true) && Number.isInteger(value.page)) return ["", dim(`there's more: --page ${value.page + 1}`)];
    return [];
  };

  return (value, starter) => {
    if (Array.isArray(value)) return value.length ? list(value, 0) : ["nothing here."];
    if (!isObject(value)) return isEmpty(value) ? ["done."] : [text(value)];
    if (isPost(value)) return post(value, 0, starter);
    // The report on a removal request: the text has everything in `fields`.
    if (typeof value.text === "string" && isObject(value.fields)) return text(value.text).split("\n");
    // An answer that's one list needs no heading.
    const keys = Object.keys(value).filter((key) => !["nextBefore", "nextCursor", "hasMore", "more", "page"].includes(key));
    const only = keys.length === 1 && Array.isArray(value[keys[0]]) ? value[keys[0]] : null;
    const lines = only ? (only.length ? list(only, 0) : ["nothing here."]) : object(value, 0);
    return [...(lines.length ? lines : ["done."]), ...more(value)];
  };
}
