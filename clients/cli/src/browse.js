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
import { Oops } from "./oops.js";
import { cleanText, makeShow } from "./show.js";

const { stdin, stdout } = process;
const BOARDS = ["", "general", "suggestions", "game-dev", "showcase", "help", "updates", "polls"];
const KEYS = "j/k move · enter open · b back · tab board · n new · r reply · l like · s save · / search · u notifications · : command · q quit";

const wide = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}/u;
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const widthOf = (letter) => (wide.test(letter) ? 2 : 1);

/** `line` cut into pieces that fit `width`. */
export function wrap(line, width) {
  const pieces = [""];
  let used = 0;
  for (const word of line.split(/(?<= )/)) {
    const parts = [...letters.segment(word)].map(({ segment }) => segment);
    const size = parts.reduce((sum, letter) => sum + widthOf(letter), 0);
    if (used && used + size > width) { pieces.push(""); used = 0; }
    for (const letter of parts) {
      if (used + widthOf(letter) > width) { pieces.push(""); used = 0; }
      pieces[pieces.length - 1] += letter;
      used += widthOf(letter);
    }
  }
  return pieces;
}

export async function browse(cli) {
  if (!stdin.isTTY || !stdout.isTTY) throw new Oops("browse needs a real terminal. try: feed");
  const get = async (path) => (await cli.forum.ask({ method: "GET", path })).body;
  let view = { title: "", posts: [], at: 0, top: 0, open: null, query: "" };
  let message = "";
  let isBusy = false;

  const size = () => ({ width: Math.max(20, stdout.columns ?? 80), height: Math.max(6, stdout.rows ?? 24) });
  const lines = (value) => makeShow({ now: Math.floor(Date.now() / 1000), spoilers: cli.options.spoilers })(value).flatMap((line) => wrap(line, size().width));

  function draw() {
    const { width, height } = size();
    const room = height - 3;
    const blocks = view.open ? [lines(view.open)] : view.posts.map((post) => lines(post).slice(0, 4));
    const all = view.open ? blocks[0] : blocks.flatMap((block, index) => [...block, ""].map((line) => (index === view.at ? `\u001b[7m${line}\u001b[0m` : line)));
    if (!view.open) {
      const start = blocks.slice(0, view.at).reduce((sum, block) => sum + block.length + 1, 0);
      const end = start + (blocks[view.at]?.length ?? 0);
      if (start < view.top) view.top = start;
      if (end > view.top + room) view.top = end - room;
    }
    view.top = Math.max(0, Math.min(view.top, Math.max(0, all.length - room)));
    const shown = all.slice(view.top, view.top + room);
    const foot = wrap(isBusy ? "one moment..." : message || KEYS, width)[0];
    stdout.write(`\u001b[2J\u001b[H\u001b[1m${wrap(view.title, width)[0]}\u001b[0m\r\n${[...shown, ...Array(room - shown.length).fill("")].join("\r\n")}\r\n\u001b[2m${foot}\u001b[0m`);
  }

  async function loadList(title, path, key = "posts") {
    const body = await get(path);
    view = { ...view, title, posts: body[key] ?? [], next: body.nextBefore, path, at: 0, top: 0, open: null };
    message = view.posts.length ? "" : "nothing here yet.";
  }
  const loadBoard = (board) => loadList(board || "newest posts", `/api/posts${board ? `?board=${board}` : ""}`);
  async function loadMore() {
    if (!view.next) return;
    const body = await get(`${view.path}${view.path.includes("?") ? "&" : "?"}before=${encodeURIComponent(view.next)}`);
    view = { ...view, posts: [...view.posts, ...body.posts], next: body.nextBefore };
  }
  async function openPost(id) {
    view = { ...view, open: await get(`/api/posts/${id}`), listTop: view.open ? view.listTop : view.top, top: 0 };
  }

  /** Leaves the full screen for something that prints or asks. */
  async function outside(work, { waits = true } = {}) {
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
    stdout.write("\u001b[?1049h\u001b[?25l");
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("keypress", onKey);
  }
  const command = (words) => outside(() => cli.run(words));

  let finish;
  const done = new Promise((resolve, reject) => { finish = { resolve, reject }; });
  let board = 0;

  const current = () => view.open?.id ?? view.posts[view.at]?.id;
  const move = (by) => {
    if (view.open) { view.top += by; return undefined; }
    view.at = Math.max(0, Math.min(view.posts.length - 1, view.at + by));
    return view.at >= view.posts.length - 2 && by > 0 ? loadMore() : undefined;
  };
  const back = () => { view = { ...view, open: null, top: view.listTop ?? 0 }; };
  const page = () => (view.open ? size().height - 4 : 5);
  const does = {
    j: () => move(1), down: () => move(1), k: () => move(-1), up: () => move(-1),
    space: () => move(page()), pagedown: () => move(page()), pageup: () => move(-page()),
    return: () => !view.open && current() && openPost(current()), right: () => !view.open && current() && openPost(current()),
    b: back, left: back, escape: back, backspace: back,
    tab: () => { board = (board + 1) % BOARDS.length; return loadBoard(BOARDS[board]); },
    g: () => (view.open ? openPost(view.open.id) : loadBoard(BOARDS[board])),
    n: () => command(["post", "new", ...(BOARDS[board] ? ["--board", BOARDS[board]] : [])]),
    r: () => current() && command(["reply", String(current())]),
    l: async () => { if (current()) { await cli.forum.ask({ method: "PUT", path: `/api/posts/${current()}/reaction`, json: { value: "like" } }); message = "liked!"; } },
    s: async () => { if (current()) { await cli.forum.ask({ method: "PUT", path: `/api/posts/${current()}/bookmark`, json: {} }); message = "saved!"; } },
    o: () => current() && command(["open", String(current())]),
    u: () => command(["notifications"]),
    "/": () => outside(async () => {
      const query = await askLine("search for:");
      if (query.trim()) await loadList(`search: ${cleanText(query)}`, `/api/search?q=${encodeURIComponent(query)}`);
    }, { waits: false }),
    ":": () => outside(async () => {
      const typed = (await askLine("command:")).match(/"[^"]*"|\S+/g)?.map((word) => word.replace(/^"|"$/g, "")) ?? [];
      if (typed.length && typed[0] !== "browse") await cli.run(typed);
    }),
    q: () => finish.resolve(),
  };

  async function onKey(text, key = {}) {
    if (key.ctrl && key.name === "c") return finish.resolve();
    const act = does[key.name] ?? does[text];
    if (!act || isBusy) return undefined;
    message = "";
    isBusy = true;
    try {
      const work = act();
      if (work instanceof Promise) { draw(); await work; }
    } catch (error) {
      if (!(error instanceof Oops)) return finish.reject(error);
      message = stripVTControlCharacters(cleanText(error.message)).split("\n")[0];
    } finally {
      isBusy = false;
    }
    return draw();
  }

  enter();
  stdout.on("resize", draw);
  try {
    isBusy = true;
    draw();
    await loadBoard("");
    isBusy = false;
    draw();
    await done;
  } finally {
    stdout.removeListener("resize", draw);
    stdin.removeListener("keypress", onKey);
    stdin.setRawMode(false);
    stdin.pause();
    stdout.write("\u001b[?25h\u001b[?1049l");
  }
}
