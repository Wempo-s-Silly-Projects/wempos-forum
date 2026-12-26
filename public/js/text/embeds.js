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

// A link that stands alone can become a player: a YouTube video, or a video,
// sound or 3D model on this forum. The link is there first; players.js puts
// the player in its place.
import { el } from "../core/dom.js";
import { moduleOn } from "../core/site.js";
import { isSafeLinkUrl } from "../shared/markdown-core.js";

const MAX_URL = 2048;
const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"];
const DAY_SECONDS = 86_400;
const KINDS = new Map([
  ["m3u8", "hls"],
  ...["mp4", "webm", "ogv"].map((ending) => [ending, "video"]),
  ...["mp3", "ogg", "oga", "opus", "wav", "flac", "m4a"].map((ending) => [ending, "audio"]),
  ...["glb", "gltf"].map((ending) => [ending, "model"]),
]);

/** { url, label } when the text is one link and nothing else, bare or as [label](url). */
export function loneLink(text) {
  const link = text.trim();
  if (link.includes("\n") || link.length > MAX_URL * 2) return null;
  const [, label, url] = /^\[([^[\]\n]+)\]\(([^()\s]+)\)$/.exec(link) ?? [];
  if (url) return { url, label: label.trim() };
  return /^(?:https?:\/\/|\/(?!\/))\S+$/i.test(link) ? { url: link, label: "" } : null;
}

/** Where a video starts: "90", "1m30s", "1h2m3s". Anything else is the beginning. */
export function startSeconds(typed) {
  const value = (typed ?? "").trim().toLowerCase();
  const [, hours = 0, minutes = 0, seconds = 0] = /^(?:(\d{1,2})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s)?$/.exec(value) ?? [];
  const total = /^\d{1,6}$/.test(value) ? Number(value) : hours * 3600 + minutes * 60 + Number(seconds);
  return total <= DAY_SECONDS ? total : 0;
}

function youtubeVideo({ hostname, pathname, searchParams }) {
  if (!YOUTUBE_HOSTS.includes(hostname)) return null;
  const id = hostname === "youtu.be" ? /^\/([^/]*)\/?$/.exec(pathname)?.[1]
    : pathname === "/watch" ? searchParams.get("v")
      : /^\/(?:shorts|embed|live)\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (!/^[\w-]{11}$/.test(id ?? "")) return null;
  return { kind: "youtube", id, start: startSeconds(searchParams.get("t") ?? searchParams.get("start")) };
}

function fileName(pathname) {
  const name = pathname.split("/").at(-1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** What to play: { kind: "youtube", id, start }, { kind, url, name }, or null for an ordinary link. */
export function embedFor(address, origin) {
  if (address.length > MAX_URL || !isSafeLinkUrl(address) || !URL.canParse(address, origin)) return null;
  const url = new URL(address, origin);
  if (url.username || url.password) return null;
  const video = youtubeVideo(url);
  if (video || url.origin !== origin) return video;
  const kind = KINDS.get(/\.([a-z0-9]{2,5})$/i.exec(url.pathname)?.[1].toLowerCase());
  return kind ? { kind, url: url.href, name: fileName(url.pathname) } : null;
}

async function putPlayer(box, embed) {
  const { player } = await import("./players.js");
  box.replaceChildren(player(embed));
}

/**
 * A paragraph with players in it, as elements, or null when it has none. Lines
 * with an empty line between them are looked at one by one. draw makes an
 * ordinary paragraph of a text.
 */
export function withPlayers(text, draw) {
  if (!moduleOn("embeds")) return null;
  const runs = `\n\n${text}\n\n`.split(/\n(?:[^\S\n]*\n)+/).filter((run) => run.trim()).map((run) => {
    const link = loneLink(run);
    return { run, label: link?.label, embed: link && embedFor(link.url, location.origin) };
  });
  if (!runs.some(({ embed }) => embed)) return null;
  return runs.map(({ run, label, embed }) => {
    const paragraph = draw(run);
    if (!embed) return paragraph;
    paragraph.className = "embed-pending";
    const box = el("div", { class: "post-body", data: { embed: embed.kind } }, paragraph);
    putPlayer(box, { ...embed, label }).catch((error) => console.warn("The link stays a link:", error));
    return box;
  });
}
