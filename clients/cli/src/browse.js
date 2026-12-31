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

// The forum, full screen: a list of posts, one post, and a line for any command.
import { emitKeypressEvents } from "node:readline";
import { stripVTControlCharacters } from "node:util";
import { askLine } from "./ask.js";
import { homeViews, rememberSearch, searches, todaysCard } from "./extras.js";
import { canPick, pickPost, playPost, showPictures } from "./look.js";
import { readOffline } from "./offline.js";
import { Oops } from "./oops.js";
import { relativeTime } from "./show.js";
import { fuller } from "./pages.js";
import { cleanText, dim, fitLine, wrap } from "./text.js";
import { inYourLanguage } from "./translate.js";
import { playToy } from "./toy.js";

const { stdin, stdout } = process;
const BOARDS = ["", "general", "suggestions", "game-dev", "showcase", "help", "updates", "polls", "vertexia-general", "vertexia-off-topic", "vertexia-showcases", "vertexia-trading"];
const FOOT = "? all keys · j/k move · enter open · b back · tab board · n new · r reply · q quit";
const KEYS = `In a list
  j, k or the arrows   the next post, the one before
  enter                open it
  tab                  the next board
  v                    another view: active, newest, saved, yours
  g                    look for new posts

In a post
  j, k or the arrows   down, up
  J, K                 the next reply, the one before
  G, P                 the last reply, back to the post
  M                    your next reply
  A                    the next one by who started it
  T                    the most liked reply
  f                    only the replies with a word in them
  enter                the replies to a reply
  b                    back
  g                    look for new replies

Anywhere (in a post, for the reply that's marked)
  space, page up       a page down, a page up
  n                    write a post
  r, >                 reply, reply with their words on top
  l, s                 like, save
  c, o                 copy the link, open it in your browser
  x                    show or cover spoilers
  /                    search
  F                    find a post by typing (with fzf or gum)
  i, p                 look at its pictures, play its videos
  H                    the front page: the hello, and today's tips
  u                    your notifications
  :                    any command
  q                    quit`;
/** Two minutes, and not at all when nobody has touched a key for half an hour: everyone shares the forum's requests for the day. */
const LOOK_MS = 120_000;
const AWAY_MS = 30 * 60_000;
const LIKES_FOR_TOP = 2;
const SECRET = "up up down down left right left right b a";
const VIEWS = {
  latest: { path: "/api/posts", key: "feed.viewActive", name: "active" },
  new: { path: "/api/posts?sort=new", key: "feed.viewNewest", name: "newest" },
  bookmarks: { path: "/api/me/bookmarks", key: "nav.savedPosts", name: "saved posts" },
  posted: { path: "/api/posts?mine=1", key: "feed.myPosts", name: "my posts" },
};
const labelKey = (board) => `boards.${board.replace(/-(\w)/g, (_, letter) => letter.toUpperCase())}Label`;

// The marked one is swapped around, also after a look inside it ends.
// eslint-disable-next-line no-control-regex
const marked = (line) => `\u001b[7m${line.replace(/\u001b\[(?:0|27)m/g, "$&\u001b[7m")}\u001b[0m`;

/** "4 people talking · top reply by Bob, 3 likes" */
export function glance(post) {
  const people = new Set([post, ...post.replies].map(({ author }) => author?.id).filter((id) => id !== undefined)).size;
  const top = topReply(post.replies);
  return `${people} ${people === 1 ? "person" : "people"} talking${top ? ` · top reply by ${cleanText(top.author?.username ?? "a member")}, ${top.likeCount} likes` : ""}`;
}
const topReply = (replies) => replies.filter(({ likeCount }) => likeCount >= LIKES_FOR_TOP).reduce((best, reply) => (best && best.likeCount >= reply.likeCount ? best : reply), undefined);

export async function browse(cli) {
  if (!stdin.isTTY || !stdout.isTTY) throw new Oops("browse needs a real terminal. try: feed");
  const get = async (path) => {
    const { body } = await cli.forum.ask({ method: "GET", path });
    if (!body || typeof body !== "object") throw new Oops("the forum gave an answer i can't read. try again in a bit.");
    return body;
  };
  // `at` is the marked post. In an open one 0 is the post itself, and its replies come after.
  let view = { title: "", posts: [], at: 0, top: 0, open: null };
  let before = [];
  let message = "";
  let isBusy = false;
  let isOutside = false;
  let isLooking = false;
  let isDue = false;
  let isOver = false;
  let touchedAt = Date.now();

  const size = () => ({ width: Math.max(20, stdout.columns ?? 80), height: Math.max(6, stdout.rows ?? 24) });
  const roomFor = () => size().height - 3;
  const fit = (lines) => lines.flatMap((line) => line.split("\n")).flatMap((line) => fitLine(line, size().width));
  const shownReplies = ({ open, word }) => (word ? open.replies.filter(({ body, author }) => `${author?.username} ${body}`.toLowerCase().includes(word)) : open.replies);
  const items = () => (view.open ? [view.open, ...shownReplies(view)] : view.posts);

  /** The marked parts of the screen, each as its lines. */
  function blocks() {
    if (!view.open) return view.posts.map((post) => fit(cli.lines(post)).slice(0, 4));
    const { replies, repliesNextBefore, ...post } = view.open;
    const shown = shownReplies(view);
    const about = [replies.length ? glance(view.open) : "", view.word ? `only replies with "${cleanText(view.word)}": ${shown.length} (f for all)` : "",
      repliesNextBefore ? `there are older replies. see them with : replies ${cleanText(post.id)} --before ${cleanText(repliesNextBefore)}` : ""].filter(Boolean);
    return [
      fit([...cli.lines(post, post.author?.id), ...(about.length ? ["", ...about.map(dim)] : [])]),
      ...shown.map((reply) => fit([...(reply.id > view.seen && reply.author?.id !== cli.forum.me ? ["new:"] : []), ...cli.lines(reply, post.author?.id)])),
    ];
  }

  /** Where the marked one starts and ends. */
  function place(all) {
    const start = all.slice(0, view.at).reduce((sum, block) => sum + block.length + 1, 0);
    return { start, end: start + (all[view.at]?.length ?? 0) };
  }

  function draw() {
    if (isOutside || isOver) return;
    const { width } = size();
    const room = roomFor();
    const all = blocks();
    // In a post only its first line is marked: the rest is for reading.
    const lines = all.flatMap((block, index) => [...block.map((line, row) => (index === view.at && (!view.open || (row === 0 && index)) ? marked(line) : line)), ""]);
    if (!view.open) {
      const { start, end } = place(all);
      if (start < view.top) view.top = start;
      if (end > view.top + room) view.top = end - room;
    }
    view.top = Math.max(0, Math.min(view.top, Math.max(0, lines.length - 1 - room)));
    const shown = lines.slice(view.top, view.top + room);
    const foot = wrap(isBusy ? "one moment..." : message || view.news || FOOT, width)[0];
    stdout.write(`\u001b[2J\u001b[H\u001b[1m${wrap(view.title, width)[0]}\u001b[0m\r\n${[...shown, ...Array(room - shown.length).fill("")].join("\r\n")}\r\n\u001b[2m${foot}\u001b[0m`);
  }

  /** A list with what goes with it: translations, answers, places. */
  const inFull = (path, body) => fuller(cli, { method: "GET", path: "/api/posts" }, Object.fromEntries(new URL(path, cli.site).searchParams), body);
  async function loadList(title, path) {
    const body = await inFull(path, await get(path));
    before = [];
    view = { title, posts: body.posts ?? body.bookmarks ?? [], next: body.nextBefore, path, at: 0, top: 0, open: null };
    live.watch(0);
    message = view.posts.length ? "" : "nothing here yet.";
  }
  const loadBoard = (name) => loadList(cleanText(cli.words.say(labelKey(name), name)), `/api/posts?board=${name}`);
  const loadView = (name) => loadList(cleanText(cli.words.say(VIEWS[name].key, VIEWS[name].name)), VIEWS[name].path);
  async function loadMore() {
    if (!view.next) return;
    const path = `${view.path}${view.path.includes("?") ? "&" : "?"}before=${encodeURIComponent(view.next)}`;
    const body = await inFull(path, await get(path));
    view = { ...view, posts: [...view.posts, ...(body.posts ?? body.bookmarks ?? [])], next: body.nextBefore };
  }
  const newest = (replies) => Math.max(0, ...replies.map(({ id }) => id));
  async function openPost(id) {
    let kept;
    const open = await get(`/api/posts/${id}`).catch((error) => {
      kept = error.isOffline && readOffline(cli.site, cli.forum.me).posts.find(({ post }) => post.id === id);
      if (!kept) throw error;
      return kept.post;
    });
    if (kept) message = `no line right now. this is how it was ${relativeTime(kept.savedAt / 1000, Math.floor(Date.now() / 1000))}.`;
    else cli.keep({ method: "GET", path: "/api/posts/{post}" }, {}, open);
    const full = kept ? open : await fuller(cli, { method: "GET", path: "/api/posts/{post}" }, {}, open);
    const from = view;
    before = [...before, from];
    view = { title: `#${cleanText(open.id)}${open.board ? ` in ${cleanText(open.board)}` : ""}`, open: { ...full, replies: full.replies ?? [] }, at: 0, top: 0, seen: newest(open.replies ?? []) };
    live.watch(open.id);
  }
  /** The open post again. What's marked stays marked. */
  async function refresh({ isAsked = false } = {}) {
    const { id } = view.open;
    const now = await get(`/api/posts/${id}`);
    const [own, ...others] = await inYourLanguage(cli, [now, ...now.replies ?? []]);
    if (view.open?.id !== id) return;
    // Its tags and its answer are from when it was opened.
    const answer = view.open.replies.find(({ isAnswer }) => isAnswer)?.id;
    const open = { ...own, tags: view.open.tags, solved: view.open.solved, replies: others.map((reply) => (reply.id === answer ? { ...reply, isAnswer: true } : reply)) };
    const marks = items()[view.at]?.id;
    const old = newest(view.open.replies);
    const fresh = open.replies.filter((reply) => reply.id > old).length;
    view = { ...view, open, seen: isAsked ? old : view.seen };
    view.at = Math.max(0, items().findIndex((one) => one.id === marks));
    if (fresh || isAsked) message = fresh ? `${fresh} new ${fresh === 1 ? "reply" : "replies"}, G for the last one` : "no new replies.";
  }

  /** The keys, without what this forum is too old for. */
  const keysHere = () => KEYS
    .replace(/^.*the next board\n/m, cli.has("GET", "/api/posts", "board") ? "$&" : "")
    .replace(/^.*your notifications\n/m, cli.has("GET", "/api/me/notifications") ? "$&" : "")
    .replace("l, s                 like, save", cli.has("PUT", "/api/posts/{post}/bookmark") ? "$&" : "l                    like");

  /** Leaves the full screen for something that prints or asks. */
  async function outside(work, { waits = true } = {}) {
    isOutside = true;
    stdin.setRawMode(false);
    stdin.removeListener("keypress", onKey);
    stdout.write("\u001b[?25h\u001b[?1049l");
    try {
      await work();
    } catch (error) {
      if (!(error instanceof Oops)) throw error;
      stdout.write(`${stripVTControlCharacters(cleanText(error.message))}\n`);
    }
    if (waits) await askLine("enter to go back").catch(() => {});
    enter();
  }
  function enter() {
    isOutside = false;
    stdout.write("\u001b[?1049h\u001b[?25l");
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("keypress", onKey);
  }
  const command = (words) => outside(() => cli.run(words));
  /** Something you write. An open post shows it right away. */
  const write = async (words) => {
    await command(words);
    if (view.open) await refresh();
  };

  let finish;
  const done = new Promise((resolve, reject) => { finish = { resolve, reject }; });
  let board = 0;
  let shownView = "latest";
  let typed = [];

  const current = () => items()[view.at]?.id;
  const goTo = (index) => {
    if (index < 0 || index >= items().length) { message = "there's none."; return; }
    view.at = index;
    view.top = place(blocks()).start;
  };
  const nextWhere = (fits) => {
    if (!view.open) return;
    const all = items();
    const later = all.findIndex((one, index) => index > view.at && fits(one));
    goTo(later < 0 ? all.findIndex((one, index) => index && fits(one)) : later);
  };
  /** Scrolling takes the mark along: it's on the last one that starts on the upper half. */
  const scroll = (by) => {
    const all = blocks();
    const most = Math.max(0, all.reduce((sum, block) => sum + block.length + 1, -1) - roomFor());
    view.top = Math.max(0, Math.min(most, view.top + by));
    let start = 0;
    view.at = 0;
    all.forEach((block, index) => {
      if (start <= view.top + (view.top ? roomFor() / 2 : 0)) view.at = index;
      start += block.length + 1;
    });
  };
  const move = (by) => {
    if (view.open) return scroll(by);
    view.at = Math.max(0, Math.min(view.posts.length - 1, view.at + by));
    return view.at >= view.posts.length - 2 && by > 0 ? loadMore() : undefined;
  };
  const back = () => {
    if (!before.length) return;
    view = before.at(-1);
    before = before.slice(0, -1);
    live.watch(view.open?.id ?? 0);
  };
  const page = () => (view.open ? roomFor() - 1 : 5);
  const openMarked = () => current() && (!view.open || view.at) && openPost(current());
  const change = async (path, json, said) => {
    if (!current()) return;
    await cli.check("PUT", `/api/posts/{post}/${path}`);
    await cli.forum.ask({ method: "PUT", path: `/api/posts/${current()}/${path}`, json });
    message = said;
  };
  const does = {
    j: () => move(1), down: () => move(1), k: () => move(-1), up: () => move(-1),
    space: () => move(page()), pagedown: () => move(page()), pageup: () => move(-page()),
    J: () => (view.open ? goTo(view.at + 1) : move(1)), K: () => (view.open ? goTo(view.at - 1) : move(-1)),
    G: () => (view.open ? goTo(items().length - 1) : move(view.posts.length)),
    P: () => view.open && goTo(0),
    M: () => nextWhere(({ author }) => author && author.id === cli.forum.me), A: () => nextWhere(({ author }) => author && author.id === view.open.author?.id),
    T: () => { const top = view.open && topReply(shownReplies(view)); nextWhere(({ id }) => id === top?.id); },
    f: () => view.open && outside(async () => {
      const word = (await askLine("only replies with (just enter for all):")).trim().toLowerCase();
      view = { ...view, word, at: 0, top: 0 };
    }, { waits: false }),
    return: openMarked, right: openMarked, b: back, left: back, escape: back, backspace: back,
    tab: async () => {
      await cli.check("GET", "/api/posts", "board", "a board");
      const boards = BOARDS.filter((one) => cli.has("GET", "/api/posts", `board=${one}`));
      board = (board + 1) % boards.length;
      return board ? loadBoard(boards[board]) : loadView(shownView);
    },
    v: async () => {
      if (view.open) return;
      const { items: views } = await homeViews(cli);
      const usable = views.filter((name) => name !== "bookmarks" || cli.has("GET", "/api/me/bookmarks"));
      if (!board) shownView = usable[(usable.indexOf(shownView) + 1) % usable.length];
      board = 0;
      await loadView(shownView);
    },
    H: () => command(["home"]),
    g: () => (view.open ? refresh({ isAsked: true }) : loadList(view.title, view.path)),
    n: () => command(["post", "new", ...(BOARDS[board] ? ["--board", BOARDS[board]] : [])]),
    r: () => current() && write(["reply", String(current())]), ">": () => current() && write(["quote", String(current())]),
    l: () => change("reaction", { value: "like" }, "liked!"), s: () => change("bookmark", {}, "saved!"),
    c: async () => { if (current()) { await cli.run(["share", String(current())]); message = "copied the link, if your terminal lets me."; } },
    o: () => current() && command(["open", String(current())]),
    x: () => { cli.options.spoilers = !cli.options.spoilers; message = cli.options.spoilers ? "spoilers are showing." : "spoilers are covered."; },
    u: () => command(["notifications"]),
    "?": () => outside(async () => { stdout.write(`${keysHere()}\n\n`); }),
    "/": () => outside(async () => {
      const last = searches(cli);
      if (last.length) stdout.write(`${last.map((one, index) => `  ${index + 1}  ${cleanText(one)}`).join("\n")}\n`);
      const said = await askLine(last.length ? "search for (or a number from above):" : "search for:");
      const query = last[Number(said) - 1] ?? said;
      rememberSearch(cli, query);
      if (query.trim()) await loadList(`search: ${cleanText(query)}`, `/api/search?q=${encodeURIComponent(query)}`);
    }, { waits: false }),
    ":": () => outside(async () => {
      const typed = (await askLine("command:")).match(/"[^"]*"|\S+/g)?.map((word) => word.replace(/^"|"$/g, "")) ?? [];
      if (typed.length && typed[0] !== "browse") await cli.run(typed);
    }),
    F: async () => {
      if (!canPick(cli)) throw new Oops("that needs fzf or gum.");
      let id;
      await outside(async () => { id = await pickPost(cli, { board: BOARDS[board] || undefined }); }, { waits: false });
      if (id) await openPost(id);
    },
    i: () => items()[view.at] && outside(async () => {
      if (!await showPictures(cli, items()[view.at])) stdout.write("no pictures to show there. a program for it may be missing: tools\n");
    }),
    p: () => current() && outside(() => playPost(cli, current())),
    q: () => finish.resolve(),
  };

  /** Runs something that may ask the forum. Trouble goes on the last line. */
  async function busy(act) {
    isBusy = true;
    try {
      const work = act();
      if (work instanceof Promise) { draw(); await work; }
    } catch (error) {
      if (!(error instanceof Oops)) { finish.reject(error); return; }
      message = stripVTControlCharacters(cleanText(error.message)).split("\n")[0];
    } finally {
      isBusy = false;
    }
    draw();
    if (isDue) look();
  }

  let stopToy = null;
  async function onKey(text, key = {}) {
    touchedAt = Date.now();
    if (key.ctrl && key.name === "c") { finish.resolve(); return; }
    if (stopToy) {
      stopToy();
      stopToy = null;
      isOutside = false;
      draw();
      return;
    }
    typed = [...typed, key.name].slice(-SECRET.split(" ").length);
    if (typed.join(" ") === SECRET && !isBusy) {
      typed = [];
      isOutside = true;
      stopToy = playToy(stdout);
      return;
    }
    const act = Object.hasOwn(does, text ?? "") ? does[text] : Object.hasOwn(does, key.name ?? "") ? does[key.name] : null;
    if (!act || isBusy) {
      if (isDue) look();
      return;
    }
    message = "";
    await busy(act);
  }

  /** What's new, without anybody asking. A list only says so: it never moves while you read. */
  async function look() {
    isDue = true;
    if (isBusy || isOutside || isLooking || isOver || Date.now() - touchedAt > AWAY_MS) return;
    isDue = false;
    isLooking = true;
    try {
      if (view.open) await refresh();
      else if (view.path?.startsWith("/api/posts")) {
        const { path } = view;
        const { posts = [] } = await get(path);
        if (view.path !== path) return;
        const known = new Set(view.posts.map(({ id }) => id));
        const oldest = Math.min(...view.posts.map(({ id }) => id));
        const fresh = posts.filter(({ id }) => id > oldest && !known.has(id)).length;
        view.news = fresh ? `${fresh} new ${fresh === 1 ? "post" : "posts"}, g to see ${fresh === 1 ? "it" : "them"}` : "";
      }
    } catch (error) {
      // Nobody asked for this, so the next look is soon enough.
      if (!(error instanceof Oops)) { finish.reject(error); return; }
    } finally {
      isLooking = false;
    }
    if (!isBusy) draw();
    if (isDue) look();
  }
  // Only replies come over the live connection; new posts are looked for.
  let isGreeted = false;
  let build = "";
  const live = cli.listen(({ t, root, parent, build: now }) => {
    if (typeof now === "string" && now) {
      if (build && now !== build) view.news = "the forum just got an update.";
      build = now;
    }
    // After a break something may have been missed.
    const isBack = t === "hello" && isGreeted;
    if (t === "hello") isGreeted = true;
    if (view.open && (isBack || (t === "reply" && [root, parent].includes(view.open.id)))) look();
  });
  const timer = setInterval(() => { if (!(view.open && live.isOn())) look(); }, LOOK_MS);

  enter();
  stdout.on("resize", draw);
  try {
    await busy(async () => {
      // Also says who's looking, for "you".
      await cli.loadWords();
      const { user } = await cli.forum.session().catch((error) => { if (!(error instanceof Oops)) throw error; return {}; });
      shownView = (await homeViews(cli)).home;
      await loadView(shownView);
      const card = await todaysCard(cli, user);
      if (card) message = `${card.lines[0]} (H for more)`;
    });
    await done;
  } finally {
    isOver = true;
    clearInterval(timer);
    stopToy?.();
    live.stop();
    stdout.removeListener("resize", draw);
    stdin.removeListener("keypress", onKey);
    stdin.setRawMode(false);
    stdin.pause();
    stdout.write("\u001b[?25h\u001b[?1049l");
  }
}
