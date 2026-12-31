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
// The rest of an old forum's addresses (old-paths.js reads topics and posts):
// boards, people, pictures, front pages, and which reply or page of a topic was
// meant. api/import/old-links.js looks up what it all became.
//
// The forms are the ones of the open programs' own routes, and for the paid
// ones those that public guides and open converters show, looked up 2026-12-31:
// https://github.com/phpbb/phpbb/blob/master/phpBB/viewtopic.php
// https://github.com/mybb/mybb/blob/feature/inc/init.php (forum-3.html, user-2.html)
// https://github.com/discourse/discourse/blob/main/config/routes.rb
// https://github.com/flarum/framework/tree/2.x/framework/core/src/Forum
// https://github.com/NodeBB/NodeBB/blob/master/src/controllers/topics.js
// https://github.com/bbpress/bbPress/tree/trunk/src/includes/core
// https://github.com/prosembler/vanilla/tree/master/applications/vanilla/controllers
// https://xenforo.com/community/threads/vbulletin-4-x-url-redirection.26935/ (vBulletin and XenForo)
import { sha1FromBase62 } from "../import-readers/discourse-markup.js";
import { readAddress, withoutFolders } from "./old-paths.js";

const N = "(\\d{1,15})";
const MAX_WORDS = 190;
/** A front page can lie in one folder, not deeper: /docs/deep/latest is something else. */
const MAX_FRONT_FOLDERS = 1;
const at = (path, end = "/?$") => new RegExp(`^${path}${end}`);

/**
 * Posts on a page, where the backup doesn't say. The settings files of MyBB (10),
 * NodeBB, Discourse and Flarum (20), bbPress (15) and Vanilla (30) say so. The
 * paid programs publish no list of theirs: those are the usual ones.
 */
const POSTS_PER_PAGE = Object.freeze({ mybb: 10, nodebb: 20, discourse: 20, flarum: 20, bbpress: 15, vanilla: 30, xenforo: 20, vbulletin: 10, burningboard: 20, invision: 20 });
const ARCHIVE_POSTS_PER_PAGE = 250; // https://www.vbulletin.com/docs/html/main/vboptions_group_archive

// ---- where in a topic ---------------------------------------------------------------

const numberIn = (text) => (/^\d{1,9}$/.test(text ?? "") ? Number(text) : 0);
const found = (pattern, text) => numberIn(pattern.exec(text)?.[1]);
const page = (...numbers) => ({ page: numbers.find(Boolean) ?? 0 });

// { number }: the reply's own number. { start }: how many posts come before it.
// { page, per }: the first one of that page, `per` when the address says how long pages are.
const POSITIONS = {
  phpbb: ({ path, query }) => ({ start: numberIn(query.get("start")) || found(/(?:\/topic|-t)\d+-s?(\d+)\.html$/, path) }),
  smf: ({ path, rest }) => ({ start: found(/[?;&]topic=\d+(?:\.|%2e)(\d+)(?=[;&]|$)/i, rest) || found(/\/topic,\d+\.(\d+)(?:\.html)?\/?$/, path) }),
  xenforo: ({ path, query }) => page(found(/\/page-(\d+)\/?$/, path), numberIn(query.get("page"))),
  mybb: ({ path, query }) => page(numberIn(query.get("page")), found(/\/thread-\d+-(?:page-)?(\d+)\.html$/, path)),
  burningboard: ({ path, query }) => page(numberIn(query.get("pageNo")), found(/\/index(\d+)\.html$/, path)),
  bbpress: ({ path, query }) => page(found(/\/page\/(\d+)\/?$/, path), numberIn(query.get("paged")), numberIn(query.get("page"))),
  // The post a discussion starts with is no comment there, so it isn't counted.
  vanilla: ({ path }) => ({ ...page(found(/\/p(\d+)\/?$/, path)), isWithoutFirst: true }),
  nodebb: ({ path, query }) => (query.has("page") ? page(numberIn(query.get("page"))) : { number: found(/\/topic\/\d+\/[^/]+\/(\d+)\/?$/, path) }),
  discourse: ({ path, query }) => numbered(found(/\/(?:[tn]\/(?!0\/\d+$)(?:(?:0|[^/]*[^/\d][^/]*)\/)?|raw\/)\d+\/(\d+)(?:\.\w+)?\/?$/, path), query),
  flarum: ({ path, query }) => numbered(found(/\/(?:d|blog)\/\d+(?:-[^/]*)?\/(\d+)\/?$/, path) || numberIn(query.get("near")), query),
  invision({ path, rest, query }) {
    const start = numberIn(query.get("st")) || found(/\/page__(?:[^/]*__)?st__(\d+)/, path) || found(/\/t\d+-(\d+)\.html$/, path) || found(/^\?t\d+-(\d+)\.html/, rest);
    return start ? { start } : page(numberIn(query.get("page")), found(/\/page[/-](\d+)\/?$/, path));
  },
  vbulletin({ path, query }) {
    const archived = found(/\/t-\d+-p-(\d+)\.html$/, path);
    if (archived) return { page: archived, per: ARCHIVE_POSTS_PER_PAGE };
    // vBSEO: /title-12-2.html is page 2 of topic 12, and /windows-7-12.html is topic 12.
    const [, topic, after] = /-t?(\d{1,15})-(\d{1,9})\.html$/.exec(path) ?? [];
    const last = Number(topic) > Number(after) ? Number(after) : 0;
    const per = numberIn(query.get("pp"));
    return { ...page(numberIn(query.get("page")), found(/\/page(\d+)\/?$/, path), found(/\/index(\d+)\.html$/, path), last), ...(per ? { per } : {}) };
  },
};

/** Discourse and Flarum number every post of a topic, and their pages go by that. */
function numbered(number, query) {
  if (number) return { number };
  const later = numberIn(query.get("page"));
  return { number: later > 1 ? (later - 1) * POSTS_PER_PAGE.discourse + 1 : 0 };
}

/** The place of a post in its old topic, from 1. `perPage` is what the backup said, if it did. */
export function placeInTopic(source, position, perPage) {
  if (position.number) return position.number;
  if (position.start) return position.start + 1;
  if (!position.page || position.page === 1) return 1;
  return (position.page - 1) * (position.per ?? perPage ?? POSTS_PER_PAGE[source]) + 1 + (position.isWithoutFirst ? 1 : 0);
}

// ---- everything else ----------------------------------------------------------------

const word = (text) => {
  const plain = (text ?? "").trim().toLowerCase();
  return plain && plain.length <= MAX_WORDS ? plain : null;
};
/** A board known by a word. "slug:" keeps it apart from the ones known by number. */
const slug = (text) => (word(text) ? `slug:${word(text)}` : null);
const slugOrNumber = ([, text]) => (/^\d+$/.test(text) ? text : slug(text));

/** /c/parent/child/3, with a filter after it or not: the number, or the words without one. */
function discourseCategory([, words]) {
  const parts = words.replace(/\.(?:rss|json)$/, "").replace(/\/l\/.*$/, "").split("/").filter(Boolean);
  if (["none", "all"].includes(parts.at(-1)) && parts.length > 1) parts.pop();
  return /^\d+$/.test(parts.at(-1) ?? "") ? parts.at(-1) : slug(parts.join("/"));
}

const IMAGE_SIZE = /-\d+x\d+(?=\.\w+$)/; // WordPress' smaller copies: x-300x200.png
const SHA1 = /(?:^|\/)([0-9a-f]{40})(?:_\d+(?:_\d+x\d+)?)?\.\w+$/i;
const UPLOADED = /\/(?:uploads|assets\/files)\/.+$/;

/** What a picture's address is known by: the start of its checksum, or its path from the uploads folder on. */
export function pictureKey(path) {
  const checksum = SHA1.exec(path)?.[1];
  if (checksum) return `sha:${checksum.slice(0, 16).toLowerCase()}`;
  const from = UPLOADED.exec(path)?.[0].replace(IMAGE_SIZE, "");
  return from && from.length <= MAX_WORDS ? from : null;
}

// Key maps hold numbers. A picture is its post and its place among that post's
// pictures (never more than 2,000, pack-pictures.js). A board is its tag, or a
// board of ours as a negative number.
const PICTURES = 2000;
const BOARDS = Object.freeze(["general", "updates"]);
export const pictureValue = (postId, index) => postId * PICTURES + index;
export const pictureFrom = (value) => ({ postId: Math.floor(value / PICTURES), index: value % PICTURES });
export const placeValue = ({ board: name, tagId }) => tagId ?? -1 - BOARDS.indexOf(name);
/** { tagId } or { board }. */
export const placeFrom = (value) => (value > 0 ? { tagId: value } : { board: BOARDS[-1 - value] ?? BOARDS[0] });

const pictureAt = ([path]) => pictureKey(path);
const picture = { kind: "file", path: /\/(?:uploads|assets\/files|secure-uploads)\/.+\.\w+$/, id: pictureAt };

/** The first of these keys of the query, when `name` in it says that this is meant. */
const asks = (name, wanted, id) => (_, { query }) => (query.get(name)?.toLowerCase() === wanted ? id.map((key) => query.get(key)).find(Boolean) : null);
const inQuery = (...names) => (_, { query }) => names.map((name) => query.get(name)).find(Boolean);
const group = (n = 1) => (match) => match[n];
const isEmpty = ({ query }) => [...query.keys()].every((name) => /^(?:s|sid|PHPSESSID)$/i.test(name));
const searched = (...names) => (_, { query }) => names.map((name) => query.get(name)).find((text) => text?.trim())?.trim().slice(0, MAX_WORDS) ?? "";
const board = (path, id = group()) => ({ kind: "place", path, id });
const member = (path, id = group()) => ({ kind: "member", path, id });
/** `kind` handle: the name in a profile's address. Name: what the person is called. */
const handle = (path, kind = "handle") => ({ kind, path, id: ([, text]) => word(text) });
const file = (path, id = group()) => ({ kind: "file", path, id });
const front = (path, when = isEmpty) => ({ kind: "front", path, when });
const search = (path, ...names) => ({ kind: "search", path, id: searched(...names) });

const INDEX = /^\/index\.php$/;
const ROOT = /^\/(?:index\.php)?$/;
const WBB = "(?:/index\\.php)?";
const semicolons = ({ rest }) => new URLSearchParams(rest.slice(1).replaceAll(";", "&"));
const smf = (kind, action, name) => ({
  kind, path: ROOT,
  id(_, address) {
    const query = semicolons(address);
    if (action && query.get("action")?.toLowerCase() !== action) return null;
    return query.get("type") === "avatar" ? null : query.get(name)?.split(".")[0];
  },
});

const RULES = {
  phpbb: [
    board(at("/viewforum\\.php", "$"), inQuery("f")),
    board(at(`/(?:forum|[^/]*-f)${N}(?:-s?\\d+)?\\.html`, "$")), // the "SEO URL" add-on
    member(at("/(?:memberlist|profile)\\.php", "$"), asks("mode", "viewprofile", ["u"])),
    { kind: "name", path: at("/memberlist\\.php", "$"), id: (match, address) => word(asks("mode", "viewprofile", ["un"])(match, address)) },
    member(at(`/(?:member|[^/]*-u)${N}\\.html`, "$")),
    file(at("/(?:download/file|download)\\.php", "$"), inQuery("id")),
    front(INDEX), search(at("/search\\.php", "$"), "keywords"),
  ],
  xenforo: [
    board(at(`/forums/(?:[^/]*\\.)?${N}(?:/[^]*)?`, "$")),
    board(at("/forums/([^/.]+)(?:/page-\\d+)?"), slugOrNumber),
    member(at(`/members/(?:[^/]*\\.)?${N}(?:/[^]*)?`, "$")),
    file(at(`/attachments/(?:[^/]*\\.)?${N}`)),
    front(INDEX), front(at("/(?:forums|whats-new(?:/[^]*)?|find-new(?:/[^]*)?)")), search(at("/search(?:/\\d+)?/search|/search/\\d+"), "q", "keywords"),
  ],
  mybb: [
    board(at("/forumdisplay\\.php", "$"), inQuery("fid")), board(at(`/forum-${N}(?:-page-\\d+|-\\d+)?\\.html`, "$")),
    member(at("/member\\.php", "$"), asks("action", "profile", ["uid"])), member(at(`/user-${N}\\.html`, "$")),
    file(at("/attachment\\.php", "$"), inQuery("aid", "thumbnail")),
    front(at("/(?:index|portal)\\.php", "$")), search(at("/search\\.php", "$"), "keywords"),
  ],
  flarum: [
    board(at("/t/([^/]+)"), slugOrNumber), handle(at("/u/([^/]+)(?:/[^]*)?", "$")), picture,
    front(at("/(?:all|index\\.php)")),
  ],
  discourse: [
    board(at("/c/(.+)"), discourseCategory), handle(at("/(?:u|users)/([^/]+?)(?:\\.json)?(?:/[^]*)?", "$")), picture,
    { kind: "file", path: at("/uploads/short-url/([0-9A-Za-z]{1,28})\\.\\w+", "$"), id: ([, name]) => pictureKey(`/${sha1FromBase62(name)}.x`) },
    front(at("/(?:latest|new|unread|hot|categories)")),
  ],
  nodebb: [
    board(at(`/category/${N}(?:/[^]*)?`, "$")), member(at(`/uid/${N}`)), handle(at("/user/([^/]+)(?:/[^]*)?", "$")), picture,
    front(at("/(?:recent|popular|unread|categories)")),
  ],
  vbulletin: [
    board(at("/forumdisplay\\.php", "$"), (_, { rest, query }) => /^\?(\d{1,15})(?:-[^&=]*)?(?=&|$)/.exec(rest)?.[1] ?? query.get("f") ?? query.get("forumid")),
    board(at(`/(?:forumdisplay\\.php|forums)/${N}(?:-[^/]*)?(?:/page\\d+)?`)), board(at(`/f-${N}(?:-p-\\d+)?\\.html`, "$")), // the archive
    board(at(`/(?:[^/]*-)?f${N}/(?:index\\d+\\.html)?`, "$")), // vBSEO
    member(at("/member\\.php", "$"), (_, { rest, query }) => /^\?(\d{1,15})(?:-[^&=]*)?(?=&|$)/.exec(rest)?.[1] ?? query.get("u") ?? query.get("userid")),
    member(at(`/(?:member\\.php|members?)/${N}(?:-[^/]*)?`)), handle(at("/members/([^/]+)\\.html", "$"), "name"),
    file(at("/attachment\\.php", "$"), inQuery("attachmentid", "id")), file(at(`/attachments/(?:[^/]*/)*${N}(?:-[^/]*|d\\d+-[^/]*)?`)), file(at("/filedata/fetch"), inQuery("id")),
    front(at("/(?:index|forum|activity)\\.php", "$")), front(at("/forums?")), search(at("/search\\.php", "$"), "query"),
  ],
  burningboard: [
    board(at(`${WBB}/[Bb]oard/${N}(?:-[^/]*)?`)), board(at(`/board${N}-[^/]*?(?:\\.html|/(?:index\\d+\\.html)?)?`, "$")), board(INDEX, inQuery("boardID")),
    member(at(`${WBB}/[Uu]ser/${N}(?:-[^/]*)?`)), member(INDEX, inQuery("userID")),
    file(at(`${WBB}/[Aa]ttachment/${N}(?:-[^/]*)?`)), file(INDEX, inQuery("attachmentID")),
    // Version 2
    board(at("/board\\.php", "$"), inQuery("boardid")), member(at("/profile\\.php", "$"), inQuery("userid")),
    front(INDEX), front(INDEX, ({ rest }) => /^\?page=Index$/i.test(rest)), front(at(`${WBB}/[Bb]oard-?[Ll]ist`)), search(at(`${WBB}/[Ss]earch(?:-[Rr]esult)?`), "q"),
  ],
  smf: [
    smf("place", null, "board"), board(at(`${WBB}/board,${N}(?:\\.\\d+)?(?:\\.html)?`)),
    smf("member", "profile", "u"), smf("file", "dlattach", "attach"),
    front(INDEX), front(INDEX, ({ rest }) => /^\?action=(?:forum|recent|unread)$/i.test(rest)),
    { kind: "search", path: INDEX, id: (_, address) => (/^search2?$/i.test(semicolons(address).get("action") ?? "") ? semicolons(address).get("search")?.trim().slice(0, MAX_WORDS) ?? "" : null) },
  ],
  invision: [
    board(ROOT, inQuery("showforum")), board(ROOT, asks("act", "sf", ["f"])), board(ROOT, asks("controller", "forums", ["id"])), board(at(`${WBB}/forum/${N}(?:-[^/]*)?(?:/[^]*)?`, "$")), board(at(`/lofiversion/index\\.php/f${N}(?:-\\d+)?\\.html`, "$")),
    board(at("/lofiversion/index\\.php", "$"), (_, { rest }) => /^\?f(\d{1,15})(?:-\d+)?\.html/.exec(rest)?.[1]),
    member(ROOT, inQuery("showuser")), member(ROOT, asks("act", "profile", ["MID", "mid"])), member(ROOT, asks("controller", "profile", ["id"])), member(at(`${WBB}/(?:user|profile)/${N}(?:-[^/]*)?(?:/[^]*)?`, "$")),
    file(ROOT, inQuery("attach_id")), file(ROOT, asks("act", "attach", ["id"])), file(/\/attachment\.php$/, inQuery("id")),
    front(INDEX), front(at("/(?:forums|discover(?:/[^]*)?)")), search(at("/search"), "q", "search_term"),
  ],
  vanilla: [
    board(at("/categor(?:y|ies)/([^/]+)(?:/p\\d+)?"), slugOrNumber), board(at("/(?:forumdisplay|viewforum)\\.php", "$"), inQuery("f")),
    member(at(`/profile/(?:[a-z]+/)?${N}(?:/[^]*)?`, "$")), handle(at("/profile/([^/]+)"), "name"), picture,
    front(at("/(?:discussions(?:/p\\d+)?|categories|activity)")), search(at("/search"), "Search"),
  ],
  bbpress: [
    // Boards go by their whole path here, /forums/forum/parent/child, like topics do.
    { kind: "place", path: /^\/(.+?)(?:\/page\/\d+)?\/?$/, id: ([, path]) => slug(path) },
    { kind: "place", path: ROOT, id: (_, { query }) => (query.get("forum") ? slug(`?forum=${query.get("forum")}`) : null) },
    handle(at("/users/([^/]+)(?:/[^]*)?", "$")), picture,
    // bbPress 1.x
    board(at("/forum\\.php", "$"), inQuery("id")), board(at(`/forum/${N}(?:/page/\\d+)?`)), member(at("/profile\\.php", "$"), inQuery("id")), member(at(`/profile/${N}(?:/[^]*)?`, "$")),
    front(at("/forums")), front(INDEX), { kind: "search", path: at("/search/([^/]+)"), id: ([, text]) => text.replaceAll("+", " ").trim() },
  ],
};
const NUMBERED = new Set(["place", "member", "file"]);
const isNumber = (text) => /^\d{1,15}$/.test(text);

function guessesBy(rules, path, address) {
  return rules.flatMap(({ kind, path: shape, id: idOf, when }) => {
    const match = shape.exec(path);
    if (!match || (when && !when(address))) return [];
    const id = idOf ? idOf(match, address) : "";
    if (id === null || id === undefined) return [];
    if (isNumber(id) && NUMBERED.has(kind)) return [{ kind, id: String(Number(id)) }];
    // Text that is no number is only an id where the rule made it one.
    return kind === "member" || (kind === "place" && !id.startsWith("slug:")) || (kind === "file" && !/^(?:sha:|\/)/.test(id)) ? [] : [{ kind, id }];
  });
}

/**
 * What an address may have meant on an old forum of these kinds, other than a
 * topic or a post: [{ source, kind, id }], best guess first. Kinds are place, member,
 * handle, name, file, front and search.
 */
export function oldPageGuesses(pathname, search, sources) {
  const address = readAddress(pathname, search);
  if (!address) return [];
  const path = address.path.replace(/^.*\/archive\/index\.php(?=\/)/, "");
  const guesses = sources.filter((source) => Object.hasOwn(RULES, source))
    .flatMap((source) => withoutFolders(path).flatMap((shorter, dropped) => guessesBy(RULES[source], shorter, address)
      .filter(({ kind }) => kind !== "front" || dropped <= MAX_FRONT_FOLDERS).map((guess) => ({ source, ...guess }))));
  return [...new Map(guesses.map((guess) => [`${guess.source}:${guess.kind}:${guess.id}`, guess])).values()];
}

/** Which post of its topic an address asks for: { number }, { start } or { page }. Null for the first. */
export function oldPosition(pathname, search, source) {
  const address = Object.hasOwn(POSITIONS, source) ? readAddress(pathname, search) : null;
  const position = address && POSITIONS[source](address);
  return position && (position.number > 1 || position.start > 0 || position.page > 1) ? position : null;
}
