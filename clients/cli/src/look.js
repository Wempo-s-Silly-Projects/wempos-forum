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

// Picking posts from a list, and looking at their pictures and videos, with
// the programs in tools.js.
import { askLine, isAtKeyboard } from "./ask.js";
import { aboutBoard, BOARDS } from "./boards.js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Oops } from "./oops.js";
import { maskSpoilers } from "./markdown-core.js";
import { POLY_WORLD } from "./show.js";
import { fuller } from "./pages.js";
import { cleanText } from "./text.js";
import { icon, inFolder, mediaIn, ownCommands, pick, play, runOwn, showPicture, toolFor } from "./tools.js";

const ROW_CHARS = 140;
const OLDER = "older";
const MOST_PICTURES = 4;
const AVATAR = Object.freeze({ columns: 16, rows: 12 });

/** The bytes of a post's picture, from this forum and nowhere else. */
export async function fetchPicture(cli, path) {
  if (!/^\/api\/(?:attachments|gifs|avatars)\/[\w-]{1,80}(?:\?v=[\w.-]{1,80})?$/.test(path)) throw new Oops("that's not a picture.");
  return (await cli.forum.ask({ method: "GET", path, accept: "*/*" })).bytes;
}
/** Where a post's pictures and GIFs are. Not the ones in a spoiler, or that wait for the staff. */
export const picturesOf = ({ attachments = [], body = "" }) => [
  ...attachments.filter(({ id, awaiting, mime }) => id !== undefined && !awaiting && mime !== POLY_WORLD).map(({ id }) => `/api/attachments/${id}`),
  ...[...maskSpoilers(body).matchAll(/\[gif:([0-9a-f-]{36})\]/g)].map(([, id]) => `/api/gifs/${id}`),
];

/** Whether a post has pictures, and there's a program to show them. */
export const hasPictures = (post) => Boolean(picturesOf(post ?? {}).length && toolFor("pictures"));

/** Shows one. Without it the text is still worth reading, so trouble with a picture doesn't stop anything. */
async function show(cli, path, size) {
  try {
    return await showPicture(await fetchPicture(cli, path), size);
  } catch (error) {
    if (error instanceof Oops) return false;
    throw error;
  }
}

/** The pictures of a post, when there's a program for them. */
export async function showPictures(cli, post) {
  if (!toolFor("pictures")) return 0;
  let shown = 0;
  for (const path of picturesOf(post).slice(0, MOST_PICTURES)) if (await show(cli, path)) shown += 1;
  return shown;
}

/** A member's picture, small, over their profile. */
export async function showAvatar(cli, { avatarUrl }) {
  if (avatarUrl && toolFor("pictures")) await show(cli, avatarUrl, AVATAR);
}

/** Whether something can be picked here. */
export const canPick = (cli) => Boolean(isAtKeyboard() && process.stdout.isTTY && !cli.options.json && !cli.options.yes && toolFor("picker"));

const rowOf = (cli, post) => {
  const said = cli.plain(post.body ?? "").replace(/\s+/g, " ").slice(0, ROW_CHARS);
  const facts = [post.likeCount && `${icon("like") || "♥"}${post.likeCount}`, post.replyCount && `${icon("reply") || "↩"}${post.replyCount}`, picturesOf(post).length && (icon("picture").trim() || "picture"), post.solved && (icon("solved").trim() || "answered")].filter(Boolean).join(", ");
  return `#${post.id} ${post.author?.username ?? ""}${facts ? ` (${facts})` : ""}: ${said}`;
};

export const pickBoard = (cli) => pick(Object.keys(BOARDS).map((slug) => ({ id: slug, label: `${icon("board")}${slug}  ${aboutBoard(slug, cli.words)[1]}` })), { title: "board" });

/** A post from the newest ones, or null. */
export async function pickPost(cli, { board, title = "post" } = {}) {
  const command = { method: "GET", path: "/api/posts" };
  const values = board ? { board } : {};
  let posts = [];
  let next = "";
  for (;;) {
    const query = new URLSearchParams({ ...values, ...(next && { before: next }) });
    const answer = await fuller(cli, command, values, await cli.get(`/api/posts${query.size ? `?${query}` : ""}`));
    // The number goes to other programs, so it has to be one.
    posts = [...posts, ...(answer.posts ?? []).filter(({ id }) => Number.isSafeInteger(id))];
    next = answer.nextBefore;
    if (!posts.length) throw new Oops("there are no posts there yet.");
    const rows = [...posts.map((post) => ({ id: post.id, label: rowOf(cli, post) })), ...(next ? [{ id: OLDER, label: "older posts..." }] : [])];
    const picked = await inFolder((folder) => {
      posts.forEach((post, index) => writeFileSync(join(folder, `${index}.json`), JSON.stringify({ text: cli.lines(post).join("\n"), picture: picturesOf(post)[0] }), { mode: 0o600 }));
      return pick(rows, { title: board ? `${title} in ${board}` : title, folder, env: { WEMPOS_FORUM_SITE: cli.site } });
    });
    if (picked !== OLDER) return picked ?? null;
  }
}

/** Plays what's in a post. `number` says which when there's more. */
export async function playPost(cli, id, number) {
  const { modules } = await cli.siteFacts();
  const { body } = await cli.get(`/api/posts/${id}`);
  const all = modules && !modules.includes("embeds") ? [] : mediaIn(body, cli.site);
  if (!all.length) throw new Oops("there's nothing to play in that post.");
  if (number === undefined && all.length > 1) number = canPick(cli) ? (pick(all.map(({ name, url }, index) => ({ id: index + 1, label: `${icon("play")}${name}  ${url}` })), { title: "play" }) ?? 0) : 1;
  if (number === 0) return;
  const media = all[number - 1];
  if (!media) throw new Oops(`that post has ${all.length} to play.`);
  cli.say(`${icon("play") || "playing: "}${cleanText(media.name)}\n${media.url}`);
  play(media);
}

/** The forum as menus: a post, what to do with it, and back to the list. */
export async function pickCommand(cli, board) {
  if (!canPick(cli)) throw new Oops(toolFor("picker") ? "pick needs a real terminal. try: feed" : "pick needs fzf or gum. without them there's: browse");
  if (board && !Object.hasOwn(BOARDS, board)) throw new Oops(`there's no board "${board}". see them with: boards`);
  for (;;) {
    const id = await pickPost(cli, { board });
    if (!id) return;
    const isIn = Boolean(cli.forum.me);
    const mine = Object.keys(ownCommands());
    for (let isHere = true; isHere;) {
      const actions = [
        ["read", "post", "read it, with its replies"], ...(isIn ? [["reply", "reply", "reply"], ["like", "like", "like it"], ["saved", "save", "save it for later"]] : []),
        ["play", "play", "play its videos and sounds"], ["web", "open", "open it in your browser"], ...mine.map((name) => ["own", `own:${name}`, `${name} (yours)`]), ["back", "", "back to the list"],
      ];
      const action = pick(actions.map(([image, does, label]) => ({ id: does, label: icon(image) + label })), { title: `#${id}` });
      isHere = Boolean(action);
      if (!action) break;
      try {
        if (action.startsWith("own:")) runOwn(action.slice("own:".length), [String(id)], cli.site);
        else await cli.run([action, String(id)]);
      } catch (error) {
        if (!(error instanceof Oops)) throw error;
        cli.say(cleanText(error.message));
      }
      await askLine("enter to go on").catch(() => { isHere = false; });
    }
  }
}
