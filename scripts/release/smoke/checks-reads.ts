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

// The core reads a visitor makes. Guest answers are cached at Cloudflare's
// edge under a key that knows nothing of versions, so a broken new build can
// look fine for a minute on the old one's copy. Wherever the API takes a
// cursor these ask with one nobody has used, which has to be built fresh.
import { record, SmokeFailure, type Reply } from "./http.ts";
import { expectJson, expectList, expectPage, expectSourceLink, expectText, fail, readPost, type Post } from "./judge.ts";
import { mostDifferent } from "./variety.ts";
import { stampOf, thread, type Check, type Context } from "./context.ts";

const HTML = { Accept: "text/html" };
// Later than any activity (year 2100): the cursor matches the whole feed.
const FAR_FUTURE = 4_102_444_800;
const FAR_REPLY = 900_000_000_000_000;
const DAY_S = 86_400;
// How far back to look for old threads, and how many more threads to open.
const LOOK_BACK_DAYS = [30, 365];
const MORE_THREADS = 10;

const freshFeed = (salt: number) => `/api/posts?before=1_${FAR_FUTURE}_${salt}`;

function readPosts(reply: Reply): { readonly posts: readonly Post[]; readonly next: string | null } {
  const value = expectJson(reply);
  const posts = expectList(reply, value, "posts").map((post) => readPost(reply, post));
  const next = value.nextBefore;
  if (next !== null && typeof next !== "string" && typeof next !== "number") fail(reply, `no "nextBefore" cursor`);
  return { posts, next: next === null ? null : String(next) };
}

async function home(context: Context): Promise<string> {
  const reply = await context.client.ask("/", { headers: HTML });
  // Kept before it is judged: a page with a wrong stamp still names its files.
  context.homeHtml = expectText(reply, ["text/html"]);
  expectSourceLink(reply, expectPage(reply, stampOf(context)), context.target.commit);
  return "the page has the app's root, script and build stamp, and links to its source";
}

// Fresh first, then what the home page itself asks for, then older pages,
// until there is a thread with replies to open.
// An empty feed alone could be a broken feed, so another part of the app that
// asks the database its own question has to agree: no owner, or no threads in
// the sitemap (kept for 5 minutes, so right after a wipe only the first helps).
async function isEmpty({ client }: Context): Promise<boolean> {
  if (expectJson(await client.ask("/api/setup/status")).required === true) return true;
  const reply = await client.ask("/sitemap.xml");
  const xml = expectText(reply, ["application/xml", "text/xml"]);
  if (!/<\/urlset>\s*$/.test(xml)) fail(reply, "not a whole sitemap");
  return !/<loc>[^<]*\/posts\/\d/.test(xml);
}

async function feed(context: Context): Promise<string> {
  const { client, salt, target } = context;
  const fresh = readPosts(await client.ask(freshFeed(salt), { label: "GET /api/posts (fresh)" }));
  context.threads = fresh.posts;
  const hasReplies = () => context.threads.some((post) => post.replyCount > 0);
  if (target.depth === "full" || !hasReplies()) {
    const first = readPosts(await client.ask("/api/posts"));
    // The fresh cursor leaves pinned threads out; the first page has them.
    context.threads = [...first.posts, ...fresh.posts];
  }
  if (!hasReplies() && fresh.next) {
    const older = readPosts(await client.ask(`/api/posts?before=${encodeURIComponent(fresh.next)}`, { label: "GET /api/posts (older)" }));
    context.threads = [...context.threads, ...older.posts];
  }
  if (!context.threads.length && target.mayBeEmpty && await isEmpty(context)) {
    context.empty = true;
    return "no threads, and this forum really is empty";
  }
  if (!context.threads.length) throw new SmokeFailure("GET /api/posts: no threads, so the thread view can't be checked");
  return `${new Set(context.threads.map((post) => post.id)).size} threads listed`;
}

function checkReplies(reply: Reply, list: readonly unknown[], wanted: Post): void {
  if (!list.length) fail(reply, "the replies are missing");
  for (const item of list) {
    readPost(reply, item);
    if (record(record(item)?.parent)?.id !== wanted.id) fail(reply, "a reply from another thread");
  }
}

async function threadView(context: Context): Promise<string> {
  const wanted = thread(context);
  const reply = await context.client.ask(`/api/posts/${wanted.id}`);
  const value = expectJson(reply);
  if (readPost(reply, value).id !== wanted.id) fail(reply, "another thread");
  const replies = expectList(reply, value, "replies");
  if (!wanted.replyCount) {
    if (!context.target.mayBeEmpty) throw new SmokeFailure("no thread on the feed has replies, so they can't be checked");
    if (replies.length) fail(reply, "has replies the feed doesn't count");
    return `thread ${wanted.id} opens; no thread has replies yet`;
  }
  checkReplies(reply, replies, wanted);
  return `thread ${wanted.id} opens with its replies`;
}

async function openThread(context: Context, wanted: Post): Promise<void> {
  const { client } = context;
  const { id, replyCount } = wanted;
  const label = "/posts/<another thread>";
  const reply = await client.ask(`/api/posts/${id}`, { label: `GET /api${label}` });
  const value = expectJson(reply);
  if (readPost(reply, value).id !== id) fail(reply, "another thread");
  const replies = expectList(reply, value, "replies");
  if (replyCount > 0 || replies.length) checkReplies(reply, replies, wanted);
  expectPage(await client.ask(`/posts/${id}`, { headers: HTML, label: `GET ${label}` }), stampOf(context));
}

// One broken kind of thread is enough to stop a release.
async function manyThreads(context: Context): Promise<string> {
  const { client, salt } = context;
  const now = Math.floor(Date.now() / 1000);
  const older: Post[] = [];
  for (const days of LOOK_BACK_DAYS) {
    older.push(...readPosts(await client.ask(`/api/posts?before=1_${now - days * DAY_S}_${salt}`, { label: "GET /api/posts (long ago)" })).posts);
  }
  const opened = thread(context);
  const others = new Map([...context.threads, ...older].filter(({ id }) => id !== opened.id).map((post) => [post.raw, post]));
  const unique = [...new Map([...others.keys()].map((raw) => [raw.id, raw])).values()];
  const chosen = mostDifferent(unique, MORE_THREADS, [opened.raw]).map((raw) => others.get(raw)).filter((post) => post !== undefined);
  for (const post of chosen) await openThread(context, post);
  return `${chosen.length} more threads of different kinds open`;
}

async function threadReplies(context: Context): Promise<string> {
  const wanted = thread(context);
  const reply = await context.client.ask(`/api/posts/${wanted.id}/replies?before=${FAR_REPLY + context.salt}`);
  const replies = expectList(reply, expectJson(reply), "replies");
  if (!wanted.replyCount && context.target.mayBeEmpty && !replies.length) return "no thread has replies yet; the empty list loads";
  checkReplies(reply, replies, wanted);
  return `the replies of thread ${wanted.id} load on their own`;
}

// The server writes the thread's own head into its page and falls back to a
// general one when that read breaks, so the address in it is the proof.
async function threadPage(context: Context): Promise<string> {
  const { id } = thread(context);
  const reply = await context.client.ask(`/posts/${id}`, { headers: HTML });
  const html = expectPage(reply, stampOf(context));
  if (!new RegExp(`<link\\b[^>]*rel="canonical"[^>]*href="[^"]*/posts/${id}["/?-]`, "i").test(html)) {
    fail(reply, "the page doesn't know its thread");
  }
  return `the page of thread ${id} loads`;
}

async function profile(context: Context): Promise<string> {
  const { author } = thread(context);
  const reply = await context.client.ask(`/api/users/${encodeURIComponent(author)}`, { label: "GET /api/users/<author>" });
  const user = expectJson(reply);
  if (user.username !== author || typeof user.id !== "number") fail(reply, "another member, or none");
  if (user.hidden !== true && typeof user.postsCount !== "number") fail(reply, "the profile has no post count");
  return "a thread author's profile loads";
}

async function search(context: Context): Promise<string> {
  const { author } = thread(context);
  const reply = await context.client.ask(`/api/search?q=${encodeURIComponent(author)}`);
  const value = expectJson(reply);
  for (const post of expectList(reply, value, "posts")) readPost(reply, post);
  const users = expectList(reply, value, "users");
  if (!users.some((user) => record(user)?.username === author)) fail(reply, "doesn't find a member who is there");
  return "finds a thread's author by name";
}

async function board(context: Context): Promise<string> {
  const { board: slug } = thread(context);
  // Suggestions sort by votes and take another kind of cursor.
  const cursor = slug === "suggestions" ? "" : `&before=1_${FAR_FUTURE}_${context.salt}`;
  const reply = await context.client.ask(`/api/posts?board=${encodeURIComponent(slug)}${cursor}`, { label: "GET /api/posts?board" });
  const { posts } = readPosts(reply);
  if (posts.some((post) => post.board !== slug)) fail(reply, "a thread from another board");
  const page = await context.client.ask(`/c/${encodeURIComponent(slug)}`, { headers: HTML, label: "GET /c/<board>" });
  expectPage(page, stampOf(context));
  return `the board's list (${posts.length}) and page load`;
}

// Pages an empty forum has too, and that no owner can switch off: the page of
// a module that is off is a 404 (MODULE_ROUTES in src/client/router.ts).
export const OTHER_PAGES = ["/rules", "/privacy", "/notifications", "/mine"];

async function otherPages(context: Context): Promise<string> {
  for (const path of OTHER_PAGES) expectPage(await context.client.ask(path, { headers: HTML }), stampOf(context));
  return `${OTHER_PAGES.length} other pages load with this build's stamp`;
}

async function suggestions(context: Context): Promise<string> {
  const { posts } = readPosts(await context.client.ask("/api/posts?board=suggestions", { label: "GET /api/posts?board=suggestions" }));
  return `the list sorted by votes loads (${posts.length})`;
}

// These two addresses always count as bot traffic. Once bots have used up
// their share of the day (api/core/crawler-budget.ts) the forum turns them
// away until midnight UTC, on a healthy build as well.
function botsTurnedAway({ status, text }: Reply): boolean {
  return status === 503 && text.startsWith("crawlers and bots have used up their share");
}

async function rss(context: Context): Promise<string> {
  const reply = await context.client.ask("/feed.xml");
  if (botsTurnedAway(reply)) return "not looked at: today's bot allowance is used up";
  const xml = expectText(reply, ["application/rss+xml", "application/xml", "text/xml"]);
  if (!/<rss\b/.test(xml) || !/<\/rss>\s*$/.test(xml)) fail(reply, "not a whole RSS document");
  thread(context);
  if (!xml.includes("<item>")) fail(reply, "no items, but the forum has threads");
  return "the feed is whole and has items";
}

async function robots(context: Context): Promise<string> {
  const reply = await context.client.ask("/robots.txt");
  if (botsTurnedAway(reply)) return "not looked at: today's bot allowance is used up";
  if (!/^User-agent:/im.test(expectText(reply, ["text/plain"]))) fail(reply, "no rules in it");
  return "has rules";
}

// In order: later checks open the thread the feed found.
export const READ_CHECKS: readonly Check[] = [
  { name: "home page", light: true, run: home },
  { name: "feed", light: true, run: feed },
  { name: "thread view", light: true, run: threadView },
  { name: "thread replies", run: threadReplies },
  { name: "thread page", run: threadPage },
  { name: "other threads", run: manyThreads },
  { name: "profile", run: profile },
  { name: "search", run: search },
  { name: "board", run: board },
  { name: "other pages", run: otherPages },
  { name: "suggestions board", run: suggestions },
  { name: "rss", run: rss },
  { name: "robots.txt", run: robots },
];
