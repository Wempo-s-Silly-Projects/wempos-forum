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
// Makes one ready-made page: asks the forum's own Worker for the address, as a
// guest with no cookie, and keeps what every guest would get. All the rules
// about who may see what stay where they are; this only stores the answer.
//
// `answer(request)` asks this Worker. null means there's nothing to store: the
// address then has no file and is answered as always.
import { ANCHOR } from "../boot-island.js";
import { configuredOrigin } from "../core/site.js";
import { escapeAttribute } from "../core/escape.js";
import { AP_CONTENT_TYPE, federationLive } from "../fediverse/core.js";
import { boardActorId, memberActorId, postObjectId } from "../fediverse/objects.js";
import { markReady } from "./mark.js";
import { mentionsOf } from "./mentions.js";

// A browser, so the page brings its answers along (boot-island.js).
const HEADERS = Object.freeze({ "User-Agent": "Mozilla/5.0 (compatible) Firefox/140.0", Accept: "text/html,application/xhtml+xml", "Accept-Language": "en" });
const HTML = "text/html; charset=utf-8";
const JSON_FILE = "application/json; charset=utf-8";
const ISLAND = /<script type="application\/json" id="boot-data">([\s\S]*?)<\/script>/;
// A guest's own answers, never everybody's.
const NOT_SHARED = [/^\/api\/presence\b/, /^\/api\/me\b/];
const PICTURE = /\/api\/(?:avatars\/\d+|attachments\/[\w-]+|gifs\/[\w-]+|emoji\/i\/[\w-]+)(?:\?v=[\w%.:-]+)?/g;
const PICTURE_TYPE = /^image\/(?:png|jpeg|webp|gif)$/;
const FEED = /\.(?:xml|txt)$/;
const SHORTCODE = /:([a-z0-9_]{2,32}):/g;
const MOST_FURTHER_PAGES = 200;
const escapeIsland = (json) => json.replace(/[<>&\u2028\u2029]/g, (character) => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"));

/** The file an address is served from. Cloudflare serves /posts/1 from posts/1.html. */
export const filePath = (address) => (address === "/" ? "/index.html" : FEED.test(address) || address.startsWith("/api/") || address.startsWith("/ready/") ? address : address + ".html");

const originOf = (env) => configuredOrigin(env.SITE_ORIGIN) || "https://forum.invalid";

function ask(address, env, answer, headers = HEADERS) {
  return answer(markReady(new Request(originOf(env) + address, { headers })));
}

async function askJson(address, env, answer) {
  const reply = await ask(address, env, answer, { ...HEADERS, Accept: "application/json", "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", "Sec-Fetch-Dest": "empty" });
  if (reply.status !== 200 || !(reply.headers.get("Content-Type") ?? "").includes("json")) {
    await reply.body?.cancel();
    return null;
  }
  return { s: 200, t: reply.headers.get("Content-Type"), b: await reply.text() };
}

/** Every further page of a thread: older replies, and the replies to its replies. */
async function furtherReplies(id, first, env, answer) {
  const found = {};
  const waiting = first.repliesNextBefore ? [`/api/posts/${id}/replies?before=${first.repliesNextBefore}`] : [];
  const under = (replies) => (replies ?? []).filter(({ subReplyCount }) => subReplyCount > 0).map((reply) => `/api/posts/${reply.id}/replies`);
  waiting.push(...under(first.replies));
  while (waiting.length && Object.keys(found).length < MOST_FURTHER_PAGES) {
    const address = waiting.shift();
    const entry = await askJson(address, env, answer);
    if (!entry) return null;
    found[address] = entry;
    const page = JSON.parse(entry.b);
    if (page.nextBefore) waiting.push(`${address.split("?")[0]}?before=${page.nextBefore}`);
    waiting.push(...under(page.replies));
  }
  return found;
}

const isHidden = (value) => Boolean(value) && typeof value === "object" && (value.visibility === "hidden" || Object.values(value).some(isHidden));

/** Only the emoji this page uses, so taking one away touches those pages only. */
function emojiFor(entry, text) {
  const used = new Set([...text.matchAll(SHORTCODE)].map(([, name]) => name));
  return { ...entry, b: JSON.stringify({ emoji: JSON.parse(entry.b).emoji.filter(({ name }) => used.has(name)) }) };
}

// Pictures in posts come as { id, version }, the app makes the address.
function attachmentsIn(value) {
  if (!value || typeof value !== "object") return [];
  const own = Array.isArray(value.attachments) ? value.attachments.filter(({ status }) => status === "approved").map(({ id, version }) => `/api/attachments/${id}?v=${version}`) : [];
  return [...own, ...Object.values(value).flatMap(attachmentsIn)];
}

const picturesIn = (data) => [...new Set([...(JSON.stringify(data).match(PICTURE) ?? []), ...data.flatMap(attachmentsIn)])];

// Fediverse servers ask for a page's address and say they want ActivityPub. A
// file can't tell them apart from a browser, so it points them on, like
// Mastodon's own pages do. An address that isn't shared there says 404.
async function fediverseLink(address, env, entries) {
  const origin = originOf(env);
  const [, kind, id] = /^\/(posts|c|users)\/([^/]+)$/.exec(address) ?? [];
  if (!kind || !(await federationLive(env))) return "";
  const member = kind === "users" && Object.entries(entries).find(([path]) => path.startsWith("/api/users/"));
  const memberId = member && JSON.parse(member[1].b).id;
  const target = { posts: () => postObjectId(origin, id), c: () => boardActorId(origin, id), users: () => memberId && memberActorId(origin, memberId) }[kind]();
  return target ? `<link rel="alternate" type="${AP_CONTENT_TYPE}" href="${escapeAttribute(target)}">` : "";
}

async function page(address, env, answer, now) {
  const reply = await ask(address, env, answer);
  if (reply.status !== 200 || !(reply.headers.get("Content-Type") ?? "").startsWith("text/html")) {
    await reply.body?.cancel();
    return null;
  }
  const html = await reply.text();
  const island = ISLAND.exec(html);
  if (!island) return null;
  const all = JSON.parse(island[1]);
  const entries = Object.fromEntries(Object.entries(all).filter(([path]) => !NOT_SHARED.some((shape) => shape.test(path))));
  // One of its answers is a "not found" or a "no": then that's what this address is.
  if (!entries["/api/session"] || Object.values(entries).some(({ s }) => s !== 200)) return null;
  entries["/api/session"] = { ...entries["/api/session"], b: JSON.stringify({ ...JSON.parse(entries["/api/session"].b), user: null, csrfToken: null }) };
  // A banned member's page only says so. The Worker keeps answering that one.
  if (address.startsWith("/users/") && Object.values(entries).some(({ b }) => JSON.parse(b)?.banned)) return null;
  const [, id] = /^\/posts\/(\d+)$/.exec(address) ?? [];
  const first = id && JSON.parse(entries[`/api/posts/${id}`]?.b ?? "null");
  if (id && (!first || first.parent)) return null;
  const more = first ? await furtherReplies(id, first, env, answer) : {};
  if (!more) return null;
  const texts = [...Object.entries(entries).filter(([path]) => path !== "/api/emoji").map(([, { b }]) => b), ...Object.values(more).map(({ b }) => b)];
  if (entries["/api/emoji"]) entries["/api/emoji"] = emojiFor(entries["/api/emoji"], texts.join("\n"));
  const data = [...Object.values(entries), ...Object.values(more)].map(({ b }) => JSON.parse(b));
  if (data.some(isHidden)) throw new Error(`${address}: a hidden post in a guest's page`);
  const hasMore = Object.keys(more).length > 0;
  const moreAddress = `/ready/more/${id}.json`;
  const metas = [["ready", String(now)], ["ready-path", address], ...(hasMore ? [["ready-more", moreAddress]] : [])]
    .map(([name, content]) => `<meta name="${name}" content="${escapeAttribute(content)}">`).join("") + await fediverseLink(address, env, entries);
  const body = html
    .replace(ISLAND, () => `<script type="application/json" id="boot-data">${escapeIsland(JSON.stringify(entries))}</script>`)
    .replace("</head>", () => metas + "</head>");
  if (!body.includes(metas) || !body.includes(ANCHOR)) return null;
  const mentions = mentionsOf(data, body.replace(ISLAND, ""));
  const files = [{ path: filePath(address), type: HTML, body }];
  if (hasMore) files.push({ path: moreAddress, type: JSON_FILE, body: JSON.stringify(more) });
  return { files, mentions, pictures: picturesIn(data) };
}

async function feed(address, env, answer) {
  const reply = await ask(address, env, answer, { ...HEADERS, Accept: "*/*" });
  if (reply.status !== 200) {
    await reply.body?.cancel();
    return null;
  }
  const body = await reply.text();
  return { files: [{ path: address, type: reply.headers.get("Content-Type"), body }], mentions: mentionsOf(null, body), pictures: [] };
}

/** { files: [{ path, type, body }], mentions, pictures: [address with ?v=] } or null. */
export async function buildReady(address, env, answer, now = Math.floor(Date.now() / 1000)) {
  return FEED.test(address) ? feed(address, env, answer) : page(address, env, answer, now);
}

/** One picture's file, or null when a guest can't get it. */
export async function buildPicture(address, env, answer) {
  const reply = await ask(address, env, answer, { ...HEADERS, Accept: "image/*" });
  const type = reply.headers.get("Content-Type") ?? "";
  if (reply.status !== 200 || !PICTURE_TYPE.test(type)) {
    await reply.body?.cancel();
    return null;
  }
  return { path: address.split("?")[0], type, body: new Uint8Array(await reply.arrayBuffer()) };
}
