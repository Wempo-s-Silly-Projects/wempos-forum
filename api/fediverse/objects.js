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

// What may leave the forum, and how it looks when it does.
//
// THE federation gate is federatableSql: a post federates only if it, its
// parent and its root are each public, not staged, not held for approval,
// not in an unlisted thread, and written by a member who is not actively
// banned, old enough (memberOldEnoughSql), not hiding their profile,
// not waiting for account approval, and who said yes to it before writing it. Every object, actor and activity the forum
// serves or sends is loaded through it, so nothing private can be rendered
// for the fediverse by mistake. Whispers live in their own table and are
// never read here.
import { boardNamed, isStaffOnlyBoard } from "../core/boards.js";
import { db } from "../core/db.js";
import { isModuleOn } from "../core/modules.js";
import { LOGIN_REQUIRED_SETTING } from "../core/login-required.js";
import { hiddenProfileSql } from "../core/post-flags.js";
import { getSetting, storedKey } from "../core/settings.js";
import { maskSpoilers } from "../core/spoilers.js";
import { ACTIVE_BAN_SQL } from "../core/visibility.js";
import { AP_CONTEXT, FEDIVERSE_MODULE, PUBLIC_AUDIENCE, RECALLING_SQL, SECURITY_CONTEXT, sha256Base64, siteKey } from "./core.js";

export const isFederatedBoard = (board) => boardNamed(board) !== null;

// Everybody starts as out and has to say yes (fedi_member_prefs.opt_out = 0).
// They're asked, with nothing picked for them. Don't make anybody start as in:
// whose posts are missing out there would then tell who is under age, and age
// groups are never shown (member-facts.js).
const saidYesSql = (col, before = "") =>
  "EXISTS (SELECT 1 FROM fedi_member_prefs fp WHERE fp.user_id = " + col + " AND fp.opt_out = 0" + before + ")";

const TEENS_SETTING = "fediverse_teens";
const TEENS_SQL = `EXISTS (SELECT 1 FROM site_settings fts WHERE fts.key = '${storedKey(TEENS_SETTING)}' AND fts.value = 'true')`;

/** May this member decide? 18 or older, or 13 and up where the owner says so. Not without an age on file. */
export const memberOldEnoughSql = (col) =>
  "(NOT EXISTS (SELECT 1 FROM kid_accounts fk WHERE fk.user_id = " + col + ")" +
  " AND EXISTS (SELECT 1 FROM member_facts fm WHERE fm.user_id = " + col +
  " AND (fm.age_bracket = '18+' OR (fm.age_bracket IN ('13-15', '16-17') AND " + TEENS_SQL + "))))";

/** Has this member still to be asked? */
export async function hasToAnswer(env, userId) {
  // The copies kept in memory will do: this only decides who sees a box.
  if (!(await isModuleOn(env, FEDIVERSE_MODULE)) || await getSetting(env, LOGIN_REQUIRED_SETTING)) return false;
  const { yes } = await db(env).prepare(
    "SELECT (NOT EXISTS (SELECT 1 FROM fedi_member_prefs WHERE user_id = ?1) AND NOT " + RECALLING_SQL + " AND " + memberOldEnoughSql("?1") + ") AS yes",
  ).bind(userId).first();
  return Boolean(yes);
}

/** After the owner changed a setting: the teens' posts out there, and what hangs under them, are looked at again at once. */
export async function recheckAfterSetting(env, key) {
  if (key === TEENS_SETTING) await db(env).prepare("UPDATE fedi_ledger SET checked_at = 0 WHERE state = 'live'").run();
}

// Bind-free: is the member whose id is `col` allowed to federate?
export function memberFederatesSql(col) {
  return "(NOT " + ACTIVE_BAN_SQL(col) +
    " AND " + memberOldEnoughSql(col) +
    " AND " + saidYesSql(col) +
    " AND NOT EXISTS (SELECT 1 FROM user_approvals fa WHERE fa.user_id = " + col + " AND fa.status <> 'approved')" +
    " AND NOT " + hiddenProfileSql(col) + ")";
}

const levelSql = (alias) =>
  "(" + alias + ".visibility = 'public' AND " + alias + ".staged_at IS NULL" +
  " AND NOT EXISTS (SELECT 1 FROM post_approvals fpa WHERE fpa.post_id = " + alias + ".id AND fpa.status <> 'approved')" +
  " AND NOT EXISTS (SELECT 1 FROM site_settings fus WHERE fus.key = 'unlisted.' || " + alias + ".id)" +
  // Only what they wrote after saying yes.
  " AND " + saidYesSql(alias + ".author_id", " AND fp.updated_at < " + alias + ".created_at") +
  " AND " + memberFederatesSql(alias + ".author_id") + ")";

// Bind-free predicate on a posts alias: the post and its whole chain federate.
// None do while the owner takes them all back.
export function federatableSql(alias) {
  return "(NOT " + RECALLING_SQL + " AND " + levelSql(alias) + " AND (" + alias + ".parent_id IS NULL OR EXISTS (SELECT 1 FROM posts fc1 " +
    "WHERE fc1.id = " + alias + ".parent_id AND " + levelSql("fc1") +
    " AND (fc1.parent_id IS NULL OR EXISTS (SELECT 1 FROM posts fc2 WHERE fc2.id = fc1.parent_id AND " +
    levelSql("fc2") + ")))))";
}

const FED_POST_SELECT =
  "SELECT p.id, p.author_id, u.username, p.parent_id, COALESCE(pp.parent_id, p.parent_id, p.id) AS root_id, " +
  "pp.author_id AS parent_author_id, COALESCE(pr.board, pp.board, p.board) AS board, p.body, p.created_at, p.edited_at " +
  "FROM posts p JOIN users u ON u.id = p.author_id LEFT JOIN posts pp ON pp.id = p.parent_id " +
  "LEFT JOIN posts pr ON pr.id = pp.parent_id ";

// The posts among `ids` that may federate right now (the rest are left out).
export async function loadFederatable(env, ids) {
  const out = new Map();
  if (ids.length === 0) return out;
  const { results = [] } = await db(env).prepare(
    FED_POST_SELECT + "WHERE p.id IN (SELECT value FROM json_each(?)) AND " + federatableSql("p") + " LIMIT 100",
  ).bind(JSON.stringify(ids.slice(0, 100))).all();
  for (const row of results) out.set(Number(row.id), { ...row, id: Number(row.id), author_id: Number(row.author_id), root_id: Number(row.root_id) });
  return out;
}

export async function loadOneFederatable(env, id) {
  return (await loadFederatable(env, [id])).get(id) ?? null;
}

export async function loadFederatingMember(env, by) {
  const where = by.id !== undefined ? "u.id = ?" : "u.username_key = lower(?)";
  const row = await db(env).prepare(
    "SELECT u.id, u.username, u.created_at FROM users u WHERE " + where + " AND " + memberFederatesSql("u.id") + " LIMIT 1",
  ).bind(by.id !== undefined ? by.id : String(by.username ?? "")).first();
  return row ? { id: Number(row.id), username: String(row.username), created_at: Number(row.created_at) } : null;
}

// --- ids --------------------------------------------------------------------

export const siteActorId = (origin) => origin + "/ap/actor";
export const boardActorId = (origin, board) => origin + "/ap/c/" + board;
export const memberActorId = (origin, id) => origin + "/ap/u/" + id;
export const postObjectId = (origin, id) => origin + "/ap/p/" + id;
export const keyIdFor = (actorId) => actorId + "#main-key";

// --- text -------------------------------------------------------------------

const escapeHtml = (text) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"'()]+[^\s<>"'().,!?;:]/g;

// Plain text (forum markdown or flattened remote text) to small, safe HTML:
// paragraphs, line breaks and links. Everything else stays literal text.
export function textToHtml(text) {
  return text.trim().split(/\n{2,}/).filter((part) => part.trim()).map((part) => {
    let html = "";
    let cursor = 0;
    for (const match of part.matchAll(URL_IN_TEXT)) {
      const start = match.index ?? 0;
      html += escapeHtml(part.slice(cursor, start));
      const href = escapeHtml(match[0]);
      html += '<a href="' + href + '" rel="nofollow noopener noreferrer">' + href + "</a>";
      cursor = start + match[0].length;
    }
    html += escapeHtml(part.slice(cursor));
    return "<p>" + html.replace(/\n/g, "<br>") + "</p>";
  }).join("");
}

const ENTITIES = new Map(Object.entries({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }));

const TAG_NAME = /^<(\/?)([a-z][a-z0-9]*)/i;
const HREF = /\shref\s*=\s*"([^"]*)"/i;
const BLOCK_END = /^(?:p|div|li|h[1-6]|blockquote|pre)$/;
const MAX_LINK_CHARS = 2000;

// A link's label, plus its address when the label doesn't already show it.
function linkText(label, href) {
  if (href.length > MAX_LINK_CHARS) return label;
  const shown = label.length <= MAX_LINK_CHARS && (label.includes(href) || href.includes(label.replace(/^[@#!]/, "")));
  return shown ? label : label + " (" + href + ")";
}

// Drops the tags in one pass over the text. Strangers send this, so no
// pattern here may look ahead past the next "<" or ">": the cost has to stay
// in line with the length (tests/fediverse-text.test.js).
function dropTags(html) {
  let out = "";
  let cursor = 0;
  let link = null;
  for (const match of html.matchAll(/<[^<>]*>/g)) {
    out += html.slice(cursor, match.index);
    cursor = match.index + match[0].length;
    const [, slash, rawName = ""] = TAG_NAME.exec(match[0]) ?? [];
    const name = rawName.toLowerCase();
    if (name === "br") out += "\n";
    else if (slash && BLOCK_END.test(name)) out += "\n\n";
    else if (name === "a" && !slash) {
      const href = HREF.exec(match[0])?.[1];
      link = href === undefined ? null : { href, at: out.length };
    } else if (name === "a" && link) {
      out = out.slice(0, link.at) + linkText(out.slice(link.at), link.href);
      link = null;
    }
  }
  return out + html.slice(cursor);
}

// Remote HTML to plain text: block ends become line breaks, links keep their
// address in brackets when the text differs, every tag is dropped. Never
// rendered as HTML again, only as text.
export function htmlToText(html, cap) {
  const withBreaks = dropTags(html.slice(0, cap * 4));
  const decoded = withBreaks.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z0-9]+);/gi, (all, code) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES.get(code.toLowerCase()) ?? all;
  });
  // eslint-disable-next-line no-control-regex -- strip control characters from remote text
  return decoded.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, cap);
}

// A thread's title is its first line (the forum's own rule, see discovery.js).
export function splitTitle(body) {
  const masked = maskSpoilers(body);
  const lines = masked.split("\n");
  const index = lines.findIndex((line) => line.trim());
  const title = index >= 0 ? (lines[index] ?? "").trim().replace(/^#+\s*/, "").slice(0, 200) : "";
  const rest = index >= 0 ? lines.slice(index + 1).join("\n").trim() : "";
  return { title: title || "Post", rest };
}

export async function contentHash(post) {
  return (await sha256Base64(post.board + "\n" + String(post.parent_id) + "\n" + post.body)).slice(0, 24);
}

// --- actors -----------------------------------------------------------------

async function publicKeyBlock(env, actorId) {
  const key = await siteKey(env);
  return { id: keyIdFor(actorId), owner: actorId, publicKeyPem: key ? key.publicPem : "" };
}

export async function siteActor(env, origin, name) {
  const id = siteActorId(origin);
  return {
    "@context": [AP_CONTEXT, SECURITY_CONTEXT],
    id, type: "Application", preferredUsername: new URL(origin).host, name,
    inbox: id + "/inbox", outbox: id + "/outbox", url: origin + "/",
    manuallyApprovesFollowers: true,
    endpoints: { sharedInbox: origin + "/ap/inbox" },
    publicKey: await publicKeyBlock(env, id),
  };
}

export async function boardActor(env, origin, board) {
  const id = boardActorId(origin, board);
  const head = boardNamed(board);
  return {
    "@context": [AP_CONTEXT, SECURITY_CONTEXT, { lemmy: "https://join-lemmy.org/ns#", postingRestrictedToMods: "lemmy:postingRestrictedToMods" }],
    id, type: "Group", preferredUsername: board, name: head ? head.label : board,
    summary: head ? textToHtml(head.blurb) : "", source: head ? { content: head.blurb, mediaType: "text/markdown" } : undefined,
    inbox: id + "/inbox", outbox: id + "/outbox", followers: id + "/followers", featured: id + "/featured",
    attributedTo: id + "/moderators", url: origin + "/c/" + board,
    manuallyApprovesFollowers: false, discoverable: true, sensitive: false,
    postingRestrictedToMods: isStaffOnlyBoard(board),
    endpoints: { sharedInbox: origin + "/ap/inbox" },
    publicKey: await publicKeyBlock(env, id),
  };
}

export async function memberActor(env, origin, member) {
  const id = memberActorId(origin, member.id);
  return {
    "@context": [AP_CONTEXT, SECURITY_CONTEXT],
    id, type: "Person", preferredUsername: member.username, name: member.username,
    inbox: id + "/inbox", outbox: id + "/outbox", followers: id + "/followers",
    url: origin + "/users/" + encodeURIComponent(member.username),
    manuallyApprovesFollowers: true, discoverable: false, indexable: false,
    published: new Date(member.created_at * 1000).toISOString(),
    endpoints: { sharedInbox: origin + "/ap/inbox" },
    publicKey: await publicKeyBlock(env, id),
  };
}

// --- objects and activities ---------------------------------------------------

export function postObject(origin, post) {
  const id = postObjectId(origin, post.id);
  const group = boardActorId(origin, post.board);
  const author = memberActorId(origin, post.author_id);
  const published = new Date(post.created_at * 1000).toISOString();
  const updated = post.edited_at ? new Date(post.edited_at * 1000).toISOString() : undefined;
  const base = {
    id, attributedTo: author, to: [PUBLIC_AUDIENCE, group], cc: [group + "/followers"], audience: group,
    published, updated, url: origin + "/posts/" + post.root_id + (post.parent_id ? "#reply-" + post.id : ""),
    sensitive: false,
  };
  if (post.parent_id === null) {
    const { title, rest } = splitTitle(post.body);
    const text = rest || maskSpoilers(post.body);
    return {
      ...base, type: "Page", name: title, content: textToHtml(text), mediaType: "text/html",
      source: { content: text, mediaType: "text/markdown" }, commentsEnabled: true, stickied: false,
      replies: id + "/replies",
    };
  }
  const text = maskSpoilers(post.body);
  const inReplyTo = postObjectId(origin, post.parent_id);
  return {
    ...base, type: "Note", inReplyTo, context: postObjectId(origin, post.root_id),
    content: textToHtml(text), mediaType: "text/html", source: { content: text, mediaType: "text/markdown" },
    cc: [group + "/followers", ...(post.parent_author_id ? [memberActorId(origin, post.parent_author_id)] : [])],
  };
}

export function withContext(activity) {
  return { "@context": AP_CONTEXT, ...activity };
}

// Every outgoing activity has a stable id under /ap/a/... that the forum can
// answer again (verbs: create, update, delete, announce, accept, reject, block).
export function activityId(origin, verb, key) {
  return origin + "/ap/a/" + verb + "/" + key;
}

export function wrapForGroup(origin, board, inner, key) {
  const group = boardActorId(origin, board);
  return withContext({
    id: activityId(origin, "announce", key), type: "Announce", actor: group,
    to: [PUBLIC_AUDIENCE], cc: [group + "/followers"], audience: group, object: inner,
    published: new Date().toISOString(),
  });
}

export function createActivity(origin, post, verb, version) {
  const object = postObject(origin, post);
  return {
    id: activityId(origin, verb.toLowerCase(), post.id + "-" + version),
    type: verb, actor: object.attributedTo, to: object.to, cc: object.cc,
    audience: object.audience, object, published: new Date().toISOString(),
  };
}

export function deleteActivity(origin, postId, authorId, board, version) {
  const group = boardActorId(origin, board);
  const id = postObjectId(origin, postId);
  return {
    id: activityId(origin, "delete", postId + "-" + version), type: "Delete",
    actor: memberActorId(origin, authorId), to: [PUBLIC_AUDIENCE, group], cc: [group + "/followers"], audience: group,
    object: { id, type: "Tombstone" },
  };
}
