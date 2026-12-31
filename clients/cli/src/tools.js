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

// The other programs on this computer that do a job better than we would: fzf
// or gum to pick from a list, chafa, icat or imgcat for pictures, mpv, vlc or
// tplay for videos and sounds, bat for colours, jq for answers. Each one is
// used when it's there, and nothing needs one.
//
// What people wrote never becomes part of a command: programs are started
// without a shell, texts go in over stdin, a picture is a file we named, and
// an address is one mediaIn() put together.
import { spawnSync } from "node:child_process";
import { accessSync, closeSync, constants, existsSync, mkdtempSync, openSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keptFile, readNamed, writeNamed } from "./keep.js";
import { isSafeLinkUrl, parseBlocks } from "./markdown-core.js";
import { Oops } from "./oops.js";
import { sanitizeImage } from "./pictures.js";
import { cleanText } from "./text.js";

const FILE = "tools.json";
const MOST_BYTES = 256 * 1024 * 1024;
const PICTURE_MS = 15_000;
// fzf's own advice for Kitty's pictures in its pane: the reset at the end goes on the line before.
const KITTY_END = /\n[^\n]*$/;
const [WIDEST, HIGHEST] = [80, 24];
const isWindows = process.platform === "win32";

/** What each job can be done with, best first. */
export const JOBS = Object.freeze({
  picker: ["fzf", "gum"], pictures: ["icat", "imgcat", "chafa"], player: ["mpv", "vlc", "tplay"], colours: ["bat"], ask: ["gum"],
});
const ABOUT = {
  fzf: "pick a post by typing, with the post next to it", gum: "the same without that, and nicer questions", bat: "colours for code and --json", jq: "--jq, to take a bit out of an answer",
  chafa: "pictures in the terminal", icat: "real pictures, in Kitty and Ghostty", imgcat: "real pictures, in iTerm2 and WezTerm", mpv: "videos and sounds", vlc: "videos and sounds", tplay: "videos made of letters",
};
const NAMES = { bat: ["bat", "batcat"], icat: ["kitten", "kitty"], vlc: ["vlc", "/Applications/VLC.app/Contents/MacOS/VLC"] };
const SETTINGS = [...Object.keys(JOBS), "icons"];

/** What somebody set: { picker: "gum", icons: "on", options: { mpv: ["--mute"] } }. */
const chosen = () => readNamed(FILE);

const isProgram = (file) => {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

/** Where a program is, or null. Only folders with a whole address count: a "." in PATH could be a download folder. */
export function findProgram(name, env = process.env) {
  if (isAbsolute(name)) return isProgram(name) ? name : null;
  const endings = isWindows ? [".exe"] : [""];
  const folders = (env.PATH ?? "").split(delimiter).filter(isAbsolute);
  return folders.flatMap((folder) => endings.map((ending) => join(folder, name + ending))).find(isProgram) ?? null;
}
const whereIs = (tool) => (NAMES[tool] ?? [tool]).map((name) => findProgram(name)).find(Boolean) ?? null;

/** Kitty's and iTerm's own pictures only work in a terminal that has them. */
const fitsHere = {
  icat: ({ KITTY_WINDOW_ID: kitty, GHOSTTY_RESOURCES_DIR: ghostty, TERM = "" }) => Boolean(kitty || ghostty || /kitty|ghostty/.test(TERM)),
  imgcat: ({ TERM_PROGRAM = "", LC_TERMINAL = "" }) => /^(?:iTerm\.app|WezTerm)$/.test(TERM_PROGRAM) || LC_TERMINAL === "iTerm2",
};

/** What does a job here: { tool, file }, or null. */
export function toolFor(job, env = process.env) {
  const wanted = env[`WEMPOS_FORUM_${job.toUpperCase()}`] || chosen()[job];
  if (wanted === "off") return null;
  const mine = JOBS[job].includes(wanted) ? [wanted] : JOBS[job].filter((tool) => fitsHere[tool]?.(env) ?? true);
  return mine.map((tool) => ({ tool, file: whereIs(tool) })).find(({ file }) => file) ?? null;
}
const optionsOf = (tool) => { const { options } = chosen(); return Array.isArray(options?.[tool]) ? options[tool].map(String) : []; };

/** A folder only you can look into. */
const newFolder = () => mkdtempSync(join(tmpdir(), "wempos-forum-"));
const dropFolder = (folder) => rmSync(folder, { recursive: true, force: true });

function start(file, args, options) {
  const { error, ...ended } = spawnSync(file, args, { maxBuffer: MOST_BYTES, windowsHide: true, ...options });
  // It was done before it read everything, and that's fine.
  return { ...ended, error: error?.code === "EPIPE" && ended.status !== null ? undefined : error };
}
/** With a text for it to read out of a file: gum doesn't see one that Node pipes to it, and lists your files instead. */
function startWith(text, file, args, options) {
  const folder = newFolder();
  try {
    writeFileSync(join(folder, "rows"), text, { mode: 0o600 });
    const rows = openSync(join(folder, "rows"), "r");
    try {
      return start(file, args, { ...options, stdio: [rows, "pipe", "inherit"] });
    } finally {
      closeSync(rows);
    }
  } finally {
    dropFolder(folder);
  }
}

// --- picking

const quoted = (word) => (isWindows ? `"${word}"` : `'${word.replaceAll("'", "'\\''")}'`);
/** What fzf runs for the pane next to the list. Only a row's number goes in, never what's in the row. */
const previewCommand = () => [process.execPath, fileURLToPath(new URL("preview.js", import.meta.url))].map(quoted).join(" ").concat(" {1}");
const oneRow = (text) => cleanText(text).replace(/\s+/g, " ").trim();

/**
 * Asks for one of `rows` ([{ id, label }]) with fzf or gum. `folder` has the
 * texts for the pane next to it, by id. Null when nothing was picked, and
 * undefined when there's no program for it.
 */
export function pick(rows, { title, folder, env } = {}) {
  const found = toolFor("picker");
  if (!found) return undefined;
  const { tool, file } = found;
  const labels = rows.map(({ label }) => oneRow(label));
  const all = { ...process.env, ...env, ...(folder && { WEMPOS_FORUM_PREVIEW: folder }) };
  const isFzf = tool === "fzf";
  const args = isFzf ? [
    "--delimiter=\t", "--with-nth=2..", "--no-multi", "--exact", "--no-sort", "--no-hscroll", "--layout=reverse", `--prompt=${title}: `, ...(folder ? [`--preview=${previewCommand()}`, "--preview-window=right,55%,wrap"] : ["--height=~50%"]), ...optionsOf(tool),
  ] : ["filter", "--limit=1", `--header=${title}`, "--height=15", ...optionsOf(tool)];
  // A row starts with its place in the list, so what somebody wrote can't pass for another row.
  const input = labels.map((label, index) => (isFzf ? `${index}\t${label}` : `${index + 1}  ${label}`)).join("\n");
  const { status, stdout, error } = startWith(input, file, args, { env: all, encoding: "utf8" });
  if (error || (status !== 0 && ![1, 130].includes(status))) throw new Oops(`${tool} didn't work. do without it: tools set picker off`);
  const place = /^(\d+)[\t ]/.exec(stdout.trimEnd().split("\n").at(-1) ?? "")?.[1];
  return status === 0 && place !== undefined ? rows[Number(place) - (isFzf ? 0 : 1)]?.id ?? null : null;
}

/** gum's yes or no, or undefined without gum. */
export function confirmWith(question) {
  const found = toolFor("ask");
  if (!found) return undefined;
  const { status, error } = start(found.file, ["confirm", "--default=false", ...optionsOf("gum"), "--", question], { stdio: "inherit" });
  return error || ![0, 1, 130].includes(status) ? undefined : status === 0;
}

/** gum's box to write in, for who has no editor set: { file, args }, or null. */
export const writerHere = () => { const found = toolFor("ask"); return found && { file: found.file, args: ["write", "--char-limit=0", "--width=0", "--height=12", "--placeholder=write away"] }; };

// --- pictures

/** One for as long as `work` takes. */
export async function inFolder(work) {
  const folder = newFolder();
  try {
    return await work(folder);
  } finally {
    dropFolder(folder);
  }
}

/** The start of a picture program's line. `isPane`: next to fzf's list. `isMoving`: a GIF plays for a bit. */
export function pictureArgs(tool, file, { columns, rows, isPane = false, isMoving = false }) {
  if (tool === "icat") {
    const pane = ["--clear", "--transfer-mode=memory", "--unicode-placeholder", "--stdin=no", `--place=${columns}x${rows}@0x0`];
    return ["icat", ...(isPane ? pane : ["--align=left", "--stdin=no", ...(isMoving ? ["--loop=3"] : ["--loop=0"])]), file];
  }
  if (tool === "imgcat") return ["-W", String(columns), "-H", String(rows), file];
  return [`--size=${columns}x${rows}`, ...(isPane ? ["--format=symbols"] : []), ...(isMoving ? ["--duration=5"] : ["--animate=off"]), file];
}

/** Shows a picture from the forum. False when it can't: no program, or it isn't a real picture. */
export async function showPicture(bytes, { columns = process.stdout.columns ?? WIDEST, rows = process.stdout.rows ?? HIGHEST, ...how } = {}) {
  const found = toolFor("pictures");
  // Read through and written again by us, so the program gets a whole PNG, JPEG, WebP or GIF or nothing.
  const clean = found && sanitizeImage(new Uint8Array(bytes));
  if (!clean) return false;
  return inFolder((folder) => {
    const file = join(folder, `picture.${clean.mime.slice("image/".length)}`);
    writeFileSync(file, clean.bytes, { mode: 0o600 });
    const size = how.isPane ? { columns, rows } : { columns: Math.min(columns, WIDEST), rows: Math.max(4, Math.min(rows - 4, HIGHEST)) };
    // Kitty before "kitten" had it as one of kitty's own.
    const first = found.tool === "icat" && /kitty(?:\.exe)?$/.test(found.file) ? ["+kitten"] : [];
    const isKittyPane = found.tool === "icat" && how.isPane;
    const args = pictureArgs(found.tool, file, { isMoving: clean.mime === "image/gif" && !how.isPane, ...size, ...how }).toSpliced(-1, 0, ...optionsOf(found.tool));
    const { status, error, stdout } = start(found.file, [...first, ...args], { stdio: ["ignore", isKittyPane ? "pipe" : "inherit", "ignore"], timeout: PICTURE_MS });
    if (isKittyPane && stdout) process.stdout.write(`${stdout.toString("utf8").replace(KITTY_END, "")}\u001b[m\n`);
    return !error && status === 0;
  });
}

// --- videos and sounds

/** What a player gets. mpv draws in the terminal when there's no screen to open a window on. */
export function playerArgs(tool, { url, start: from = 0, kind }, env = process.env) {
  const hasScreen = process.platform !== "linux" || Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
  if (tool === "mpv") return [...(from ? [`--start=${from}`] : []), ...(hasScreen || kind === "audio" ? [] : ["--vo=tct", "--really-quiet"]), ...optionsOf(tool), "--", url];
  if (tool === "vlc") return ["--play-and-exit", ...(from ? [`--start-time=${from}`] : []), ...optionsOf(tool), url];
  // Without this it hands your Firefox cookies to YouTube.
  return ["--browser", "none", ...optionsOf(tool), url];
}

/** Plays one of mediaIn()'s, and comes back when it's over. */
export function play(media) {
  const found = toolFor("player");
  if (!found) throw new Oops(`you need mpv, vlc or tplay for that. it's here: ${media.url}`);
  const { status, error } = start(found.file, playerArgs(found.tool, media), { stdio: "inherit" });
  if (error || status !== 0) throw new Oops(`${found.tool} couldn't play it.${media.kind === "youtube" ? " it needs yt-dlp for YouTube." : ""} it's here: ${media.url}`);
}

/** The videos and sounds the website would put a player at: links alone in their paragraph, on YouTube or this forum. */
export function mediaIn(body, site) {
  const runs = parseBlocks(body).filter(({ kind }) => kind === "paragraph").flatMap(({ text }) => text.join("\n").split(/\n(?:[^\S\n]*\n)+/));
  return runs.flatMap((run) => {
    const link = loneLink(run);
    const media = link && embedFor(link.url, site);
    if (!media || media.kind === "model") return [];
    return [media.kind === "youtube" ? { ...media, url: `https://www.youtube.com/watch?v=${media.id}`, name: link.label || "YouTube" } : { ...media, name: link.label || media.name }];
  });
}

// --- colours, and a bit of an answer

/** A text with bat's colours, or null. */
export function coloured(text, language) {
  const found = toolFor("colours");
  if (!found || !/^[\w+#.-]{1,30}$/.test(language ?? "") || language.startsWith("-")) return null;
  const { status, stdout, error } = start(found.file, [`--language=${language}`, "--color=always", "--paging=never", "--style=plain", ...optionsOf("bat")], { input: text, encoding: "utf8" });
  return error || status !== 0 ? null : stdout.replace(/\n$/, "");
}

/** An answer through jq. The filter is yours. */
export function jq(filter, json) {
  const file = whereIs("jq");
  if (!file) throw new Oops("--jq needs jq. get it at https://jqlang.org, or use --json.");
  // The space keeps a filter like "-1" from being an option. An older jq doesn't know "--".
  const { status, stdout, stderr, error } = start(file, ["-r", "-M", ` ${filter}`], { input: json, encoding: "utf8" });
  if (error || status !== 0) throw new Oops(cleanText(stderr || "jq didn't work.").trim());
  return stdout.replace(/\n$/, "");
}

// --- your own commands

/** Programs you put in the "commands" folder next to the settings: { name: file }. They run when you type their name, and never by themselves. */
export function ownCommands() {
  const folder = join(dirname(keptFile()), "commands");
  if (!existsSync(folder)) return {};
  const names = readdirSync(folder).filter((name) => /^[a-z][a-z0-9-]{0,40}$/.test(name) && isProgram(join(folder, name)));
  return Object.fromEntries(names.map((name) => [name, join(folder, name)]));
}

/** Runs one, with the forum you're on in WEMPOS_FORUM_SITE. */
export function runOwn(name, typed, site) {
  const { status, error } = start(ownCommands()[name], typed, { stdio: "inherit", env: { ...process.env, WEMPOS_FORUM_SITE: site } });
  if (error) throw new Oops(`couldn't start your own command ${name}: ${error.code}.`);
  if (status) throw new Oops(`your own command ${name} stopped with ${status}.`);
}

// --- settings

// Nerd Fonts' Font Awesome pictures. Off until you say so: without such a font they're empty boxes.
const ICONS = { like: "f004", dislike: "f165", reply: "f112", views: "f06e", saved: "f02e", pinned: "f08d", locked: "f023", solved: "f00c", board: "f07b", post: "f075", picture: "f03e", play: "f04b", web: "f0ac", back: "f060", own: "f121", read: "f02d" };
export const hasIcons = (env = process.env) => (env.WEMPOS_FORUM_ICONS || chosen().icons) === "on";
/** An icon and a space, or nothing. */
export const icon = (name, isOn = hasIcons()) => (isOn && ICONS[name] ? `${String.fromCodePoint(parseInt(ICONS[name], 16))} ` : "");

export function toolsCommand(cli, what, { name, value }) {
  if (what === "set") {
    const [tool, isOptions] = name.endsWith("-options") ? [name.slice(0, -"-options".length), true] : [name, false];
    if (isOptions && !Object.hasOwn(ABOUT, tool)) throw new Oops(`there's no ${tool} here. see them all with: tools`);
    const usable = name === "icons" ? ["on", "off"] : [...JOBS[name] ?? [], "off", "auto"];
    if (!isOptions && !SETTINGS.includes(name)) throw new Oops(`you can set: ${SETTINGS.join(", ")}, or a program's own options, like mpv-options.`);
    if (!isOptions && !usable.includes(value)) throw new Oops(`${name} is one of: ${usable.join(", ")}.`);
    writeNamed(FILE, (all) => (isOptions ? { ...all, options: { ...all.options, [tool]: value === "none" ? undefined : value.split(/\s+/).filter(Boolean) } } : { ...all, [name]: value === "auto" ? undefined : value }));
    return cli.say(`${name} is ${cleanText(value)} now.`);
  }
  const width = Math.max(...Object.keys(ABOUT).map((tool) => tool.length));
  const own = Object.keys(ownCommands());
  return cli.say([
    ...Object.entries(ABOUT).map(([tool, about]) => `${whereIs(tool) ? "✓" : "·"} ${tool.padEnd(width)}  ${about}`),
    "", "used for:", ...Object.keys(JOBS).map((job) => `  ${job.padEnd(8)}  ${toolFor(job)?.tool ?? "nothing"}`), `  icons     ${hasIcons() ? "on" : "off (if your terminal has a Nerd Font: tools set icons on)"}`,
    "", `your own commands: ${own.length ? own.join(", ") : "none"}`, `  put a program in ${join(dirname(keptFile()), "commands")} and its name is a command`,
  ].join("\n"));
}


// --- from here on a copy of public/js/text/embeds.js, up to putPlayer()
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
