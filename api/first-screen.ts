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

// First screen (page speed, 2026-12-26): the home feed and a thread's opening
// post come painted in the HTML, so a slow phone shows the first post as soon
// as the HTML and CSS land instead of after ~200 modules and a feed read.
//
// Visibility law: this module never reads the database. The worker hands it
// the exact JSON the page's own API read answers for THIS viewer (same
// handler, same cookies, same blocks/bans/hidden/module/login checks), and it
// only shapes that. A post the API wouldn't show this viewer can't be here.
// The page is no-store, and a member's render is never shared with anyone.
//
// A thread is painted from the answer the boot island already holds
// (api/boot-island.ts), so it is read once. Everywhere else the client still
// makes its own read (early-fetch.js starts it as soon as the scripts boot),
// and the worker's read counts no view (core/first-screen-read.ts).
//
// Escaping: every text and attribute value goes through attributeEscape.
import { attributeEscape } from "./seo.ts";
import { maskSpoilers } from "./core/spoilers.ts";
import { isSafeLinkUrl, parseBlocks, parseInline, type MarkdownBlock } from "../src/client/markdown.ts";
import { boardFeedPath, homeFeedPath, profilePath, searchPath } from "../src/client/early-fetch.ts";
import { PAGE_KEYS, boardMarkup, profileMarkup, searchMarkup, settingsMarkup, signInMarkup } from "./first-screen-pages.ts";
import type { AppRoute } from "../src/client/state.ts";

type Json = Record<string, unknown>;

// Enough cards to fill a phone screen twice; the client renders the rest.
export const FEED_CARDS_MAX = 10;
export const THREAD_REPLIES_MAX = 5;
const CARD_TEXT_MAX = 600;
const THREAD_TEXT_MAX = 2400;
const CARD_BLOCKS_MAX = 4;
const THREAD_BLOCKS_MAX = 16;

// The sign-in page reads nothing: its screen is only the form.
export const SIGN_IN_SCREEN = "/signin";
// Settings read nothing here either: "/?settings=<open tab>".
const SETTINGS_SCREEN = "/?settings=";
export const readsNothing = (path: string): boolean => path === SIGN_IN_SCREEN || path.startsWith(SETTINGS_SCREEN);

// firstScreenPath(route, url, optInModules) -> the API path the client's first
// render reads for this page, or null when this page gets no first screen.
// Home uses early-fetch's own rule, so the server and client always agree.
export function firstScreenPath(route: AppRoute, url: URL, optInModules: readonly string[]): string | null {
  if (route.name === "post") {
    const id = (route as { id?: unknown }).id;
    return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? "/api/posts/" + String(id) : null;
  }
  if (route.name === "search") return searchPath(url);
  if (route.name === "signin") return SIGN_IN_SCREEN;
  if (route.name === "settings") return SETTINGS_SCREEN + encodeURIComponent(url.searchParams.get("settings") ?? "");
  if (route.name === "profile") return profilePath(url);
  if (route.name === "category") return boardFeedPath(url);
  if (route.name !== "home") return null;
  const modulesOn = optInModules.join(",");
  return homeFeedPath(url, { querySelector: () => ({ getAttribute: () => modulesOn }) });
}

// A tiny string DOM, just enough for markdown.ts's parseInline (which builds
// <a>, <strong>, <em>, <code>, <del>, <img>, <span> and text nodes), so the
// first screen's text breaks into lines exactly like the client's render.
// Every text and attribute value is escaped on the way out.
type ShimNode = ShimElement | ShimText;
class ShimText {
  readonly text: string;
  constructor(text: string) { this.text = text; }
  toHtml(): string { return attributeEscape(this.text); }
}
const SAFE_ATTRIBUTES = new Set(["class", "href", "rel", "target", "src", "alt", "role", "tabindex", "aria-expanded", "aria-label", "data-kind"]);
const SAFE_TAGS = new Set(["a", "strong", "em", "code", "del", "img", "span"]);
class ShimElement {
  readonly attributes = new Map<string, string>();
  readonly tagName: string;
  text = "";
  constructor(tagName: string) { this.tagName = tagName; }
  setAttribute(name: string, value: unknown): void { this.attributes.set(name.toLowerCase(), String(value)); }
  set textContent(value: unknown) { this.text = String(value ?? ""); }
  get textContent(): string { return this.text; }
  set href(value: unknown) { this.setAttribute("href", value); }
  set className(value: unknown) { this.setAttribute("class", value); }
  toHtml(): string {
    const tag = this.tagName.toLowerCase();
    if (!SAFE_TAGS.has(tag)) return attributeEscape(this.text);
    const attributes = [...this.attributes]
      .filter(([name, value]) => SAFE_ATTRIBUTES.has(name) && (name !== "href" && name !== "src" || isSafeLinkUrl(value)))
      .map(([name, value]) => ` ${name}="${attributeEscape(value)}"`).join("");
    return tag === "img" ? `<img${attributes}>` : `<${tag}${attributes}>${attributeEscape(this.text)}</${tag}>`;
  }
}
// No site modules are read here (hashtags stay plain text until the client
// renders); spoilers are masked before parsing, so none reach parseInline.
const SHIM_DOCUMENT = {
  createElement: (tag: string) => new ShimElement(tag),
  createTextNode: (text: string) => new ShimText(String(text)),
  querySelector: () => null,
} as unknown as Parameters<typeof parseInline>[0];

function inlineHtml(text: string): string {
  try {
    return (parseInline(SHIM_DOCUMENT, text) as unknown as ShimNode[]).map((node) => node.toHtml()).join("");
  } catch {
    return attributeEscape(text);
  }
}

// The same block shapes and classes as render.ts appendBlocks.
function blockHtml(block: MarkdownBlock): string {
  if (block.kind === "code") {
    return `<pre class="post-codeblock"><code>${attributeEscape(block.text.join("\n"))}</code></pre>`;
  }
  if (block.kind === "heading") {
    const tag = block.level === 1 ? "h3" : block.level === 2 ? "h4" : "h5";
    return `<${tag} class="post-heading">${inlineHtml(block.text.join("\n"))}</${tag}>`;
  }
  if (block.kind === "list") {
    return `<ul class="md-list">${block.text.map((item) => `<li class="md-list-item">${inlineHtml(item)}</li>`).join("")}</ul>`;
  }
  if (block.kind === "quote") {
    return `<blockquote class="post-quote">${block.text.map((line) => `<p class="quote-line">${inlineHtml(line)}</p>`).join("")}</blockquote>`;
  }
  return `<p class="post-body">${inlineHtml(block.text.join("\n"))}</p>`;
}

function bodyBlocks(body: unknown, textMax: number, blocksMax: number): string {
  return parseBlocks(maskSpoilers(String(body ?? "")).slice(0, textMax)).slice(0, blocksMax).map(blockHtml).join("");
}

function authorBlock(author: unknown): string {
  const who = author && typeof author === "object" ? author as Json : null;
  const name = who && typeof who.username === "string" ? who.username : "";
  if (!name) return `<div class="post-author"><span class="author-name"></span></div>`;
  const avatar = typeof who?.avatarUrl === "string" && who.avatarUrl.startsWith("/") && isSafeLinkUrl(who.avatarUrl)
    ? `<img class="avatar" src="${attributeEscape(who.avatarUrl)}" alt="">`
    : `<span class="avatar" aria-hidden="true"></span>`;
  return `<div class="post-author">${avatar}<a class="author-name" href="/users/${attributeEscape(encodeURIComponent(name))}">${attributeEscape(name)}</a></div>`;
}

function timeTag(post: Json): string {
  const created = typeof post.createdAt === "string" ? post.createdAt : "";
  if (!/^\d{4}-\d{2}-\d{2}T/.test(created)) return "";
  return `<time class="post-time" datetime="${attributeEscape(created)}">${attributeEscape(created.slice(0, 10))}</time>`;
}

function postCard(post: Json, textMax: number, blocksMax: number): string {
  const id = Number(post.id);
  if (!Number.isSafeInteger(id) || id < 1) return "";
  const hidden = post.visibility === "hidden" ? " post-hidden" : "";
  return `<article class="post-card${hidden}" data-post-id="${id}">` +
    `<header class="post-header">${authorBlock(post.author)}${timeTag(post)}</header>` +
    bodyBlocks(post.body, textMax, blocksMax) +
    `</article>`;
}

const asPosts = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter((item): item is Json => Boolean(item) && typeof item === "object") : [];

// The page's own copy around the posts, in the visitor's language. Home:
// renderHome's intro, the guest's door panel, the heading and the view chips
// (routes/feed.ts, routes/auth.ts, feed-views.ts). Thread: renderPostRoute's
// headings (routes/post.ts). So the app's render lands on the same layout
// instead of pushing the posts down.
export const CHROME_KEYS = Object.freeze([
  "feed.introTitle", "intro.welcome", "intro.interestOnline", "intro.interestThemes", "intro.interestFlairs",
  "intro.interestBanners", "intro.interestMore", "auth.doorTitle", "auth.signInBody", "common.signIn",
  "security.passkeySignIn", "feed.recentActivity", "feed.viewLabel", "feed.viewActive", "feed.viewNewest",
  "post.repliesTitle", "post.noReplies", ...PAGE_KEYS,
]);
export type Translate = (key: string, vars?: Record<string, string>) => string;
export interface PageChrome { readonly t: Translate; readonly guest: boolean; readonly view: "latest" | "new" }

function homeChromeTop(chrome: PageChrome): string {
  const { t } = chrome;
  const interests = ["intro.interestOnline", "intro.interestThemes", "intro.interestFlairs", "intro.interestBanners", "intro.interestMore"]
    .map((key) => `<li>${attributeEscape(t(key))}</li>`).join("");
  const intro = `<div class="welcome-slot"></div><section class="personal-intro"><h1 class="page-heading">${attributeEscape(t("feed.introTitle"))}</h1>` +
    `<p class="personal-intro-copy">${attributeEscape(t("intro.welcome"))}</p><ul class="personal-tags">${interests}</ul>` +
    `<span class="intro-doodle" aria-hidden="true">:3</span></section>`;
  const door = chrome.guest
    ? `<section class="panel"><h2>${attributeEscape(t("auth.doorTitle"))}</h2><p class="muted">${attributeEscape(t("auth.signInBody"))}</p>` +
      `<a class="button button-primary" href="/signin">${attributeEscape(t("common.signIn"))}</a>` +
      `<button class="button button-quiet passkey-sign-in" type="button">${attributeEscape(t("security.passkeySignIn"))}</button></section>`
    : "";
  const chip = (view: "latest" | "new", key: string, href: string) =>
    `<a class="feed-view" href="${href}" data-app-link${chrome.view === view ? ' aria-current="page"' : ""}>${attributeEscape(t(key))}</a>`;
  const views = `<nav class="feed-views" aria-label="${attributeEscape(t("feed.viewLabel"))}">` +
    chip("latest", "feed.viewActive", "/") + chip("new", "feed.viewNewest", "/?view=new") + `</nav>`;
  return intro + door + `<h2>${attributeEscape(t("feed.recentActivity"))}</h2>` + views;
}

// Belt and braces: an answer holding a hidden post anywhere (a staff desk
// view) gets no first screen at all, so no HTML copy of it can exist.
function holdsHidden(value: unknown, depth = 0): boolean {
  if (!value || typeof value !== "object" || depth > 6) return false;
  if (Array.isArray(value)) return value.some((item) => holdsHidden(item, depth + 1));
  const record = value as Json;
  if (record.visibility === "hidden") return true;
  return Object.values(record).some((item) => typeof item === "object" && holdsHidden(item, depth + 1));
}

const screen = (markup: string): string => `<div class="first-screen" data-first-screen>${markup}</div>`;

// renderFirstScreen(path, data, chrome) -> the markup for <main>, or "" for
// nothing. Every top-level piece carries data-first-screen.
export function renderFirstScreen(path: string, data: unknown, chrome: PageChrome | null = null): string {
  if (!data || typeof data !== "object" || holdsHidden(data)) return "";
  const json = data as Json;
  if (path.startsWith("/api/posts/")) {
    const opening = postCard(json, THREAD_TEXT_MAX, THREAD_BLOCKS_MAX);
    if (!opening) return "";
    const replies = asPosts(json.replies).slice(0, THREAD_REPLIES_MAX).map((reply) => postCard(reply, CARD_TEXT_MAX, CARD_BLOCKS_MAX)).join("");
    const t = chrome?.t;
    const repliesTitle = t ? `<h2>${attributeEscape(t("post.repliesTitle"))}</h2>` : "";
    const noReplies = t ? `<p class="empty-state">${attributeEscape(t("post.noReplies"))}</p>` : "";
    return `<div class="first-screen" data-first-screen>${opening}${repliesTitle}` +
      `${replies ? `<div class="post-list replies-list">${replies}</div>` : noReplies}</div>`;
  }
  if (path === SIGN_IN_SCREEN) return chrome?.guest ? screen(signInMarkup(chrome.t)) : "";
  if (path.startsWith(SETTINGS_SCREEN)) {
    return chrome ? screen(settingsMarkup(decodeURIComponent(path.slice(SETTINGS_SCREEN.length)), chrome.guest, chrome.t)) : "";
  }
  if (path.startsWith("/api/users/")) {
    const profile = chrome ? profileMarkup(json, chrome.t) : "";
    return profile && screen(profile);
  }
  const cards = asPosts(json.posts).slice(0, FEED_CARDS_MAX).map((post) => postCard(post, CARD_TEXT_MAX, CARD_BLOCKS_MAX)).join("");
  if (path.startsWith("/api/search?")) return chrome ? screen(searchMarkup(path, json, chrome.t, cards)) : "";
  if (path.startsWith("/api/posts?board=")) {
    const board = chrome ? boardMarkup(path, chrome.t, cards) : "";
    return board && screen(board);
  }
  if (!cards) return "";
  return `<div class="first-screen" data-first-screen>${chrome ? homeChromeTop(chrome) : ""}<div class="post-list">${cards}</div></div>`;
}

// Accept-Language -> its tags, best first (what navigator.languages holds on
// a first visit; a reader's saved pick lives in localStorage, out of reach).
export function acceptLanguages(header: string | null): string[] {
  return String(header ?? "").split(",").map((part, index) => {
    const [tag = "", ...params] = part.trim().split(";");
    const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
    return { tag: tag.trim(), q: q ? Number(q.slice(2)) : 1, index };
  }).filter((entry) => entry.tag && entry.tag !== "*" && Number.isFinite(entry.q) && entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index).map((entry) => entry.tag).slice(0, 8);
}

// The few home strings of one locale file, kept per isolate (the files only
// change with a deploy, which starts new isolates).
const LOCALE_KEYS = new Map<string, Promise<Record<string, string>>>();
export function localeStrings(assets: Fetcher | undefined, code: string): Promise<Record<string, string>> {
  const cached = LOCALE_KEYS.get(code);
  if (cached) return cached;
  const read = (async () => {
    if (!assets || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(code)) return {};
    const response = await assets.fetch(new Request("https://assets.local/locales/" + code + ".json"));
    if (!response.ok) { await response.body?.cancel(); return {}; }
    const table = await response.json<Record<string, unknown>>();
    return Object.fromEntries(CHROME_KEYS.flatMap((key) => {
      const text = table[key];
      return typeof text === "string" ? [[key, text]] : [];
    }));
  })().catch(() => {
    LOCALE_KEYS.delete(code);
    return {};
  });
  LOCALE_KEYS.set(code, read);
  return read;
}

