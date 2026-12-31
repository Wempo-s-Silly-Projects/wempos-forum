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

// What a page tells search engines and share previews: its own title,
// description, address and structured data, written into the app's page.
//
// Only what a guest may read gets in, for staff too, and nothing across a
// block. A hidden, deleted, blocked or missing post all get the same plain
// head with "noindex", so the page never tells which one it was.
import { BRANDING_DEFAULTS } from "./branding.js";
import { viewerOrGuest } from "./core/profile-gate.js";
import { blockPairExists } from "./core/blocks.js";
import { boardHead } from "./core/boards.js";
import { boundDb, db } from "./core/db.js";
import { escapeAttribute } from "./core/escape.js";
import { hiddenProfileSql } from "./core/post-flags.js";
import { siteOrigin } from "./core/site.js";
import { maskSpoilers, maskedExcerpt, postTitle } from "./core/spoilers.js";
import { ACTIVE_BAN_SQL, canViewPost } from "./core/visibility.js";
import { feedPath } from "./feeds.js";
import { postRow, replyCountOf } from "./public-posts.js";
import { tagNamed } from "./tags.js";
import { pageAt } from "../public/js/shared/routes.js";

const DESCRIPTION_CHARS = 150;
const DEFAULT_DESCRIPTION = "A friendly forum for the Polytoria community and friends. Post topics, talk with members and meet new people.";
// A post shorter than this doesn't describe itself.
const DESCRIPTION_LEAST = 40;
const BODY_CHARS = 300;
const SCHEMA = "https://schema.org";
const OWNER_DOMAIN = "wempos-forum.com";

const PAGE_TITLE = /<title>[\s\S]*?<\/title>/i;
const PAGE_DESCRIPTION = /<meta name="description" content="([^"]*)">/i;
const PAGE_HEADING = /<h1 class="visually-hidden" data-i18n="shell\.tagline">[\s\S]*?<\/h1>/;
// Proves who owns wempos-forum.com, so no other copy of the forum sends it.
const OWNER_TAG = /[ \t]*<meta name="ahrefs-site-verification" content="[^"]*">\n?/i;

// A member who hid their profile reads like a name that doesn't exist here, the
// same as a banned or a missing one: no head at all, so /users/<name> gives
// nothing away. Banned and hidden both drop the row, so all three cost one query.
const MEMBER_SQL = `SELECT u.id, u.username FROM users u WHERE u.username_key = ? AND NOT ${ACTIVE_BAN_SQL("u.id")} AND NOT ${hiddenProfileSql("u.id")} LIMIT 1`;

const isoTime = (seconds) => new Date(Number(seconds) * 1000).toISOString();
const oneLine = (body, most) => maskedExcerpt(maskSpoilers(String(body)).replace(/\s+/g, " ").trim(), most);
const profileUrl = (origin, username) => `${origin}/users/${encodeURIComponent(username)}`;

const ENTITIES = Object.freeze({ "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">", "&amp;": "&" });
const unescapeAttribute = (text) => text.replace(/&(?:quot|#39|lt|gt|amp);/g, (entity) => ENTITIES[entity]);

// ---- posts and profiles --------------------------------------------------------------------

/** Who is looking, as a plain member: staff get the public face too. */
async function plainViewer(request, env) {
  const viewer = request.headers.get("Cookie") ? await viewerOrGuest(request, env) : null;
  return viewer && { id: viewer.id, role: "member" };
}

/** { row, replies } of a post this visitor may see as a member or guest, else null. */
async function readPost(request, env, id) {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const [viewer, row] = await Promise.all([plainViewer(request, env), postRow(env, id)]);
  return await canViewPost(env, row, viewer) ? { row, replies: await replyCountOf(env, viewer, row) } : null;
}

function describePost(row, title, site) {
  const excerpt = oneLine(row.body, DESCRIPTION_CHARS);
  if (excerpt.length >= DESCRIPTION_LEAST && excerpt !== title) return excerpt;
  return `${title} — a discussion in ${boardHead(row.board).label} on ${site.name}`;
}

function postHead({ row, replies }, { origin, site }) {
  const title = postTitle(row);
  const url = `${origin}/posts/${row.id}`;
  return {
    title: `${title} — ${site.name}`,
    description: describePost(row, title, site),
    canonical: url,
    type: "article",
    data: [{
      "@context": SCHEMA,
      "@type": "DiscussionForumPosting",
      headline: title,
      text: oneLine(row.body, DESCRIPTION_CHARS),
      url,
      author: { "@type": "Person", name: row.author_username, url: profileUrl(origin, row.author_username) },
      datePublished: isoTime(row.created_at),
      ...(row.edited_at ? { dateModified: isoTime(row.edited_at) } : {}),
      interactionStatistic: { "@type": "InteractionCounter", interactionType: `${SCHEMA}/CommentAction`, userInteractionCount: replies },
    }],
    opening: { title, text: oneLine(row.body, BODY_CHARS) },
  };
}

async function memberHead(username, { request, env, origin, site }) {
  const [viewer, member] = await Promise.all([plainViewer(request, env), db(env).prepare(MEMBER_SQL).bind(username.toLowerCase()).first()]);
  if (!member) return null;
  if (viewer && viewer.id !== Number(member.id) && (await blockPairExists(env, viewer.id, member.id))) return null;
  return {
    title: `${member.username} — ${site.name}`,
    description: `${member.username}'s profile and recent topics on ${site.name}.`,
    canonical: profileUrl(origin, member.username),
    type: "profile",
  };
}

// ---- every page's head -----------------------------------------------------------------------

/** What differs from the plain head, by page. null: nothing to show here, don't index it. */
const HEADS = Object.freeze({
  "not-found": (page, { site }) => ({ title: `Not found — ${site.name}`, canonical: "", noindex: true }),
  category({ board }, { origin, site }) {
    const { label, blurb } = boardHead(board);
    return { title: `${label} — ${site.name}`, description: blurb, canonical: `${origin}/c/${board}`, board };
  },
  async tag({ slug }, { env, origin, site }) {
    const tag = await tagNamed(env, slug);
    return tag && { title: `${tag.label} — ${site.name}`, description: `Threads tagged ${tag.label} on ${site.name}.`, canonical: `${origin}/tag/${tag.slug}` };
  },
  async post(page, place) {
    const found = await place.post;
    return found && postHead(found, place);
  },
  profile: ({ username }, place) => memberHead(username, place),
});

async function headOf(page, place) {
  if (!Object.hasOwn(HEADS, page.name)) return {};
  try {
    return (await HEADS[page.name](page, place)) ?? { canonical: "", noindex: true };
  } catch (error) {
    console.error("couldn't read what a page's head is about:", error?.name ?? "error");
    return { canonical: "", noindex: true };
  }
}

const siteData = ({ site, origin, image }) => [
  {
    "@context": SCHEMA, "@type": "WebSite", name: site.name, url: `${origin}/`, description: site.description,
    potentialAction: { "@type": "SearchAction", target: `${origin}/?q={search_term_string}`, "query-input": "required name=search_term_string" },
  },
  { "@context": SCHEMA, "@type": "Organization", name: site.name, url: `${origin}/`, logo: image },
];

const SCRIPT_ESCAPES = /[<>&\u2028\u2029]/g;
const escapeForScript = (character) => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0");

/** Data, never run. Without a raw "<" in it, no post can close the block early. */
const dataBlock = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(SCRIPT_ESCAPES, escapeForScript)}</script>`;

function headTags(head, place) {
  const { site, origin, image } = place;
  const meta = (attribute, name, content) => `<meta ${attribute}="${name}" content="${escapeAttribute(content)}">`;
  const feed = (title, board) => `<link rel="alternate" type="application/rss+xml" title="${escapeAttribute(title)}" href="${escapeAttribute(origin + feedPath(board))}">`;
  return [
    `<title>${escapeAttribute(head.title)}</title>`,
    meta("name", "description", head.description),
    head.noindex && meta("name", "robots", "noindex"),
    head.canonical && `<link rel="canonical" href="${escapeAttribute(head.canonical)}">`,
    meta("property", "og:site_name", site.name),
    meta("property", "og:title", head.title),
    meta("property", "og:description", head.description),
    head.canonical && meta("property", "og:url", head.canonical),
    meta("property", "og:type", head.type),
    meta("property", "og:image", image),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:title", head.title),
    meta("name", "twitter:description", head.description),
    meta("name", "twitter:image", image),
    feed(site.name, null),
    head.board && feed(`${site.name} — ${head.board}`, head.board),
    ...[...siteData(place), ...head.data].map(dataBlock),
  ].filter(Boolean).join("");
}

// ---- into the page --------------------------------------------------------------------------------

function siteOf(stored, html) {
  const name = stored.name || BRANDING_DEFAULTS.name;
  const title = `${name}: ${stored.tagline || BRANDING_DEFAULTS.tagline}`;
  const written = PAGE_DESCRIPTION.exec(html)?.[1];
  // A page without its own (offline.html).
  const unwritten = name === BRANDING_DEFAULTS.name ? DEFAULT_DESCRIPTION : title;
  return { name, title, description: written === undefined ? unwritten : unescapeAttribute(written) };
}

/** OG_IMAGE_URL when it is a web address, else the forum's own card. */
function previewImage(env, origin) {
  const own = typeof env.OG_IMAGE_URL === "string" ? env.OG_IMAGE_URL.trim() : "";
  const url = URL.canParse(own) ? new URL(own) : null;
  return ["https:", "http:"].includes(url?.protocol) ? url.href : `${origin}/og-image.png`;
}

function isOwnersSite(origin) {
  const { hostname } = new URL(origin);
  return hostname === OWNER_DOMAIN || hostname.endsWith(`.${OWNER_DOMAIN}`);
}

const openingText = ({ title, text }) =>
  `<h1 class="server-thread-title">${escapeAttribute(title)}</h1><p class="server-thread-excerpt">${escapeAttribute(text)}</p>`;

/**
 * The app's page with the head of the page at `url`. The page's text and the
 * saved forum name may still be on their way: a post is read in the meantime.
 */
export async function withPageHead(pageText, storedBranding, { request, env, url }) {
  const page = pageAt(url.pathname, url.search);
  const post = page.name === "post" && boundDb(env) ? readPost(request, env, page.id) : null;
  // A failed read is reported where it is used, in headOf.
  post?.catch(() => {});
  const [html, stored] = await Promise.all([pageText, storedBranding]);
  if (!html.includes("</head>")) return html;
  const origin = siteOrigin(env, request);
  const site = siteOf(stored, html);
  const place = { request, env, origin, site, post, image: previewImage(env, origin) };
  const plain = { title: site.title, description: site.description, canonical: origin + url.pathname, type: "website", data: [] };
  const head = { ...plain, ...(await headOf(page, place)) };
  // Functions, because "$&" in a post would mean something in a plain replacement.
  const filled = (isOwnersSite(origin) ? html : html.replace(OWNER_TAG, ""))
    .replace(PAGE_TITLE, "").replace(PAGE_DESCRIPTION, "").replace("</head>", () => `${headTags(head, place)}</head>`);
  return head.opening ? filled.replace(PAGE_HEADING, () => openingText(head.opening)) : filled;
}
